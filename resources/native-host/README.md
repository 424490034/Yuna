# Yuna 原生消息主机

浏览器扩展优先通过原生消息通道把下载交给 Yuna，通道不可用时回退到本机回环桥。

## 文件

- `host.mjs`：stdin/stdout 原生消息入口，使用 4 字节小端长度前缀 JSON 帧。
- `host-core.js`：帧编解码、来源与消息校验。
- `manifests/`：Chrome、Edge、Firefox 清单模板。
- `install.ps1` / `uninstall.ps1`：注册或移除当前用户级注册表项。

## 安装

推荐在下载中心「扩展集成」页面填写各浏览器的扩展 ID，点击安装；应用会生成清单、启动器与配置，并写入当前用户注册表。

手动方式：

1. 先在应用内完成一次安装，生成 `%APPDATA%/<应用名>/download-bridge/native-host/` 下的清单。
2. 以当前用户运行 `install.ps1`，或直接双击执行；脚本只登记已生成的清单。
3. 重新打开浏览器扩展，弹窗中应显示原生通道可用。

Firefox 需要在清单中登记扩展 ID（默认 `download-bridge@yuna.local`）；Chrome/Edge 使用 `chrome-extension://<id>/`。侧载与外部分发使用固定 ID `ogfemejcaejnmpkidbcjefgehddmfndh`，与应用打包产物 `extension-id.json` 一致；商店版本以商店条目 ID 为准。

## 安全

- 主机只接受清单中登记的扩展来源，并校验消息中的来源与浏览器启动参数一致。
- 仅转发 `ping` 与 `submit` 两类消息，单条消息不超过 1 MB。
- 只连接回环地址与固定端口，令牌与来源仍由本地桥二次校验。
- 不接受任意命令、任意文件写入或任意请求头；仅允许少量安全头与 Cookie。
- 日志不输出令牌与完整 URL。

## 平台

- Windows：写入当前用户注册表（HKCU），优先使用 `yuna-native-host.exe`；缺失时回退 `yuna-native-host.cmd` 并提示 Chromium 兼容性风险。
- macOS：清单写入 `~/Library/Application Support/<浏览器>/.../NativeMessagingHosts`，启动器为 `yuna-native-host.sh`（权限 0755）。
- Linux：Chrome/Edge 写入 `$XDG_CONFIG_HOME`（默认 `~/.config`），Firefox 写入 `~/.mozilla/native-messaging-hosts`，启动器为 `yuna-native-host.sh`（权限 0755）。
- 其他平台会返回不支持状态，扩展自动回退到本机回环桥。

`install.ps1` / `uninstall.ps1` 仅用于 Windows 注册表；macOS/Linux 由应用安装流程直接写入清单目录。
