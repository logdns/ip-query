require('dotenv').config();
const express = require('express');
const path = require('node:path');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { isIP } = require('node:net');
const settings = require('./lib/settings');
const guard = require('./lib/guard');
const providers = require('./lib/providers');
const { VISIBLE_SLOT_KEYS, adMarkup } = require('./lib/ads');
const { version } = require('./package.json');
const app = express();
const {workerData,parentPort}=require('node:worker_threads');
const {root}=workerData;
const updates=require(path.join(root,'updater/api.js'))(version);
const publicDir = path.join(__dirname, 'public');
const index = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');

app.disable('x-powered-by');
app.set('trust proxy', 'loopback');
app.set('query parser', 'simple');
app.use((req, res, next) => {
    res.set({
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
        'Content-Security-Policy': "base-uri 'self'; object-src 'none'; frame-ancestors 'none'",
    });
    if (/^\/(api|admin)/i.test(req.path)) res.set('Cache-Control', 'no-store');
    next();
});
app.get(['/', '/index.html'], (req, res) => {
    const { seo, ads } = settings.get();
    const lang = ['en','zh','zh-Hant','ja'].includes(req.query.lang) ? req.query.lang : 'en';
    const content = seo.localized[lang];
    const fields = { TITLE: content.title, DESC: content.description, KEYWORDS: content.keywords };
    const escape = str => String(str).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
    const rendered = index.replace(/\{\{SEO_(TITLE|DESC|KEYWORDS)\}\}/g, (_, k) => escape(fields[k]))
        .replace('{{HEAD_AD}}', () => ads.head?.enabled ? adMarkup(ads.head) : '');
    res.set('Cache-Control', 'no-store').type('html').send(rendered);
});
app.get(['/admin', '/admin.html'], (req, res) => {
    res.set('Content-Security-Policy', "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'");
    res.sendFile(path.join(publicDir, 'admin.html'));
});
app.get('/ads.txt',(req,res)=>res.sendFile(path.join(root,'public','ads.txt')));
// A release must not inherit cached JS or CSS from a previous version.
app.use(express.static(publicDir, { index: false, redirect: false, setHeaders(res, file) {
    if (/\.(js|css|html)$/.test(file)) res.set('Cache-Control','no-cache');
} }));
app.get('/api/health', (req, res) => res.json({ok: true,version,ready:updates.ready()}));
app.get('/api/update/result/:id',guard.limit(180),updates.result);
app.get('/api/myip', (req, res) => res.json({ ip: req.ip.replace(/^::ffff:/i, '') }));
app.get('/api/useragent', (req, res) => {
    const ua = req.headers['user-agent'] || '';
    res.json({
        raw: ua,
        parsed: parseUserAgent(ua),
        accept_language: req.headers['accept-language'] || '',
    });
});

function parseUserAgent(ua) {
    const result = { browser: '', version: '', os: '', device: 'Desktop' };

    // Browser
    if (/Edg\/(\d[\d.]*)/i.test(ua)) { result.browser = 'Microsoft Edge'; result.version = RegExp.$1; }
    else if (/OPR\/(\d[\d.]*)/i.test(ua)) { result.browser = 'Opera'; result.version = RegExp.$1; }
    else if (/Chrome\/(\d[\d.]*)/i.test(ua)) { result.browser = 'Google Chrome'; result.version = RegExp.$1; }
    else if (/Firefox\/(\d[\d.]*)/i.test(ua)) { result.browser = 'Firefox'; result.version = RegExp.$1; }
    else if (/Safari\/(\d[\d.]*)/i.test(ua) && /Version\/(\d[\d.]*)/i.test(ua)) { result.browser = 'Safari'; result.version = RegExp.$1; }
    else { result.browser = 'Unknown'; }

    // OS
    if (/Windows NT 10/i.test(ua)) result.os = 'Windows 10/11';
    else if (/Windows NT 6\.3/i.test(ua)) result.os = 'Windows 8.1';
    else if (/Windows NT 6\.1/i.test(ua)) result.os = 'Windows 7';
    else if (/iPhone|iPad/i.test(ua)) { result.os = 'iOS'; result.device = /iPad/i.test(ua) ? 'Tablet' : 'Mobile'; }
    else if (/Linux/i.test(ua) && /Android ([\d.]+)/i.test(ua)) { result.os = 'Android ' + RegExp.$1; result.device = 'Mobile'; }
    else if (/Mac OS X ([\d_]+)/i.test(ua)) result.os = 'macOS ' + RegExp.$1.replace(/_/g, '.');
    else if (/Linux/i.test(ua)) result.os = 'Linux';
    else result.os = 'Unknown';

    // Device
    if (/Mobile|Android|iPhone/i.test(ua)) result.device = 'Mobile';
    else if (/iPad|Tablet/i.test(ua)) result.device = 'Tablet';

    return result;
}

const lookup = guard.cache(300000, 512, providers.query, value => Object.values(value.sources).some(s => s.success));
app.get('/api/query', guard.limit(30), async (req, res) => {
    const { ip } = req.query;
    if (typeof ip !== 'string' || ip.includes('%') || !isIP(ip))
        return res.status(400).json({error:true, message:'IP 地址格式无效'});
    try {
        const data = await lookup(ip);
        if (!Object.values(data.sources).some(s => s.success))
            return res.status(502).json({...data, error:true, message:'数据源暂不可用'});
        res.json(data);
    } catch {
        res.status(503).json({error:true, message:'查询暂不可用'});
    }
});

let nextGeocode = 0;
const geocode = guard.cache(86400000, 512, async key => {
    if (Date.now() < nextGeocode) throw new Error('Busy');
    nextGeocode = Date.now() + 1050;
    return providers.reverseGeocode(...key.split(','));
}, value => !value.error);
app.get('/api/geocode', guard.limit(20), async (req, res) => {
    const { lat, lon } = req.query;
    const valid = (v, max) => typeof v === 'string' && /^-?\d{1,3}(\.\d{1,16})?$/.test(v) && Math.abs(Number(v)) <= max;
    if (!valid(lat, 90) || !valid(lon, 180))
        return res.status(400).json({error:'Invalid coordinates'});
    try {
        const data = await geocode(Number(lat) + ',' + Number(lon));
        if (data.error) return res.status(502).json({error:'Location unavailable'});
        res.json(data);
    } catch {
        res.set('Retry-After','2').status(429).json({error:'Please retry later'});
    }
});
app.get('/api/seo', (req, res) => {
    const s = settings.get();
    res.json(s.seo || {});
});
app.get('/api/ads', (req, res) => {
    const ads = settings.get().ads || {};
    const visible = {};
    for (const key of VISIBLE_SLOT_KEYS) {
        visible[key] = {
            enabled: !!ads[key]?.enabled,
            code: ads[key]?.enabled ? ads[key].code : '',
            type: ads[key]?.type || 'html',
            mode: ads[key]?.mode || 'auto',
        };
    }
    res.set('Cache-Control', 'no-store');
    res.json(visible);
});

const adminTokens = new Map();
const TTL = 2 * 3600000;
setInterval(() => {
    for (const [token, until] of adminTokens) if (until <= Date.now()) adminTokens.delete(token);
}, 60000).unref();

let changingPassword = false;
app.post('/api/admin/login', guard.limit(8, 600000), express.json({limit:'4kb'}), async (req, res, next) => {
    try {
        const record = settings.get().admin.passwordHash;
        if (!await guard.verify(req.body?.password, record) || settings.get().admin.passwordHash !== record)
            return res.status(401).json({error:true, message:'管理密码不正确'});
        const token = crypto.randomBytes(32).toString('hex');
        adminTokens.set(token, Date.now() + TTL);
        res.json({ success:true, token });
    } catch (e) { next(e); }
});
app.use('/api/admin', (req, res, next) => {
    const auth = req.get('Authorization') || '';
    req.token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!(adminTokens.get(req.token) > Date.now()))
        return res.status(401).json({ error:true, message:'请重新登录' });
    next();
});
app.post('/api/admin/logout', (req, res) => {
    adminTokens.delete(req.token);
    res.json({ success:true });
});
app.get('/api/admin/settings', (req, res) => res.json(guard.safeSettings(settings.get())));
app.put('/api/admin/settings', express.json({limit:'2mb'}), async (req, res, next) => {
    const patch = req.body;
    try { guard.validate(patch); }
    catch (e) { return res.status(400).json({error:true, message:e.message}); }
    if (!updates.ready() || changingPassword) return res.status(409).json({error:true, message:'服务切换或密码更新中，请稍后保存'});
    try {
        if (patch.admin) {
            changingPassword = true;
            patch.admin = {passwordHash: await guard.hashPassword(patch.admin.password)};
            if (!(adminTokens.get(req.token)>Date.now())) return res.sendStatus(401);
        }
        const updated = settings.update(patch);
        if (patch.admin) adminTokens.clear();
        lookup.clear();
        geocode.clear();
        res.json({success:true, settings:guard.safeSettings(updated)});
    } catch (e) { next(e); }
    finally { changingPassword = false; }
});
app.get('/api/admin/status', (req,res) => {
    res.json({version, node:process.version, uptime:Math.floor(process.uptime()), keyCounts:guard.safeSettings(settings.get()).keyCounts});
});
updates.mount(app, express, guard, settings, req => !changingPassword && adminTokens.get(req.token)>Date.now());
app.use('/api', (req, res) => res.status(404).json({error:true, message:'Not found'}));
app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = [400, 403, 404, 413, 415].includes(err.status) ? err.status : 500;
    res.status(status).json({error:true, message: status === 500 ? '服务暂不可用' : '请求格式或大小无效'});
});
guard.migrate().then(() => {
    const server=app.listen(Number(process.env.PORT), '127.0.0.1', () => {
        parentPort.postMessage({type:'ready',port:server.address().port});
    });
}).catch(() => { console.error('启动失败，请检查配置和权限'); process.exit(1); });
