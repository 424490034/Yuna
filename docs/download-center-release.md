# 下载中心发布物料与合规清单

> 适用任务：`DC-MIG-104` 发布物料与合规。
> 相关章节：[`docs/headless-server.md`](./headless-server.md) 的「5. 安全模型」「6. 运行与测试」「7. NAS 部署骨架」；[`docs/download-center-migration-backlog.md`](./download-center-migration-backlog.md) 的「6. P1：交付工程、发布与运维」「8. 交付验收门禁」。
> 原则：本清单只描述检查项与命令，不预置任何 SBOM、签名或校验和。所有哈希、SBOM 与签名必须由实际构建产物生成，未实现项一律标注「待接入」。

## 1. 发布范围与产物

| 产物 | 生成方式 | 输出位置 | 当前状态 |
| --- | --- | --- | --- |
| Windows 安装包（NSIS） | `pnpm run package:win` | `release/build/Yuna_Setup_<version>.exe` | 可生成；未配置代码签名 |
| macOS 安装包（DMG） | `pnpm run package:mac` | `release/build/`，文件名以实际产物为准 | 可生成；`mac.notarize=false`，未签名、未公证 |
| Linux 安装包（AppImage） | `pnpm run package:linux` | `release/build/`，文件名以实际产物为准 | 可生成；未配置签名 |
| Headless Docker 镜像 | `docker build -t yuna-headless-server:<version> .` | 本地 Docker 镜像；镜像内 `/app/legal/` | 可构建；镜像内已生成 SPDX SBOM 与第三方许可证清单 |
| 群晖 SPK / fnOS 应用包 | `deploy/nas/synology`、`deploy/nas/fnos` 骨架 | 平台打包目录 | 骨架；`INFO`/`manifest` 校验和占位符需打包时填写，待实机验证 |
| 浏览器扩展、下载 CLI | 独立发布链路 | 见各自目录 | 不在 `DC-MIG-104` 本清单范围，发布门禁见 backlog「6. P1」中的 `DC-MIG-091`、`DC-MIG-092` |

发布版本号取自 `package.json` 的 `version`，当前为 `0.0.3`。下文示例统一写 `0.0.3`，实际发布时替换为当次版本。

### 1.1 浏览器扩展覆盖范围

| 浏览器 | 当前支持 | 发布形态 |
| --- | --- | --- |
| Chrome | 支持 | `manifest.chrome.json`（MV3），可侧载；商店条目与扩展 ID 待补 |
| Edge | 支持 | 复用 `manifest.chrome.json`（MV3），可侧载；商店条目与扩展 ID 待补 |
| Firefox | 支持 | `manifest.firefox.json`（MV3），临时载入；AMO 签名待补 |
| Safari | **不支持** | 未接入 Xcode 工程、未提供 App Store 包、不纳入本次验收 |

- 以实际代码为准：扩展安装器、原生消息主机清单与远程桥来源校验只覆盖 Chrome、Edge、Firefox。
- Safari 只保留资源骨架，不参与 `build:extension-secure`、`package:extension`、`test:e2e:extension` 与 `DC-MIG-091`、`DC-ACC-010` 的「三浏览器」验收。
- 发布说明与商店文案不得宣称 Safari 受支持；未来接入所需工作见 [`resources/safari-web-extension/README.md`](../resources/safari-web-extension/README.md)。

## 2. 许可证与第三方声明

### 2.1 仓库内既有物料

| 物料 | 位置 | 说明 |
| --- | --- | --- |
| 主许可证 | `LICENSE` | MIT；与 `package.json` 的 `"license": "MIT"` 一致 |
| 第三方声明 | `THIRD_PARTY_NOTICES.md` | 第三方项目、第三方可执行文件、内嵌脚本、商标资源与构建期依赖 |
| 安装许可页 | `assets/license.zh_CN.rtf` | Windows NSIS 安装界面展示 |
| 依赖许可证清单 | `build/legal/THIRD_PARTY_LICENSES.txt` | 由 `pnpm run sbom` 生成，不入库 |
| SPDX SBOM | `build/legal/sbom.spdx.json` | 由 `pnpm run sbom` 生成，不入库 |
| 依赖与许可证巡检报告 | `docs/dependency-license-audit.md` | 记录审计日期、环境、漏洞统计、许可证异常、重复依赖与复跑命令 |

### 2.2 随安装包分发

`electron-builder` 通过 `extraResources` 把以下文件放进安装资源目录：

| 安装后路径 | 来源 | 说明 |
| --- | --- | --- |
| `resources/THIRD_PARTY_NOTICES.md` | `THIRD_PARTY_NOTICES.md` | macOS 位于 `Contents/Resources/` 下 |
| `resources/legal/sbom.spdx.json` | `build/legal/sbom.spdx.json` | 由 `prepackage` 自动生成 |
| `resources/legal/THIRD_PARTY_LICENSES.txt` | `build/legal/THIRD_PARTY_LICENSES.txt` | 由 `prepackage` 自动生成 |

`pnpm run package` 会先执行 `prepackage`，其中调用 `node scripts/generate-sbom.mjs`。只执行 `package:preflight` 不会生成这两份文件。

### 2.3 SKU 与第三方二进制核对

- `THIRD_PARTY_NOTICES.md` 已登记 `ltc.exe` 的许可证风险（该组件的来源仓库未声明 LICENSE）、FFmpeg/ffprobe 不再随包分发、shell integration 脚本与 VS Code 构建期产物。
- 发布前需逐项核对安装目录内实际存在的第三方二进制与声明一致；新增或移除二进制时同时更新 `THIRD_PARTY_NOTICES.md`。
- Docker 镜像内的 Debian 基础镜像与 `aria2` 等系统包遵循其自身许可证；当前镜像未包含许可证文本与 SBOM，属于待接入项。

### 2.4 检查命令

```powershell
# 生成依赖许可证清单与 SPDX SBOM
pnpm run sbom

# 确认生成结果存在
Get-ChildItem build/legal | Select-Object Name, Length

# 安装后确认随包物料存在（路径按实际安装目录替换）
Get-ChildItem "<安装目录>\resources\legal"
Test-Path "<安装目录>\resources\THIRD_PARTY_NOTICES.md"
```

```bash
# 查看生产依赖许可证分组
pnpm licenses list --prod

# 生产依赖漏洞审计；存在 critical/high 时退出码为 1
pnpm run security:audit

# 许可证、异常许可证、重复版本与体积巡检
pnpm run deps:license-audit
```

### 2.5 依赖与许可证巡检

- 巡检报告入口：[`docs/dependency-license-audit.md`](./dependency-license-audit.md)。
- 报告记录审计日期、Node/pnpm 版本、生产依赖漏洞统计、许可证分布与异常、重复依赖、体积风险、已知接受风险与复跑命令。
- 发布门禁：`pnpm run security:audit` 出现 critical/high 时阻断发布；高危修复或书面接受记录必须写入巡检报告。
- `pnpm licenses list --prod` 依赖本地 pnpm store 完整；若出现 `ERR_PNPM_MISSING_PACKAGE_INDEX_FILE`，使用 `pnpm run deps:license-audit` 或干净安装后复跑。

## 3. SBOM 生成与校验

### 3.1 生成

```bash
pnpm run sbom
```

输出：

- `build/legal/sbom.spdx.json`：SPDX-2.3 文档，包条目来自 `pnpm licenses list --json --prod`。
- `build/legal/THIRD_PARTY_LICENSES.txt`：按许可证分组的 Markdown 清单。

### 3.2 校验

```powershell
node -e "const fs=require('fs');const s=JSON.parse(fs.readFileSync('build/legal/sbom.spdx.json','utf8'));if(s.spdxVersion!=='SPDX-2.3'||!Array.isArray(s.packages)||s.packages.length===0)throw new Error('SBOM 无效');console.log('SBOM ok:',s.packages.length)"
```

```bash
# 确认 SPDX 标识与包名非空
node -e "const fs=require('fs');const s=JSON.parse(fs.readFileSync('build/legal/sbom.spdx.json','utf8'));const bad=s.packages.filter((p)=>!p.SPDXID||!p.name);if(bad.length)throw new Error('存在空标识条目');console.log('entries:',s.packages.length)"
```

### 3.3 覆盖边界

- SBOM 只覆盖 pnpm 生产依赖，不包含 Electron 运行时、随包二进制、VS Code 构建期 bundle、Docker 基础镜像与 `apt` 安装的系统包。
- `documentNamespace` 与 `creationInfo.created` 含构建时间，两次构建的 SBOM 不会逐字节一致。
- Docker 镜像 SBOM 覆盖镜像内 npm 生产依赖，不包含基础镜像、`apt` 系统包与 aria2；导出命令见 3.4。

### 3.4 容器镜像 SBOM

镜像构建时执行 `deploy/nas/generate-sbom.mjs`，在 `/app/legal/` 生成：

```bash
docker create --name yuna-legal yuna-headless-server:0.0.3
docker cp yuna-legal:/app/legal ./legal
docker rm yuna-legal
node -e "const fs=require('fs');const s=JSON.parse(fs.readFileSync('legal/sbom.spdx.json','utf8'));if(s.spdxVersion!=='SPDX-2.3'||!s.packages.length)throw new Error('SBOM 无效');console.log('image SBOM ok:',s.packages.length)"
```

镜像构建使用固定 `SOURCE_DATE_EPOCH`，同依赖下 `documentNamespace` 与包条目可复现。

## 4. 安装包与镜像校验和

### 4.1 桌面安装包

以下为系统自带哈希命令，不依赖新增包；需要清单化校验时使用 4.2 与 4.3 的仓库脚本。

```powershell
# Windows：列出 release/build 下所有文件的 SHA-256
Get-FileHash -Algorithm SHA256 -Path release/build/*
```

```bash
# Linux/macOS：输出 SHA-256
find release/build -maxdepth 1 -type f -print0 | xargs -0 sha256sum
```

### 4.2 生成物料清单

`scripts/generate-release-manifest.mjs` 递归扫描实际产物并计算 SHA-256，清单路径相对当前工作目录：

```bash
pnpm run release:manifest -- release/build build/legal legal --out release-manifest.json
```

脚本只读取文件，不修改安装包或镜像；清单自身不会被写入。

### 4.3 使用仓库脚本校验物料清单

`scripts/verify-download-release.mjs` 读取清单，检查文件存在性并输出真实 SHA-256；文件缺失或与清单中的期望值不一致时退出码为 1。

清单格式（示例中的 `sha256: null` 表示首次只计算、不比对；确认真实哈希后再填入）：

```json
{
  "files": [
    { "path": "release/build/Yuna_Setup_0.0.3.exe", "sha256": null },
    { "path": "build/legal/sbom.spdx.json", "sha256": null },
    { "path": "build/legal/THIRD_PARTY_LICENSES.txt", "sha256": null }
  ]
}
```

```bash
# 查看脚本用法
node scripts/verify-download-release.mjs --help

# 只检查存在性并输出实际哈希
node scripts/verify-download-release.mjs --manifest release-manifest.json

# 输出 JSON，便于归档或后续比对
node scripts/verify-download-release.mjs --manifest release-manifest.json --json

# 相对路径改用仓库根目录解析
node scripts/verify-download-release.mjs --manifest release-manifest.json --root .
```

说明：

- 清单相对路径默认按清单文件所在目录解析；需要按仓库根目录解析时显式传 `--root .`。
- 脚本不会自动回填哈希，也不会生成清单或任何发布文件。
- 清单中的期望哈希必须是 64 位十六进制；未生成的哈希请写 `null` 或省略。

### 4.3 Docker 镜像

```bash
# 构建本地镜像
docker build -t yuna-headless-server:0.0.3 .

# 记录本地镜像 ID（不是仓库 digest）
docker image inspect yuna-headless-server:0.0.3 --format '{{.Id}}'

# 导出镜像归档并计算传输校验和
docker save yuna-headless-server:0.0.3 -o yuna-headless-server-0.0.3.tar
sha256sum yuna-headless-server-0.0.3.tar
```

- 本地 `docker image inspect` 只能得到镜像 ID；`RepoDigests` 仅在镜像推送到镜像仓库后才有值。
- 当前仓库未配置镜像仓库与推送流程，镜像 digest 发布属于待接入项。
- `docker save` 归档的 SHA-256 可用于传输完整性校验，不等同于镜像签名。

### 4.4 NAS 包

- `deploy/nas/synology/INFO` 的 `checksum="@CHECKSUM@"` 与 `deploy/nas/fnos/manifest` 的版本、平台占位符必须在打包时替换为真实值。
- 仓库内保留占位符，不以占位符或手填值充当已生成校验和。
- 群晖/fnOS 打包与校验和回填属于待实机验证项。

## 5. 隐私说明与数据路径

### 5.1 数据落点

| 形态 | 默认路径 | 主要内容 |
| --- | --- | --- |
| 桌面（Windows） | `%APPDATA%\Yuna` | 设置、下载任务配置、历史、插件与缓存；开发实例为 `%APPDATA%\Yuna-dev` |
| 桌面（macOS） | `~/Library/Application Support/Yuna` | 同上 |
| 桌面（Linux） | `~/.config/Yuna` | 同上 |
| 桌面下载目录 | 系统下载目录 | 用户新建任务时选择的输出目录 |
| Headless | `YUNA_DATA_DIR`，默认 `./data` | 设置、历史、通知、令牌、会话、插件与桥接数据 |
| Headless 下载目录 | `YUNA_DOWNLOAD_DIR`，默认 `./downloads` | 下载文件 |
| Docker | `./data/aria2`、`./data/server`、`./downloads` | 分别对应 aria2 会话、服务端数据、下载文件 |

Headless 常见文件：

| 文件 | 说明 |
| --- | --- |
| `server-settings.json` | 代理、Tracker、NAT、GeoIP、限速等设置 |
| `server-history.json` / `server-history.db` | 任务历史 JSON 镜像与 SQLite 库 |
| `operator-token` | 操作员令牌 |
| `device-tokens.json` | 设备令牌摘要 |
| `auth-sessions.json` | 会话摘要 |
| `media-tasks.json` | 媒体任务记录 |
| `nat-diagnostics.json` / `geoip-db.json` | NAT 诊断与 GeoIP 本地数据 |
| `plugins/` / `bridge/` | 插件安装数据与远程扩展数据 |

### 5.2 数据流与对外连接

- 下载流量只发往用户配置的 URL、Tracker、镜像与插件来源。
- 启用 OIDC/LDAP 时，认证请求发往管理员配置的身份提供方。
- 启用远程扩展或 CLI 配对时，相关连接使用管理员配置的地址与令牌。
- `src/server` 未包含分析或遥测模块；Headless 服务不主动上报使用数据。
- 桌面端其他模块的隐私行为不在本清单范围，发布说明需统一覆盖整个应用。

### 5.3 敏感数据与保留

- 操作员令牌、设备令牌、会话、OIDC/LDAP 凭据、aria2 RPC 密钥不得写入发布物料、日志或文档。
- POSIX 平台敏感文件以 `0600` 权限原子写入；Windows 依赖用户目录 ACL。
- 历史默认最多 1000 条（`YUNA_MAX_HISTORY`），通知默认保留 90 天（`YUNA_NOTIFICATION_RETENTION_DAYS`），审计默认最多 10000 条（`YUNA_AUDIT_MAX_ENTRIES`），会话默认 12 小时（`YUNA_SESSION_TTL_MS`）。

### 5.4 隐私说明交付边界

- 已提供独立隐私说明：[下载中心隐私说明](./download-center-privacy.md)，覆盖数据类别、默认路径、网络与第三方、保留期限、导出/删除/恢复与用户权利。
- 发布方仍需在对外分发前补充数据控制主体、联系方式与响应期限，并按上表核对说明中的路径、数据类别与默认保留期与实现一致。

## 6. 可复现构建边界

### 6.1 已固定的条件

- 以 Git 提交为源，发布说明记录 `git rev-parse HEAD`。
- Node `>=24.15.0`，pnpm `10.28.2`，使用 `pnpm-lock.yaml` 与 `pnpm install --frozen-lockfile`。
- 服务端构建命令固定为 `pnpm run server:typecheck` 与 `pnpm run server:build`。
- 桌面打包入口固定为 `pnpm run package` 及平台子命令。

```bash
git rev-parse HEAD
node -v
pnpm -v
pnpm install --frozen-lockfile
```

### 6.2 不能保证逐字节复现的部分

- 桌面安装包包含 electron-builder 写入的时间戳、压缩顺序与外部下载的 Electron/二进制资源；不同机器构建的产物不会逐字节一致。
- macOS 未签名、未公证；Windows/Linux 未配置签名，签名差异也不在复现范围内。
- SBOM 的创建时间与文档命名空间含时间戳，不能逐字节复现。
- Docker 基础镜像使用移动标签 `node:24-bookworm-slim`，`apt-get` 安装的系统包版本随 Debian 仓库变化。
- Docker 构建使用 `deploy/nas/server-dependencies.json` 与 `npm install --no-package-lock`，顶层版本固定，传递依赖未锁定。
- 因此当前可复现边界是「同提交、同工具链、同平台可重复构建并通过相同检查」，不是「发布产物逐字节一致」。逐字节复现所需的镜像 digest 固定与依赖锁文件属于待接入项。

## 7. 发布前检查命令

在仓库根目录按顺序执行；任一失败即停止发布。

```bash
# 1. 依赖与工作区
pnpm install --frozen-lockfile

# 2. 生产依赖安全与许可证巡检（critical/high 阻断发布）
pnpm run security:audit
pnpm run deps:license-audit

# 3. 服务端类型检查与构建
pnpm run server:typecheck
pnpm run server:build

# 4. 服务端测试与契约
pnpm exec jest src/server --runInBand
pnpm run docs:openapi:check

# 5. 文档与规则
pnpm run docs:lint
pnpm run rules:check

# 6. 生成 SBOM 与依赖许可证清单
pnpm run sbom
node -e "const fs=require('fs');const s=JSON.parse(fs.readFileSync('build/legal/sbom.spdx.json','utf8'));if(s.spdxVersion!=='SPDX-2.3'||!s.packages?.length)throw new Error('SBOM 无效');console.log('SBOM ok:',s.packages.length)"

# 7. 校验协议、文件关联与安装器配置
pnpm run verify:desktop-package

# 8. 打包资源预检（按目标平台追加 --win/--mac/--linux 与架构）
pnpm run package:preflight -- --win --x64

# 9. 生成桌面安装包（每次只执行实际目标平台）
# Windows
pnpm run package:win
# macOS
pnpm run package:mac
# Linux
pnpm run package:linux

# 10. Docker 构建与健康检查
docker build -t yuna-headless-server:0.0.3 .
docker compose up -d --wait
curl -fsS http://127.0.0.1:17800/api/health/ready
docker compose down

# 11. 生成并校验发布物料清单
pnpm run release:manifest -- release/build build/legal legal --out release-manifest.json
node scripts/verify-download-release.mjs --manifest release-manifest.json
```

补充：

- 扩展、CLI、媒体链路 E2E 在 `.github/workflows/download-server.yml` 中定义；该工作流尚未在真实 CI 首次运行，本地执行不能替代 CI 结果。
- `docker compose up` 需要可用的 `.env`，且 `ARIA2_SECRET`、`YUNA_AUTH_TOKEN` 必须为强随机值；不得使用示例值。
- 归档至少包含：安装包、镜像归档或 digest、`build/legal/`、物料清单、校验和输出、测试与检查日志。

## 8. 待接入项

| 项目 | 当前事实 | 交付要求 |
| --- | --- | --- |
| 桌面代码签名与公证 | `mac.notarize=false`，Windows/Linux 无签名配置 | 在生产分发前完成签名、公证与验证；在此之前发布说明需明确系统拦截风险 |
| Docker 镜像 SBOM 与许可证 | 镜像内已生成 `/app/legal/sbom.spdx.json` 与 `THIRD_PARTY_LICENSES.txt`，覆盖 npm 生产依赖 | 发布时导出 `legal/` 并附镜像 digest；系统包与 aria2 的 SPDX 条目仍待补 |
| 自动校验和发布 | 无自动生成/回填脚本 | 每次构建后由真实产物生成清单并归档 |
| 隐私政策正文 | 已提供 `docs/download-center-privacy.md`，主体与联系方式待发布方补充 | 发布方补充主体、联系方式与响应期限，并与安装包/镜像版本同步 |
| SBOM 二进制覆盖 | 仅 pnpm 生产依赖 | 补齐 Electron、随包二进制、系统包与构建期 bundle |
| 镜像 digest | 未配置镜像仓库 | 推送后记录 `RepoDigests` 并写入发布说明 |
| NAS 包校验和 | `INFO`/`manifest` 为占位符 | 打包时回填真实校验和并实机安装验证 |
| CI 首跑 | 工作流已定义 | 在真实 CI 完成首跑并留存结果 |
| Safari 扩展 | 未接入 Xcode 工程、无 App Store 包、无配对验证；文档明确不支持 | 如需完整浏览器覆盖，按 `resources/safari-web-extension/README.md` 的接入清单推进后再纳入验收 |

## 9. 相关文档

- 部署与运维命令：[`docs/download-center-operations.md`](./download-center-operations.md)
- Headless 环境变量与安全边界：[`docs/headless-server.md`](./headless-server.md) 的「4. 配置项」「5. 安全模型」
- NAS 平台包：[`deploy/nas/README.md`](../deploy/nas/README.md)、[`deploy/nas/synology/README.md`](../deploy/nas/synology/README.md)、[`deploy/nas/fnos/README.md`](../deploy/nas/fnos/README.md)
- 剩余任务与验收门禁：[`docs/download-center-migration-backlog.md`](./download-center-migration-backlog.md) 的「6. P1：交付工程、发布与运维」「8. 交付验收门禁」
