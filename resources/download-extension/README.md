# Yuna 浏览器扩展

同一扩展同时提供 Yuna IDE 浏览器控制与下载接管：Chromium 连接 IDE Relay，并可通过本机回环桥把浏览器下载交给下载中心。

本扩展属于 Yuna 自有生态，只与 Yuna 桌面端和 Yuna Headless Server 配对；不兼容其他下载器的浏览器扩展协议、接管通道或插件格式。

## 支持范围

- 当前支持 Chrome、Edge、Firefox：Chrome 与 Edge 共用 `manifest.chrome.json`，Firefox 使用 `manifest.firefox.json`。
- **当前不支持 Safari**：未接入 Xcode 工程、未提供 App Store 包，也不在本次验收范围内。
- 安装器、原生消息主机与远程桥来源校验均未登记 Safari；Safari 接入清单见 [`resources/safari-web-extension/README.md`](../safari-web-extension/README.md)。

## 目录

- `manifest.chrome.json`：Chrome / Edge（MV3）清单，包含 IDE 浏览器控制与下载接管
- `icons/`：统一扩展图标
- `manifest.firefox.json`：Firefox（MV3）清单
- `shared/`：共享协议常量、URL 策略与桥接客户端
- `src/background.js`：统一下载接管入口
- `src/relay/background.js`：IDE Browser Relay 连接、标签页与调试控制
- `src/popup.html` / `popup.css` / `popup.js`：配对与选项界面

## 与 IDE 共用

IDE 设置 → 扩展集成 会安装同一个扩展目录。扩展同时维护 IDE Browser Relay 连接与下载中心配对，不需要再安装第二个浏览器插件。

## 安装来源与信任锚

- 安装来源只来自 Yuna 应用资源目录下的 `download-extension/`；IDE 扩展集成安装同一目录，不从外部扩展市场拉取代码。
- 原生消息主机名固定为 `com.yuna.download_host`，主机只接受清单登记的扩展来源，并二次校验令牌、端口、URL 与消息大小。
- 本机回环桥使用一次性配对码换取令牌；远程模式使用管理员生成的一次性配对码，首次配对走 SPAKE2，之后使用 mutualKey 挑战响应重连，业务帧使用 AES-256-GCM 严格序号信封。
- 配对身份同时校验扩展 ID 与 `Origin`：Chrome/Edge 为 32 位 `[a-p]`，Firefox 来源与扩展 ID 均为标准 UUID 且必须一致；本地与远程配对都提交来源 UUID，清单 ID 不能作为桥身份。
- 扩展把配对凭据保存在本地存储，不写入 URL 查询串；管理员可在服务端撤销设备。
- 生态边界：扩展不加载外部下载器插件，不复用外部扩展 ID 白名单，也不提供外部协议的兼容入口。

## 下载接管

- Chromium / Edge 使用 `downloads.onDeterminingFilename` 挂起文件名确定，准备完成后再取消原生下载并提交，失败时自动恢复浏览器下载。
- Firefox 使用 `downloads.onCreated` 等待下载元数据，确认仍处于下载中后再取消并提交；同时提供可选的早期 `webRequest` 拦截路径。
- 接管默认关闭。开启后可配置最小文件大小、站点排除、未知大小策略与默认动作。
- 下载前询问模式会保留浏览器原下载并打开确认窗口；确认后交给 Yuna，选择“保留浏览器下载”不会重复请求。
- 早期拦截已取消响应时，选择浏览器会重新发起下载；一次性链接可能无法重放。
- 提交结果未知时不会自动重放浏览器下载，避免创建重复任务。
- 内置敏感域名（政府、银行、医疗等）默认不自动接管。

## 安装（开发与侧载）

1. 执行 `pnpm run package:extension`，生成 `dist-download-extension` 下的干净加载目录与 zip。
2. Chrome / Edge：打开扩展管理页，启用开发者模式，选择“加载已解压的扩展程序”，指向 `dist-download-extension/chrome` 或 `dist-download-extension/edge`。
3. Firefox：打开 `about:debugging#/runtime/this-firefox`，选择“临时载入附加组件”，选中 `dist-download-extension/firefox/manifest.json`。
4. 核对 Chrome/Edge 显示 ID 为 `ogfemejcaejnmpkidbcjefgehddmfndh`；Firefox 附加组件 ID 为 `download-bridge@yuna.local`。完整步骤见 `dist-download-extension/INSTALL.md` 与 [`RELEASE.md`](./RELEASE.md)。
5. 在下载中心「扩展集成」页面生成配对码，打开扩展弹窗，填写本地桥端口与配对码后点击配对，并在应用侧确认。

固定 ID 由 `manifest.chrome.json` 的 `key` 与 `extension-id.json` 共同约束；`pnpm run verify:extension` 会校验两次打包字节一致、加载目录干净且 ID 未漂移。

## 原生消息通道

扩展优先通过原生消息主机 `com.yuna.download_host` 提交下载；主机未安装、版本不匹配或应用未启动时自动回退到本机回环桥。

- 原生主机由下载中心「扩展集成」页面安装，Chrome/Edge 填写固定 ID `ogfemejcaejnmpkidbcjefgehddmfndh`，Firefox 填写 `download-bridge@yuna.local`。
- 主机只接受清单登记的扩展来源，并再次校验令牌、端口、URL 与消息大小。
- 主机不可用时，扩展只继续使用 v2 安全 WebSocket 回环桥；安全通道未就绪时拒绝提交，不回退 HTTP Bearer。

## 媒体流识别

在弹窗中开启「自动识别 HLS / DASH 媒体流」并授权站点访问后，扩展通过 `webRequest` 观察 `.m3u8` / `.mpd` 清单：

- 解析主清单与媒体清单，优先选择最高码率变体。
- 识别到可下载清单时弹出确认窗口，用户确认后才创建下载任务；取消或关闭窗口不会下载。
- 确认后仅提交清单地址，并携带来源页面、Referer、安全请求头与文件名建议。
- 检测到 DRM、加密清单或直播清单时明确跳过并提示。
- 同一标签页与清单地址会去重，已提交或取消后 10 分钟内不再重复提示，并限制识别频率与并发。

## 权限说明

- `downloads`：监听、取消与恢复浏览器下载。
- `contextMenus`：右键链接交给下载中心。
- `storage`：保存本地配置与一次性令牌。
- `cookies`：读取当前下载地址的 Cookie（需要另行授权的可选站点权限）。
- `alarms`：维持与本地桥的 WebSocket 重连。
- `nativeMessaging`：连接原生消息主机。
- `webRequest`：只读观察媒体清单响应，不修改请求。
- `webRequestBlocking`（仅 Firefox）：早期接管附件响应；Chromium 使用文件名挂起事件，不申请该权限。
- 必选主机权限仅包含本机回环地址；`http://*/*`、`https://*/*` 为可选权限，仅在用户点击授权后用于读取 Cookie 与识别媒体流。

Chromium 版使用 `debugger`、`tabs`、`tabGroups`、`scripting` 与 `<all_urls>` 支持 IDE 浏览器控制；Firefox 版保留下载接管所需权限。扩展不会把配对令牌放入 URL 查询串。

## 私网地址

扩展默认拒绝私网与回环下载地址。确需局域网下载时，需要在扩展中开启“允许私网与回环地址”，并在应用侧显式设置 `YUNA_DOWNLOAD_BRIDGE_ALLOW_PRIVATE=1` 后重启；应用侧默认始终拒绝私网目标以降低 SSRF 风险。


## 页面资源与远程任务

- 弹窗支持扫描当前页面已加载的视频、音频、图片和链接，勾选后批量提交到下载中心。
- 远程模式下列出服务器任务，支持暂停、恢复与删除；任务请求走现有安全通道。
- 远程提交会携带文件名、Referer、User-Agent、Cookie 与安全请求头；服务端仍按白名单过滤。

## 远程服务器

在扩展弹窗填写 Yuna Headless Server 地址与管理员生成的一次性配对码即可。首次配对使用 SPAKE2，配对码不经过网络传输；之后使用 mutualKey 挑战响应重连，业务帧使用 AES-256-GCM 严格序号信封。

- 远程模式需要服务器启用 YUNA_REMOTE_EXTENSION_ENABLED=1 并配置 YUNA_REMOTE_EXTENSION_PUBLIC_URL。
- 生产环境必须使用受浏览器信任的 wss:// 证书。
- 若服务端配置了 attestation 受信密钥，扩展需在 pairHello 携带覆盖 nonce、Origin、扩展 ID 与时间戳的 Ed25519/HMAC-SHA256 签名；载荷格式见 docs/download-center-bridge-protocol.md 第 6 节。当前扩展端签名接入尚未实机验证，未完成前不要在生产启用 attestation。
- 远程配对与凭据存储在扩展本地；管理员可在服务端撤销。
