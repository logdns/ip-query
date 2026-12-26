const {valid,limit}=require('./format');
const repo='https://github.com/logdns/ip-query';
const latest=repo+'/releases/latest';
const hosts=new Set(['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com']);
async function published() {
    // GitHub's public redirect avoids personal tokens and the anonymous REST quota.
    const res=await fetch(latest,{redirect:'manual',signal:AbortSignal.timeout(10000),
        headers:{'User-Agent':'IPHub release checker'}});
    await res.body?.cancel();
    const prefix=repo+'/releases/tag/v';
    const location=res.headers.get('location') || '';
    const version=location.slice(prefix.length);
    if(res.status!==302 || !location.startsWith(prefix) || !valid(version))
        throw new Error('无法获取正式版本');
    return version;
}
async function download(version) {
    if(!valid(version)) throw new Error('版本格式无效');
    let url=new URL(repo+'/releases/download/v'+version+'/iphub-'+version+'.iphub');
    const signal=AbortSignal.timeout(20000);
    for(let hops=0; hops<3; hops++) {
        if(url.protocol!=='https:' || !hosts.has(url.hostname) || url.username || url.password || url.port)
            throw new Error('不允许的下载地址');
        const res=await fetch(url,{redirect:'manual',signal,headers:{'User-Agent':'IPHub release checker'}});
        if([301,302,303,307,308].includes(res.status)) {
            await res.body?.cancel();
            url=new URL(res.headers.get('location'),url);
            continue;
        }
        if(!res.ok || Number(res.headers.get('content-length'))>limit) {
            await res.body?.cancel();
            throw new Error('发布包不存在或过大');
        }
        const chunks=[];
        let size=0;
        for await (const part of res.body) {
            size+=part.length;
            if(size>limit) throw new Error('发布包过大');
            chunks.push(part);
        }
        return Buffer.concat(chunks);
    }
    throw new Error('下载重定向次数过多');
}
module.exports={published,download};
