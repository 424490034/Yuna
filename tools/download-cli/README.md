# Yuna 下载中心 CLI

`yuna-download` 是 Yuna 下载中心的命令行客户端。本机模式调用主进程 nodeServer 已有的 aria2 POST 路由；远程模式通过 Yuna 自有 MDXP JSON-RPC 连接 Yuna Headless 服务，不依赖 Electron，也不承诺对接其他下载器的客户端或服务端协议。

- 运行环境：Node.js 22+
- 运行时依赖：无（仅使用 Node 内置 `fetch`、`readline`、`node:test`）
- 默认连接：`127.0.0.1`
- 远程连接：设备码配对 + HTTPS + 设备令牌

## 安装与运行

### 随 Yuna 安装包分发

CLI 随 Yuna 安装包分发，打包后的目录位于应用资源目录下的 `download-cli/`：

- Windows：`<安装目录>/resources/download-cli`
- macOS / Linux：`<应用资源目录>/download-cli`

安装目录可在「下载中心 → 集成 → 下载 CLI」中查看，并可直接复制调用命令。运行环境需要 Node.js 22+：

```bash
node "<应用资源目录>/download-cli/bin/yuna-download.js" --help
node "<应用资源目录>/download-cli/bin/yuna-download.js" list
```

### 从 npm 安装

`yuna-download-cli` 已按可发布包组织；以下命令在包发布到 npm 后可用：

```bash
npm install -g yuna-download-cli
yuna-download --help
```

当前仓库版本尚未发布到任何包仓库，请以实际发布状态为准。

### 从 tarball 安装

不依赖包仓库，可在 CLI 目录生成本地 tarball 后安装：

```bash
cd tools/download-cli
npm pack
# 将 <version> 替换为 npm pack 输出的版本号
npm install -g ./yuna-download-cli-<version>.tgz
yuna-download --version
```

`npm pack` 产物只包含 `bin/`、`src/`、`README.md`、`CHANGELOG.md`、`LICENSE` 和 `package.json`，不会包含测试或临时文件。

### 源码本地运行

在仓库中开发时可直接运行：

```bash
node tools/download-cli/bin/yuna-download.js --help
```

如需本地全局命令，可直接执行一键安装命令：

```bash
node tools/download-cli/bin/yuna-download.js install
# 确认输出后执行全局链接
node tools/download-cli/bin/yuna-download.js install --apply
# 指定包管理器
node tools/download-cli/bin/yuna-download.js install --apply --manager npm
```

`install` 会探测当前 shell（Windows PowerShell/CMD、bash/zsh 等）并输出对应命令；默认只打印安全步骤，加 `--apply` 才会在 CLI 目录执行 `pnpm link --global` 或 `npm link --global`。命令不会覆盖或重写 `PATH`，仅在需要时提示当前会话如何追加全局可执行目录。

也可以手动在 CLI 目录执行：

```bash
pnpm link --global
# 或 npm link
yuna-download --help
```

也可以把 CLI 目录加入 `PATH` 后使用 `yuna-download`。Windows PowerShell 中同理，将 `~` 替换为 `$HOME` 或具体路径。

## 运行环境与版本策略

### Node.js 兼容矩阵

| Node.js 版本 | 状态 |
| --- | --- |
| 22.x LTS | 支持，`engines.node` 的最低下限 |
| 24.x LTS | 支持，当前仓库验证环境 |
| 26.x 及以上 | 尚未验证，升级前请先运行 `node --test` |
| 23.x / 25.x 等非 LTS | 不承诺支持 |
| 22 以下 | 不支持，入口会直接提示并退出 |

`bin/yuna-download.js` 在启动时会检查主版本号，低于 22 时输出 `NODE_VERSION` 错误并返回退出码 2。

### 版本策略

CLI 遵循语义化版本（SemVer），版本号同时出现在 `package.json` 的 `version` 与 `src/constants.js` 的 `CLI_VERSION` 中，两者必须保持一致：

- 主版本：不兼容变更，例如参数、退出码、配置格式或远程协议语义变化。
- 次版本：向后兼容新增，例如新增命令、选项或远程方法。
- 补丁版本：向后兼容修复，例如缺陷修复、文档与性能改进。

发布前建议执行：

```bash
cd tools/download-cli
npm run check:release
npm run check
npm test
npm pack --dry-run
```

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

### pair

```bash
# 设备码配对，成功后写入 host/port/protocol/token
yuna-download pair --remote --host nas.local --port 17800

# 管理员查看待批准配对请求
yuna-download pair pending --remote --host nas.local --port 17800 --token <token>

# 管理员批准或拒绝配对请求
yuna-download pair approve <requestId> --remote --host nas.local --port 17800 --token <token>
yuna-download pair deny <requestId> --remote --host nas.local --port 17800 --token <token>
```

`pair pending`、`pair approve`、`pair deny` 调用 Headless `/api/auth/pair/*` 接口，必须提供操作员或管理员令牌。`pending` 输出 `requestId`、`userCode`、客户端名称与有效期；批准后客户端仍需按配对轮询获取令牌。加 `--json` 可输出结构化结果。

### install

```bash
yuna-download install
yuna-download install --apply
yuna-download install --json
```

探测 Windows PowerShell/CMD 与 bash/zsh 等 shell，输出当前环境适用的安装步骤。默认不执行任何命令；`--apply` 在当前 CLI 目录执行 `pnpm link --global` 或 `npm link --global`，不会覆盖 `PATH`。

## Headless 与远程模式

Headless 服务通过 Yuna 自有 MDXP JSON-RPC 暴露任务能力。首次连接使用设备码配对：

```bash
# 远程配对，成功后 host/port/protocol/token 写入 ~/.yuna-download-cli.json
yuna-download pair --remote --host nas.local --port 17800

# 添加任务（URL / 磁力 / 本地 .torrent）
yuna-download add https://example.com/file.zip --remote --host nas.local --port 17800
yuna-download add "magnet:?xt=urn:btih:..." --remote --host nas.local --port 17800
yuna-download add ./ubuntu.torrent --dir /downloads --remote --host nas.local --port 17800

# 查询任务
yuna-download list --remote --host nas.local --port 17800
yuna-download list --status active --remote --host nas.local --port 17800
yuna-download status <gid> --remote --host nas.local --port 17800

# 暂停 / 恢复 / 删除任务
yuna-download pause <gid> --remote --host nas.local --port 17800
yuna-download resume <gid> --remote --host nas.local --port 17800
yuna-download remove <gid> --remote --host nas.local --port 17800

# 流式统计
yuna-download watch --stats --remote --host nas.local --port 17800
```

远程模式默认使用 HTTPS 并自动启用 `--mdxp`。如确需明文 HTTP，必须显式增加 `--allow-insecure`。也可以在用户配置中保存连接信息，避免每次传入。远程模式支持 URL、磁力链接和 `.torrent` 文件；`.torrent` 会读取为 base64 后通过 MDXP `download/add` 的 `torrent` 字段提交，单文件受服务端 MDXP JSON 体积上限约束。

MDXP 支持的方法：

- `yuna/initialize`（固定握手方法，不提供其他生态的初始化别名）
- `system/ping`
- `download/add`（URL / magnet / base64 torrent）
- `task/list`、`task/get`
- `task/pause`、`task/resume`、`task/remove`
- `stats/get`、`engine/status`

`watch --stats` 在 MDXP 模式下轮询真实任务列表；SSE 事件流由服务端 `/mdxp/events` 提供，供其他客户端集成。未知方法统一返回 JSON-RPC `-32601`（方法不存在），不会回退到外部生态的方法名。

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
- 种子文件/磁力链接识别与远程 MDXP `.torrent` 提交
- 配对 `pending` / `approve` / `deny` 与认证失败错误码
- `install` shell 探测、安装计划与 `--apply` 行为
- token stdin 与配置文件权限提示

## 限制

- 远程模式默认 HTTPS；明文 HTTP 必须显式 `--allow-insecure`。
- MDXP 模式支持 `.torrent` 文件，单个文件受服务端 MDXP JSON 体积上限约束。
- `watch --stats` 只统计活动与等待/暂停任务，不包含已完成/已失败任务。
- `--out` 仅支持 URL；种子任务的文件名由 aria2 处理。
- 本机回环默认免密；远程绑定必须使用操作员令牌或设备令牌。
- 生态边界：CLI 只对接 Yuna 桌面 nodeServer 与 Yuna Headless MDXP，不提供外部下载器 API 兼容模式。
