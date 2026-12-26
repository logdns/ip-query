/* ═══════════════════════════════════════════
   IP Query System — Frontend Logic
   ═══════════════════════════════════════════ */

(function () {
    'use strict';

    const $ = (sel) => document.querySelector(sel);
    const themeToggle = $('#themeToggle');
    const themeIcon = $('.theme-icon');
    const langSelect = $('#langSelect');
    const ipInput = $('#ipInput');
    const btnSearch = $('#btnSearch');
    const btnClear = $('#btnClear');
    const btnQuerySelf = $('#btnQuerySelf');
    const myIpValue = $('#myIpValue');
    const browserInfo = $('#browserInfo');
    const uaDetail = $('#uaDetail');
    const uaRaw = $('#uaRaw');
    const btnUaToggle = $('#btnUaToggle');
    const loadingSection = $('#loadingSection');
    const errorSection = $('#errorSection');
    const errorText = $('#errorText');
    const resultsSection = $('#resultsSection');
    const resultOverview = $('#resultOverview');
    const locationSection = $('#locationSection');
    const coordsInfo = $('#coordsInfo');
    const addressInfo = $('#addressInfo');
    const compTableHead = $('#compTableHead');
    const compTableBody = $('#compTableBody');
    const securityGrid = $('#securityGrid');
    const copy = $('#copy');
    const status = $('#copyStatus');
    let copyTimer;
    copy.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(detectedIP);
            status.textContent = t('已复制', 'Copied', 'コピー済み', '已複製');
        } catch {
            const range = document.createRange();
            range.selectNodeContents(myIpValue);
            const selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
            status.textContent = t('请手动复制', 'Copy manually', '手動コピー', '請手動複製');
        }
        clearTimeout(copyTimer);
        copyTimer = setTimeout(() => status.textContent = '', 2200);
    });
    $('#apiOpen').addEventListener('click', () => $('#apiHelp').showModal());
    $('#download').addEventListener('click', () => {
        if (!lastResultData) return;
        const a = document.createElement('a');
        a.download = 'iphub-' + lastResultData.ip.replaceAll(':', '-') + '.json';
        a.href = URL.createObjectURL(new Blob([JSON.stringify(lastResultData, null, 2)], {type:'application/json'}));
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });

    let detectedIP = null;
    let leafletMap = null;
    let mapMarker = null;
    let currentLang = 'en';
    let seoSettings = null;

    // ═══════════════════════════════════════════
    // 多语言 i18n
    // ═══════════════════════════════════════════
    const i18n = {
        '无法检测': { 'zh-Hant': '無法偵測', ja: '検出不可' },
        '检测失败': { 'zh-Hant': '偵測失敗', ja: '検出に失敗しました' },
        '网络请求失败: ': { 'zh-Hant': '網路請求失敗: ', ja: 'ネットワーク要求に失敗しました: ' },
        'IP 地址': { 'zh-Hant': 'IP 位址', ja: 'IP アドレス' },
        '国家/地区': { 'zh-Hant': '國家/地區', ja: '国/地域' },
        '省/州': { 'zh-Hant': '省/州', ja: '地域/州' },
        '城市': { 'zh-Hant': '城市', ja: '都市' },
        '运营商': { 'zh-Hant': '營運商', ja: 'ISP' },
        '时区': { 'zh-Hant': '時區', ja: 'タイムゾーン' },
        '网络类型': { 'zh-Hant': '網路類型', ja: 'ネットワーク種別' },
        '🏢 数据中心/主机': { 'zh-Hant': '🏢 資料中心/主機', ja: '🏢 データセンター/ホスティング' },
        '🌐 CDN 节点': { 'zh-Hant': '🌐 CDN 節點', ja: '🌐 CDN' },
        '📱 移动网络': { 'zh-Hant': '📱 行動網路', ja: '📱 モバイル' },
        '🏠 家庭宽带': { 'zh-Hant': '🏠 家用寬頻', ja: '🏠 住宅 ISP' },
        '🏢 商业/企业': { 'zh-Hant': '🏢 商業/企業', ja: '🏢 ビジネス' },
        '🎓 教育/科研': { 'zh-Hant': '🎓 教育/科研', ja: '🎓 教育/研究' },
        '🏛️ 政府机构': { 'zh-Hant': '🏛️ 政府機構', ja: '🏛️ 政府機関' },
        '🪖 军事网络': { 'zh-Hant': '🪖 軍事網路', ja: '🪖 軍事ネットワーク' },
        '🏛️ 组织机构': { 'zh-Hant': '🏛️ 組織機構', ja: '🏛️ 組織' },
        '🔒 保留地址': { 'zh-Hant': '🔒 保留位址', ja: '🔒 予約アドレス' },
        '🤖 搜索引擎': { 'zh-Hant': '🤖 搜尋引擎', ja: '🤖 検索ボット' },
        '纬度': { 'zh-Hant': '緯度', ja: '緯度' },
        '经度': { 'zh-Hant': '經度', ja: '経度' },
        '正在查询街道地址...': { 'zh-Hant': '正在查詢街道地址...', ja: '住所を検索中...' },
        '地址查询失败': { 'zh-Hant': '地址查詢失敗', ja: '住所検索に失敗しました' },
        '国家': { 'zh-Hant': '國家', ja: '国' },
        '区/县': { 'zh-Hant': '區/縣', ja: '地区' },
        '街道': { 'zh-Hant': '街道', ja: '通り' },
        '邮编': { 'zh-Hant': '郵遞區號', ja: '郵便番号' },
        '完整地址': { 'zh-Hant': '完整地址', ja: '完全な住所' },
        '数据源1': { 'zh-Hant': '資料來源1', ja: 'データソース1' },
        '数据源2': { 'zh-Hant': '資料來源2', ja: 'データソース2' },
        '数据源3': { 'zh-Hant': '資料來源3', ja: 'データソース3' },
        '数据源4': { 'zh-Hant': '資料來源4', ja: 'データソース4' },
        '所有数据源均查询失败': { 'zh-Hant': '所有資料來源均查詢失敗', ja: 'すべてのデータソースで失敗しました' },
        '字段': { 'zh-Hant': '欄位', ja: '項目' },
        '国家代码': { 'zh-Hant': '國家代碼', ja: 'コード' },
        '地区/省份': { 'zh-Hant': '地區/省份', ja: '地域' },
        '组织/ISP': { 'zh-Hant': '組織/ISP', ja: '組織/ISP' },
        '主机名': { 'zh-Hant': '主機名稱', ja: 'ホスト名' },
        '域名': { 'zh-Hant': '網域', ja: 'ドメイン' },
        '大洲': { 'zh-Hant': '洲', ja: '大陸' },
        '未知': { 'zh-Hant': '未知', ja: '不明' },
        '部分数据源不可用': { 'zh-Hant': '部分資料來源不可用', ja: '一部のデータソースは利用できません' },
        '代理': { 'zh-Hant': '代理', ja: 'プロキシ' },
        '威胁': { 'zh-Hant': '威脅', ja: '脅威' },
        '滥用评分': { 'zh-Hant': '濫用評分', ja: '不正利用スコア' },
        '举报次数': { 'zh-Hant': '通報次數', ja: '報告数' },
        '欺诈评分': { 'zh-Hant': '詐欺評分', ja: '不正スコア' },
        '数据中心': { 'zh-Hant': '資料中心', ja: 'データセンター' },
        '次': { 'zh-Hant': '次', ja: '回' },
        '暂无数据': { 'zh-Hant': '暫無資料', ja: 'データなし' },
        '是': { 'zh-Hant': '是', ja: 'はい' },
        '否': { 'zh-Hant': '否', ja: 'いいえ' },
        '来源': { 'zh-Hant': '來源', ja: 'ソース' },
    };

    function t(zh, en, ja, zhHant) {
        if (currentLang === 'zh') return zh;
        if (currentLang === 'ja') return ja || i18n[zh]?.ja || en;
        if (currentLang === 'zh-Hant') return zhHant || i18n[zh]?.['zh-Hant'] || zh;
        return en;
    }

    function initLang() {
        const auto = /^zh-(TW|HK|Hant|MO)/i.test(navigator.language) ? 'zh-Hant' : navigator.language.split('-')[0];
        currentLang = normalizeLang(new URLSearchParams(location.search).get('lang') || localStorage.getItem('ip-query-lang') || auto);
        document.body.setAttribute('data-lang', currentLang);
        document.documentElement.lang = currentLang === 'zh' ? 'zh-CN' : currentLang === 'zh-Hant' ? 'zh-Hant' : currentLang;
        if (langSelect) langSelect.value = currentLang;
        updatePlaceholder();
    }

    function normalizeLang(lang) {
        return ['en', 'zh', 'zh-Hant', 'ja'].includes(lang) ? lang : 'en';
    }

    function updatePlaceholder() {
        if (ipInput) {
            const key = `data-placeholder-${currentLang}`;
            ipInput.placeholder = ipInput.getAttribute(key) || '';
        }
    }

    if (langSelect) {
        langSelect.addEventListener('change', () => {
            currentLang = normalizeLang(langSelect.value);
            document.body.setAttribute('data-lang', currentLang);
            document.documentElement.lang = currentLang === 'zh' ? 'zh-CN' : currentLang === 'zh-Hant' ? 'zh-Hant' : currentLang;
            localStorage.setItem('ip-query-lang', currentLang);
            updatePlaceholder();
            const url = new URL(location.href);
            url.searchParams.set('lang', currentLang);
            history.replaceState(null, '', url);
            updateSeoTags();
            if (lastResultData) renderResults(lastResultData);
        });
    }

    async function loadSeo() {
        try {
            const res = await fetch('/api/seo', { cache: 'no-store' });
            if (!res.ok) return;
            seoSettings = await res.json();
            updateSeoTags();
        } catch {
            // SEO 加载失败不影响查询功能。
        }
    }

    function updateSeoTags() {
        if (!seoSettings) return;
        const seo = pickSeoForLang(currentLang);
        if (seo.title) document.title = seo.title;
        setMetaContent('description', seo.description);
        setMetaContent('keywords', seo.keywords);
    }

    function pickSeoForLang(lang) {
        const localized = seoSettings.localized || {};
        return localized[lang] || localized.en || {
            title: seoSettings.title,
            description: seoSettings.description,
            keywords: seoSettings.keywords,
        };
    }

    function setMetaContent(name, content) {
        if (!content) return;
        let meta = document.querySelector(`meta[name="${name}"]`);
        if (!meta) {
            meta = document.createElement('meta');
            meta.setAttribute('name', name);
            document.head.appendChild(meta);
        }
        meta.setAttribute('content', content);
    }

    // ═══════════════════════════════════════════
    // 主题切换
    // ═══════════════════════════════════════════
    function initTheme() {
        const mode = localStorage.getItem('ip-query-theme-mode');
        const saved = localStorage.getItem('ip-query-theme');
        const theme = mode === 'manual' && saved ? saved : getAutoTheme();
        applyTheme(theme);
        setInterval(() => {
            if (localStorage.getItem('ip-query-theme-mode') !== 'manual') {
                applyTheme(getAutoTheme());
            }
        }, 60 * 1000);
    }

    function getAutoTheme() {
        return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }

    function applyTheme(theme) {
        document.body.setAttribute('data-theme', theme);
        themeIcon.textContent = theme === 'dark' ? '☀' : '☾';

    }

    themeToggle.addEventListener('click', () => {
        const current = document.body.getAttribute('data-theme');
        const next = current === 'dark' ? 'light' : 'dark';
        applyTheme(next);
        localStorage.setItem('ip-query-theme-mode', 'manual');
        localStorage.setItem('ip-query-theme', next);
    });

    // ═══════════════════════════════════════════
    // 搜索框交互
    // ═══════════════════════════════════════════
    ipInput.addEventListener('input', () => {
        btnClear.classList.toggle('visible', ipInput.value.length > 0);
    });

    btnClear.addEventListener('click', () => {
        ipInput.value = '';
        btnClear.classList.remove('visible');
        ipInput.focus();
    });

    $('#lookup').addEventListener('submit', e => {
        e.preventDefault();
        searchIP();
    });
    document.querySelectorAll('.examples button').forEach(btn => btn.addEventListener('click', () => {
        ipInput.value = btn.textContent;
        btnClear.classList.add('visible');
        searchIP();
    }));

    btnQuerySelf.addEventListener('click', () => {
        if (detectedIP) {
            ipInput.value = detectedIP;
            btnClear.classList.add('visible');
            searchIP();
        }
    });

    if (btnUaToggle) {
        btnUaToggle.addEventListener('click', () => {
            uaDetail.classList.toggle('hidden');
            btnUaToggle.setAttribute('aria-expanded', String(btnUaToggle.classList.toggle('expanded')));
        });
    }

    // ═══════════════════════════════════════════
    // 检测 IP + 浏览器
    // ═══════════════════════════════════════════
    async function detectMyIP() {
        try {
            const res = await fetch('/api/myip');
            const data = await res.json();
            if (data.ip) {
                detectedIP = data.ip;
                copy.disabled = false;
                myIpValue.classList.toggle('long', detectedIP.length > 15);
                myIpValue.textContent = data.ip;
                btnQuerySelf.disabled = false;
            } else {
                myIpValue.textContent = t('无法检测', 'Detection Failed');
            }
        } catch {
            myIpValue.textContent = t('检测失败', 'Detection Failed');
        }
    }

    async function detectBrowser() {
        try {
            const res = await fetch('/api/useragent');
            const data = await res.json();
            const p = data.parsed || {};
            browserInfo.textContent = [p.browser + (p.version ? ' ' + p.version.split('.')[0] : ''), p.os,
                p.device, data.accept_language?.split(',')[0]].filter(Boolean).join(' · ');
            uaRaw.textContent = data.raw || navigator.userAgent;
        } catch {
            browserInfo.textContent = navigator.userAgent.substring(0, 60) + '...';
            uaRaw.textContent = navigator.userAgent;
        }
    }

    // ═══════════════════════════════════════════
    // IP 查询
    // ═══════════════════════════════════════════
    let lastResultData = null;

    let pending;
    let addressRequest;
    async function searchIP() {
        const ip = ipInput.value.trim();
        pending?.abort();
        addressRequest?.abort();
        const request = pending = new AbortController();
        lastResultData = null;
        if (!ip) { ipInput.focus(); return showError(t('请输入 IP 地址', 'Enter an IP address', 'IP を入力してください')); }
        showSection('loading');
        btnSearch.setAttribute('aria-busy', 'true');
        try {
            const res = await fetch('/api/query?ip=' + encodeURIComponent(ip), {signal:request.signal});
            if (res.status === 400) return showError(t('请输入有效的 IP 地址', 'Enter a valid IP address', '有効な IP を入力してください', '請輸入有效的 IP 位址'));
            if (res.status === 429) return showError(t('查询过于频繁，请稍后重试', 'Too many requests. Please try again later.', '時間をおいて再試行してください', '請稍後重試'));
            if (!res.ok) throw new Error();
            const data = await res.json();
            if (request !== pending) return;
            if (data.error) return showError(data.message);
            lastResultData = data;
            renderResults(data);
            resultsSection.focus({preventScroll:true});
            resultsSection.scrollIntoView({block:'start'});
        } catch {
            if (!request.signal.aborted) showError(t('暂时无法查询，请稍后重试', 'Lookup unavailable. Please try again.', '検索できません。再試行してください。', '暫時無法查詢，請稍後重試'));
        } finally {
            if (pending === request) btnSearch.removeAttribute('aria-busy');
        }
    }

    function showSection(section) {
        loadingSection.classList.toggle('hidden', section !== 'loading');
        errorSection.classList.toggle('hidden', section !== 'error');
        resultsSection.classList.toggle('hidden', section !== 'results');
    }

    function showError(msg) {
        errorText.textContent = msg;
        showSection('error');
    }

    function addMapTiles() {
        const hint = document.createElement('div');
        hint.className = 'note';
        hint.setAttribute('role', 'status');
        $('#leafletMap').after(hint);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
            maxZoom: 19,
        }).on('tileerror', () => {
            hint.textContent = t('部分地图无法加载，可使用坐标查看。','Some tiles did not load. Use the coordinates instead.','地図の一部を読み込めません。座標を確認してください。','部分地圖無法載入，請使用座標。');
        }).on('loading', () => { hint.textContent = ''; }).addTo(leafletMap);
    }

    function initMap(lat, lon) {
        if (leafletMap) {
            leafletMap.setView([lat, lon], 9);
            mapMarker?.unbindPopup();
            leafletMap.invalidateSize();
            if (mapMarker) mapMarker.setLatLng([lat, lon]);
            else mapMarker = L.marker([lat, lon]).addTo(leafletMap);
            return;
        }
        leafletMap = L.map('leafletMap', { center: [lat, lon], zoom: 9, scrollWheelZoom:false });
        addMapTiles();
        mapMarker = L.marker([lat, lon]).addTo(leafletMap);
        setTimeout(() => leafletMap.invalidateSize(), 300);
    }

    // ═══════════════════════════════════════════
    // 渲染结果
    // ═══════════════════════════════════════════
    function renderResults(data) {
        const entries = Object.entries(data.sources);
        const available = entries.filter(([, source]) => source.success && source.data);
        $('#resultTitle').textContent = data.ip + ' · ' + available.length + '/' + entries.length;
        const sources = Object.fromEntries(available.map(([key, source]) => [key, source.data]));
        const ordered = ['iplocate','ip2location','ipdata','ipwhois','abuseipdb']
            .map(name => sources[name]).filter(Boolean);
        renderOverview(data.ip, mergeBestData(ordered, sources.abuseipdb));
        renderComparisonTable(entries);
        renderSecurity(sources);
        renderLocation(ordered);
        showSection('results');
    }

    function mergeBestData(ordered, abuse) {
        const first = key => ordered.find(d => d[key])?.[key];
        return {
            country: first('country'), country_flag: first('country_flag'),
            region: first('region'), city: first('city'), asn: first('asn'),
            isp: abuse?.isp || first('isp') || first('organization'),
            timezone: first('timezone'),
            usage_type: abuse?.usage_type || first('usage_type') || first('connection_type'),
        };
    }

    // ── 总览卡片 ──
    function renderOverview(ip, best) {
        const flag = best.country_flag || '';
        const cards = [
            { label: t('IP 地址', 'IP Address'), value: ip, accent: true },
            { label: t('国家/地区', 'Country'), value: flag + ' ' + (best.country || 'N/A') },
            { label: t('省/州', 'Region'), value: best.region || 'N/A' },
            { label: t('城市', 'City'), value: best.city || 'N/A' },
            { label: t('运营商', 'ISP'), value: best.isp || 'N/A' },
            { label: 'ASN', value: best.asn || 'N/A', accent: true },
            { label: t('时区', 'Timezone'), value: best.timezone || 'N/A' },
            { label: t('网络类型', 'Network'), value: formatUsageType(best.usage_type) || 'N/A', highlight: true },
        ];

        resultOverview.innerHTML = cards.map(c => `
            <div class="overview-card">
                <div class="overview-label">${c.label}</div>
                <div class="overview-value${c.accent ? ' accent' : ''}${c.highlight ? ' highlight' : ''}">${escapeHtml(c.value)}</div>
            </div>
        `).join('');
    }

    function formatUsageType(type) {
        if (!type) return null;
        const raw = String(type).trim();
        const lower = raw.toLowerCase();
        // ip2location 短代码精确匹配
        const codes = {
            dch: 'datacenter', isp: 'isp', mob: 'mobile', com: 'business',
            org: 'organization', gov: 'government', mil: 'military',
            edu: 'education', lib: 'education', cdn: 'cdn', rsv: 'reserved', ses: 'bot',
        };
        let key = codes[lower] || null;
        if (!key) {
            // 描述性词子串匹配 (iplocate/AbuseIPDB 等返回的文本)
            if (/(data\s*center|datacenter|hosting|colo|cloud|transit)/.test(lower)) key = 'datacenter';
            else if (/cdn|content delivery/.test(lower)) key = 'cdn';
            else if (/mobile|cellular/.test(lower)) key = 'mobile';
            else if (/isp|residential|broadband|fixed line|dsl|cable|fiber/.test(lower)) key = 'isp';
            else if (/business|commercial|enterprise/.test(lower)) key = 'business';
            else if (/education|university|school|college|academic|library/.test(lower)) key = 'education';
            else if (/government|\bgov\b/.test(lower)) key = 'government';
            else if (/military/.test(lower)) key = 'military';
            else if (/organization|non[-\s]?profit/.test(lower)) key = 'organization';
            else if (/reserved/.test(lower)) key = 'reserved';
        }
        const labels = {
            datacenter: t('🏢 数据中心/主机', '🏢 Data Center/Hosting'),
            cdn: t('🌐 CDN 节点', '🌐 CDN'),
            mobile: t('📱 移动网络', '📱 Mobile'),
            isp: t('🏠 家庭宽带', '🏠 Residential ISP'),
            business: t('🏢 商业/企业', '🏢 Business'),
            education: t('🎓 教育/科研', '🎓 Education'),
            government: t('🏛️ 政府机构', '🏛️ Government'),
            military: t('🪖 军事网络', '🪖 Military'),
            organization: t('🏛️ 组织机构', '🏛️ Organization'),
            reserved: t('🔒 保留地址', '🔒 Reserved'),
            bot: t('🤖 搜索引擎', '🤖 Search Bot'),
        };
        return key ? labels[key] : raw;
    }

    // ── 地理位置 & 地址 ──
    function renderLocation(ordered) {
        const point = ordered.find(x => x.latitude != null && x.longitude != null && Math.abs(x.latitude) <= 90 && Math.abs(x.longitude) <= 180);
        const lat = Number(point?.latitude), lon = Number(point?.longitude);
        if (!point) { locationSection.classList.add('hidden'); return; }
        locationSection.classList.remove('hidden');

        coordsInfo.innerHTML = `
            <div class="coord-row">
                <div class="coord-item">
                    <span class="coord-label">${t('纬度', 'Latitude')}</span>
                    <span class="coord-value">${lat}</span>
                </div>
                <div class="coord-item">
                    <span class="coord-label">${t('经度', 'Longitude')}</span>
                    <span class="coord-value">${lon}</span>
                </div>
                <div class="coord-item">
                    <a href="https://www.google.com/maps?q=${lat},${lon}" target="_blank" class="coord-link">📍 Google Maps</a>
                </div>
            </div>
        `;

        requestAnimationFrame(() => {
            if (window.L) initMap(lat, lon);
            else $('#leafletMap').textContent = t('地图不可用', 'Map unavailable', '地図を表示できません');
        });
        fetchAddress(lat, lon);
    }

    async function fetchAddress(lat, lon) {
        addressInfo.innerHTML = `<div class="address-loading">${t('正在查询区域…', 'Looking up area…', '地域を検索中…','正在查詢區域…')}</div>`;

        try {
            addressRequest?.abort();
            addressRequest = new AbortController();
            const res = await fetch('/api/geocode?lat=' + lat + '&lon=' + lon, {signal:addressRequest.signal});
            const data = await res.json();

            if (data.error) {
                addressInfo.innerHTML = `<div class="address-error">${t('地址查询失败', 'Address query failed')}: ${escapeHtml(data.error)}</div>`;
                return;
            }

            const addr = data.address || {};
            const display = cleanAddr(data.display_name || '');

            if (mapMarker && display) {
                mapMarker.bindPopup(`<div style="font-size:13px;max-width:260px;line-height:1.5">${escapeHtml(display)}</div>`);
            }

            // 去重逻辑: 收集唯一值
            const items = [];
            const seen = new Set();

            function addUnique(label, value) {
                value = cleanAddr(value);
                if (!value || seen.has(value)) return;
                seen.add(value);
                items.push(addrItem(label, value));
            }

            addUnique(t('国家', 'Country'), addr.country);
            addUnique(t('省/州', 'State'), addr.state || addr.province);
            addUnique(t('城市', 'City'), addr.city || addr.town || addr.village);
            addUnique(t('区/县', 'District'), addr.county || addr.suburb || addr.district);
            addUnique(t('街道', 'Street'), addr.road || addr.street);
            addUnique(t('邮编', 'Postal'), addr.postcode);

            addressInfo.innerHTML = `
                <div class="address-card address-main">
                    <div class="address-full-label">${t('参考区域', 'Approximate area','推定地域','參考區域')}</div>
                    <div class="address-full-value">${escapeHtml(display)}</div>
                </div>
                <div class="address-detail-grid">${items.join('')}</div>
            `;
        } catch (err) {
            if (err.name !== 'AbortError') addressInfo.textContent = t('地址查询失败', 'Address query failed');
        }
    }

    // 清理 Nominatim 多语言地址 (取分号/斜杠分隔的第一个值)
    function cleanAddr(str) {
        if (!str) return '';
        // 先按逗号分段，每段内取第一个语言变体
        return str.split(',').map(part => {
            part = part.trim();
            // 处理分号分隔 (如 "美国;美國")
            if (part.includes(';')) part = part.split(';')[0].trim();
            // 处理斜杠分隔 (如 "弗吉尼亚州 / 維吉尼亞州")
            if (part.includes(' / ')) part = part.split(' / ')[0].trim();
            return part;
        }).join(', ');
    }

    function addrItem(label, value) {
        return `<div class="address-item"><span class="address-item-label">${label}</span><span class="address-item-value">${escapeHtml(value)}</span></div>`;
    }

    // ── 对比表 ──
    const sourceNames = {
        abuseipdb: 'AbuseIPDB', iplocate: 'IPLocate', ip2location: 'IP2Location',
        ipdata: 'ipdata', ipwhois: 'IPWHOIS.IO',
    };

    function renderComparisonTable(entries) {
        const activeSources = entries.filter(([,s]) => s.success && s.data)
            .map(([name,s]) => ({label:sourceNames[name] || name, data:s.data}));

        if (!activeSources.length) {
            compTableHead.innerHTML = '';
            compTableBody.innerHTML = `<tr><td colspan="3" style="text-align:center;padding:32px;color:var(--text-tertiary)">${t('所有数据源均查询失败', 'All sources failed')}</td></tr>`;
            return;
        }

        compTableHead.innerHTML = `<tr><th scope="col">${t('字段', 'Field')}</th>${activeSources.map(s => `<th scope="col">${escapeHtml(s.label)}</th>`).join('')}</tr>`;

        const rows = [
            { label: t('IP 地址', 'IP Address'), keys: ['ip'] },
            { label: t('国家', 'Country'), keys: ['country'] },
            { label: t('国家代码', 'Code'), keys: ['country_code'] },
            { label: t('地区/省份', 'Region'), keys: ['region'] },
            { label: t('城市', 'City'), keys: ['city'] },
            { label: 'ASN', keys: ['asn'] },
            { label: t('组织/ISP', 'Organization'), keys: ['organization', 'isp'] },
            { label: t('主机名', 'Hostname'), keys: ['hostname'] },
            { label: t('时区', 'Timezone'), keys: ['timezone'] },
            { label: t('网络类型', 'Network'), keys: ['usage_type', 'connection_type'], format: formatUsageType },
            { label: t('域名', 'Domain'), keys: ['domain'] },
            { label: t('邮编', 'Postal'), keys: ['postal'] },
            { label: t('大洲', 'Continent'), keys: ['continent'] },
        ];

        compTableBody.innerHTML = rows.map(row => {
            const values = activeSources.map(s => {
                const data = s.data;
                if (!data) return null;
                for (const k of row.keys) {
                    if (data[k] != null && data[k] !== '') {
                        return row.format ? row.format(data[k]) : String(data[k]);
                    }
                }
                return null;
            });
            const nonNull = values.filter(v => v !== null);
            if (!nonNull.length) return '';
            const comparable = row.keys[0] === 'asn' ? nonNull.map(x => x.replace(/^AS/i, '')) : nonNull;
            const hasDiff = new Set(comparable).size > 1;
            const cells = values.map(v => v === null ? `<td class="td-na">—</td>` : `<td class="${hasDiff ? 'td-diff' : ''}">${escapeHtml(v)}</td>`).join('');
            return `<tr><th scope="row">${row.label}</th>${cells}</tr>`;
        }).filter(Boolean).join('');

        const failed = entries.filter(([,s]) => !s.success)
            .map(([name,s]) => (sourceNames[name] || name) + ': ' + (s.error || t('未知', 'Unknown')));
        if (failed.length) {
            compTableBody.innerHTML += `<tr><td colspan="${activeSources.length + 1}" style="padding:12px 24px;font-size:0.875rem;color:var(--status-warning)">⚠️ ${t('部分数据源不可用', 'Some sources unavailable')}: ${escapeHtml(failed.join(' | '))}</td></tr>`;
        }
    }

    // ── 安全检测 ──
    function renderSecurity(sources) {
        const {abuseipdb:a = {}, ip2location:p = {}, ipdata:i = {}} = sources;
        const {abuseipdb:S1, ip2location:S3, ipdata:S4} = sourceNames;
        const pick = field => {
            const keys = ['iplocate', 'ip2location', 'ipdata', 'ipwhois', 'abuseipdb'];
            const key = keys.find(k => sources[k]?.[field] === true)
                || keys.find(k => sources[k]?.[field] === false);
            return {value: sources[key]?.[field] ?? null, source: sourceNames[key]};
        };
        const vpn = pick('is_vpn');
        const proxy = pick('is_proxy');
        const tor = pick('is_tor');
        const threat = pick('is_threat');
        const hosting = pick('is_hosting');

        const items = [
            { label: 'VPN', value: vpn.value, source: vpn.source },
            { label: t('代理', 'Proxy'), value: proxy.value, source: proxy.source },
            { label: 'Tor', value: tor.value, source: tor.source },
            { label: t('威胁', 'Threat'), value: threat.value, source: threat.source },
        ];
        if (a.abuse_score !== undefined) items.push({ label: t('滥用评分', 'Abuse Score'), value: a.abuse_score, source: S1, isScore: true });
        if (a.total_reports !== undefined) items.push({ label: t('举报次数', 'Reports'), value: a.total_reports, source: S1, isCount: true });
        if (p.fraud_score != null) items.push({ label: t('欺诈评分', 'Fraud Score'), value: p.fraud_score, source: S3, isScore: true });
        if (hosting.value != null) items.push({ label: t('数据中心', 'Datacenter'), ...hosting });
        if (i.is_bogon != null) items.push({ label: 'Bogon', value: i.is_bogon, source: S4 });

        securityGrid.innerHTML = items.map(item => {
            let cls, val;
            if (item.isScore) {
                const s = parseInt(item.value);
                cls = s > 50 ? 'danger' : s > 0 ? 'unknown' : 'safe';

                val = s + '%';
            } else if (item.isCount) {
                const c = parseInt(item.value);
                cls = c > 10 ? 'danger' : c > 0 ? 'unknown' : 'safe';

                val = c + ' ' + t('次', 'times');
            } else if (item.value == null) {
                cls = 'unknown'; val = t('暂无数据', 'N/A');
            } else if (item.value === true) {
                cls = 'danger'; val = t('是', 'Yes');
            } else {
                cls = 'safe'; val = t('否', 'No');
            }
            return `<div class="security-card"><div class="security-label">${item.label}</div><div class="security-value ${cls}">${val}</div>${item.source ? `<div style="font-size:0.875rem;color:var(--text-tertiary);margin-top:4px">${t('来源', 'Source')}: ${item.source}</div>` : ''}</div>`;
        }).join('');
    }

    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    // ═══════════════════════════════════════════
    // 初始化
    // ═══════════════════════════════════════════
    function init() {
        initLang();
        initTheme();
        loadSeo();
        detectMyIP();
        detectBrowser();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
