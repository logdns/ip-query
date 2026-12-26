const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {pack}=require('../../updater/format');

function publisher() {
    const pair=crypto.generateKeyPairSync('ed25519');
    let root;
    return {
        setup(dir) {
            root=dir;
            fs.writeFileSync(path.join(dir,'updater','publisher.pem'),
                pair.publicKey.export({type:'spki',format:'pem'}));
            fs.rmSync(path.join(dir,'updater','previous.iphub'),{force:true});
        },
        bundle(version,change) {
            const tmp=fs.mkdtempSync(path.join(root,'test-release-'));
            try {
                for (const name of ['app.js','lib','public','package.json','package-lock.json'])
                    fs.cpSync(path.join(root,name),path.join(tmp,name),{recursive:true});
                const pkg=path.join(tmp,'package.json');
                fs.writeFileSync(pkg,JSON.stringify({...JSON.parse(fs.readFileSync(pkg)),version}));
                if(change) change(tmp);
                return pack(tmp,'Test release '+version,pair.privateKey);
            } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
        }
    };
}
module.exports={publisher};
