const crypto = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(crypto.scrypt);
const { DEFAULT_SETTINGS, load, save } = require('./settings');
const { validateAds } = require('./ads');
const providers = ['abuseipdb', 'iplocate', 'ip2location', 'ipdata', 'ipwhois'];

async function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = await scrypt(password, salt, 64);
    return salt + ':' + hash.toString('hex');
}
async function verify(password, record) {
    if (typeof password !== 'string' || !password || password.length > 256 || !record) return false;
    const [salt, digest] = record.split(':');
    const hash = await scrypt(password, salt, 64);
    return crypto.timingSafeEqual(hash, Buffer.from(digest, 'hex'));
}

function endpoints(values) {
    for (const [name, value] of Object.entries(values)) {
        if (!value) continue;
        if (name === 'ipwhois') {
            if (!['https://ipwho.is', 'https://ipwhois.pro'].includes(value))
                throw new Error('请使用 IPWHOIS.IO 官方接口');
            continue;
        }
        const base = new URL(DEFAULT_SETTINGS.apiEndpoints[name]);
        const url = new URL(value);
        if (url.origin !== base.origin || url.username || url.password || url.search || url.hash)
            throw new Error('仅允许对应服务商的官方 HTTPS 接口，不含参数');
    }
}

async function migrate() {
    const s = load();
    endpoints(s.apiEndpoints);
    if (s.admin.password) {
        s.admin = { passwordHash: await hashPassword(s.admin.password) };
        save(s);
    }
}

function safeSettings(s) {
    const apiKeys = { nominatimEmail: s.apiKeys.nominatimEmail };
    const keyCounts = {};
    for (const k of providers) keyCounts[k] = s.apiKeys[k].length;
    return { seo: s.seo, apiKeys, keyCounts, ipwhoisSecurity: s.ipwhoisSecurity, apiEndpoints: s.apiEndpoints, ads: s.ads, admin: {} };
}

function validateShape(patch, schema) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('配置必须为对象');
    for (const [k, v] of Object.entries(patch)) {
        if (!Object.hasOwn(schema, k)) throw new Error('未知配置项');
        const sample = schema[k];
        if (Array.isArray(sample)) {
            if (!Array.isArray(v) || v.length > 32 || v.some(x => typeof x !== 'string' || !x.trim() || x.length > 1024 || /[\r\n]/.test(x)))
                throw new Error('密钥格式不正确');
        } else if (typeof sample === 'object') validateShape(v, sample);
        else if (typeof v !== typeof sample || (typeof v === 'string' && v.length > (k === 'code' ? 65536 : 4096)))
            throw new Error('配置值无效或过长');
    }
}

function validate(patch) {
    validateShape(patch, DEFAULT_SETTINGS);
    if (patch.ads) validateAds(patch.ads);
    if (patch.apiEndpoints) endpoints(patch.apiEndpoints);
    if (patch.apiEndpoints?.ipwhois !== undefined || patch.apiKeys?.ipwhois !== undefined) {
        const current = load();
        const endpoint = patch.apiEndpoints?.ipwhois ?? current.apiEndpoints.ipwhois;
        const keys = patch.apiKeys?.ipwhois ?? current.apiKeys.ipwhois;
        if (endpoint === 'https://ipwhois.pro' && !keys.length)
            throw new Error('IPWHOIS.IO Pro 需要密钥，请填写密钥或选择自动模式');
    }
    if (patch.admin) {
        const pw = patch.admin.password || '';
        if (pw && (pw.trim().length < 12 || pw.length > 128)) throw new Error('新密码应为 12 至 128 位');
        if (!pw) delete patch.admin;
    }
}

// Per-process fixed windows. Bound memory even when the number of clients spikes.
function limit(max, duration = 60000) {
    const clients = new Map();
    setInterval(() => {
        for (const [key, c] of clients) if (c.until <= Date.now()) clients.delete(key);
    }, duration).unref();
    return (req, res, next) => {
        const key = req.ip;
        const now = Date.now();
        let c = clients.get(key);
        if (!c || c.until <= now) {
            if (clients.size >= 10000) return res.status(429).json({error:true, message:'服务繁忙'});
            clients.set(key, c = { count: 0, until: now + duration });
        }
        if (++c.count > max) {
            res.set('Retry-After', String(Math.ceil((c.until - now) / 1000)));
            return res.status(429).json({error:true, message:'请求过于频繁，请稍后重试'});
        }
        next();
    };
}

function cache(ttl, max, fetcher, valid) {
    const values = new Map(), pending = new Map();
    const get = async key => {
        const entry = values.get(key);
        if (entry && entry.until > Date.now()) return entry.data;
        if (pending.has(key)) return pending.get(key);
        if (pending.size >= 24) throw new Error('Busy');
        const job = fetcher(key).then(data => {
            if (valid(data) && pending.get(key) === job) {
                if (values.size >= max) values.delete(values.keys().next().value);
                values.set(key, {data, until: Date.now() + ttl});
            }
            return data;
        }).finally(() => { if (pending.get(key) === job) pending.delete(key); });
        pending.set(key, job);
        return job;
    };
    get.clear = () => { values.clear(); pending.clear(); };
    return get;
}
module.exports = { migrate, verify, hashPassword, validate, safeSettings, limit, cache };
