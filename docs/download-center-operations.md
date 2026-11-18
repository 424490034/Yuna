# 下载中心安装、部署与运维手册

> 适用任务：`DC-MIG-106` 安装、部署与运维手册。
> 相关章节：[`docs/headless-server.md`](./headless-server.md) 的「4. 配置项」「5. 安全模型」「6. 运行与测试」「7. NAS 部署骨架」「8. 已知限制与下一阶段」；[`docs/download-center-migration-backlog.md`](./download-center-migration-backlog.md) 的「3. P0：阻断交付」「6. P1：交付工程、发布与运维」「9. 范围外（按已确认口径）」。
> 发布物料与合规检查见 [`docs/download-center-release.md`](./download-center-release.md)。

## 1. 交付形态与选择

| 形态 | 适用场景 | 入口 |
| --- | --- | --- |
| 桌面安装包 | 个人电脑使用完整下载中心 | Windows NSIS、macOS DMG、Linux AppImage |
| Headless Docker | 服务器或 NAS 上长期运行，通过浏览器访问 | `Dockerfile`、`docker-compose.yml` |
| 群晖 DSM 原生包 | 群晖套件中心安装，走 DSM 网关 | `deploy/nas/synology/` |
| fnOS 原生应用 | fnOS 应用方式安装，走 fnOS 网关 | `deploy/nas/fnos/` |

选择建议：

- 只在个人电脑使用、需要浏览器扩展与桌面集成时选桌面安装包。
- 需要 7×24 运行、多人访问或远程管理时选 Headless Docker。
- 已经在群晖或 fnOS 上统一管理服务时选对应 NAS 原生包；两者目前为骨架，真实设备验证边界见第 4 节。

## 2. 桌面安装

### 2.1 构建产物

```bash
pnpm install --frozen-lockfile

# 按目标平台选择执行
pnpm run package:win
pnpm run package:mac
pnpm run package:linux
```

- 产物位于 `release/build/`。
- Windows 文件名固定为 `Yuna_Setup_<version>.exe`；macOS 与 Linux 使用 electron-builder 默认命名，以实际文件为准。
- macOS 包需在 macOS 上生成；其余目标建议在对应系统构建。
- 只做资源检查而不打包时使用 `pnpm run package:preflight -- --win --x64`。
- 打包前校验协议、文件关联、NSIS 与额外资源：`pnpm run verify:desktop-package`；该命令只校验 `package.json` 配置，不替代干净系统安装/卸载验收。
- 当前未配置代码签名与公证；生产分发前需完成签名，详见 [`docs/download-center-release.md`](./download-center-release.md) 第 8 节。

### 2.2 Windows

1. 运行 `Yuna_Setup_<version>.exe`，按向导选择安装目录。
2. 安装程序为 `perMachine` 模式，需要管理员权限；安装界面语言为简体中文，并展示 `assets/license.zh_CN.rtf`。
3. 安装完成后从开始菜单或桌面快捷方式启动。
4. 安装程序注册 `magnet:`、`yuna:` 协议，以及 `.torrent`、`.yuna-workspace` 文件关联。
5. 卸载通过「设置 → 应用 → 已安装的应用」执行。卸载默认不会删除 `%APPDATA%\Yuna`，需要彻底清理时手动删除该目录。

### 2.3 macOS

1. 打开 DMG，把 Yuna 拖入「应用程序」。
2. 当前 `mac.notarize=false` 且未配置签名，Gatekeeper 会拦截首次启动；发布方完成签名与公证前，不建议用于生产分发。
3. 卸载为退出应用后把 Yuna 从「应用程序」移到废纸篓；用户数据仍保留在 `~/Library/Application Support/Yuna`。

### 2.4 Linux

```bash
chmod +x Yuna-<version>.AppImage
./Yuna-<version>.AppImage
```

- 若系统无法挂载 AppImage，可使用 AppImage 自带的 `--appimage-extract-and-run` 运行方式；具体可用性以发行版与 FUSE 状态为准。
- 桌面文件关联包含 `.torrent`、`magnet:` 与 `yuna:`。
- 卸载为删除 AppImage 文件；用户数据保留在 `~/.config/Yuna`。

### 2.5 首次使用检查

1. 打开下载中心，确认引擎状态正常。
2. 在设置中确认下载目录可写。
3. 新建一个磁力链接或 HTTP 直链任务，确认任务进入等待或下载状态。
4. 暂停、恢复、删除任务各执行一次，确认状态与界面一致。

桌面端数据路径：

| 平台 | userData | 日志 |
| --- | --- | --- |
| Windows | `%APPDATA%\Yuna`（开发实例 `%APPDATA%\Yuna-dev`） | `%APPDATA%\Yuna\logs` |
| macOS | `~/Library/Application Support/Yuna` | `~/Library/Logs/Yuna` |
| Linux | `~/.config/Yuna` | `~/.config/Yuna/logs` |

下载中心主要文件：

- `yuan-system.json`：引擎与系统配置。
- `yuan-user.json`：界面与用户设置。
- `aria2/`：GeoIP、NAT 诊断、Tracker 状态、CLI 端点等数据。
- `download-plugins/`：插件市场源与缓存。
- 下载文件默认写入系统下载目录，新建任务时可改到其他可写目录。

### 2.6 便携模式与数据目录切换

桌面端支持在启动前把 userData 重定向到自定义目录，用于 U 盘、移动硬盘或独立测试环境。目录决策发生在 Electron app ready 之前，优先顺序固定为：

| 优先级 | 来源 | 说明 |
| --- | --- | --- |
| 1 | `YUNA_DEBUG_USER_DATA` | 调试脚本专用，出现时覆盖便携设置 |
| 2 | `YUNA_PORTABLE_DIR` | 便携数据目录环境变量 |
| 3 | `--portable` / `--portable=<path>` | 便携模式启动参数 |
| 4 | 默认目录 | 开发态 `%APPDATA%\Yuna-dev` 等独立目录；打包态保持 Electron 默认 userData |

路径规则：

- 打包态未提供路径时使用可执行文件同级 `data` 目录；开发态使用项目根 `portable-data`。
- 相对路径在打包态基于可执行文件目录解析，在开发态基于项目根目录解析。
- 绝对路径按原值使用；`YUNA_PORTABLE_DIR` 为空或空白时视为未设置，继续检查启动参数。
- `--portable` 不消费后续参数，路径必须写成 `--portable=<path>` 或 `--portable=`；后者等价于未指定路径。
- `--portable` 与 `--portable=<path>` 重复出现时以最后一个为准。

示例（Windows PowerShell）：

```powershell
$env:YUNA_PORTABLE_DIR = "D:\YunaData"
.\Yuna.exe

.\Yuna.exe --portable=D:\YunaData
.\Yuna.exe --portable
```

示例（macOS / Linux）：

```bash
YUNA_PORTABLE_DIR=/media/usb/yuna-data ./Yuna-<version>.AppImage
./Yuna-<version>.AppImage --portable=/media/usb/yuna-data
./Yuna-<version>.AppImage --portable
```

切换与备份边界：

- **切换数据目录不会自动复制旧数据。** 新目录为空时以全新配置启动，旧目录保持原样；需要沿用旧配置时先退出应用，再手动复制整个旧 userData 目录到新目录。
- 备份前必须先完全退出应用，避免复制到写入中的数据库、会话或锁文件。
- 便携目录包含单实例锁；同一个便携目录同一时间只应运行一个实例。不同便携目录可以并行启动，但下载目录可能相同，需自行避免任务互相覆盖。
- 便携模式只改变 userData，不迁移下载文件、`Yuna Files` 文档目录或系统下载目录中的内容。
- macOS 打包态的“可执行文件同级”位于 `.app` 包内部，通常只读，应显式传入可写的 `YUNA_PORTABLE_DIR` 或 `--portable=<path>`。

未验证边界：

- 真实打包产物在 U 盘、只读介质、跨平台文件系统上的启动与写权限。
- 手动复制旧 userData 后不同版本的配置兼容性。
- 多个便携实例共享同一下载目录时的任务冲突。

### 2.7 浏览器扩展支持范围

| 浏览器 | 当前支持 | 使用方式 |
| --- | --- | --- |
| Chrome | 支持 | 扩展管理页加载 `manifest.chrome.json` 目录，或安装 `package:extension` 产物 |
| Edge | 支持 | 同 Chrome，加载 `manifest.chrome.json` 目录 |
| Firefox | 支持 | `about:debugging` 临时载入，或安装 AMO 签名版本 |
| Safari | **不支持** | 无 Xcode 工程、无 App Store 包，不提供安装与配对流程 |

- 原生消息主机只写入 Chrome、Edge、Firefox 的清单目录，不包含 Safari。
- 远程扩展桥只接受 Chromium 与 Firefox 来源格式，未登记 Safari 来源。
- Safari 不在本次验收范围；未来接入所需工作见 [`resources/safari-web-extension/README.md`](../resources/safari-web-extension/README.md)，发布口径见 [`docs/download-center-release.md`](./download-center-release.md) 第 1.1 节。
- 排障时不要把 Safari 扩展缺失归因于安装失败：当前交付本身不提供该产物。

## 3. Headless Docker

### 3.1 前置条件

- Docker Engine 与 Compose v2。
- 主机端口 `17800` 可用。
- 下载目录与服务端数据目录所在磁盘有足够空间。
- 不需要对外开放 aria2 的 `6800`；该端口只在 compose 内部网络使用。

### 3.2 配置密钥

```bash
cp .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

执行两次，分别填入 `.env` 的 `ARIA2_SECRET` 与 `YUNA_AUTH_TOKEN`。不要使用 `.env.example` 中的示例值，不要把 `.env` 提交到仓库。

Compose 实际读取的变量：

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `ARIA2_SECRET` | 是 | aria2 RPC 密钥，同时传给 `aria2` 与 `server` |
| `YUNA_AUTH_TOKEN` | 是 | Web UI 与 API 的操作员令牌 |
| `ARIA2_MAX_CONCURRENT_DOWNLOADS` | 否 | 默认 `5` |
| `YUNA_ALLOW_INSECURE_PUBLIC` | 否 | 默认 `0`；内网明文直连才临时设为 `1` |

`.env.example` 中其余 `YUNA_*` 是直接运行服务的配置，compose 不会自动注入。

### 3.3 启动与停止

```bash
# 构建并后台启动
docker compose up --build -d

# 查看状态（等待健康检查变绿）
docker compose ps

# 跟踪日志
docker compose logs -f --tail=200 server aria2

# 停止并删除容器，保留 bind mount 数据
docker compose down
```

- `aria2` 与 `server` 两个服务共用 `./downloads`。
- `aria2` 的会话写入 `./data/aria2/aria2.session`。
- `server` 的设置、历史、令牌、插件等写入 `./data/server/`。
- 两个服务都启用 `read_only` 根文件系统、`cap_drop: ALL`、`no-new-privileges`，仅 `/tmp` 为 tmpfs。

### 3.4 访问与健康检查

```bash
# 存活探针：进程存活即 200
curl -fsS http://127.0.0.1:17800/api/health/live

# 就绪探针：aria2 可达且服务未关闭才 200，否则 503
curl -fsS http://127.0.0.1:17800/api/health/ready

# 综合健康信息
curl -fsS http://127.0.0.1:17800/api/health
```

- 浏览器打开 `http://<主机地址>:17800`，输入 `YUNA_AUTH_TOKEN`。
- API 调用使用 `Authorization: Bearer $YUNA_AUTH_TOKEN`。
- Compose 健康检查与 `Dockerfile` 的 `HEALTHCHECK` 使用相同探测逻辑；两者均为间隔 30 秒、超时 5 秒、重试 3 次，`Dockerfile` 额外设置 20 秒启动宽限。

### 3.5 目录权限与运行用户

镜像默认以 `node` 用户运行，通常对应 UID/GID `1000:1000`。如果宿主目录归属不匹配，容器会因 `EACCES` 无法写入。

```bash
# 确认容器实际运行用户
docker compose exec server id

# 建立目录并调整为运行用户
mkdir -p downloads data/aria2 data/server
sudo chown -R 1000:1000 downloads data/aria2 data/server
```

若宿主要求其他 UID/GID，在 `docker-compose.yml` 或本地 override 中为 `server` 与 `aria2` 都增加：

```yaml
    user: "<uid>:<gid>"
```

Windows 上的 Docker Desktop 通常由虚拟化层处理权限，不需要手动 `chown`。

### 3.6 媒体合并与 FFmpeg

Docker 镜像未安装 FFmpeg。未提供 FFmpeg 时，媒体下载会返回 `MEDIA_FFMPEG_MISSING`。

可在不修改仓库文件的情况下增加 `docker-compose.override.yml`：

```yaml
services:
  server:
    environment:
      YUNA_FFMPEG_PATH: /usr/local/bin/ffmpeg
    volumes:
      - ./data/server/bin/ffmpeg:/usr/local/bin/ffmpeg:ro
```

把与平台架构匹配的 FFmpeg 可执行文件放到 `./data/server/bin/ffmpeg` 后重新 `docker compose up -d`。也可以自行扩展镜像安装 FFmpeg；`ffprobe` 需求见 `docs/headless-server.md` 的媒体章节。

### 3.7 升级与回滚

```bash
# 1. 按第 7 节完成停机备份
# 2. 保留当前镜像，便于回滚
docker tag yuna-headless-server:local yuna-headless-server:pre-$(date +%Y%m%d-%H%M%S)

# 3. 重新构建并启动
docker compose build --pull
docker compose up -d
```

回滚时把升级前镜像重新标记为 compose 使用的标签，再启动：

```bash
docker tag yuna-headless-server:pre-<时间戳> yuna-headless-server:local
docker compose up -d --force-recreate
```

- 当前没有跨版本数据目录迁移与镜像版本校验；升级前必须备份 `data/` 与 `downloads/`。
- 回滚到旧版本时不要混用新版本写入的数据目录。

### 3.8 残留清理

Headless 在启动完成、定时周期以及关闭前执行残留清理；关闭前最多等待 1.5 秒，超时不影响进程退出。

| 目标 | 规则 | 安全边界 |
| --- | --- | --- |
| 媒体临时目录 | 删除超过保留期的 `yuna-headless-media-*` 目录 | 仅扫描系统临时目录，跳过符号链接与未结束任务的临时目录 |
| `.aria2` 控制文件 | 删除超过保留期且未被活动/等待/暂停/错误任务引用的控制文件 | 仅扫描 `YUNA_ALLOWED_DIRS`，校验真实路径在根目录内，跳过符号链接 |
| 轮转日志 | 删除超过保留期的 `*.log.N`，保留当前日志与最新一份轮转 | 仅限 `YUNA_LOG_FILE` 所在目录 |
| 插件包 | 删除未被安装记录引用且超过保留期的版本目录与 `.staging` 残留 | 仅限 `YUNA_DATA_DIR/plugins`，跳过符号链接 |

```bash
# 清理规则：开关 / 保留天数 / 定时间隔（毫秒）
YUNA_CLEANUP_ENABLED=true
YUNA_CLEANUP_RETENTION_DAYS=7
YUNA_CLEANUP_INTERVAL_MS=21600000
```

- 默认开启，保留 7 天，每 6 小时执行一次；设置为 `false` 时启动、定时与关闭前均跳过。
- 清理前会读取 aria2 活动、等待、暂停与错误任务；查询失败时跳过 `.aria2` 清理，其余目标继续，并在日志中输出失败摘要。
- 每次执行输出一条摘要日志，包含触发方式、删除数量、跳过数量、失败数量与释放字节数。
- 已完成文件、最近文件、活动任务文件不会被删除；清理失败只记录日志，不阻断服务主流程。

## 4. 群晖与 fnOS

### 4.1 群晖 DSM

详细边界见 [`deploy/nas/synology/README.md`](../deploy/nas/synology/README.md)。

1. 构建服务端：`pnpm run server:build`。
2. 把 `dist-server` 放入 `/var/packages/yuna/target/server/`，把内置 Node 放入 `/var/packages/yuna/target/runtime/bin/node`。
3. 按实际版本与架构替换 `deploy/nas/synology/INFO` 中的 `@VERSION@`、`@ARCH@`、`@CHECKSUM@`。
4. 在仓库根目录准备授权目录：

   ```bash
   sudo cp deploy/nas/synology/directories.sample.json /var/packages/yuna/var/directories.json
   ```

   把 `roots` 改成实际共享目录，只允许 `/volume<数字>/<共享目录>` 形式。
5. 在 Package Center 手动安装并启动，打开 DSM 桌面入口访问 `/yuna/`。
6. 健康检查：

   ```bash
   curl --unix-socket /var/packages/yuna/var/web.sock http://localhost/api/health
   ```

7. 权限检查：

   ```bash
   ls -l /var/packages/yuna/var/web.sock
   ```

   期望归属 `yuna:http`、权限 `0660`；服务不能以 root 启动。DSM 共享文件夹需授予 `yuna` 账号读写权限。

8. 网关必须注入 `x-yuna-dsm-remote-addr`、`x-yuna-dsm-server-addr`、`x-yuna-dsm-server-port`、`x-yuna-dsm-scheme`；缺少任一请求头会返回 401/403。

未验证边界：

- 真实 DSM 的 SCGI 字段、会话 Cookie 过期、File Station ACL 需实机确认。
- 卷掉线、共享目录替换、账号降权、DSM 升级后的网关兼容性需真机演练。
- Web UI 子路径静态资源在当前骨架中未适配。

### 4.2 fnOS

详细边界见 [`deploy/nas/fnos/README.md`](../deploy/nas/fnos/README.md)。

1. 构建服务端：`pnpm run server:build`。
2. 把 `dist-server` 放入 `${TRIM_APPDEST}/server`，把内置 Node 放入 `${TRIM_APPDEST}/runtime/bin/node`。
3. 按构建结果替换 `deploy/nas/fnos/manifest` 的版本与平台占位符。
4. 安装后由 fnOS 生命周期脚本启动；`cmd/main` 只接受 `start`、`stop`、`status`。
5. 健康检查：

   ```bash
   curl --unix-socket "${TRIM_APPDEST}/app.sock" http://localhost/api/health
   ```

6. 权限检查：

   ```bash
   ls -l "${TRIM_APPDEST}/app.sock"
   ```

   期望仅包账号可访问；网关需注入 `x-trim-userid`、`x-trim-username`、`x-trim-isadmin`。

未验证边界：

- fnOS 网关头、共享目录查询与 ACL 接口字段需实机确认。
- 账号锁定/降权、共享目录移除、升级后的套接字权限需真机演练。
- 应用市场发布与跨架构原生包验证不在当前骨架范围。

### 4.3 NAS 通用约束

- NAS 模式使用 `YUNA_AUTH_MODE=synology` 或 `fnos`，只监听约定 Unix 套接字，不接受 TCP 连接。
- 平台网关负责 TLS 终止；NAS 模式禁止配置 `YUNA_TLS_*`。
- 文件浏览、删除与任务输出校验都要求目标位于授权根目录内，拒绝 `..`、符号链接与跨卷路径。
- 平台身份或 ACL 校验失败时直接拒绝，不回退为匿名访问。

## 5. TLS 与反向代理

### 5.1 内置 TLS

直接运行服务时，同时设置证书与私钥即可启用 HTTPS。以下为 POSIX shell；Windows PowerShell 使用 `$env:变量名="值"`：

```bash
export YUNA_SERVER_HOST=0.0.0.0
export YUNA_TLS_CERT_FILE=/path/to/fullchain.pem
export YUNA_TLS_KEY_FILE=/path/to/privkey.pem
node dist-server/server/index.js
```

Compose 默认未透传 `YUNA_TLS_*`。使用内置 TLS 时增加本地 override：

```yaml
services:
  server:
    environment:
      YUNA_TLS_CERT_FILE: /config/tls/fullchain.pem
      YUNA_TLS_KEY_FILE: /config/tls/privkey.pem
    volumes:
      - ./data/server/tls:/config/tls:ro
```

把证书放到 `./data/server/tls/` 后重新 `docker compose up -d`。

约束：

- 证书与私钥必须同时配置，启动时校验两者匹配。
- 不提供忽略证书错误的开关。
- 非回环绑定必须启用 TLS、声明可信反向代理，或显式设置 `YUNA_ALLOW_INSECURE_PUBLIC=1`，否则启动被拒绝。
- TLS 下会话 Cookie 默认 `Secure`，HSTS 仅在 TLS 请求下返回。

### 5.2 反向代理

推荐做法：让服务端只监听回环地址，由反向代理终止 TLS。先把 `docker-compose.yml` 中 `server` 的端口映射改为只绑定回环：

```yaml
    ports:
      - "127.0.0.1:17800:17800"
```

再增加 `docker-compose.override.yml`，声明可信反向代理：

```yaml
services:
  server:
    environment:
      YUNA_TRUST_PROXY: "1"
```

Compose 会对 `ports` 序列做追加而不是替换；不要同时保留 `17800:17800` 与 `127.0.0.1:17800:17800`，否则可能继续对外开放或端口冲突。

Nginx 示例（域名与证书路径为占位，需替换）：

```nginx
server {
    listen 443 ssl;
    server_name download.example.com;

    ssl_certificate     /etc/ssl/certs/download.example.com.pem;
    ssl_certificate_key /etc/ssl/private/download.example.com.key;

    client_max_body_size 100m;

    location / {
        proxy_pass http://127.0.0.1:17800;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # 任务事件 SSE 与 WebSocket 需要长连接
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_buffering off;
        proxy_read_timeout 3600s;
    }
}
```

验证：

```bash
curl -I https://download.example.com/
curl -fsS https://download.example.com/api/health/ready
```

注意：

- `YUNA_TRUST_PROXY` 可设为 `1` 或回环地址列表；只信任实际部署的反向代理。
- 不要把 aria2 的 `6800` 暴露到公网。
- 若反向代理与服务端不在同一台机器，需显式绑定内网地址并限制防火墙来源；同时保留 TLS 或可信代理声明。
- 反向代理终止 TLS 时，不要把 `YUNA_ALLOW_INSECURE_PUBLIC` 当作常规配置。

## 6. 权限与 owner

### 6.1 角色

| 角色 | 管理面（设置、Tracker、NAT、GeoIP、限速、插件） | 任务与媒体 |
| --- | --- | --- |
| operator / admin | 允许 | 可跨账号查看与管理 |
| downloader | 拒绝 | 只能管理自己的任务与媒体 |
| viewer | 拒绝 | 只读任务；媒体写入拒绝 |

- 角色与归属规则见 `docs/headless-server.md` 的「5. 安全模型」与 backlog 的 `DC-MIG-002`、`DC-MIG-003`。
- NAS 模式把平台管理员映射为 `admin`，普通账号映射为 `downloader`。
- 多人使用时不要共享操作员令牌；共享令牌会绕过任务归属隔离。

### 6.2 令牌与凭据

| 凭据 | 来源 | 说明 |
| --- | --- | --- |
| 操作员令牌 | `YUNA_AUTH_TOKEN` 或 `$YUNA_DATA_DIR/operator-token` | 管理面与全部任务 |
| 设备令牌 | `$YUNA_DATA_DIR/device-tokens.json` | 设备配对后签发，按服务端配对策略管理 |
| 会话 | `$YUNA_DATA_DIR/auth-sessions.json` | 浏览器登录会话，服务端可撤销 |
| aria2 密钥 | `YUNA_ARIA2_SECRET` / `ARIA2_SECRET` | 只用于服务与 aria2 之间 |

```bash
# 检查敏感文件权限（POSIX）
ls -l data/server/operator-token data/server/device-tokens.json data/server/auth-sessions.json
```

期望权限为 `0600` 或更严格；恢复备份后要重新核对。

### 6.3 下载目录授权

- `YUNA_DOWNLOAD_DIR` 与 `YUNA_ALLOWED_DIRS` 会按服务启动目录解析；部署时建议全部写绝对路径。
- `YUNA_NAS_ROOTS` 必须是绝对路径；普通白名单以逗号或分号分隔，Linux 上也接受冒号，Windows 不接受冒号。
- 服务会对目录做真实路径校验，阻止符号链接逃逸。
- 下载目录必须已存在且运行账号可写；服务不会在卷丢失时自动重建共享目录。

### 6.4 删除与回收站

- 默认永久删除。配置 `YUNA_TRASH_DIR` 后默认切换为回收站模式，也可用 `YUNA_DELETE_MODE=permanent|trash` 显式覆盖。
- 回收站文件按 `<YYYYMMDD-HHmmss>-<gid>/` 子目录保存，并保留任务目录内的相对路径；同一时间戳重复删除自动追加序号，不覆盖历史文件。
- 回收站与下载目录跨文件系统时使用复制后删除源文件；复制或删除失败会回滚目标文件，源文件保持原样。
- 回收站目录必须提前规划容量与清理周期，避免长期堆积占满磁盘；服务不会自动清空回收站。
- 删除仍只作用于 `YUNA_ALLOWED_DIRS` 内的普通文件，目录、符号链接与目录外路径会被跳过。

## 7. 数据目录、备份与恢复

### 7.1 数据目录

Headless 主机目录与容器路径：

| 主机路径 | 容器路径 | 内容 |
| --- | --- | --- |
| `./downloads` | `/downloads` | 下载文件 |
| `./data/server` | `/config` | 设置、历史、通知、令牌、会话、插件、桥接数据 |
| `./data/aria2` | `/config` | `aria2.session` 会话文件 |

`./data/server` 常见文件：

| 文件 | 说明 |
| --- | --- |
| `server-settings.json` | 代理、Tracker、黑名单、探测选项、NAT、GeoIP、限速设置 |
| `tracker-state.json` | Tracker 健康样本、成功率、最近探测与同步时间 |
| `server-history.json` / `server-history.db` | 历史 JSON 镜像与 SQLite 库 |
| `terminal-finalize-journal.jsonl` | 任务终态 durable journal，用于崩溃后恢复终态、活动与传输统计 |
| `operator-token` | 操作员令牌 |
| `device-tokens.json` | 设备令牌摘要 |
| `auth-sessions.json` | 会话摘要 |
| `media-tasks.json` | 媒体任务记录（不落盘源站 cookies/headers） |
| `nat-diagnostics.json` / `geoip-database.txt` | NAT 诊断与 GeoIP 数据 |
| `plugins/` / `bridge/` | 插件与远程扩展数据 |

NAS 数据目录：

| 平台 | 数据目录 | 下载目录 |
| --- | --- | --- |
| 群晖 | `/var/packages/yuna/var/data` | 授权共享目录 |
| fnOS | `${TRIM_PKGVAR}/yuna` | 共享目录 |

桌面数据目录见第 2.5 节。

### 7.2 内置备份

Headless 提供离线归档命令，归档为 `.tar.gz`，包含 `manifest.json` 与 `payload/`：

```bash
# 默认包含设置、历史、通知、媒体、插件、NAT、GeoIP、NAS 目录配置
pnpm run server:backup -- --out /config/backups/yuna-backup.tar.gz

# 需要时显式包含认证、插件 secrets、桥接凭据或审计日志
pnpm run server:backup -- --out /config/backups/yuna-backup-full.tar.gz \
  --include-auth --include-secrets --include-bridge --include-audit

# 只读检查清单与文件摘要
pnpm run server:backup:inspect -- /config/backups/yuna-backup.tar.gz
```

默认排除操作员/设备令牌、会话、用户、任务归属、插件 secrets、桥接凭据、审计日志、下载文件与 aria2 会话。归档包含代理凭据与任务历史，应按敏感数据保管。

Docker（在仓库根目录执行）：

```bash
docker compose stop
docker compose run --rm server node dist-server/server/backup/cli.js create \
  --out /config/backups/yuna-backup.tar.gz
docker compose start
```

- 备份文件包含历史与可能的代理配置，按敏感数据保管。
- 下载文件体积大时单独归档 `downloads/`。
- 数据库文件与 WAL/SHM 会一起归档；恢复前必须停止服务。

桌面（Windows PowerShell，先退出应用）：

```powershell
Compress-Archive -Path "$env:APPDATA\Yuna" -DestinationPath "yuna-userdata-$(Get-Date -Format yyyyMMdd-HHmmss).zip"
```

桌面（macOS/Linux，先退出应用）：

```bash
tar -czf yuna-userdata-$(date +%Y%m%d-%H%M%S).tar.gz "$HOME/Library/Application Support/Yuna"
tar -czf yuna-userdata-$(date +%Y%m%d-%H%M%S).tar.gz "$HOME/.config/Yuna"
```

群晖/fnOS：在平台界面停止套件或应用后，使用内置备份命令或打包对应数据目录；不要在运行中直接复制套接字所在目录。

### 7.3 恢复步骤

```bash
# 先预览恢复计划，不写入任何文件
pnpm run server:restore -- /config/backups/yuna-backup.tar.gz

# 停止服务后实际恢复；恢复完成需要重启
docker compose down
docker compose run --rm server node dist-server/server/backup/cli.js restore \
  /config/backups/yuna-backup.tar.gz --yes
docker compose up -d

# 检查就绪与结构版本
curl -fsS http://127.0.0.1:17800/api/health/ready
curl -fsS -H "Authorization: Bearer <token>" http://127.0.0.1:17800/api/history/status
```

恢复后检查：

1. 数据目录归属与 `0600` 权限。
2. 操作员令牌与备份前一致，或按备份中的令牌重新登录。
3. 任务历史、通知与插件列表可见。
4. 下载目录可写，任务可继续。
5. `history.status.schemaState` 为 `ok`；若为 `newer`，说明归档来自更高版本服务，禁止降级启动。

### 7.4 结构版本与损坏恢复

- SQLite 使用 `schema_version` 表记录结构版本；当前支持版本为 `1`。
- 数据库结构版本高于服务支持版本时，历史存储降级为 JSON 并在状态中标记 `schemaState: newer`，不会自动降级数据库。
- 数据库文件损坏时自动把主库与 WAL/SHM 隔离为 `server-history.db.corrupt-<时间戳>`，随后新建空库并从 JSON 历史迁移；`GET /api/history/status` 返回 `recovered: true` 与 `quarantineFile`。
- 需要手动重建时先停止服务，再执行 `pnpm run server:history:rebuild -- --data-dir <数据目录>`；命令会先隔离旧库，再依据 JSON 历史重建，失败时退出码为 `1`。
- 确认新库可用后再清理隔离文件；隔离文件可能包含历史敏感信息，清理前按本机数据保留策略处理。
- 恢复仅保证同版本或可迁移版本；跨大版本先升级服务，再恢复归档。

### 7.5 终态 journal 与崩溃恢复

- 任务进入 `complete`/`error`/`removed` 终态时，服务先把快照追加到 `terminal-finalize-journal.jsonl` 并执行 `fsync`，再更新 JSON 历史与 SQLite 活动/传输统计；常规写入成功后写入应用标记，文件随即压缩为空。
- 路径默认在 `$YUNA_DATA_DIR`，可用 `YUNA_TERMINAL_JOURNAL_FILE` 指向同一数据目录内的其他位置；journal 不含账号密钥，但包含任务名、目录与文件路径，仍应按历史数据保管。
- 进程在任意阶段崩溃后，下次启动会幂等回放未标记记录；重复启动或重复回放不会重复历史、通知或统计。若崩溃发生在 JSON 历史写成功、SQLite 尚未更新之间，回放会强制重写一次以补齐活动与传输统计。
- journal 采用逐行 JSON 追加写入，末行截断或个别行损坏时只跳过坏行，其余记录继续恢复；恢复完成后 journal 自动压缩，无需手工清理。
- 若确认不需要恢复（例如已手动重建历史），可在停服后删除 `terminal-finalize-journal.jsonl`；删除会丢失尚未进入常规历史的终态记录，操作前先备份数据目录。

### 7.6 做种目标与分享率

- 全局默认位于 `tuning.seedRatio`（0–100，0 表示不限制）与 `tuning.seedTime`（0–525600 分钟，0 表示不限制），通过 `PUT /api/settings/tuning` 修改并下发 aria2 全局选项。
- 新任务可在 `POST /api/tasks` 的 `options` 中传 `seed-ratio` / `seed-time`；桌面端新建任务的高级字段提供同一组选项。
- 已有任务使用 `POST /api/tasks/:gid/seed-target` 或 `POST /api/tasks/batch/seed-target` 更新；活动任务会先暂停、修改选项、再恢复，暂停/等待任务直接修改。
- 达到分享率或做种时长任一目标后，由 aria2 原生 `seed-ratio` / `seed-time` 自动停止做种并进入完成状态；Headless 每 15 秒扫描活动做种任务，对仍未停止的任务仅记录 warn 依赖 aria2 原生停止，不再强制暂停，避免任务永久停留在暂停态且缺少完成历史；读取选项失败时跳过该任务并记录日志。
- 手动“停止做种”仅对 BT 任务生效：对活动与等待中的 BT 任务执行暂停，对已暂停/已完成 BT 任务按幂等成功处理，对 HTTP 任务返回明确失败；恢复后继续按当前目标做种，需要继续上传时先调高目标。

## 8. 日志与健康探针

### 8.1 健康探针

| 路径 | 语义 | 典型用途 |
| --- | --- | --- |
| `/api/health/live` | 进程存活即 200 | 容器存活探针 |
| `/api/health/ready` | aria2 可达且服务未关闭返回 200，否则 503 | 就绪探针、负载均衡摘除 |
| `/api/health` | 综合状态，含 `live`、`ready` | 人工排查与监控采集 |

```bash
# Compose 容器健康状态
docker inspect --format '{{.State.Health.Status}}' "$(docker compose ps -q server)"

# 连续观察就绪状态
curl -i http://127.0.0.1:17800/api/health/ready
```

`ready` 为 503 时先检查 `aria2` 服务、`YUNA_ARIA2_RPC_URL` 与 `YUNA_ARIA2_SECRET` 是否一致。

### 8.2 日志

```bash
# Docker 服务日志
docker compose logs -f --tail=200 server
docker compose logs -f --tail=200 aria2
```

- 服务端输出结构化 JSON 日志并带请求 ID，令牌、Cookie 与密钥字段做脱敏。
- 请求日志只记录方法与路径，不记录查询参数与请求体。
- 日志轮转、诊断包导出与指标接口尚未实现（`DC-MIG-098` 剩余项）。
- 桌面日志位于第 2.5 节的日志目录。
- 对外提交日志前仍需人工检查，避免带出令牌或内网地址。

## 9. 故障排查

| 现象 | 检查 | 处理 |
| --- | --- | --- |
| 浏览器无法打开 `17800` | `docker compose ps`、端口映射、防火墙 | 启动容器；确认 `17800` 已映射且未被占用 |
| 登录返回 401 | `YUNA_AUTH_TOKEN` 是否与输入一致 | 使用 `.env` 中的令牌；修改后重启 `server` |
| 写操作返回 `403 CSRF_REJECTED` | 是否通过反向代理跨站访问 | 使用同源访问；检查 `Origin`、`Sec-Fetch-Site` 与反代头 |
| 返回 429 | 登录/配对/MDXP 限流 | 等待 `Retry-After`；确认没有共享令牌导致集中失败 |
| `/api/health/ready` 为 503 | aria2 容器状态、RPC 地址与密钥 | 启动 `aria2`；核对 `ARIA2_SECRET` 与 `YUNA_ARIA2_SECRET` |
| 启动被拒绝并要求 TLS 或可信代理 | 是否绑定非回环地址 | 配置 TLS、设置 `YUNA_TRUST_PROXY`，或仅内网临时设 `YUNA_ALLOW_INSECURE_PUBLIC=1` |
| 下载目录写入失败 `EACCES` | 容器运行用户与目录归属 | 按第 3.5 节调整 UID/GID 或目录权限 |
| 任务提示目录未授权 | `YUNA_ALLOWED_DIRS` 与路径是否绝对 | 把目标目录加入白名单并确保目录存在 |
| NAS 返回 `403 UNTRUSTED_NAS_LISTENER` | 套接字路径、是否被 TCP 访问 | 使用平台网关访问；核对 `YUNA_NAS_SOCKET` |
| NAS 返回 `401 NAS_IDENTITY_REJECTED` | 网关身份头、套接字权限 | 检查网关注入头与 `yuna:http` / 包账号权限 |
| 媒体任务报 `MEDIA_FFMPEG_MISSING` | 容器内是否有 FFmpeg | 按第 3.6 节挂载 FFmpeg 并设置 `YUNA_FFMPEG_PATH` |
| 历史状态降级 | `GET /api/history/status` 的 `degraded` | 检查 `better-sqlite3` ABI；服务会回退到 `node:sqlite` 或 JSON |
| 容器内 `Cannot find module` | 依赖清单与构建上下文 | 按 backlog `DC-MIG-001` 核对 `deploy/nas/server-dependencies.json` 与 `Dockerfile` |
| `pnpm` 提示 `Unsupported engine` | 当前 Node 是否低于 `24.15.0` | 升级 Node 后重新安装依赖；不要忽略依赖 ABI 差异 |
| `docker compose` 变量报错 | `.env` 是否缺少必填项 | 执行 `docker compose config` 查看插值结果；补齐 `ARIA2_SECRET`、`YUNA_AUTH_TOKEN` |
| 升级后任务或设置异常 | 数据目录是否被旧版本写入 | 停止服务，回滚镜像与数据备份，不要混用版本 |

常用诊断命令：

```bash
# 校验 compose 配置与变量插值
docker compose config

# 查看服务端最近错误
docker compose logs --tail=200 server | grep -i error

# 查看 aria2 是否在运行
docker compose ps aria2

# 查看磁盘空间
df -h .
```

## 10. 版本边界与已知限制

### 10.1 工具链版本

| 项目 | 要求 | 依据 |
| --- | --- | --- |
| Node.js | `>=24.15.0` | `package.json` 的 `engines` |
| pnpm | `>=10.28.2` | `package.json` 的 `engines` 与 `packageManager` |
| Docker 基础镜像 | `node:24-bookworm-slim` | `Dockerfile` |
| 群晖 DSM | `>=7.2.2-72806` | `deploy/nas/synology/INFO` |
| fnOS | `>=1.2.0401` | `deploy/nas/fnos/manifest` 的 `os_min_version` |

- `better-sqlite3` 需要与 Node ABI 匹配；版本不匹配时服务会降级到 `node:sqlite` 或 JSON，历史查询能力可能受限。
- 桌面运行时使用安装包内置的 Electron 与 Node，不依赖系统 Node。

### 10.2 功能边界

- Headless 不是桌面端的完整等价实现，未迁移项见 `docs/headless-server.md` 的「8. 已知限制与下一阶段」。
- 群晖/fnOS 真实设备、网关字段与 ACL 仍需实机验证（backlog `DC-MIG-005`）。
- 备份恢复、数据库结构版本与损坏恢复已实现，跨大版本仍要求先升级服务再恢复（`DC-MIG-096`）。
- 日志轮转、诊断包与指标接口未实现（`DC-MIG-098`）。
- API 版本与兼容策略见 [`docs/api-versioning.md`](./api-versioning.md)（`DC-MIG-119`）；升级前先备份，避免跨版本复用数据目录。
- 插件只支持 Yuna 自有生态与 `engines.yuna`，不承诺外部插件格式互通。
- Headless 插件安装只接受服务器本地路径（目录、`.zip`、`.yunaext`），不提供远程市场、URL 下载或注册表安装；新安装与更新默认要求签名，升级前已存在的未签名记录仍会加载并在诊断中标记。
- 桌面安装包未签名/未公证，Docker 镜像未附 SBOM；见 [`docs/download-center-release.md`](./download-center-release.md) 第 8 节。
- Docker 镜像不含 FFmpeg，媒体合并需自行提供。
- 浏览器扩展只支持 Chrome、Edge、Firefox；Safari 未接入，详见第 2.7 节。
- NAS 模式不启用内置 TLS，由平台网关终止。

### 10.3 升级与回滚边界

- 升级前备份 `data/`、`downloads/` 或平台数据目录。
- Docker 升级时保留上一镜像标签，回滚时重新标记并启动。
- 回滚不撤销平台共享目录权限；管理员需自行核对账号权限。
- 当前没有自动迁移脚本；数据目录跨版本使用前需确认兼容性。

## 11. 相关文档

- 常见问题与排障：[`docs/download-center-faq.md`](./download-center-faq.md)
- API 版本与弃用策略：[`docs/api-versioning.md`](./api-versioning.md)
- 发布物料与合规：[`docs/download-center-release.md`](./download-center-release.md)
- Headless API、环境变量、安全模型与限制：[`docs/headless-server.md`](./headless-server.md)
- 剩余任务、验收门禁与范围外说明：[`docs/download-center-migration-backlog.md`](./download-center-migration-backlog.md)
- NAS 部署骨架：[`deploy/nas/README.md`](../deploy/nas/README.md)
- 插件签名与市场：[`docs/download-plugins-signing.md`](./download-plugins-signing.md)、[`docs/download-plugins-marketplace.md`](./download-plugins-marketplace.md)
