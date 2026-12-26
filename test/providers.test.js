const test = require('node:test');
const assert = require('node:assert/strict');
test('IPv6 stays literal in ipdata path while authentication is encoded',async t=>{
    const settings = require('../lib/settings');
    t.mock.method(settings,'get',()=>({apiKeys:{ipdata:['fixture+key'],abuseipdb:['fixture']}}));
    const path = require.resolve('node-fetch');
    const original = require(path);
    t.after(()=>{require.cache[path].exports=original;});
    const urls = [];
    require.cache[path].exports = async url => {
        urls.push(url);
        if (url.includes('abuseipdb')) return {ok:true,json:async()=>({data:{totalReports:5,abuseConfidenceScore:0}})};
        return {ok:true,json:async()=>({ip:'2606:4700:4700::1111'})};
    };
    const result = await require('../lib/providers').query('2606:4700:4700::1111');
    assert.ok(result.sources.ipdata.success);
    assert.equal(result.sources.abuseipdb.data.total_reports,5);
    assert.equal(result.sources.abuseipdb.data.is_threat,null);
    assert.ok(urls.includes('https://api.ipdata.co/2606:4700:4700::1111?api-key=fixture%2Bkey'));
});
