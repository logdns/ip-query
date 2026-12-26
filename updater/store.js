const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {root,base,valid,compare,open}=require('./format');
const dir=path.join(root,'data','releases');
const pointer=path.join(dir,'state.json');
const baseItem={version:base,notes:'五源查询与签名版本管理',digest:'base'};
function atomic(file,bytes) {
    const temp=file+'.'+crypto.randomUUID()+'.tmp';
    try {
        fs.writeFileSync(temp,bytes,{mode:0o600,flag:'wx',flush:true});
        fs.renameSync(temp,file);
    } finally { fs.rmSync(temp,{force:true}); }
}
function read() {
    if (!fs.existsSync(pointer)) {
        const installed=[baseItem];
        const previous=path.join(__dirname,'previous.iphub');
        if(fs.existsSync(previous) && base!=='2.1.0') try {
            const bytes=fs.readFileSync(previous);
            const item=open(bytes);
            if (item.version!=='2.1.0') throw new Error('Invalid baseline');
            atomic(filename(item.digest),bytes);
            installed.push({version:item.version,notes:item.notes,digest:item.digest});
        } catch {console.error('Skipping unavailable compatibility bundle');}
        const state={current:base,installed,history:[]};
        atomic(pointer,JSON.stringify(state));
        return state;
    }
    const state=JSON.parse(fs.readFileSync(pointer,'utf8'));
    if(!Array.isArray(state.history) || state.history.length>30 ||
        !state.history.every(e=>valid(e?.from) && valid(e?.to) && typeof e.ok==='boolean' &&
            ['install','restore','recovery'].includes(e.kind) && typeof e.time==='string' &&
            (e.id===undefined || /^[a-f0-9]{48}$/.test(e.id))) ||
        !Array.isArray(state.installed) || state.installed.length>6 ||
        !state.installed.every(i=>valid(i?.version) && typeof i.notes==='string' && i.notes.length<=2000 &&
            (i.digest==='base' || /^[a-f0-9]{64}$/.test(i.digest))) ||
        new Set(state.installed.map(i=>i.version)).size!==state.installed.length ||
        !state.installed.some(r=>r.version===state.current) || !valid(state.current))
        throw new Error('版本记录异常');
    // A previous manual upgrade can have replaced the built-in version.
    state.installed=state.installed.filter(i=>i.version!==base && i.digest!=='base');
    state.installed.push(baseItem);
    if (!state.installed.some(i=>i.version===state.current)) state.current=base;
    state.installed.sort((a,b)=>Number(b.version===state.current)-Number(a.version===state.current));
    return state;
}
// The pointer is the commit boundary. A process interruption before it requires
// restoring the settings snapshot before starting the previous application.
const pending=path.join(dir,'pending.json');
const config=path.join(root,'data','settings.json');
const backup=path.join(dir,'settings-before.json');
function begin({kind,id,from,to}) {
    atomic(backup,fs.readFileSync(config));
    atomic(pending,JSON.stringify({kind,id,from,to}));
}
function undo() {
    atomic(config,fs.readFileSync(backup));
}
function finish() {
    fs.rmSync(pending,{force:true});
}
function resume(state) {
    if(!fs.existsSync(pending)) return state;
    const job=JSON.parse(fs.readFileSync(pending,'utf8'));
    if(!/^[a-f0-9]{48}$/.test(job.id) || !valid(job.from) || !valid(job.to) ||
        !['install','restore'].includes(job.kind)) throw new Error('Invalid transaction');
    if(!state.history.some(item=>item.id===job.id)) {
        if(state.current!==job.from) throw new Error('Unexpected release pointer');
        undo();
        state=commit(state,state.installed[0],job,false);
    }
    finish();
    return state;
}
function filename(digest) {
    if(!/^[a-f0-9]{64}$/.test(digest)) throw new Error('无效包标识');
    return path.join(dir,digest+'.iphub');
}
function load(item) {
    if (item.version===base && item.digest==='base') return null;
    const bundle=open(fs.readFileSync(filename(item.digest)));
    if (bundle.version!==item.version || bundle.digest!==item.digest || (item.version===base || compare(item.version,'2.1.0')<0))
        throw new Error('历史版本校验失败');
    return bundle;
}
function checkNew(bytes,state) {
    const candidate=open(bytes);
    if(compare(candidate.version,state.current)<=0) throw new Error('更新必须高于当前版本，旧版请从历史记录恢复');
    const seen=state.installed.find(v=>v.version===candidate.version);
    if(seen && seen.digest!==candidate.digest) throw new Error('同版本号对应不同内容，请提升版本号');
    return {version:candidate.version,digest:candidate.digest,notes:candidate.notes};
}
function prepare(state,job) {
    if (state.current!==job.from) throw new Error('版本已切换，请刷新');
    if (job.kind==='install') {
        const bytes=Buffer.from(job.bytes);
        const item=checkNew(bytes,state);
        if (item.digest!==job.digest || item.version!==job.to) throw new Error('包不匹配');
        atomic(filename(item.digest),bytes);
        return item;
    }
    const item=state.installed.find(i=>i.version===job.to && i.digest===job.digest);
    if (job.kind!=='restore' || !item || job.to===job.from) throw new Error('不可恢复的版本');
    return item;
}
function extract(item) {
    const body=load(item);
    if (!body) return root;
    const folder=fs.mkdtempSync(path.join(dir,'run-'));
    try {
        for (const [name,encoded] of Object.entries(body.files)) {
            const file=path.join(folder,name);
            fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
            fs.writeFileSync(file,Buffer.from(encoded,'base64'),{flag:'wx',mode:0o600});
        }
        return folder;
    } catch(e) { remove(folder); throw e; }
}
function remove(folder) {
    if(folder && path.dirname(folder)===dir && /^run-[\w-]+$/.test(path.basename(folder)))
        fs.rmSync(folder,{recursive:true,force:true});
}
function commit(state,active,job,ok) {
    const items=[active,...state.installed.filter(i=>i.version!==active.version && i.version!==base)];
    const installed=items.filter(i=>i.version!==base).slice(0,5);
    if(active.version===base) installed.unshift(baseItem);
    else installed.push(baseItem);
    const event={id:job.id,time:new Date().toISOString(),from:job.from,to:job.to,kind:job.kind,ok};
    const result={current:active.version,installed,history:[event,...state.history].slice(0,30)};
    atomic(pointer,JSON.stringify(result));
    // Server owners can link this generated, credential-free record into their private maintenance folder.
    try {
        const line='- '+event.time+' '+event.kind+' '+event.from+' → '+event.to+' '+(ok?'成功':'未通过，当前 '+active.version)+'\n';
        fs.appendFileSync(path.join(dir,'changes.md'),line,{mode:0o600});
    } catch { console.error('Cannot append release log'); }
    return result;
}
function cleanup(state,keep) {
    const used=new Set(state.installed.map(i=>i.digest));
    for(const f of fs.readdirSync(dir)) {
        const file=path.join(dir,f);
        if (file!==keep) remove(file);
        if (/^[a-f0-9]{64}\.iphub$/.test(f) && !used.has(f.slice(0,64))) fs.rmSync(file,{force:true});
    }
}
module.exports={dir,baseItem,read,prepare,extract,commit,remove,cleanup,checkNew,begin,undo,finish,resume};
