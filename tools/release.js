// Local publisher only. Never copy the private key to the server.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {pack,root}=require('../updater/format');
const home=path.join(os.homedir(),'.config','iphub-ee');
const keyFile=process.env.IPHUB_SIGNING_KEY || path.join(home,'publisher-private.pem');
const action=process.argv[2];
if (action==='init') {
    fs.mkdirSync(path.dirname(keyFile),{recursive:true,mode:0o700});
    const pub=path.join(root,'updater','publisher.pem');
    if (fs.existsSync(pub) || fs.existsSync(keyFile)) throw new Error('签名密钥已存在，禁止覆盖');
    const key=crypto.generateKeyPairSync('ed25519');
    fs.writeFileSync(keyFile,key.privateKey.export({format:'pem',type:'pkcs8'}),{mode:0o600,flag:'wx'});
    fs.writeFileSync(pub,key.publicKey.export({format:'pem',type:'spki'}),{flag:'wx'});
    console.log('签名私钥仅保存在发布电脑，请另行安全备份：',keyFile);
} else if(action==='pack') {
    const notes=process.argv[3]?.trim();
    if (!notes) throw new Error('请提供更新说明');
    const version=require('../package.json').version;
    const name=path.resolve('iphub-'+version+'.iphub');
    const bytes=pack(root,notes,fs.readFileSync(keyFile));
    require('../updater/format').open(bytes);
    fs.writeFileSync(name,bytes,{flag:'wx'});
    console.log(name);
} else {
    console.log('node tools/release.js init | node tools/release.js pack "更新说明"');
}
