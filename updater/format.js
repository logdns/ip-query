// This module is part of the fixed launcher. It is not replaced by a web update.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const root = path.resolve(__dirname, '..');
const pkg = require('../package.json');
const limit = 900 * 1024;
const magic = Buffer.from('IPHUB-EE:1\n');
const valid = v => typeof v === 'string' && /^(0|[1-9]\d{0,5})(\.(0|[1-9]\d{0,5})){2}$/.test(v);
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
function compare(a, b) {
    if (!valid(a) || !valid(b)) throw new Error('无效版本号');
    const x=a.split('.'), y=b.split('.');
    return x[0]-y[0] || x[1]-y[1] || x[2]-y[2];
}
function permitted(name) {
    if (name.length > 240 || name.split('/').some(part=>part==='node_modules')) return false;
    if (['package.json','app.js'].includes(name)) return true;
    return /^(lib|public)\/(?:[a-zA-Z0-9_@-]+\/)*[a-zA-Z0-9_@-][a-zA-Z0-9_.@-]*$/.test(name)
        && !/^(public\/ads\.txt|.*\.(?:pem|key|zip|tgz|bak|iphub))$/i.test(name);
}
function fingerprint(dir) {
    const lock=JSON.parse(fs.readFileSync(path.join(dir,'package-lock.json'),'utf8'));
    delete lock.version;
    delete lock.packages[''].version;
    delete lock.packages[''].engines;
    return sha(JSON.stringify(lock));
}
function validate(body) {
    if (body.site !== 'iphub.ee' || body.format !== 1 || !valid(body.version)
        || typeof body.notes !== 'string' || body.notes.length > 2000
        || !body.files || Object.keys(body.files).length > 500) throw new Error('升级包格式错误');
    for (const [file, data] of Object.entries(body.files)) {
        if (!permitted(file) || typeof data !== 'string') throw new Error('包含不允许的文件');
    }
    for (const name of ['package.json','app.js','lib/settings.js','public/admin.html','public/index.html','public/js/admin.js']) {
        if (!body.files[name]) throw new Error('缺少必要文件：' + name);
    }
    const target=JSON.parse(Buffer.from(body.files['package.json'], 'base64').toString());
    if (target.version !== body.version || target.name !== pkg.name || target.type !== pkg.type
        || JSON.stringify(target.dependencies) !== JSON.stringify(pkg.dependencies)
        || body.lock !== fingerprint(root))
        throw new Error('此版本依赖或项目不兼容，需人工升级');
}
function pack(source, notes, key) {
    const files={};
    function add(name) {
        const filename=path.join(source,name);
        const st=fs.lstatSync(filename);
        if (st.isSymbolicLink()) throw new Error('不能打包符号链接');
        if (st.isDirectory()) {
            for (const child of fs.readdirSync(filename).sort()) add(name + '/' + child);
        } else if (name !== 'public/ads.txt') {
            if (!st.isFile() || !permitted(name)) throw new Error('请检查打包文件：'+name);
            files[name]=fs.readFileSync(filename).toString('base64');
        }
    }
    for (const entry of ['package.json','app.js','lib','public']) add(entry);
    const version=JSON.parse(Buffer.from(files['package.json'],'base64').toString()).version;
    const lock=fingerprint(source);
    const body={site:'iphub.ee',format:1,version,notes,lock,files};
    validate(body);
    const raw=Buffer.from(JSON.stringify(body));
    if (raw.length>8*1024*1024) throw new Error('解包内容超过 8 MiB');
    const contents=zlib.gzipSync(raw);
    const output=Buffer.concat([magic,crypto.sign(null, contents, key),contents]);
    if (output.length>limit) throw new Error('签名包超过 900 KiB');
    return output;
}
function open(bytes) {
    if (bytes.length>limit || bytes.length<=magic.length+64 || !bytes.subarray(0,magic.length).equals(magic))
        throw new Error('请选择 IPHub 签名包');
    const payload=bytes.subarray(magic.length+64);
    const pub=crypto.createPublicKey(fs.readFileSync(path.join(__dirname,'publisher.pem')));
    if (pub.asymmetricKeyType !== 'ed25519' || !crypto.verify(null,payload,pub,bytes.subarray(magic.length,magic.length+64)))
        throw new Error('签名验证失败，已拒绝此版本');
    const body=JSON.parse(zlib.gunzipSync(payload,{maxOutputLength:8*1024*1024}));
    validate(body);
    return {...body,digest:sha(bytes)};
}
module.exports={valid,compare,pack,open,root,limit,base:pkg.version,sha};
