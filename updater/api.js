const {randomBytes}=require('node:crypto');
const {parentPort}=require('node:worker_threads');
const {valid,compare,limit}=require('./format');
const github=require('./github');
const store=require('./store');

module.exports=function createUpdater(version) {
    let active=false, locked=false, checking=false, candidate, lastCheck=0;
    parentPort.on('message',msg=>{
        if(msg==='active') {active=true;locked=false;}
    });
    const ready=()=>active && !locked;
    function result(req,res) {
        res.set('Cache-Control','no-store');
        const id=req.params.id;
        if(!/^[a-f0-9]{48}$/.test(id)) return res.sendStatus(404);
        const event=store.read().history.find(job=>job.id===id);
        if(!event || !active) return res.status(202).json({pending:true});
        res.json({ok:event.ok,version});
    }
    function mount(app,express,guard,settings,authenticated) {
        const route='/api/admin/update';
        app.get(route+'/versions',(req,res)=>{
            const {installed,history}=store.read();
            res.json({version,installed,history:history.map(({id,...info})=>info),busy:!ready()});
        });
        function preview(bytes,res,expected) {
            let item;
            try { item=store.checkNew(bytes,store.read()); }
            catch { return res.status(400).json({message:'签名、依赖或版本不符合要求。仅支持更高版本的本站签名包。'}); }
            if(expected && item.version!==expected)
                return res.status(400).json({message:'安装包版本与发布标签不符'});
            candidate={item,bytes,expires:Date.now()+15*60000};
            res.json({version,latest:item.version,candidate:item});
        }
        app.get(route+'/check',guard.limit(12),async (req,res)=>{
            if(!ready() || checking || Date.now()-lastCheck<1500)
                return res.status(409).json({message:'正在处理请求，请稍后再试'});
            lastCheck=Date.now();
            checking=true;
            try {
                const latest=await github.published();
                if(compare(latest,version)<=0) return res.json({version,latest});
                const previous=store.read().installed.find(i=>i.version===latest);
                if (previous) return res.json({version,latest,previous});
                const bytes=await github.download(latest);
                preview(bytes,res,latest);
            } catch {
                res.status(502).json({message:'未能获取 GitHub 正式发布包，请稍后重试或导入本地签名包。'});
            } finally { checking=false; }
        });
        app.post(route+'/preview',guard.limit(10),express.raw({type:'application/octet-stream',limit,inflate:false}),(req,res)=>{
            if(!ready() || checking) return res.status(409).json({message:'操作进行中'});
            if(!Buffer.isBuffer(req.body)) return res.status(400).json({message:'请上传签名包'});
            preview(req.body,res);
        });
        app.post(route+'/apply',guard.limit(5,600000),express.json({limit:'4kb'}),async(req,res,next)=>{
            if(!ready() || checking) return res.status(409).json({message:'正在切换版本，请勿重复提交'});
            const {kind,from,to,digest,password}=req.body || {};
            if(from!==version || !valid(to) || to===version || !['restore','install'].includes(kind))
                return res.status(400).json({message:'版本已变化，请重新检查'});
            locked=true;
            let queued=false;
            try {
                const record=settings.get().admin.passwordHash;
                if(!await guard.verify(password,record) || !authenticated(req) || settings.get().admin.passwordHash!==record)
                    return res.status(403).json({message:'管理密码错误或登录已过期'});
                let bytes;
                if(kind==='install') {
                    if(!candidate || candidate.expires<Date.now() || candidate.item.digest!==digest || candidate.item.version!==to)
                        return res.status(409).json({message:'升级包已过期或变化，请重新检查'});
                    bytes=candidate.bytes;
                } else if(!store.read().installed.some(i=>i.version===to && i.digest===digest)) {
                    return res.status(404).json({message:'版本不在本站可用历史中'});
                }
                const id=randomBytes(24).toString('hex');
                res.once('finish',()=>parentPort.postMessage({type:'switch',kind,from,to,digest,id,bytes}));
                res.once('close',()=>{if (!res.writableFinished) locked=false;});
                res.status(202).json({id});
                queued=true;
            } catch(e) { next(e); }
            finally { if(!queued) locked=false; }
        });
    }
    return {ready,result,mount};
};
