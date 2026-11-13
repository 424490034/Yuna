# 浏览器下载接管扩展

将 Chrome / Edge / Firefox 的下载通过本机回环桥交给下载中心，不上传 Cookie 或令牌到远端。

## 目录

- `manifest.chrome.json`：Chrome / Edge（MV3）清单
- `manifest.firefox.json`：Firefox（MV3）清单
- `shared/`：共享协议常量、URL 策略与桥接客户端
- `src/background.js`：下载拦截、右键菜单、配对与连接维护
- `src/popup.html` / `popup.css` / `popup.js`：配对与选项界面

## 安装（临时加载）

1. Chrome / Edge：打开扩展管理页，启用开发者模式，选择“加载已解压的扩展程序”，指向包含 `manifest.chrome.json` 的目录（加载前将其复制为 `manifest.json`）。
2. Firefox：打开 `about:debugging#/runtime/this-firefox`，选择“临时载入附加组件”，选中 `manifest.firefox.json` 所在目录中的 `manifest.json`。
3. 在下载中心「扩展集成」页面生成配对码，打开扩展弹窗，填写本地桥端口与配对码后点击配对，并在应用侧确认。

## 原生消息通道

扩展优先通过原生消息主机 `com.yuna.download_host` 提交下载；主机未安装、版本不匹配或应用未启动时自动回退到本机回环桥。

- 原生主机由下载中心「扩展集成」页面安装，按浏览器分别填写扩展 ID。
- 主机只接受清单登记的扩展来源，并再次校验令牌、端口、URL 与消息大小。
- 主机不可用时，扩展继续使用现有 HTTP/WS 回环桥。

## 媒体流识别

在弹窗中开启「自动识别 HLS / DASH 媒体流」并授权站点访问后，扩展通过 `webRequest` 观察 `.m3u8` / `.mpd` 清单：

- 解析主清单与媒体清单，优先选择最高码率变体。
- 仅提交清单地址，并携带来源页面、Referer、安全请求头与文件名建议。
- 检测到 DRM、加密清单或直播清单时明确跳过并提示。
- 同一标签页与清单地址会去重，并限制识别频率与并发。

## 权限说明

- `downloads`：监听并取消原生下载。
- `contextMenus`：右键链接交给下载中心。
- `storage`：保存本地配置与一次性令牌。
- `cookies`：读取当前下载地址的 Cookie（需要另行授权的可选站点权限）。
- `alarms`：维持与本地桥的 WebSocket 重连。
- `nativeMessaging`：连接原生消息主机。
- `webRequest`：只读观察媒体清单响应，不修改请求。
- 必选主机权限仅包含本机回环地址；`http://*/*`、`https://*/*` 为可选权限，仅在用户点击授权后用于读取 Cookie 与识别媒体流。

扩展不申请 `debugger`、`webRequestBlocking`、`<all_urls>` 等宽权限，也不会把令牌放入 URL 查询串。

## 私网地址

扩展默认拒绝私网与回环下载地址。确需局域网下载时，需要在扩展中开启“允许私网与回环地址”，并在应用侧显式设置 `YUNA_DOWNLOAD_BRIDGE_ALLOW_PRIVATE=1` 后重启；应用侧默认始终拒绝私网目标以降低 SSRF 风险。
