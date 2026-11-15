# Yuna 下载中心 CLI

`yuna-download` 是 Yuna 下载中心的命令行客户端。本机模式调用主进程 nodeServer 已有的 aria2 POST 路由；远程模式通过 MDXP 兼容 JSON-RPC 连接 Headless 服务，不依赖 Electron。

- 运行环境：Node.js 22+
- 运行时依赖：无（仅使用 Node 内置 `fetch`、`readline`、`node:test`）
- 默认连接：`127.0.0.1`
- 远程连接：设备码配对 + HTTPS + 设备令牌

## 安装与运行

CLI 随 Yuna 安装包分发，打包后的目录位于应用资源目录下的 `download-cli/`：

- Windows：`<安装目录>/resources/download-cli`
- macOS / Linux：`<应用资源目录>/download-cli`

安装目录可在「下载中心 → 集成 → 下载 CLI」中查看，并可直接复制调用命令。运行环境需要 Node.js 22+：

```bash
node "<应用资源目录>/download-cli/bin/yuna-download.js" --help
node "<应用资源目录>/download-cli/bin/yuna-download.js" list
```

在仓库中开发时可直接运行：

```bash
node tools/download-cli/bin/yuna-download.js --help
```

如需全局命令，可在 CLI 目录执行：

```bash
pnpm link --global
# 或 npm link
yuna-download --help
```

也可以把 CLI 目录加入 `PATH` 后使用 `yuna-download`。Windows PowerShell 中同理，将 `~` 替换为 `$HOME` 或具体路径。

## 快速开始

```bash
# URL
yuna-download add https://example.com/file.iso --dir ~/Downloads

# 磁力链接
yuna-download add "magnet:?xt=urn:btih:..." --dir ~/Downloads

# 本地种子文件
yuna-download add ./ubuntu.torrent --dir ~/Downloads

# 查看任务
yuna-download list
yuna-download list --status active

# 查看单个任务详情
yuna-download status <gid>

# 流式统计（NDJSON）
yuna-download watch --stats
yuna-download watch --stats --interval 500 --duration 10000

# 暂停 / 恢复 / 移除
yuna-download pause <gid>
yuna-download resume <gid>
yuna-download remove <gid>
```

## 配置

默认配置文件：`~/.yuna-download-cli.json`

```json
{
  "host": "127.0.0.1",
  "port": 14520,
  "token": "可选的本地 token",
  "endpointFile": "C:/Users/you/AppData/Roaming/Yuna/aria2/cli-endpoint.json"
}
```

所有字段都是可选的。建议将配置文件权限收紧：

```bash
chmod 600 ~/.yuna-download-cli.json
```

Windows 上无法通过文件 mode 判断 ACL，CLI 在使用配置文件 token 时会给出通用权限提示。

### 环境变量

| 变量 | 作用 |
| --- | --- |
| `YUNA_DOWNLOAD_HOST` | 服务主机，仅允许本机回环地址 |
| `YUNA_DOWNLOAD_PORT` | 服务端口 |
| `YUNA_DOWNLOAD_TOKEN` | 访问 token |
| `YUNA_DOWNLOAD_CONFIG` | 用户配置文件路径 |
| `YUNA_DOWNLOAD_ENDPOINT_FILE` | 应用约定 endpoint 文件路径 |
| `YUNA_DOWNLOAD_TIMEOUT` | 请求超时毫秒数 |
| `YUNA_DOWNLOAD_PROTOCOL` | `http` 或 `https` |
| `YUNA_USER_DATA` | 额外指定应用 userData 目录 |

### endpoint 发现顺序

CLI 按以下顺序解析连接信息，先命中的来源优先：

1. 命令行参数（`--host` / `--port` / `--token` / `--endpoint-file`）
2. 环境变量
3. 用户配置文件 `~/.yuna-download-cli.json`
4. 应用约定文件 `<userData>/aria2/cli-endpoint.json`
5. 应用 electron-store 配置 `<userData>/config.json` 中的 `LOCAL_SERVE_PORT` / `TOKEN`
6. 调试就绪文件 `node_modules/.cache/yuna-debug/ready.json` 中的 `servePort`
7. 默认端口 `14520`（生产）与 `13114`（开发）

`<userData>` 会自动尝试平台常见目录（Windows 的 `%APPDATA%/Yuna`、macOS 的 `~/Library/Application Support/Yuna`、Linux 的 `~/.config/Yuna` 等）。

Yuna 启动并成功监听 nodeServer 后会生成 `<userData>/aria2/cli-endpoint.json`：

```json
{
  "port": 14520,
  "token": "",
  "pid": 12345,
  "updatedAt": "2026-11-13T10:00:00.000Z"
}
```

- 文件中的端口与 token 来自 nodeServer 实际运行值，token 未配置时为空字符串。
- 文件权限在 POSIX 上为 `0600`；Windows 无法通过 mode 设置 ACL，文件继承 `%APPDATA%` 目录的 DACL，请确保仅当前用户可读。
- 应用退出或服务停止时会删除该文件，避免 CLI 读取失效端口。
- 即使 endpoint 文件不存在，CLI 仍会回退到 electron-store 配置、调试就绪文件和默认端口。

## 命令

### add

```bash
yuna-download add <source...> [--dir <path>] [--out <name>...] [--duplicate-policy <policy>]
```

- 支持 URL、`magnet:?` 磁力链接、`.torrent` 文件。
- URL 使用 `addUri` 路由，磁力链接和种子文件使用 `addTorrent` 路由。
- `--out` 仅适用于 URL，且数量必须与 URL 数量一致。
- `--duplicate-policy` 可选值：`reuse`、`create-copy`、`use-existing`。

### list

```bash
yuna-download list [--status <all|active|waiting|stopped>] [--json]
```

`all` 会并行读取活动、等待、已停止三个列表并合并展示。

### status

```bash
yuna-download status <gid...>
```

输出任务详情 JSON。

### watch

```bash
yuna-download watch --stats [--interval <ms>] [--duration <ms>] [--once]
```

`--stats` 必填。输出活动与等待/暂停任务的统计流，每行一个 JSON 对象（NDJSON）：

```json
{"type":"stats","ts":"2026-11-13T10:00:00.000Z","count":1,"tasks":[{"gid":"...","status":"active","progress":25,"totalLength":100,"completedLength":25,"downloadSpeed":1024,"uploadSpeed":0,"name":"file.iso"}]}
```

### pause / resume / remove

```bash
yuna-download pause <gid...>
yuna-download resume <gid...>
yuna-download remove <gid...>
```

支持一次操作多个 GID。任一任务失败时仍会继续处理其余任务，最终退出码非 0。

## Headless 与远程模式

Headless 服务通过 MDXP 兼容 JSON-RPC 暴露任务能力。首次连接使用设备码配对：

```bash
# 远程配对，成功后 host/port/protocol/token 写入 ~/.yuna-download-cli.json
yuna-download pair --remote --host nas.local --port 17800

# 配对后直接使用
yuna-download list --remote --host nas.local --port 17800
yuna-download add https://example.com/file.zip --remote --host nas.local --port 17800
yuna-download watch --stats --remote --host nas.local --port 17800
```

远程模式默认使用 HTTPS 并自动启用 `--mdxp`。如确需明文 HTTP，必须显式增加 `--allow-insecure`。也可以在用户配置中保存连接信息，避免每次传入。

MDXP 支持的方法：

- `yuna/initialize`
- `system/ping`
- `download/add`（URL / magnet）
- `task/list`、`task/get`
- `task/pause`、`task/resume`、`task/remove`
- `stats/get`、`engine/status`

`watch --stats` 在 MDXP 模式下轮询真实任务列表；SSE 事件流由服务端 `/mdxp/events` 提供，供其他客户端集成。

## 安全说明

- 默认仅允许连接 `127.0.0.1`、`localhost`、`::1`；远程地址必须显式 `--remote`。
- 远程模式默认 HTTPS；明文 HTTP 必须显式 `--allow-insecure`。
- token 只放在请求头，不进入 URL。
- 推荐通过设备码配对、环境变量、`--token-stdin` 或配置文件提供 token。
- 如果使用 `--token <token>`，CLI 会在 stderr 提示该参数可能被 shell 历史记录。
- 使用配置文件或 endpoint/store 文件中的 token 时，CLI 会检查文件权限并给出提示。
- 应用生成的 endpoint 文件使用 `0600` 权限；Windows 上仅能继承父目录 ACL，CLI 会给出通用提示。
- token 不会写入日志、URL 或协议链接；endpoint 发现只读取本机文件。

## 退出码

| 退出码 | 含义 |
| --- | --- |
| 0 | 成功 |
| 2 | 参数或用法错误 |
| 3 | 配置文件错误 |
| 4 | 连接失败、超时或网络错误 |
| 5 | 服务端/API 错误，或批量操作部分失败 |
| 6 | endpoint 安全校验失败（非本机地址） |
| 7 | 下载源或种子文件错误 |
| 130 | 收到中断信号 |

错误输出格式：

```text
error [CODE]: 可读错误信息
```

## 测试

```bash
cd tools/download-cli
node --test
```

测试覆盖：

- 参数解析与命令选项校验
- endpoint 发现优先级、默认端口与非本机地址拒绝
- HTTP 请求成功、错误码映射、超时与连接拒绝
- watch NDJSON 结构与 `--once` 行为
- 种子文件/磁力链接识别
- token stdin 与配置文件权限提示

## 限制

- 远程模式默认 HTTPS；明文 HTTP 必须显式 `--allow-insecure`。
- MDXP 模式暂不支持 `.torrent` 文件，请使用 URL 或磁力链接。
- `watch --stats` 只统计活动与等待/暂停任务，不包含已完成/已失败任务。
- `--out` 仅支持 URL；种子任务的文件名由 aria2 处理。
- 本机回环默认免密；远程绑定必须使用操作员令牌或设备令牌。
