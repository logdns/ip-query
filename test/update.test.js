const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {startServer,PASSWORD}=require('./helpers/server');
const {publisher}=require('./helpers/release');
const {version}=require('../package.json');
const {compare}=require('../updater/format');
const {setTimeout:sleep}=require('node:timers/promises');
const github=require('../updater/github');

test('uses numeric versions and only follows approved GitHub hosts',async t=>{
    assert.ok(compare('2.10.0','2.9.9')>0);
    assert.throws(()=>compare('v2.0.0','2.0.1'));
    let count=0;
    t.mock.method(global,'fetch',async()=>{count++;return Response.redirect('https://example.com/other',302)});
    await assert.rejects(github.download('2.5.0'));
    assert.equal(count,1);
    await assert.rejects(github.published());
});
test('signed update, restart, settings preservation, failed activation and rollback', {timeout:45000}, async t=>{
    const pub=publisher();
    const s=await startServer(pub.setup);
    t.after(s.stop);
    const config=path.join(s.dir,'data/settings.json');
    const before=fs.readFileSync(config);
    const endpoint=s.url+'/api/admin/update/';
    const login=async()=>{
        const r=await fetch(s.url+'/api/admin/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:PASSWORD})});
        assert.equal(r.status,200);
        s.headers.Authorization='Bearer '+(await r.json()).token;
    };
    const send=async(name,body)=>fetch(endpoint+name,{
        method:body?'POST':'GET',headers:{...s.headers,'Content-Type':Buffer.isBuffer(body)?'application/octet-stream':'application/json'},
        body:!body||Buffer.isBuffer(body)?body:JSON.stringify(body)
    });
    const preview=async bytes=>{
        const response=await send('preview',bytes);
        assert.equal(response.status,200);
        return (await response.json()).candidate;
    };
    const apply=async details=>{
        const r=await send('apply',{password:PASSWORD,...details});
        assert.equal(r.status,202);
        const {id}=await r.json();
        for(let i=0;i<125;i++){
            await sleep(120);
            try{
                const status=await fetch(s.url+'/api/update/result/'+id);
                if(status.status===200) return status.json();
            }catch{}
        }
        throw new Error('switch did not finish');
    };
    for(const name of ['versions','check','preview','apply']) {
        const res=await fetch(endpoint+name,{method:['versions','check'].includes(name)?'GET':'POST'});
        assert.equal(res.status,401);
    }
    const target='10.1.0';
    assert.throws(()=>pub.bundle(target,dir=>fs.writeFileSync(path.join(dir,'public','.env'),'fixture')));
    assert.throws(()=>pub.bundle(target,dir=>fs.symlinkSync('app.js',path.join(dir,'lib','link.js'))));
    assert.throws(()=>pub.bundle(target,dir=>fs.writeFileSync(path.join(dir,'package-lock.json'),'{"packages":{"":{}}}')));
    assert.equal((await send('preview',Buffer.alloc(901*1024))).status,413);
    const bytes=pub.bundle(target,dir=>fs.writeFileSync(path.join(dir,'public','marker.txt'),'updated'));
    const altered=Buffer.from(bytes);
    altered[altered.length-10]^=1;
    assert.equal((await send('preview',altered)).status,400);
    assert.equal((await send('preview',pub.bundle('1.1.13'))).status,400);
    const item=await preview(bytes);
    const details={kind:'install',from:version,to:target,digest:item.digest};
    assert.equal((await send('apply',{...details,password:'incorrect'})).status,403);
    assert.equal((await send('apply',{...details,from:'9.9.9',password:PASSWORD})).status,400);
    assert.deepEqual(await apply(details),{ok:true,version:target});
    assert.equal((await send('versions')).status,401);
    assert.equal(await s.restart(),target);
    await login();
    assert.equal(await (await fetch(s.url+'/marker.txt')).text(),'updated');
    const failing=await preview(pub.bundle('10.2.0',dir=>fs.writeFileSync(path.join(dir,'app.js'),'throw Error("failed startup")')));
    assert.deepEqual(await apply({kind:'install',from:target,to:failing.version,digest:failing.digest}),{ok:false,version:target});
    assert.equal(await (await fetch(s.url+'/marker.txt')).text(),'updated');
    const realFail=await preview(pub.bundle('10.3.0',dir=>fs.appendFileSync(path.join(dir,'app.js'),'\nif(process.env.PORT!=="0") throw Error("cutover")')));
    assert.deepEqual(await apply({kind:'install',from:target,to:realFail.version,digest:realFail.digest}),{ok:false,version:target});
    await login();
    assert.equal(await (await fetch(s.url+'/marker.txt')).text(),'updated');
    assert.deepEqual(await apply({kind:'restore',from:target,to:version,digest:'base'}),{ok:true,version});
    await login();
    assert.equal((await fetch(s.url+'/marker.txt')).status,404);
    const log=await (await send('versions')).json();
    assert.deepEqual(log.history.map(e=>e.ok),[true,false,false,true]);
    assert.deepEqual(fs.readFileSync(config),before);
    assert.equal(log.installed.length,2);
    assert.equal(await s.restart(),version);
    assert.equal((await fetch(s.url+'/marker.txt')).status,404);
    // A corrupted history package must not be launched after a restart.
    const dir=path.join(s.dir,'data','releases');
    const pointer=path.join(dir,'state.json');
    fs.writeFileSync(path.join(dir,item.digest+'.iphub'),altered);
    fs.writeFileSync(pointer,JSON.stringify({...log,current:target}));
    assert.equal(await s.restart(),version);
    assert.equal(JSON.parse(fs.readFileSync(pointer)).history[0].kind,'recovery');
});

test('restart restores interrupted settings only before the release pointer commits',async t=>{
    const s=await startServer();
    t.after(s.stop);
    const config=path.join(s.dir,'data','settings.json');
    const before=fs.readFileSync(config);
    const dir=path.join(s.dir,'data','releases');
    const journal=path.join(dir,'pending.json');
    const job={kind:'install',from:version,to:'8.5.0',id:'b'.repeat(48)};
    fs.writeFileSync(path.join(dir,'settings-before.json'),before);
    fs.writeFileSync(journal,JSON.stringify(job));
    fs.writeFileSync(config,'interrupted migration');
    assert.equal(await s.restart(),version);
    assert.deepEqual(fs.readFileSync(config),before);
    assert.deepEqual(await (await fetch(s.url+'/api/update/result/'+job.id)).json(),{ok:false,version});
    assert.equal(fs.existsSync(journal),false);
    fs.writeFileSync(journal,JSON.stringify(job));
    fs.writeFileSync(path.join(dir,'settings-before.json'),'must not be used');
    assert.equal(await s.restart(),version);
    assert.deepEqual(fs.readFileSync(config),before);
});
