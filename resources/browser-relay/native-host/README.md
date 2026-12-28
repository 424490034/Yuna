# Yuna 浏览器中继原生消息主机

扩展通过 Chrome 原生消息连接本机中继。原生主机读取应用发布的 `relay-endpoint.json`，把扩展消息转发到应用内的 relay WebSocket。

## 文件

- `host.mjs`：stdin/stdout 原生消息入口，使用 4 字节小端长度前缀 JSON 帧。
- `host-core.js`：帧编解码、发现文件校验与 relay 地址构造。
- `manifests/`：Chrome、Edge、Firefox 清单模板。
- `bin/win32-<arch>/yuna-browser-relay-host.exe`：Windows 可执行启动器（随包提供时优先使用）。
- `launcher.conf`：Windows 可执行启动器运行配置（`node` 与 `runAsNode`）。
- `install.ps1` / `uninstall.ps1`：Windows 当前用户注册表登记与移除。

## 安装

优先通过应用内“安装浏览器扩展”流程自动登记。手动方式：

1. 在应用内安装 side panel 扩展，记录扩展 ID（`chrome://extensions`）。
2. 打开本目录，执行 `install.ps1 -ExtensionId <扩展ID>`。
3. 在浏览器中重新加载扩展，打开侧边栏确认连接状态。

Windows 优先使用 `yuna-browser-relay-host.exe`；缺失时回退 `yuna-browser-relay-host.cmd`，部分 Chromium 版本会拒绝命令脚本。使用可执行启动器且未生成配置时，可追加 `-ExecutablePath <应用可执行文件>` 写入 `launcher.conf`。

Firefox 使用清单中的 `allowed_extensions`，Chrome/Edge 使用 `allowed_origins`。

## 发现文件

应用会在共享数据目录写入 `browser-relay/relay-endpoint.json`，内容包含动态端口、访问令牌、进程 id 与写入时间。主机只连接 `127.0.0.1`，不监听任何端口。

共享数据目录：

- 打包版默认：安装目录同级 `yuna_database`（如 `D:\yuna_prod\yuna.exe` → `D:\yuna_database`）；创建失败时回退 `%APPDATA%/Yuna`
- 开发版默认：`%APPDATA%/Yuna-dev`
- 原生消息主机还会按自身安装位置（`<userData>/browser-relay/native-host`）向上推导 `<userData>` 作为候选
- 兼容兜底：`%APPDATA%/Yuna`（macOS 为 `~/Library/Application Support/Yuna`；Linux 为 `$XDG_CONFIG_HOME/Yuna` 或 `~/.config/Yuna`）

也支持通过环境变量 `YUNA_USER_DATA_DIR` 指定。

## 会话模式

扩展可发送 `{ t: "open", cwd, extensionId, resume? }` 请求打开应用会话：

- `cwd` 支持空串与 `~`，分别落到用户主目录；目录不存在时拒绝打开。
- `resume` 必须是绝对路径且不含控制字符、URL 前缀或 `..` 越权片段，否则直接拒绝该帧。
- 会话文件不存在时回退为新建会话；超过七天未写入时按过期会话回退。
- 提供历史会话列表时按会话 `id`/路径匹配，命中后再回退为会话文件路径。
- 启动器未提供应用可执行文件时降级为中继链路，保持浏览器仍可连接。

## 安全

- 只连接本机回环地址，并校验发现文件中的进程是否存活。
- 主机不记录 relay 消息正文，只记录连接状态与错误；不输出会话路径与令牌。
- 会话路径按绝对路径与越权片段校验，畸形或越权帧直接拒绝。
- 扩展侧不再保存固定端口；令牌只存在于本机发现文件中。
