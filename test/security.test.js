const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {startServer, PASSWORD} = require('./helpers/server');
const {cache} = require('../lib/guard');
let s;
before(async () => { s = await startServer(); });
after(async () => { await s?.stop(); });
const call = (p, opts) => fetch(s.url + '/api/' + p, opts);
const put = body => call('admin/settings',{method:'PUT',headers:s.headers,body:JSON.stringify(body)});
const login = password => call('admin/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password})});

test('private responses and bad input', async () => {
    const my = await call('myip');
    assert.equal(my.headers.get('cache-control'),'no-store');
    assert.equal(my.headers.get('x-powered-by'), null);
    assert.equal((await my.json()).ip,'127.0.0.1');
    for (const p of ['query?ip=256.1.1.1','query?ip=::::','query?ip=1&ip=2','geocode?lat=100&lon=0']) {
        assert.equal((await call(p)).status,400);
    }
    assert.equal((await call('admin/settings')).status,401);
});
test('hash migration, redaction, key replacement and retention', async () => {
    const path = s.dir + '/data/settings.json';
    assert.ok(!fs.readFileSync(path,'utf8').includes(PASSWORD));
    const save = await put({apiKeys:{abuseipdb:['test-only-secret']}});
    assert.equal(save.status,200);
    const body = await save.text();
    assert.doesNotMatch(body,/test-only-secret|passwordHash/);
    assert.equal(JSON.parse(body).settings.keyCounts.abuseipdb,1);
    assert.equal((await put({admin:{password:''},apiKeys:{nominatimEmail:''}})).status,200);
    assert.deepEqual(JSON.parse(fs.readFileSync(path)).apiKeys.abuseipdb,['test-only-secret']);
    assert.equal((await put({apiEndpoints:{ipdata:'https://example.org/'}})).status,400);
    assert.equal((await put({apiKeys:{ipdata:42}})).status,400);
});
test('disabled ad code not served and SEO is text', async () => {
    await put({ads:{top:{enabled:false,code:'draft'}},seo:{localized:{en:{title:'A & B <example>'}}}});
    assert.equal((await (await call('ads')).json()).top.code,'');
    assert.match(await (await fetch(s.url)).text(), /A &amp; B &lt;example&gt;/);
});
test('session expires after password change', async () => {
    assert.equal((await put({admin:{password:'short'}})).status,400);
    const newPassword = 'test-new-password-123';
    assert.equal((await put({admin:{password:newPassword}})).status,200);
    assert.equal((await call('admin/settings',{headers:s.headers})).status,401);
    assert.equal((await login(PASSWORD)).status,401);
    assert.equal((await login(newPassword)).status,200);
});
test('lookup limits are enforced before upstream access', async () => {
    let res;
    for (let n=0;n<31;n++) res = await call('query');
    assert.equal(res.status,429);
    assert.ok(Number(res.headers.get('retry-after')) > 0);
});
test('duplicate queries share work and clearing cache really refetches',async () => {
    let n=0;
    const run=cache(1000,20,async () => ++n,Boolean);
    assert.deepEqual(await Promise.all([run('ip'),run('ip')]),[1,1]);
    assert.equal(await run('ip'),1);
    run.clear();
    assert.equal(await run('ip'),2);
});
