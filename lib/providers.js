const settings = require('./settings');
const request = require('node-fetch');
const fetch = (url, options) => request(url, {
    ...options, size: 512 * 1024, redirect: 'error', signal: AbortSignal.timeout(8500)
});
function getAbuseKeys() {
    return normalizeKeys(settings.get().apiKeys?.abuseipdb);
}
function getIplocateKeys() {
    return normalizeKeys(settings.get().apiKeys?.iplocate);
}
function getIp2locationKeys() {
    return normalizeKeys(settings.get().apiKeys?.ip2location);
}
function getIpdataKeys() {
    return normalizeKeys(settings.get().apiKeys?.ipdata);
}

function normalizeKeys(value) {
    if (Array.isArray(value)) return value.map(k => String(k).trim()).filter(Boolean);
    return String(value || '').split(/[\n,]/).map(k => k.trim()).filter(Boolean);
}

function shuffled(keys) {
    const out = [...keys];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

async function tryKeys(keys, fetcher, emptyValue = '') {
    const candidates = keys.length ? shuffled(keys).slice(0, 3) : [emptyValue];
    let lastError = null;
    for (const key of candidates) {
        try {
            return await fetcher(key);
        } catch (err) {
            lastError = err;
            if (!shouldRetryWithNextKey(err)) break;
        }
    }
    throw lastError || new Error('No API key');
}

function shouldRetryWithNextKey(err) {
    const status = err?.status;
    return status === 401 || status === 402 || status === 403 || status === 429;
}

function httpError(name, status) {
    const err = new Error(`${name} HTTP ${status}`);
    err.status = status;
    return err;
}

function apiDataError(name, message, status = 429) {
    const err = new Error(`${name}: ${message || 'API error'}`);
    err.status = status;
    return err;
}
async function fetchAbuseIPDB(ip) {
    const keys = getAbuseKeys();
    if (!keys.length) return { source: 'AbuseIPDB', success: false, error: 'No API key', data: null };
    try {
        const s = settings.get();
        const baseUrl = s.apiEndpoints?.abuseipdb || 'https://api.abuseipdb.com/api/v2/check';
        const json = await tryKeys(keys, async (apiKey) => {
            const res = await fetch(`${baseUrl}?ipAddress=${encodeURIComponent(ip)}&verbose`, {
                headers: { 'Key': apiKey, 'Accept': 'application/json' }, timeout: 8000
            });
            if (!res.ok) throw httpError('AbuseIPDB', res.status);
            const body = await res.json();
            if (body.errors?.length) throw apiDataError('AbuseIPDB', body.errors[0]?.detail || body.errors[0]?.message);
            return body;
        });
        const d = json.data || {};
        return {
            source: 'AbuseIPDB', success: true,
            data: {
                ip: d.ipAddress || ip, country: d.countryName || null,
                country_code: d.countryCode || null, region: null, city: null,
                latitude: null, longitude: null, timezone: null, asn: null,
                organization: null, isp: d.isp || null,
                hostname: d.hostnames?.[0] || null,
                ip_type: d.usageType || null,
                is_vpn: null, is_proxy: null, is_tor: d.isTor ?? null,
                // A report is not a verdict. Keep count and confidence separate.
                is_threat: null, continent: null, postal: null,
                domain: d.domain || null, usage_type: d.usageType || null,
                abuse_score: d.abuseConfidenceScore || 0,
                total_reports: d.totalReports || 0,
                is_whitelisted: d.isWhitelisted || false,
            }
        };
    } catch (err) {
        return { source: 'AbuseIPDB', success: false, error: 'Provider unavailable', data: null };
    }
}

// ═══════════════════════════════════════════
// 数据源2: iplocate.io
// ═══════════════════════════════════════════
async function fetchIplocate(ip) {
    const keys = getIplocateKeys();
    if (!keys.length) return { source: 'iplocate', success: false, error: 'No API key', data: null };
    try {
        const s = settings.get();
        const baseUrl = s.apiEndpoints?.iplocate || 'https://iplocate.io/api/lookup';
        const d = await tryKeys(keys, async (key) => {
            const url = ip
                ? `${baseUrl}/${encodeURIComponent(ip)}?apikey=${encodeURIComponent(key)}`
                : `${baseUrl}?apikey=${encodeURIComponent(key)}`;
            const res = await fetch(url, { timeout: 8000 });
            if (!res.ok) throw httpError('iplocate', res.status);
            const body = await res.json();
            if (body.error) throw apiDataError('iplocate', body.error);
            return body;
        });
        return {
            source: 'iplocate', success: true,
            data: {
                ip: d.ip || ip,
                country: d.country || null,
                country_code: d.country_code || null,
                country_flag: null,
                region: d.subdivision || null,
                city: d.city || null,
                latitude: d.latitude ?? null,
                longitude: d.longitude ?? null,
                timezone: d.time_zone || null,
                timezone_abbr: null,
                asn: d.asn?.asn || null,
                organization: d.asn?.name || null,
                connection_type: d.asn?.type || null,
                isp: d.company?.name || d.asn?.name || null,
                hostname: null,
                ip_type: d.company?.type || d.asn?.type || (d.privacy?.is_hosting ? 'hosting' : null),
                is_vpn: d.privacy?.is_vpn ?? null,
                is_proxy: d.privacy?.is_proxy ?? null,
                is_tor: d.privacy?.is_tor ?? null,
                is_threat: d.privacy?.is_abuser ?? null,
                continent: d.continent || null,
                continent_code: null,
                postal: d.postal_code || null,
                domain: d.asn?.domain || null,
                usage_type: d.asn?.type || null,
                is_hosting: d.privacy?.is_hosting ?? null,
                is_anonymous: d.privacy?.is_anonymous ?? null,
                company_name: d.company?.name || null,
                company_domain: d.company?.domain || null,
                hosting_provider: d.hosting?.provider || null,
            }
        };
    } catch (err) {
        return { source: 'iplocate', success: false, error: 'Provider unavailable', data: null };
    }
}

// ═══════════════════════════════════════════
// 数据源3: ip2location.io
// ═══════════════════════════════════════════
async function fetchIp2location(ip) {
    try {
        const s = settings.get();
        const baseUrl = s.apiEndpoints?.ip2location || 'https://api.ip2location.io/';
        const keys = getIp2locationKeys();
        const d = await tryKeys(keys, async (key) => {
            const params = new URLSearchParams();
            if (key) params.set('key', key);
            if (ip) params.set('ip', ip);
            const sep = baseUrl.includes('?') ? '&' : '?';
            const url = `${baseUrl}${sep}${params.toString()}`;
            const res = await fetch(url, { timeout: 8000 });
            if (!res.ok) throw httpError('ip2location', res.status);
            const body = await res.json();
            if (body.error) throw apiDataError('ip2location', body.error.error_message || 'ip2location error');
            return body;
        });
        const proxy = d.proxy || {};
        return {
            source: 'ip2location', success: true,
            data: {
                ip: d.ip || ip,
                country: d.country_name || d.country?.name || null,
                country_code: d.country_code || null,
                country_flag: d.country?.flag || null,
                region: d.region_name || null,
                city: d.city_name || null,
                latitude: d.latitude ?? null,
                longitude: d.longitude ?? null,
                timezone: d.time_zone || null,
                timezone_abbr: d.time_zone_info?.abbreviation || null,
                asn: d.asn || d.as_info?.as_number || null,
                organization: d.as || d.as_info?.as_name || null,
                connection_type: d.as_info?.as_usage_type || null,
                isp: d.isp || d.as || null,
                hostname: null,
                ip_type: d.usage_type || d.as_info?.as_usage_type || d.address_type || null,
                is_vpn: proxy.is_vpn ?? null,
                is_proxy: d.is_proxy ?? null,
                is_tor: proxy.is_tor ?? null,
                is_threat: proxy.threat ? proxy.threat !== '-' : null,
                continent: d.continent?.name || null,
                continent_code: d.continent?.code || null,
                postal: d.zip_code || null,
                domain: d.domain || d.as_info?.as_domain || null,
                usage_type: d.usage_type || null,
                is_hosting: proxy.is_data_center ?? null,
                is_anonymous: proxy.is_public_proxy ?? null,
                company_name: d.isp || null,
                company_domain: d.domain || null,
                hosting_provider: proxy.provider && proxy.provider !== '-' ? proxy.provider : null,
                fraud_score: d.fraud_score ?? null,
            }
        };
    } catch (err) {
        return { source: 'ip2location', success: false, error: 'Provider unavailable', data: null };
    }
}

// ═══════════════════════════════════════════
// 数据源4: ipdata.co
// ═══════════════════════════════════════════
async function fetchIpdata(ip) {
    const keys = getIpdataKeys();
    if (!keys.length) return { source: 'ipdata', success: false, error: 'No API key', data: null };
    try {
        const s = settings.get();
        const baseUrl = (s.apiEndpoints?.ipdata || 'https://api.ipdata.co').replace(/\/$/, '');
        const d = await tryKeys(keys, async (key) => {
            // IP is already validated by net.isIP. ipdata rejects percent-encoded IPv6 colons.
            const url = `${baseUrl}/${ip}?api-key=${encodeURIComponent(key)}`;
            const res = await fetch(url, { timeout: 8000 });
            if (!res.ok) throw httpError('ipdata', res.status);
            const body = await res.json();
            if (body.error) throw apiDataError('ipdata', body.reason || body.message || body.error);
            return body;
        });
        const asn = d.asn || {};
        const company = d.company || {};
        const threat = d.threat || {};
        return {
            source: 'ipdata', success: true,
            data: {
                ip: d.ip || ip,
                country: d.country_name || null,
                country_code: d.country_code || null,
                country_flag: d.emoji_flag || null,
                region: d.region || null,
                city: d.city || null,
                latitude: d.latitude ?? null,
                longitude: d.longitude ?? null,
                timezone: d.time_zone?.name || null,
                timezone_abbr: d.time_zone?.abbr || null,
                asn: asn.asn || null,
                organization: asn.name || company.name || null,
                connection_type: asn.type || company.type || null,
                isp: asn.name || company.name || null,
                hostname: null,
                ip_type: asn.type || company.type || null,
                is_vpn: threat.is_vpn ?? null,
                is_proxy: threat.is_proxy ?? null,
                is_tor: threat.is_tor ?? null,
                is_threat: threat.is_threat ?? threat.is_known_attacker ?? threat.is_known_abuser ?? null,
                continent: d.continent_name || null,
                continent_code: d.continent_code || null,
                postal: d.postal || null,
                domain: asn.domain || company.domain || null,
                usage_type: asn.type || company.type || null,
                is_hosting: threat.is_datacenter ?? null,
                is_anonymous: threat.is_anonymous ?? null,
                company_name: company.name || null,
                company_domain: company.domain || null,
                hosting_provider: null,
                is_bogon: threat.is_bogon ?? null,
            }
        };
    } catch (err) {
        return { source: 'ipdata', success: false, error: 'Provider unavailable', data: null };
    }
}

// ═══════════════════════════════════════════
// Nominatim 反向地理编码
// ═══════════════════════════════════════════
async function reverseGeocode(lat, lon) {
    const s = settings.get();
    const email = s.apiKeys?.nominatimEmail || '';
    const baseUrl = s.apiEndpoints?.nominatim || 'https://nominatim.openstreetmap.org/reverse';
    const headers = {
        'User-Agent': `IPHub/2.0 (https://iphub.ee) ${email ? '(' + email + ')' : ''}`,
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.5',
    };
    try {
        const url = `${baseUrl}?lat=${lat}&lon=${lon}&format=json&zoom=10&addressdetails=1`;
        const res = await fetch(url, { headers, timeout: 8000 });
        if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
        return await res.json();
    } catch (err) {
        return { error: 'Provider unavailable' };
    }
}

// IPWHOIS.IO: keys never go to the free endpoint. Only cache free-tier
// throttling in memory; a configured Pro account remains independent.
let freeRetryAt = 0;
async function fetchIpwhois(ip) {
    const source = 'IPWHOIS.IO';
    const fail = error => ({ source, success: false, error, data: null });
    const s = settings.get();
    const keys = normalizeKeys(s.apiKeys?.ipwhois);
    const configured = s.apiEndpoints?.ipwhois;
    const pro = configured ? configured === 'https://ipwhois.pro' : keys.length > 0;
    if (pro && !keys.length) return fail('No API key');
    if (!pro && Date.now() < freeRetryAt) return fail('Rate limit');
    const base = pro ? 'https://ipwhois.pro' : 'https://ipwho.is';
    try {
        const d = await tryKeys(pro ? keys : [], async key => {
            const url = new URL(base + '/' + ip);
            if (pro) {
                url.searchParams.set('key', key);
                if (s.ipwhoisSecurity) url.searchParams.set('security', '1');
            }
            const res = await fetch(url.href, {timeout: 8000});
            if (!pro && res.status === 429) {
                const wait = Number(res.headers?.get('retry-after'));
                freeRetryAt = Date.now() + (wait > 0 ? Math.min(wait, 86400) : 60) * 1000;
            }
            if (!res.ok) throw httpError(source, res.status);
            const body = await res.json();
            if (body?.success !== true || !body.ip) {
                if (pro && /key|quota|limit|auth/i.test(body?.message || '')) throw httpError(source, 403);
                throw new Error('Lookup failed');
            }
            return body;
        });
        const c = d.connection || {};
        const security = d.security || {};
        return { source, success: true, data: {
            ip: d.ip, country: d.country ?? null, country_code: d.country_code ?? null,
            country_flag: d.flag?.emoji ?? null, region: d.region ?? null, city: d.city ?? null,
            latitude: d.latitude ?? null, longitude: d.longitude ?? null,
            timezone: d.timezone?.id ?? null, timezone_abbr: d.timezone?.abbr ?? null,
            asn: c.asn ?? null, organization: c.org ?? null, isp: c.isp ?? null,
            hostname: null, domain: c.domain ?? null, usage_type: c.type ?? null,
            connection_type: c.type ?? null, ip_type: c.type ?? null,
            continent: d.continent ?? null, continent_code: d.continent_code ?? null,
            postal: d.postal ?? null, is_proxy: security.proxy ?? null, is_vpn: security.vpn ?? null,
            is_tor: security.tor ?? null, is_hosting: security.hosting ?? null,
            is_anonymous: security.anonymous ?? null, is_threat: null,
        }};
    } catch (err) {
        return fail(err.status === 429 ? 'Rate limit' : 'Provider unavailable');
    }
}

async function query(ip) {
    const [abuseipdb, iplocate, ip2location, ipdata, ipwhois] = await Promise.all([
        fetchAbuseIPDB(ip), fetchIplocate(ip), fetchIp2location(ip), fetchIpdata(ip), fetchIpwhois(ip),
    ]);
    return { ip, timestamp: new Date().toISOString(), sources: { abuseipdb, iplocate, ip2location, ipdata, ipwhois } };
}
module.exports = { query, reverseGeocode };
