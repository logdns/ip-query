# IPHub · 多数据源 IP 查询

[最新正式版本](https://github.com/logdns/ip-query/releases/latest) · [版本管理与恢复](docs/updates.md) · [更新日志](docs/releases/v2.2.0.md)

IPHub 将 IPv4、IPv6 的区域、网络、ASN 和风险信息放在同一张表中。支持简体中文、繁体中文、英语、日语、深浅主题、响应式对比表、地图和 JSON 导出。管理端提供分语言 SEO、广告、密钥、接口及版本管理。

## 本地运行

使用 Node.js 24 LTS。先创建并保护配置文件：

```sh
npm ci --ignore-scripts
cp .env.example .env
chmod 600 .env
# 用编辑器在 .env 中设置独立的 ADMIN_PASSWORD 后启动
npm start
```

默认只监听 127.0.0.1:3008。首页 /，后台 /admin，健康检查 /api/health。首次启动后，设置保存在 data/settings.json。确认能登录后请从环境中移除明文管理密码。没有默认密码；如在第一次启动时留空，登录不会启用。不要删除已有生产配置。

生产建议：部署单进程、使用无特权账号，程序、依赖、签名公钥只读，只授权应用写入 data/。使用 HTTPS 反向代理，参见 nginx.conf 的 location 示例。不要直接对公网开放端口、仓库、备份或维护目录。若使用 CDN，请先核实实际代理链并严格限制可信代理地址。

## 查询

- GET /api/myip：返回连接地址。反代应覆盖转发头，而非信任访客提供的值。
- GET /api/query?ip=8.8.8.8：单个标准 IPv4 / IPv6。返回 ip、timestamp、sources。来源键为 abuseipdb、iplocate、ip2location、ipdata、ipwhois。逐项检查 success；失败项 data 为 null，部分来源不可用时其余结果仍可用。
- GET /api/geocode?lat=37.39&lon=-122.08：反向地理编码，结果仅为估算区域。
- GET /api/useragent：访客浏览器标识及解析结果。
- GET /api/health：ok、version、ready。更新期间 ready 可能短暂为 false。

主查询每个来源地址每分钟 30 次，成功结果缓存五分钟。400 参数无效，401 未授权，429 受限，502 数据源不可用，503 服务繁忙。单进程内存缓存与限流随切换清空。IPWHOIS.IO 无密钥时使用免费接口，自动模式保存密钥后改用 Pro；高级安全数据需相应套餐。后台密钥每行一个，留空保留，CLEAR 清空。未提供的风险字段不能推断为否，历史举报不等于当前威胁。

查询会将目标 IP 发送至服务商，并可能向地图服务发送坐标。请告知用户，遵守供应商条款、配额与数据处理要求。使用 [Leaflet](public/vendor/leaflet/LICENSE) 和 OpenStreetMap；参见 [瓦片政策](https://operations.osmfoundation.org/policies/tiles/) 与 [Nominatim 政策](https://operations.osmfoundation.org/policies/nominatim/)。仅使用经过审核的广告脚本；head 和 inline 模式会在前台页面执行脚本。

## 测试和发布

```sh
npm test
# 安装 Playwright Chromium，或指定 PLAYWRIGHT_CHROMIUM_EXECUTABLE
npx playwright install chromium
npm run test:browser
npm audit
```

测试使用临时配置和临时签名密钥，不需要真实 API 密钥。请勿在生产目录重装依赖。首次从旧版本进入 v2.2 需要在服务器手动安装启动器，以后应用功能升级可通过后台完成。详见 [升级说明](docs/updates.md)。
