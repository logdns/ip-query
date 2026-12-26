const {test,expect}=require('@playwright/test');
const {startServer,PASSWORD}=require('../helpers/server');
const {publisher}=require('../helpers/release');
const {version}=require('../../package.json');

test('admin: signed installation, confirmation, re-login and rollback on mobile',async ({page})=>{
    test.setTimeout(45000);
    const signer=publisher();
    const server=await startServer(signer.setup);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const login=async()=>{
        await page.fill('#loginPassword',PASSWORD);
        await page.click('#loginForm button');
        await page.click('[data-tab=update]');
        await expect(page.locator('#btnCheckUpdate')).toBeEnabled();
    };
    const confirm=async()=>{
        await page.fill('#releasePassword',PASSWORD);
        await page.click('#executeRelease');
        await expect(page.locator('#loginError')).toContainText('切换成功',{timeout:15000});
    };
    try {
        await page.goto(server.url+'/admin');
        await login();
        await expect(page.locator('#runningVersion')).toContainText(version);
        await page.route('**/api/admin/update/check',r=>r.fulfill({json:{latest:'1.1.13',version}}));
        await page.click('#btnCheckUpdate');
        await expect(page.locator('#updLog')).toContainText('已阻止降级');
        const upload=buffer=>page.locator('#packageFile').setInputFiles({name:'fixture.iphub',mimeType:'application/octet-stream',buffer});
        await upload(Buffer.from('invalid'));
        await expect(page.locator('#updLog')).toContainText('签名、依赖或版本不符合要求');
        await upload(signer.bundle('9.1.0'));
        await expect(page.locator('#candidateTitle')).toContainText('9.1.0');
        await page.click('#installVersion');
        await expect(page.locator('#cancelRelease')).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toBeHidden();
        await page.click('#installVersion');
        await confirm();
        await page.setViewportSize({width:390,height:844});
        await login();
        await expect(page.locator('#runningVersion')).toContainText('9.1.0');
        expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
        await page.click('#versions button');
        await expect(page.getByRole('dialog')).toContainText('回滚至 v'+version);
        await confirm();
        await login();
        await expect(page.locator('#runningVersion')).toContainText(version);
        await expect(page.locator('#versionHistory li')).toHaveCount(2);
        expect(errors).toEqual([]);
    } finally {await server.stop();}
});
