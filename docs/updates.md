# 版本管理和运维

## 第一次安装

1. 旧版 1.x 与 2.0/2.1 不带签名启动器，不能通过旧后台直接安装。先备份应用（含隐藏文件、data、依赖）、站点反代和进程配置到非公开目录。旧 1.x 用户还应轮换曾出现在日志里的管理密码。确认只有应用服务账号可写 data，其他代码归部署管理员管理。
2. 在独立目录检出可信 GitHub 正式 tag。核对源码中的 updater/publisher.pem，安装 Node 24，执行 npm ci --omit=dev --ignore-scripts。迁移时只从旧目录复制 .env、data/settings.json 和可选的 public/ads.txt；保留原始备份。首次迁移可能将旧管理密码转换为哈希。不要把新配置直接交给旧版读取。
3. 从 2.1.0 迁移且需要兼容恢复时，可在首次启动前将 v2.2.0 发布页的 iphub-2.1.0-compat.iphub 保存为 updater/previous.iphub。启动器只认可发行公钥验证通过的兼容包。它是带恢复入口的 2.1.0 兼容版，不是旧站备份。新装不需要这一步。
4. 用单独回环端口启动新目录（例如 PORT=13008 node server.js），确认 /api/health 的 version 和 ready，测试首页、后台、配置、真实查询与未登录访问限制。注意测试端口的设置副本和生产端口不能共用可写目录。测试后关闭副本。服务端须通过反代提供全部页面、JS、CSS，不要保留指向旧 public 的直接静态路径。
5. 在维护窗口暂停写入，确认配置没有发生变化，使用原服务管理员将生产程序切到新目录或更新原路径，仅重启本站进程。若换目录，确认 PM2 的 cwd 和脚本路径都已更新。核实监听、版本和用户身份后持久化 PM2 清单。无法启动时切回备份的程序及原配套配置。不要直接恢复其他项目的 PM2 清单。

## 站点管理员

- 登录后台 → 版本管理 → 检查更新。固定来源为 logdns/ip-query 的最新正式 Release，检查标签与发布物内的三段版本号，不跟随普通提交。不会自动安装；同版或低版本不会覆盖站点。
- 检查成功会展示已验签的更新说明。点击立即更新，输入当前管理密码确认。候选包在内存中保存 15 分钟。网络受限时可下载相同的 .iphub 文件，通过“导入签名包”预览并确认；不接受普通 ZIP、源码包或任意下载地址。
- 先保留当前设置快照、使用配置副本在临时回环端口验证，再切换实际工作线程，复核版本、首页、管理入口和管理 API 鉴权。切换时有短暂中断，正在进行的查询可能需要重试。若探测失败，尝试恢复切换前程序；启动器进程中断时从上次提交的版本记录启动。探测不能替代长时间监测和外部服务可用性测试。
- “可用版本”包含内置基础版及最多五个有效安装包槽位（含当前非基础版）。恢复只在本站留存版本中选择，重新验签，需二次确认。成功切换需重新登录；在 2.1.0 兼容版中通过“运行状态 → 打开版本管理”返回新管理页。版本历史保留最近 30 次切换事件，界面显示最近 8 次。
- data/releases/ 为私有运行区。state.json 持久化当前版本及历史；changes.md 自动追加切换记录；settings-before.json 是上一次切换前的敏感配置快照。维护文档放网站根目录的私有 maintenance/，每次发布请归档版本说明、测试证据及脱敏的变更日志。不要向网页或公开仓库复制配置快照。运行版本以 API 为准，不一定等于磁盘基础 package.json。
- 需要紧急离线恢复时：停止该应用，先完整备份；将 data/releases 整个目录移至私有备份路径，移走可选 previous.iphub，确认 data/settings.json 可读，再启动可信基础版本。不要手工执行来源不明的包。数据库迁移、依赖、启动器、签名公钥、运行时或反代变化必须走人工发布流程。

## 发布者

在线更新用于 **app.js、lib/、public/ 和 package.json**，不包含 public/ads.txt、私有配置、node_modules、server.js 和 updater/。禁止在发布目录放置秘密。只允许信任的维护者签名。签名是对发行来源的验证，不是运行不可信代码的沙箱。发布前在干净副本完成以下工作：

1. 更新 package.json 和 package-lock.json 的版本号（例如 npm version patch --no-git-tag-version）。保持运行时依赖、锁文件依赖和启动器接口兼容，静态文件变动请同步版本参数。
2. 执行 npm ci --ignore-scripts、npm test、npm run test:browser、npm audit，审阅变更和发布物。确认工作树没有生产文件，文档已更新。
3. 签名私钥由站点发布者离线保管。工具默认读取发布电脑 ~/.config/iphub-ee/publisher-private.pem，也可设置 IPHUB_SIGNING_KEY 指向私钥文件。不要把私钥提交到 GitHub、上传服务器或写入日志。若自己维护独立分支，应在首次部署前更换信任根和固定仓库，使用 node tools/release.js init 初始化自己的密钥对；已存在的 key 不会被覆盖。公钥轮换必须线下审核。
4. 在本地执行 npm run release:pack -- "本次变更说明"，生成 iphub-X.Y.Z.iphub。提交源码并推送，使用同一提交的 vX.Y.Z 标签发布正式 Release，将该文件附加至 GitHub Release。不要只上传源码 ZIP。示例：

```sh
VERSION=$(node -p 'require("./package.json").version')
git tag "v$VERSION"
git push origin main "v$VERSION"
gh release create "v$VERSION" "iphub-$VERSION.iphub" --verify-tag --title "v$VERSION" --notes-file "docs/releases/v$VERSION.md"
```

5. 下载公开资产，核验签名和 SHA-256。在测试站点验证升级、回滚、重启与错误恢复，再让正式站管理员点击安装。不要用相同版本号替换不同内容。
