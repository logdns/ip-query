const {test} = require('node:test');
const assert = require('node:assert/strict');
const settings = require('../lib/settings');
const {startServer} = require('./helpers/server');
const ip = '2606:4700:4700::1111';

function stub(t, config, reply) {
    t.mock.method(settings, 'get', () => config);
    const path = require.resolve('node-fetch');
    const providers = require.resolve('../lib/providers');
    const previous = require(path);
    delete require.cache[providers];
    require.cache[path].exports = async url => {
        if (url.startsWith('https://api.ip2location.io/')) return {ok:true,json:async()=>({ip})};
        return reply(url);
    };
    t.after(() => {
        require.cache[path].exports = previous;
        delete require.cache[providers];
    });
    return require('../lib/providers').query;
}

test('free IPWHOIS.IO handles IPv6, preserves zero coordinates and missing security', async t => {
    let requested;
    const query=stub(t,{apiKeys:{}},url=>{
        requested=url;
        return {ok:true,json:async()=>({ip,success:true,latitude:0,longitude:0,connection:{asn:13335,org:'Cloudflare'},timezone:{id:'UTC'}})};
    });
    const {sources}=await query(ip);
    assert.equal(Object.keys(sources).length,5);
    assert.equal(requested,'https://ipwho.is/'+ip);
    assert.equal(sources.ipwhois.success,true);
    const data=sources.ipwhois.data;
    assert.equal(data.latitude,0);
    assert.equal(data.asn,13335);
    assert.equal(data.timezone,'UTC');
    assert.equal(data.is_vpn,null);
});

test('Pro rotates keys on quota errors, only requests security if enabled and never forwards keys to free tier',async t=>{
    const config={apiKeys:{ipwhois:['first+key','second&key']},ipwhoisSecurity:true};
    const urls=[];
    const query=stub(t,config,url=>{
        urls.push(new URL(url));
        if (urls.length===1) return {ok:false,status:429};
        return {ok:true,json:async()=>({ip,success:true,security:{vpn:false,proxy:true,hosting:false}})};
    });
    const {sources}=await query(ip);
    assert.equal(urls.length,2);
    assert.deepEqual(urls.map(u=>u.searchParams.get('key')).sort(),config.apiKeys.ipwhois);
    assert.ok(urls.every(u=>u.origin==='https://ipwhois.pro' && u.searchParams.get('security')==='1'));
    assert.equal(sources.ipwhois.data.is_proxy,true);
    assert.equal(sources.ipwhois.data.is_vpn,false);
    config.ipwhoisSecurity=false;
    await query(ip);
    assert.equal(urls.at(-1).searchParams.has('security'),false);
    config.apiEndpoints={ipwhois:'https://ipwho.is'};
    await query(ip);
    assert.equal(urls.at(-1).href,'https://ipwho.is/'+ip);
});

test('body errors and 429 remain isolated and Retry-After pauses further free requests',async t=>{
    let count=0;
    const query=stub(t,{apiKeys:{}},()=>++count===1 ?
        {ok:true,json:async()=>({success:false,message:'private-error'})} :
        {ok:false,status:429,headers:{get:()=> '120'}});
    for(let n=0;n<3;n++){
        const {sources}=await query(ip);
        assert.equal(sources.ipwhois.success,false);
        assert.equal(sources.ip2location.success,true);
        assert.doesNotMatch(JSON.stringify(sources),/private-error/);
    }
    assert.equal(count,2);
});

test('IPWHOIS.IO admin settings: redact, preserve keys, enforce endpoints',async t=>{
    const s=await startServer();
    t.after(s.stop);
    const put=patch=>fetch(s.url+'/api/admin/settings',{method:'PUT',headers:s.headers,body:JSON.stringify(patch)});
    assert.equal((await put({apiEndpoints:{ipwhois:'https://example.com'}})).status,400);
    assert.equal((await put({apiEndpoints:{ipwhois:'https://ipwhois.pro'}})).status,400);
    const result=await put({apiKeys:{ipwhois:['key-for-testing']},ipwhoisSecurity:true});
    assert.equal(result.status,200);
    assert.doesNotMatch(await result.text(),/key-for-testing/);
    const saved=await (await put({apiEndpoints:{ipwhois:'https://ipwhois.pro'}})).json();
    assert.equal(saved.settings.keyCounts.ipwhois,1);
    assert.equal(saved.settings.ipwhoisSecurity,true);
});
