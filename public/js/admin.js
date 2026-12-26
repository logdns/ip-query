/* ═══════════════════════════════════════════
   Admin Panel — Logic
   ═══════════════════════════════════════════ */

(function () {
    'use strict';

    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);

    // ── Theme Toggle ──
    const themeToggles = $$('.theme-toggle');
    const themeIcons = $$('.theme-icon');

    function initAdminTheme() {
        const mode = localStorage.getItem('ip-query-theme-mode');
        const saved = localStorage.getItem('ip-query-theme');
        const theme = mode === 'manual' && saved ? saved : getAutoTheme();
        applyAdminTheme(theme);
        setInterval(() => {
            if (localStorage.getItem('ip-query-theme-mode') !== 'manual') {
                applyAdminTheme(getAutoTheme());
            }
        }, 60 * 1000);
    }

    function getAutoTheme() {
        return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }

    function applyAdminTheme(theme) {
        document.body.setAttribute('data-theme', theme);
        themeIcons.forEach(icon => {
            icon.textContent = theme === 'dark' ? '☀' : '☾';
        });
    }

    themeToggles.forEach((toggle) => {
        toggle.addEventListener('click', () => {
            const current = document.body.getAttribute('data-theme');
            const next = current === 'dark' ? 'light' : 'dark';
            applyAdminTheme(next);
            localStorage.setItem('ip-query-theme-mode', 'manual');
            localStorage.setItem('ip-query-theme', next);
        });
    });

    initAdminTheme();

    // ── DOM ──
    const loginOverlay = $('#loginOverlay');
    const loginForm = $('#loginForm');
    const loginPassword = $('#loginPassword');
    const loginError = $('#loginError');
    const adminApp = $('#adminApp');
    const btnLogout = $('#btnLogout');
    const adminTabs = $('#adminTabs');
    const btnSave = $('#btnSave');
    const saveStatus = $('#saveStatus');
    const btnTogglePwd = $('#btnTogglePwd');

    // ── State ──
    localStorage.removeItem('admin-token');
    let token = history.state?.adminToken || '';
    function forget() {
        token = '';
        history.replaceState(null, '');
        if ($('#releaseConfirm').open) $('#releaseConfirm').close();
        $('#versions').replaceChildren();
        $('#versionHistory').replaceChildren();
        $('#candidate').hidden = true;
        $('#adminPassword').value = '';
        for (const input of document.querySelectorAll('textarea')) input.value = '';
        showLogin();
    }
    window.addEventListener('pageshow', e => { if (e.persisted) checkAuth(); });

    // ═══════════════════════════════════════════
    // 认证
    // ═══════════════════════════════════════════
    async function checkAuth() {
        if (!token) {
            showLogin();
            return;
        }
        try {
            const res = await api('GET', '/api/admin/settings');
            if (res.error) throw new Error();
            showAdmin(res);
        } catch {
            forget();
        }
    }

    function showLogin() {
        loginOverlay.classList.remove('hidden');
        adminApp.classList.add('hidden');
        loginPassword.focus();
    }

    function showAdmin(data) {
        loginOverlay.classList.add('hidden');
        adminApp.classList.remove('hidden');
        populateFields(data);
        if(location.hash==='#update') $('[data-tab=update]').click();
        else if ($('[data-tab=update]').classList.contains('active')) refreshStatus();
    }

    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        loginError.classList.add('hidden');
        const pwd = loginPassword.value;
        loginError.classList.remove('success');
        if (!pwd) return;

        try {
            const res = await fetch('/api/admin/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ password: pwd }),
            });
            const data = await res.json();

            if (!res.ok || !data.success) {
                loginError.textContent = data.message || 'Incorrect password';
                loginError.classList.remove('hidden');
                return;
            }

            token = data.token;
            history.replaceState({adminToken:token}, '');
            loginPassword.value = '';
            checkAuth();
        } catch (err) {
            loginError.textContent = 'Sign in failed: ' + err.message;
            loginError.classList.remove('hidden');
        }
    });

    btnLogout.addEventListener('click', async () => {
        try { await api('POST', '/api/admin/logout'); } catch { }
        forget();
    });

    // ═══════════════════════════════════════════
    // API 请求
    // ═══════════════════════════════════════════
    async function api(method, url, body) {
        const opts = {
            method,
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`,
            },
        };
        if (body) opts.body = JSON.stringify(body);
        const res = await fetch(url, opts);
        const data = await res.json();
        if (res.status === 401) forget();
        if (!res.ok) throw new Error(data.message || `请求失败: HTTP ${res.status}`);
        return data;
    }

    // ═══════════════════════════════════════════
    // 填充表单
    // ═══════════════════════════════════════════
    function populateFields(data) {
        // SEO
        const seo = normalizeSeo(data.seo || {});
        fillSeoFields('En', seo.en);
        fillSeoFields('Zh', seo.zh);
        fillSeoFields('ZhHant', seo['zh-Hant']);
        fillSeoFields('Ja', seo.ja);

        // API Keys
        for (const [provider, id] of Object.entries(keyFields)) {
            const field = $(id);
            field.value = '';
            field.placeholder = '已配置 ' + (data.keyCounts?.[provider] || 0) + ' 个密钥。留空保留';
            field.setAttribute('aria-label', provider + ' API Key');
            field.spellcheck = false;
        }

        // API Endpoints
        $('#endpointAbuseipdb').value = data.apiEndpoints?.abuseipdb || '';
        $('#endpointIplocate').value = data.apiEndpoints?.iplocate || '';
        $('#endpointIp2location').value = data.apiEndpoints?.ip2location || '';
        $('#endpointIpdata').value = data.apiEndpoints?.ipdata || '';
        $('#endpointIpwhois').value = data.apiEndpoints?.ipwhois || '';
        $('#ipwhoisSecurity').checked = !!data.ipwhoisSecurity;
        $('#endpointNominatim').value = data.apiEndpoints?.nominatim || '';

        // Map
        $('#nominatimEmail').value = data.apiKeys?.nominatimEmail || '';

        // Security
        $('#adminPassword').value = data.admin?.password || '';

        // Ads
        const ads = data.ads || {};
        for (const key of ['Head', 'Top', 'Search', 'Result', 'Footer', 'Left', 'Right']) {
            const ad = ads[key.toLowerCase()] || {};
            $(`#ad${key}Enabled`).checked = !!ad.enabled;
            $(`#ad${key}Code`).value = ad.code || '';
            $(`#ad${key}Type`).value = ad.type || 'html';
            const mode = $(`#ad${key}Mode`);
            if (mode) mode.value = ad.mode || 'auto';
        }
    }

    // ═══════════════════════════════════════════
    // 收集表单
    // ═══════════════════════════════════════════
    const keyFields = {abuseipdb:'#apiAbuseKeys', iplocate:'#apiIplocateKey', ip2location:'#apiIp2locationKey', ipdata:'#apiIpdataKeys', ipwhois:'#apiIpwhoisKeys'};
    function collectFields() {
        const keys = {};
        for (const [provider, id] of Object.entries(keyFields)) {
            const value = $(id).value.trim();
            if (value) keys[provider] = value === 'CLEAR' ? [] : readKeyLines(id);
        }
        const localizedSeo = {
            en: readSeoFields('En'),
            zh: readSeoFields('Zh'),
            'zh-Hant': readSeoFields('ZhHant'),
            ja: readSeoFields('Ja'),
        };
        return {
            seo: {
                title: localizedSeo.en.title,
                description: localizedSeo.en.description,
                keywords: localizedSeo.en.keywords,
                localized: localizedSeo,
            },
            apiKeys: {
                ...keys,
                nominatimEmail: $('#nominatimEmail').value.trim(),
            },
            ipwhoisSecurity: $('#ipwhoisSecurity').checked,
            apiEndpoints: {
                ipwhois: $('#endpointIpwhois').value,
                abuseipdb: $('#endpointAbuseipdb').value.trim(),
                iplocate: $('#endpointIplocate').value.trim(),
                ip2location: $('#endpointIp2location').value.trim(),
                ipdata: $('#endpointIpdata').value.trim(),
                nominatim: $('#endpointNominatim').value.trim(),
            },
            admin: {
                password: $('#adminPassword').value,
            },
            ads: Object.fromEntries(['Head', 'Top', 'Search', 'Result', 'Footer', 'Left', 'Right'].map((key) => [key.toLowerCase(), {
                enabled: $(`#ad${key}Enabled`).checked,
                code: $(`#ad${key}Code`).value,
                type: $(`#ad${key}Type`).value,
                mode: $(`#ad${key}Mode`)?.value || 'inline',
            }])),
        };
    }

    function normalizeSeo(seo) {
        const localized = seo.localized || {};
        return {
            en: localized.en || {
                title: seo.title || '',
                description: seo.description || '',
                keywords: seo.keywords || '',
            },
            zh: localized.zh || { title: '', description: '', keywords: '' },
            'zh-Hant': localized['zh-Hant'] || { title: '', description: '', keywords: '' },
            ja: localized.ja || { title: '', description: '', keywords: '' },
        };
    }

    function fillSeoFields(prefix, seo) {
        $(`#seo${prefix}Title`).value = seo?.title || '';
        $(`#seo${prefix}Desc`).value = seo?.description || '';
        $(`#seo${prefix}Keywords`).value = seo?.keywords || '';
    }

    function readSeoFields(prefix) {
        return {
            title: $(`#seo${prefix}Title`).value.trim(),
            description: $(`#seo${prefix}Desc`).value.trim(),
            keywords: $(`#seo${prefix}Keywords`).value.trim(),
        };
    }

    function normalizeKeys(value) {
        if (Array.isArray(value)) return value.map(v => String(v).trim()).filter(Boolean);
        return String(value || '').split(/[\n,]/).map(v => v.trim()).filter(Boolean);
    }

    function readKeyLines(selector) {
        return normalizeKeys($(selector).value);
    }

    // ═══════════════════════════════════════════
    // 保存设置
    // ═══════════════════════════════════════════
    btnSave.addEventListener('click', async () => {
        btnSave.disabled = true;
        btnSave.textContent = '保存中...';
        saveStatus.classList.add('hidden');

        try {
            const data = collectFields();

            // 校验
            if (data.admin.password && data.admin.password.length < 12) {
                throw new Error('新密码至少需要 12 位');
            }
            for (const [key, ad] of Object.entries(data.ads)) {
                if (ad.enabled && !ad.code.trim()) throw new Error(`${key}: 已启用的广告位不能为空`);
                if (ad.code.length > 64 * 1024) throw new Error(`${key}: 广告代码不能超过 64K 字符`);
                if (ad.type === 'javascript' && /^\s*<script\b/i.test(ad.code)) {
                    throw new Error(`${key}: 纯 JavaScript 类型不需要 <script> 标签，请改选 HTML / 脚本标签`);
                }
            }

            const res = await api('PUT', '/api/admin/settings', data);

            if (res.error) throw new Error(res.message);
            if (res.settings) populateFields(res.settings);
            if (data.admin.password) {
                forget();
                loginError.textContent = '密码已更新，请重新登录';
                loginError.classList.remove('hidden');
                return;
            }

            showStatus('✅ 保存成功！设置已生效，广告请刷新前台验证', 'success');
        } catch (err) {
            showStatus('❌ 保存失败: ' + err.message, 'error');
        } finally {
            btnSave.disabled = false;
            btnSave.innerHTML = `
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z"/><polyline points="17,21 17,13 7,13 7,21"/><polyline points="7,3 7,8 15,8"/></svg>
                保存设置
            `;
        }
    });

    function showStatus(msg, type) {
        saveStatus.textContent = msg;
        saveStatus.className = `save-status ${type}`;
        saveStatus.classList.remove('hidden');
        setTimeout(() => saveStatus.classList.add('hidden'), 4000);
    }

    // ═══════════════════════════════════════════
    // Tab 导航
    // ═══════════════════════════════════════════
    adminTabs.addEventListener('click', (e) => {
        const btn = e.target.closest('.tab-btn');
        if (!btn) return;

        $$('.tab-btn').forEach(b => b.classList.remove('active'));
        $$('.tab-panel').forEach(p => p.classList.remove('active'));

        btn.classList.add('active');
        $$('.tab-btn').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
        if (btn.dataset.tab === 'update') refreshStatus();
        const panel = $(`#panel-${btn.dataset.tab}`);
        if (panel) panel.classList.add('active');

        // 在线更新页不涉及设置保存，隐藏底部保存栏
        const saveBar = $('.save-bar');
        if (saveBar) saveBar.classList.toggle('hidden', btn.dataset.tab === 'update');
    });

    // ═══════════════════════════════════════════
    // 密码可见切换
    // ═══════════════════════════════════════════
    if (btnTogglePwd) {
        btnTogglePwd.addEventListener('click', () => {
            const input = $('#adminPassword');
            const isPassword = input.type === 'password';
            input.type = isPassword ? 'text' : 'password';
            btnTogglePwd.textContent = isPassword ? '🙈' : '👁️';
        });
    }

    // ═══════════════════════════════════════════
    const dialog=$('#releaseConfirm');
    const status=$('#updLog');
    const check=$('#btnCheckUpdate');
    const file=$('#packageFile');
    let current, target, pending, busy=false;
    const note=(message,error=false)=>{
        status.textContent=message;
        status.classList.toggle('error',error);
    };
    function lock(value) {
        busy=value;
        $$('#panel-update button:not(dialog button)').forEach(btn=>btn.disabled=value);
    }
    function element(tag,text) {
        const el=document.createElement(tag);
        el.textContent=text;
        return el;
    }
    function confirmVersion(kind,item) {
        if (busy || !current) return;
        pending={kind,from:current,to:item.version,digest:item.digest};
        const action=kind==='install'?'更新':kind==='restore' && item.newer?'恢复':'回滚';
        $('#confirmTitle').textContent=action+'至 v'+item.version+'？';
        $('#executeRelease').textContent='确认'+action;
        $('#releasePassword').value='';
        $('#releaseError').textContent='';
        dialog.showModal();
    }
    $('#cancelRelease').onclick=()=>dialog.close();
    dialog.addEventListener('close',()=>{$('#releasePassword').value='';});
    function showVersions(data) {
        current=data.version;
        $('#runningVersion').textContent='IPHub v'+current;
        $('#versions').replaceChildren(...data.installed.map(item=>{
            const li=document.createElement('li');
            const copy=document.createElement('div');
            copy.append(element('b','v'+item.version),element('p',item.notes));
            li.append(copy);
            if (current===item.version) li.append(element('strong','当前运行'));
            else {
                const newer=item.version.localeCompare(current,'en',{numeric:true})>0;
                const btn=element('button',newer?'恢复此版':'回滚至此版');
                btn.className='btn-ghost';
                btn.type='button';
                btn.onclick=()=>confirmVersion('restore',{...item,newer});
                li.append(btn);
            }
            return li;
        }));
        const logs=data.history.slice(0,8).map(event=>{
            const li=document.createElement('li');
            const date=new Date(event.time);
            const info=event.kind==='recovery'?'启动恢复':event.ok?'成功':'失败，已保留原版';
            li.append(element('span','v'+event.from+' → v'+event.to+' · '+info),
                element('time',date.toLocaleString('zh-CN',{hour12:false})));
            return li;
        });
        $('#versionHistory').replaceChildren(...(logs.length?logs:[element('li','还没有版本切换记录。')]));
    }
    async function refreshStatus() {
        if(busy) return;
        lock(true);
        try {
            const [s,data]=await Promise.all([api('GET','/api/admin/status'),api('GET','/api/admin/update/versions')]);
            $('#stats').textContent='Node.js '+s.node+' · 已运行 '+Math.floor(s.uptime/60)+' 分钟';
            showVersions(data);
            if (data.busy) note('切换中，请稍后刷新查看记录。');
        } catch(e) { note(e.message,true); }
        finally { lock(false); }
    }
    async function inspect(blob) {
        if(busy) return;
        lock(true);
        target=null;
        $('#candidate').hidden=true;
        note(blob?'正在验证签名…':'正在检查 GitHub 正式版本并验证发布包…');
        try {
            let info;
            if(blob) {
                if(blob.size>900*1024) throw new Error('文件超过 900 KiB 限制');
                const response=await fetch('/api/admin/update/preview',{
                    method:'POST',body:blob,headers:{Authorization:'Bearer '+token,'Content-Type':'application/octet-stream'},
                });
                if(response.status===401) forget();
                info=await response.json();
                if(!response.ok) throw new Error(info.message || '无法读取发布包');
            } else info=await api('GET','/api/admin/update/check');
            if (info.previous) {
                target=info.previous;
                $('#candidateTitle').textContent='可更新至 v'+target.version;
                $('#candidateNotes').textContent=target.notes;
                $('#candidate').hidden=false;
                note('已在本机保留该版本，可直接恢复。');
                target={...target,restore:true,newer:true};
                return;
            }
            if(!info.candidate) {
                note(info.latest===current?'当前已是最新正式版。':'上游 v'+info.latest+' 低于当前版本，已阻止降级。');
                return;
            }
            target=info.candidate;
            $('#candidateTitle').textContent='可更新至 v'+target.version;
            $('#candidateNotes').textContent=target.notes;
            $('#candidate').hidden=false;
            note('签名验证通过。请在 15 分钟内确认安装。');
        } catch(e) { note(e.message,true); }
        finally { lock(false); }
    }
    check.onclick=()=>inspect();
    $('#choosePackage').onclick=()=>file.click();
    file.onchange=()=>{
        const selected=file.files[0];
        file.value='';
        if(selected) inspect(selected);
    };
    $('#installVersion').onclick=()=>confirmVersion(target.restore?'restore':'install',target);
    async function waitForResult(id) {
        for(let i=0;i<65;i++){
            await new Promise(resolve=>setTimeout(resolve,1000));
            try {
                const r=await fetch('/api/update/result/'+id,{cache:'no-store',signal:AbortSignal.timeout(2500)});
                if(r.status!==200) continue;
                const data=await r.json();
                return data.ok ? '切换成功，正在运行 v'+data.version+'。请重新登录。' :
                    '目标版本未通过检查，已恢复 v'+data.version+'。请重新登录。';
            } catch { /* Short disconnect during cutover. */ }
        }
        return '尚未获得最终结果。请刷新后重新登录，在版本管理中核对操作记录。';
    }
    $('#confirmForm').onsubmit=async e=>{
        e.preventDefault();
        if(busy || !pending) return;
        lock(true);
        $('#executeRelease').disabled=true;
        $('#cancelRelease').disabled=true;
        const password=$('#releasePassword').value;
        $('#releasePassword').value='';
        try {
            const {id}=await api('POST','/api/admin/update/apply',{...pending,password});
            dialog.close();
            $('#candidate').hidden=true;
            note('正在启动并检查目标版本，请暂时不要关闭页面…');
            const message=await waitForResult(id);
            forget();
            loginError.textContent=message;
            loginError.classList.remove('hidden');
            // Reload stale assets before signing back in.
            sessionStorage.setItem('releaseNotice',message);
            if (location.pathname === '/admin/versions') location.replace('/admin#update');
            else location.reload();
        } catch(e) {
            if(dialog.open) $('#releaseError').textContent=e.message;
            else note(e.message,true);
        } finally {
            $('#executeRelease').disabled=false;
            $('#cancelRelease').disabled=false;
            lock(false);
        }
    };
    const notice=sessionStorage.getItem('releaseNotice');
    if(notice){
        sessionStorage.removeItem('releaseNotice');
        loginError.textContent=notice;
        loginError.classList.toggle('success',notice.startsWith('切换成功'));
        loginError.classList.remove('hidden');
    }
    checkAuth();
})();
