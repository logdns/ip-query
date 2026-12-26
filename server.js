// Stable entry point, managed by PM2. Application bundles cannot replace this launcher.
require('dotenv').config();
const fs=require('node:fs');
const path=require('node:path');
const {Worker}=require('node:worker_threads');
const {setTimeout:sleep}=require('node:timers/promises');
const store=require('./updater/store');
const port=Number(process.env.PORT||3008);
fs.mkdirSync(store.dir,{recursive:true,mode:0o700});
// Commands and signing credentials are not needed by application workers.
let active, changing=false, stopping=false;
const appEnv={...process.env,PORT:String(port),IPHUB_HOME:__dirname};
delete appEnv.IPHUB_SIGNING_KEY;
const dir=store.dir;
function stopOnCrash(instance) {
    if (!stopping && active===instance && !instance.stopped) {
        console.error('IPHub application exited unexpectedly');
        process.exit(1);
    }
}
async function stop(instance) {
    if(!instance) return;
    instance.stopped=true;
    await instance.worker.terminate();
    try { store.remove(instance.folder); } catch { console.error('Release cleanup deferred'); }
}
async function probe(version,port) {
    for (const pathname of ['/api/health','/','/admin','/api/admin/update/check']) {
        const response=await fetch('http://127.0.0.1:'+port+pathname,
            {redirect:'error',signal:AbortSignal.timeout(2500),headers:{connection:'close'}});
        if (pathname.startsWith('/api/admin/')) {
            if(response.status!==401) throw new Error('Admin not protected');
            await response.text();
        } else if(!response.ok) throw new Error('Health probe failed');
        else if(pathname==='/api/health') {
            const status=await response.json();
            if(!status.ok || status.version!==version) throw new Error('Version mismatch');
        } else if(!(await response.text()).includes(pathname==='/'?'id="ipInput"':'id="panel-update"'))
            throw new Error('Expected page not found');
    }
}
async function start(item,trial=false) {
    const folder=store.extract(item);
    let instance;
    try {
        const env=trial ? {...appEnv,PORT:'0',IPHUB_HOME:folder} : appEnv;
        if (trial) {
            if (folder===__dirname) throw new Error('Cannot stage built-in version');
            fs.mkdirSync(path.join(folder,'data'),{mode:0o700});
            fs.copyFileSync(path.join(__dirname,'data/settings.json'),path.join(folder,'data/settings.json'));
        }
        const worker=new Worker(path.join(folder,'app.js'),{env,execArgv:[],workerData:{root:__dirname}});
        instance={item,folder,worker};
        worker.on('error',()=>console.error('Application startup or runtime error'));
        worker.once('exit',()=>{instance.dead=true;stopOnCrash(instance);});
        const bound=await new Promise((resolve,reject)=>{
            const timer=setTimeout(()=>reject(new Error('Application timeout')),10000);
            const finish=()=>{clearTimeout(timer);worker.off('exit',failed);};
            function failed(){finish();reject(new Error('Application stopped'));}
            worker.once('exit',failed);
            worker.once('message',msg=>{
                finish();
                if(msg?.type!=='ready' || !Number.isInteger(msg.port)) return reject(new Error('Readiness failed'));
                resolve(msg.port);
            });
        });
        await probe(item.version,bound);
        await sleep(350);
        if(instance.dead) throw new Error('Application exited');
        return instance;
    } catch(e) {
        if(instance) await stop(instance); else store.remove(folder);
        throw e;
    }
}
function accept(instance) {
    active=instance;
    if(instance.dead) process.exit(1);
    instance.worker.on('message',job=>{
        if(!changing && active===instance && job?.type==='switch')
            switchVersion(job).catch(()=>{console.error('Switch interrupted'); process.exit(1);});
    });
    instance.worker.postMessage('active');
    try {store.cleanup(store.read(),instance.folder);} catch { console.error('Release cleanup deferred'); }
}
async function switchVersion(job) {
    changing=true;
    const state=store.read();
    const old=active;
    let next;
    try {
        const item=store.prepare(state,job);
        // Keep the previous signed package and the on-disk pointer until all checks pass.
        if (item.version!==store.baseItem.version) {
            const trial=await start(item,true);
            await stop(trial);
        }
        store.begin(job);
        await stop(old);
        next=await start(item);
        store.commit(state,item,job,true);
    } catch {
        await stop(next);
        if(old.stopped) store.undo();
        next=old.stopped ? await start(old.item) : old;
        store.commit(state,old.item,job,false);
    }
    store.finish();
    changing=false;
    if(next!==old) accept(next);
    else {
        old.worker.postMessage('active');
        store.cleanup(store.read(),old.folder);
    }
}
async function boot() {
    let state;
    try {state=store.read();} catch {
        if (!fs.existsSync(path.join(dir,'state.json'))) throw new Error('Cannot initialize release store');
        console.error('Release history invalid. Using built-in version.');
        fs.renameSync(path.join(dir,'state.json'),path.join(dir,'invalid-'+Date.now()+'.json'));
        state=store.read();
    }
    state=store.resume(state);
    for(const item of state.installed) {
        let instance;
        try {instance=await start(item);} catch { continue; }
        if(item.version!==state.current)
            store.commit(state,item,{kind:'recovery',from:state.current,to:item.version},false);
        accept(instance);
        console.log('IPHub '+item.version+' ready on 127.0.0.1:'+port);
        return;
    }
    throw new Error('All versions unavailable');
}
for(const signal of ['SIGINT','SIGTERM']) process.once(signal,async()=>{
    stopping=true;
    try {await stop(active);} finally {process.exit(0);}
});
boot().catch(()=>{console.error('IPHub startup failed. Check permissions and release files.');process.exit(1);});
