const {test,expect} = require('@playwright/test');
const {startServer,PASSWORD} = require('../helpers/server');
let server;
test.beforeAll(async () => {server=await startServer()});
test.afterAll(async () => {await server?.stop()});
for (const width of [390,1280]) test('lookup, language, export, errors, and API dialog at '+width,async ({page})=>{
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.setViewportSize({width,height:844});
    await page.route('**/api/myip',r=>r.fulfill({json:{ip:'2001:db8:abcd:1234:dead:beef:1111:2222'}}));
    await page.route('**/api/query?*',r=>r.request().url().includes('invalid') ?
        r.fulfill({status:400,json:{error:true}}) :
        r.fulfill({json:{ip:'8.8.8.8',sources:{
            iplocate:{success:true,data:{country:'United States',isp:'A & B',asn:'AS15169'}},
            ip2location:{success:true,data:{asn:15169}}, abuseipdb:{success:true,data:{ip:'8.8.8.8'}},
            ipdata:{success:true,data:{is_vpn:false}},ipwhois:{success:true,data:{city:'San Jose',asn:15169,is_vpn:true}}
        }}}));
    await page.goto(server.url+'/?lang=zh');
    await expect(page.locator('#myIpValue')).toContainText('2001:');
    await page.click('#apiOpen');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.locator('.examples button').first().click();
    await expect(page.locator('#comparisonTable')).toContainText('IPLocate');
    await expect(page.locator('#resultOverview')).toContainText('A & B');
    await expect(page.locator('#resultOverview')).toContainText('San Jose');
    await expect(page.locator('#resultTitle')).toContainText('5/5');
    await expect(page.getByRole('columnheader',{name:'IPWHOIS.IO'})).toBeVisible();
    await expect(page.locator('#securityGrid')).toContainText('IPWHOIS.IO');
    await page.selectOption('#langSelect','en');
    await expect(page.locator('#comparisonTable')).toContainText('Country');
    await page.click('#themeToggle');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    const [download] = await Promise.all([page.waitForEvent('download'),page.click('#download')]);
    expect(download.suggestedFilename()).toBe('iphub-8.8.8.8.json');
    await page.fill('#ipInput','invalid');
    await page.press('#ipInput','Enter');
    await expect(page.getByRole('alert')).toContainText('valid IP');
    expect(errors).toEqual([]);
});

test('IPWHOIS.IO settings save, reload masked, and return to free mode',async ({page})=>{
    await page.goto(server.url+'/admin');
    await page.fill('#loginPassword',PASSWORD);
    await page.click('#loginForm button');
    await page.click('[data-tab=api]');
    await page.fill('#apiIpwhoisKeys','demo1\ndemo2');
    await page.check('#ipwhoisSecurity');
    await page.click('#btnSave');
    await expect(page.locator('#saveStatus')).toContainText('保存成功');
    await page.reload();
    await page.click('[data-tab=api]');
    await expect(page.locator('#apiIpwhoisKeys')).toHaveValue('');
    await expect(page.locator('#apiIpwhoisKeys')).toHaveAttribute('placeholder',/2 个密钥/);
    await expect(page.locator('#ipwhoisSecurity')).toBeChecked();
    await page.fill('#apiIpwhoisKeys','CLEAR');
    await page.click('[data-tab=endpoints]');
    await page.selectOption('#endpointIpwhois','https://ipwho.is');
    await page.click('#btnSave');
    await expect(page.locator('#saveStatus')).toContainText('保存成功');
    await expect(page.locator('#apiIpwhoisKeys')).toHaveAttribute('placeholder',/0 个密钥/);
});
