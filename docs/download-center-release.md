# 下载中心发布物料与合规清单

> 适用任务：`DC-MIG-104` 发布物料与合规。
> 相关章节：[`docs/headless-server.md`](./headless-server.md) 的「5. 安全模型」「6. 运行与测试」「7. NAS 部署骨架」；[`docs/download-center-migration-backlog.md`](./download-center-migration-backlog.md) 的「6. P1：交付工程、发布与运维」「8. 交付验收门禁」。
> 原则：本清单只描述检查项、命令与覆盖边界，不预置任何 SBOM、镜像 digest、签名或校验和。所有哈希、SBOM 与签名必须由实际构建产物生成；未生成的产物、未配置的基础设施与未执行的实机验证一律标注为待接入或未验证。

## 1. 发布范围与产物

| 产物 | 生成方式 | 输出位置 | 当前状态 |
| --- | --- | --- | --- |
| Windows 安装包（NSIS） | `pnpm run package:win` | `release/build/Yuna_Setup_<version>.exe` | 可生成；未配置代码签名 |
| macOS 安装包（DMG） | `pnpm run package:mac` | `release/build/`，文件名以实际产物为准 | 可生成；`mac.notarize=false`，未签名、未公证 |
| Linux 安装包（AppImage） | `pnpm run package:linux` | `release/build/`，文件名以实际产物为准 | 可生成；未配置签名 |
| Headless Docker 镜像 | `docker build -t yuna-headless-server:<version> .` | 本地 Docker 镜像；镜像内 `/app/legal/` | 构建脚本已接入 npm 与 Debian 系统包 SPDX SBOM；本机 Docker daemon 不可用，未实机构建验证 |
| 群晖 SPK / fnOS 应用包 | `deploy/nas/synology`、`deploy/nas/fnos` 骨架 | 平台打包目录 | 骨架；`INFO`/`manifest` 校验和占位符需打包时填写，待实机验证 |
| 浏览器扩展、下载 CLI | 独立发布链路 | 见各自目录 | 不在 `DC-MIG-104` 本清单范围，发布门禁见 backlog「6. P1」中的 `DC-MIG-091`、`DC-MIG-092` |

Linux AppImage 发布后需在目标发行版实机验证「扩展集成 > Linux 桌面集成」的安装与卸载：桌面入口、图标、`yuna://`/`magnet:` 协议处理与原生主机清单均应落在用户目录，且重复安装幂等、失败可回滚。当前自动化测试仅覆盖路径、写入、路径逃逸、幂等、卸载回滚与非 Linux 降级，尚未在 AppImage 实机核对桌面环境刷新行为。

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
| `resources/legal/sbom.spdx.json` | `build/legal/sbom.spdx.json` | npm 生产依赖 SPDX SBOM，由 `prepackage` 生成 |
| `resources/legal/THIRD_PARTY_LICENSES.txt` | `build/legal/THIRD_PARTY_LICENSES.txt` | npm 生产依赖许可证清单，由 `prepackage` 生成 |

镜像内 `/app/legal/` 另有两份仅在容器构建时生成的文件：

| 镜像内路径 | 来源 | 说明 |
| --- | --- | --- |
| `/app/legal/sbom.spdx.json` | `deploy/nas/generate-sbom.mjs` | 镜像内 npm 生产依赖 SPDX SBOM |
| `/app/legal/THIRD_PARTY_LICENSES.txt` | `deploy/nas/generate-sbom.mjs` | 镜像内 npm 生产依赖许可证清单 |
| `/app/legal/system-packages.spdx.json` | `deploy/nas/generate-sbom.mjs` | Debian 系统包 SPDX SBOM，`dpkg-query` 可用时生成 |
| `/app/legal/SYSTEM_PACKAGE_LICENSES.txt` | `deploy/nas/generate-sbom.mjs` | 系统包许可证名称，提取自 Debian copyright |

`pnpm run package` 会先执行 `prepackage`，其中调用 `node scripts/generate-sbom.mjs`。只执行 `package:preflight` 不会生成桌面端这两份文件。系统包 SBOM 只在 Dockerfile 的 Debian 运行时阶段生成，桌面打包不会产生该文件。

### 2.3 SKU 与第三方二进制核对

- `THIRD_PARTY_NOTICES.md` 已登记 `ltc.exe` 的许可证风险（该组件的来源仓库未声明 LICENSE）、FFmpeg/ffprobe 不再随包分发、shell integration 脚本与 VS Code 构建期产物。
- 发布前需逐项核对安装目录内实际存在的第三方二进制与声明一致；新增或移除二进制时同时更新 `THIRD_PARTY_NOTICES.md`。
- Docker 镜像内的 Debian 基础镜像、`apt` 系统包与 `aria2` 遵循其自身许可证；镜像构建时由 `dpkg-query` 生成 `system-packages.spdx.json`，许可证名称从 `/usr/share/doc/<package>/copyright` 提取。SPDX 的 `licenseConcluded` 与 `licenseDeclared` 保守写为 `NOASSERTION`，原始许可证名称记录在 `licenseComments` 与 `SYSTEM_PACKAGE_LICENSES.txt`，不把提取结果当作完整许可证文本或法律结论。
- 桌面安装包内的随包二进制仍不在 SPDX SBOM 覆盖范围，只通过 `THIRD_PARTY_NOTICES.md` 声明与发布物料清单 SHA-256 核对；覆盖矩阵见 2.6。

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

### 2.6 SBOM 覆盖矩阵

| 类别 | 主要对象 | 是否进入 SPDX | 当前依据 | 边界说明 |
| --- | --- | --- | --- | --- |
| npm 生产依赖 | 根包与 `packages/dsh-bridge` 生产依赖闭包 | 是 | 桌面 `build/legal/sbom.spdx.json`；镜像 `/app/legal/sbom.spdx.json` | 仅覆盖已安装生产依赖，不含 devDependencies |
| Debian 系统包 | Node 基础镜像、`aria2`、`ca-certificates`、`tini` 及其依赖 | 是，仅镜像 | 镜像 `/app/legal/system-packages.spdx.json` | 由 `dpkg-query` 枚举；许可证书段为名称提取，`licenseDeclared` 保守为 `NOASSERTION` |
| Electron 运行时 | Electron 主程序与 Chromium 组件 | 否 | `package.json` 的 Electron 版本与发布说明 | 不单独生成 SPDX 条目，发布说明需记录实际 Electron 版本 |
| 随包二进制 | `resources/bin/`、`resources/binaries/`、`resources/filee/`、`dist-electron/daemon/`、`resources/cli/` | 否 | `THIRD_PARTY_NOTICES.md` 与发布物料清单 SHA-256 | 新增或替换二进制时必须同步声明并重新生成物料清单 |
| 构建期 bundle | `build/ide/`、`build/openclaw/`、`dist-electron/ext-host-node/`、`build/preinstalled-skills/` | 部分间接 | npm SBOM 与 `THIRD_PARTY_NOTICES.md` 的构建期来源说明 | bundle 内联代码与上游源码快照不形成独立 SPDX 包条目 |
| shell integration | `resources/shell-integration/` | 否 | `THIRD_PARTY_NOTICES.md` 第 4 节 | 属内嵌脚本，按声明与文件哈希核对 |
| NAS 包 | 群晖 SPK / fnOS 应用包 | 否，复用服务端物料 | `deploy/nas/` 与发布物料清单 | 包内校验和占位符需打包时回填，未实机验证 |
| 浏览器扩展 / 下载 CLI | 独立发布链 | 独立处理 | 各自目录与 `DC-MIG-091`、`DC-MIG-092` | 不在本清单验收范围 |

矩阵含义：

- 「是」表示发布时必须随产物提供对应 SBOM 文件；「否」表示当前只以第三方声明、文件哈希或发布说明覆盖，不得宣称已有完整 SPDX 条目。
- 每次新增、移除或替换二进制、系统包、构建期 bundle 来源时，必须同步更新本节与 `THIRD_PARTY_NOTICES.md`。
- 桌面安装包与镜像的 SBOM 不是同一份文件，归档时按形态分别保存，不得互相替代。

## 3. SBOM 生成与校验

### 3.1 生成

```bash
pnpm run sbom
```

输出：

- `build/legal/sbom.spdx.json`：SPDX-2.3 文档，包条目优先来自 `pnpm licenses list --json --prod`。
- `build/legal/THIRD_PARTY_LICENSES.txt`：按许可证分组的 Markdown 清单。

当本地 pnpm store 缺少 tarball 依赖索引（例如 `ERR_PNPM_MISSING_PACKAGE_INDEX_FILE`）时，脚本自动回退为扫描 `pnpm list --prod --depth Infinity --parseable` 指向的已安装依赖，并从 `package.json` 与许可证文件推断许可证；两类来源都失败时命令以非零退出，不会生成空 SBOM。

### 3.2 校验

```powershell
node -e "const fs=require('fs');const s=JSON.parse(fs.readFileSync('build/legal/sbom.spdx.json','utf8'));if(s.spdxVersion!=='SPDX-2.3'||!Array.isArray(s.packages)||s.packages.length===0)throw new Error('SBOM 无效');console.log('SBOM ok:',s.packages.length)"
```

```bash
# 确认 SPDX 标识与包名非空
node -e "const fs=require('fs');const s=JSON.parse(fs.readFileSync('build/legal/sbom.spdx.json','utf8'));const bad=s.packages.filter((p)=>!p.SPDXID||!p.name);if(bad.length)throw new Error('存在空标识条目');console.log('entries:',s.packages.length)"
```

### 3.3 覆盖边界

- 桌面端 `SBOM` 只覆盖 pnpm 生产依赖；Electron 运行时、随包二进制、构建期 bundle 与 shell integration 未形成独立 SPDX 条目，按 2.6 矩阵处理。
- `documentNamespace` 与 `creationInfo.created` 含构建时间，桌面端两次构建的 SBOM 不会逐字节一致。
- 镜像内 npm SBOM 覆盖镜像内生产依赖；系统包由独立的 `system-packages.spdx.json` 覆盖，不再混入 npm SBOM。
- 系统包 SBOM 的 `licenseDeclared` 固定为 `NOASSERTION`，许可证名称只作为线索记录，不代表 SPDX 许可证结论或完整许可证文本。

### 3.4 容器镜像 SBOM

镜像构建时执行 `deploy/nas/generate-sbom.mjs`，在 `/app/legal/` 生成 npm 与系统包两套 SBOM。导出与校验：

```bash
# 从本地镜像导出 legal 目录
docker create --name yuna-legal yuna-headless-server:0.0.3
docker cp yuna-legal:/app/legal ./legal
docker rm yuna-legal

# 校验 npm SBOM
node -e "const fs=require('fs');const s=JSON.parse(fs.readFileSync('legal/sbom.spdx.json','utf8'));if(s.spdxVersion!=='SPDX-2.3'||!Array.isArray(s.packages)||!s.packages.length)throw new Error('npm SBOM 无效');console.log('image npm SBOM ok:',s.packages.length)"

# 校验系统包 SBOM 与许可证清单
node -e "const fs=require('fs');const s=JSON.parse(fs.readFileSync('legal/system-packages.spdx.json','utf8'));if(s.spdxVersion!=='SPDX-2.3'||!Array.isArray(s.packages)||!s.packages.length)throw new Error('系统包 SBOM 无效');const bad=s.packages.filter((p)=>!p.SPDXID||!p.name||!p.externalRefs?.length);if(bad.length)throw new Error('系统包条目缺少标识或 purl');console.log('image system SBOM ok:',s.packages.length)"
Test-Path legal/SYSTEM_PACKAGE_LICENSES.txt
```

镜像构建使用固定 `SOURCE_DATE_EPOCH`，同依赖与同系统包集合下 `documentNamespace` 与包条目可复现。

### 3.5 系统包 SBOM 生成边界

`deploy/nas/generate-sbom.mjs` 在镜像运行时阶段执行：

1. 先递归读取 `/app/node_modules` 与根 `package.json`，生成 npm 生产依赖 SBOM 与许可证清单。
2. 仅当 `/var/lib/dpkg/status` 存在时调用 `dpkg-query -W -f=...` 枚举系统包；非 Debian 环境直接跳过，不写空文件或占位文件。
3. 从 `/usr/share/doc/<package>/copyright` 提取 `License:` 名称，写入 `licenseComments` 与 `SYSTEM_PACKAGE_LICENSES.txt`；SPDX 的 `licenseConcluded`、`licenseDeclared` 统一为 `NOASSERTION`。
4. 每个系统包写入 `pkg:deb/debian/<name>@<version>?arch=<arch>` purl，便于外部工具定位。

不能把该系统包 SBOM 当作以下内容：

- 不是完整许可证文本集合；完整文本仍位于镜像 `/usr/share/doc/<package>/copyright`。
- 不是 Debian 仓库安全公告或漏洞扫描结果；漏洞以 `pnpm run security:audit` 与镜像扫描工具为准。
- 不是桌面安装包的二进制清单；桌面二进制仍需按发布物料清单核对哈希。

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

### 4.4 Docker 镜像与 digest

```bash
# 构建本地镜像
docker build -t yuna-headless-server:0.0.3 .

# 记录本地镜像 ID（不是仓库 digest）
docker image inspect yuna-headless-server:0.0.3 --format '{{.Id}}'

# 记录本地镜像配置摘要（不是仓库 digest）
docker image inspect yuna-headless-server:0.0.3 --format '{{.Config.Image}} {{.Created}}'

# 导出镜像归档并计算传输校验和
docker save yuna-headless-server:0.0.3 -o yuna-headless-server-0.0.3.tar
sha256sum yuna-headless-server-0.0.3.tar

# 只有推送到镜像仓库后才存在 RepoDigests；未推送时输出为空
docker image inspect yuna-headless-server:0.0.3 --format '{{json .RepoDigests}}'

# 远程仓库 digest 仅在推送后用以下命令读取；示例占位，不可当作已生成值
docker buildx imagetools inspect <registry>/<namespace>/yuna-headless-server:0.0.3
```

| 字段 | 来源 | 当前状态 | 发布写法 |
| --- | --- | --- | --- |
| 本地镜像 ID | `docker image inspect .Id` | 构建后可读 | 仅作本机构建标识，不写入公网发布说明 |
| `RepoDigests` | 推送后 `docker image inspect` | 未配置仓库，当前为空 | `<registry>/<namespace>/yuna-headless-server@sha256:<digest>` |
| 传输校验和 | `docker save` 后 `sha256sum` | 构建后可计算 | 与镜像归档文件成对归档 |
| 签名 / 证明 | `cosign` 或仓库签名服务 | 未接入 | 不得写“已签名”；保留 `unsigned` 或 `pending` |

- 本地 `docker image inspect` 只能得到镜像 ID；`RepoDigests` 仅在镜像推送到镜像仓库后才有值。
- 当前仓库未配置镜像仓库与推送流程，镜像 digest 发布属于待接入项；文档中的 `@sha256:<digest>` 是占位格式，不是真实摘要。
- `docker save` 归档的 SHA-256 可用于传输完整性校验，不等同于镜像签名或公证。

### 4.5 NAS 包

- `deploy/nas/synology/INFO` 的 `checksum="@CHECKSUM@"` 与 `deploy/nas/fnos/manifest` 的版本、平台占位符必须在打包时替换为真实值。
- 仓库内保留占位符，不以占位符或手填值充当已生成校验和。
- 群晖/fnOS 打包与校验和回填属于待实机验证项。

### 4.6 签名与公证占位

签名与公证依赖外部证书、Apple 账号或镜像仓库基础设施，当前均未完成，不能在发布说明中写成已完成。

| 产物 | 配置位置 | 当前事实 | 完成后的验证命令 |
| --- | --- | --- | --- |
| Windows 安装包 | `package.json` 的 `build.win` 与 electron-builder 签名环境 | 未配置代码签名证书 | `Get-AuthenticodeSignature .\release\build\Yuna_Setup_<version>.exe` 应显示 `Valid` |
| macOS 应用与 DMG | `package.json` 的 `build.mac.notarize=false`、`build.afterSign`、`.erb/scripts/notarize.js` | 默认不公证；缺少 `APPLE_ID`、`APPLE_ID_PASS`、`APPLE_TEAM_ID` 时脚本跳过 | `codesign --verify --deep --strict --verbose=2 <app>`、`spctl --assess --type execute <app>`、`xcrun notarytool log <id>` |
| Linux AppImage | 发布方额外签名流程 | 未配置签名 | `gpg --verify <AppImage>.sig <AppImage>` |
| Docker 镜像 | 镜像仓库或 `cosign` | 未配置仓库与签名 | `cosign verify <image>@sha256:<digest>` 或仓库签名校验 |

发布说明占位写法：

```text
Windows: unsigned（未配置代码签名）
macOS: unsigned, not notarized（未签名、未公证）
Linux: unsigned（未配置签名）
Container: unsigned（未配置镜像签名与仓库推送）
```

只有在对应命令实际通过后，才可删除 `unsigned` 或 `pending` 字样；截图、日志和 digest 一并归档。

### 4.7 发布归档步骤

建议在仓库外建立发布归档目录，避免把产物提交入库：

```text
release-archive/<version>/
├── desktop/                  # 实际平台的安装包与 blockmap（如有）
├── legal/                    # build/legal 或镜像导出的 legal 目录
├── container/                # docker save 归档、RepoDigests 文本、签名占位说明
├── nas/                      # SPK / fnOS 包（如实际产出）
├── release-manifest.json     # 由 generate-release-manifest 生成
├── SHA256SUMS.txt            # 由清单导出的纯文本校验和
├── verify-report.json        # verify-download-release --json 输出
└── logs/                     # 测试、构建、安全审计与 CI 日志
```

```powershell
# 1. 建立归档目录
$version = (Get-Content package.json | ConvertFrom-Json).version
$archive = "release-archive/$version"
New-Item -ItemType Directory -Force -Path "$archive/desktop","$archive/legal","$archive/container","$archive/nas","$archive/logs" | Out-Null

# 2. 复制真实产物；不存在的目录不要创建空目录冒充产物
Copy-Item "release/build/*" "$archive/desktop/" -Recurse -Force
Copy-Item "build/legal/*" "$archive/legal/" -Recurse -Force

# 3. 生成物料清单并导出文本校验和
pnpm run release:manifest -- release/build build/legal --out "$archive/release-manifest.json"
node -e "const fs=require('fs');const m=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));fs.writeFileSync(process.argv[2],m.files.map((f)=>f.sha256+'  '+f.path).join('\n')+'\n')" "$archive/release-manifest.json" "$archive/SHA256SUMS.txt"

# 4. 校验并保存报告
node scripts/verify-download-release.mjs --manifest "$archive/release-manifest.json" --json | Out-File "$archive/verify-report.json" -Encoding utf8
```

```bash
# 1. 建立归档目录
VERSION="$(node -p "require('./package.json').version")"
ARCHIVE="release-archive/$VERSION"
mkdir -p "$ARCHIVE"/{desktop,legal,container,nas,logs}

# 2. 复制真实产物；不存在的目录不要创建空目录冒充产物
cp -R release/build/. "$ARCHIVE/desktop/"
cp -R build/legal/. "$ARCHIVE/legal/"

# 3. 生成物料清单并导出文本校验和
pnpm run release:manifest -- release/build build/legal --out "$ARCHIVE/release-manifest.json"
node -e "const fs=require('fs');const m=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));fs.writeFileSync(process.argv[2],m.files.map((f)=>f.sha256+'  '+f.path).join('\n')+'\n')" "$ARCHIVE/release-manifest.json" "$ARCHIVE/SHA256SUMS.txt"

# 4. 校验并保存报告
node scripts/verify-download-release.mjs --manifest "$ARCHIVE/release-manifest.json" --json > "$ARCHIVE/verify-report.json"
```

归档纪律：

- `release-manifest.json` 中的路径相对于生成时的工作目录；归档后如需再次校验，使用 `--root` 指向仓库根或保留原相对结构。
- `SHA256SUMS.txt` 由清单派生，只作为发布页展示与人工比对，不替代 `verify-download-release.mjs` 的结构化校验。
- 容器归档必须同时保留 `docker save` tar、其 SHA-256、`RepoDigests` 文本（未推送时写明 `unavailable`）与签名状态。
- 未生成的 SBOM、digest、签名与 NAS 校验和不得用空文件、示例值或占位符充数；归档目录只放真实产物。

### 4.8 安装包配置与安装/卸载校验

静态配置与源码接线检查（只读，不执行安装）：

```bash
pnpm run verify:desktop-package
```

覆盖范围：

- `package.json` 的 `yuna:`/`magnet:` 协议、各平台 `.torrent` 关联、`.yuna-workspace`、Linux MimeType、NSIS 向导模式、图标、许可页与额外资源。
- `assets/installer.nsh` 的协议注册、`.torrent` OpenWithProgids、开发环境当前用户协议覆盖、卸载时按归属删除协议与清理原生消息主机/自启/打开方式。
- 主进程单实例、第二实例转发、macOS `open-url`/`open-file`、托盘注册、开机自启默认关闭与开发环境协议保护。

安装后或卸载后的只读探测（不修改系统）：

```powershell
# Windows：探测当前注册、卸载记录与自启残留
pnpm run verify:desktop-install -- --expect probe --installer release/build/Yuna_Setup_0.0.3.exe --app-dir "C:\Program Files\Yuna"

# 卸载完成后确认残留已清理
pnpm run verify:desktop-install -- --expect removed --app-dir "C:\Program Files\Yuna"
```

```bash
# macOS：检查应用包 Info.plist 与 LaunchAgents 残留
pnpm run verify:desktop-install -- --app-dir /Applications/Yuna.app

# Linux：检查桌面入口 MimeType、原生消息主机与默认处理器
pnpm run verify:desktop-install -- --app-dir ./Yuna-0.0.3.AppImage
```

- Windows 检查系统（HKCR）与当前用户（HKCU）的 `yuna`/`magnet` 协议、`.torrent` OpenWithProgids、卸载记录、Run 自启值与安装目录；macOS 检查 `CFBundleURLTypes`、`CFBundleDocumentTypes`、LaunchAgents 与可选的 `codesign` 状态；Linux 检查用户级 `.desktop`、图标、原生消息主机与可选的 `xdg-mime` 结果。
- 未提供路径的检查显示 `SKIP`，不得视为通过；`--require-signature` 仅在要求签名时把未签名视为失败。
- 干净系统实机验收仍需人工完成：安装、首次启动、`yuna:`/`magnet:`/`.torrent` 唤起、第二实例聚焦、托盘与自启、卸载后注册表/Library/LaunchAgents/desktop 文件与安装目录无残留。本轮只执行静态校验与只读探测，`DC-MIG-090` 与 `DC-ACC-009` 保持未勾选。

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
| `terminal-finalize-journal.jsonl` | 任务终态 durable journal，用于崩溃后恢复终态、活动与传输统计 |
| `nat-diagnostics.json` / `geoip-database.txt` | NAT 诊断与 GeoIP 本地数据 |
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
- 隐私说明当前以仓库文档交付，不放进桌面安装包或镜像的 `/app/legal/`；`legal` 目录只包含 SBOM 与许可证物料。对外发布时需在发布页、安装说明或产品内同步同一版本的隐私说明。
- 隐私说明文件本身不参与 SBOM 生成；如需纳入发布归档校验，应把它加入物料清单并在发布说明中记录 SHA-256，不得把文档版本号当作已校验。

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
- 桌面端 SBOM 的创建时间与文档命名空间含时间戳，不能逐字节复现。
- 镜像内 SBOM 使用固定 `SOURCE_DATE_EPOCH` 与内容派生命名空间，同依赖、同系统包集合下可重复；系统包集合本身仍随 Debian 仓库变化。
- Docker 基础镜像使用移动标签 `node:24-bookworm-slim`，`apt-get` 安装的系统包版本随 Debian 仓库变化。
- Docker 构建阶段使用根 `pnpm-lock.yaml`，运行阶段使用 `deploy/nas/server-dependencies.json` 与 `deploy/nas/server-runtime-lock.yaml` 执行 `pnpm install --prod --frozen-lockfile`，运行期直接与传递依赖均已锁定。
- 因此当前可复现边界是「同提交、同工具链、同平台可重复构建并通过相同检查」，不是「发布产物逐字节一致」。逐字节复现所需的镜像 digest 固定与依赖锁文件属于待接入项。

## 7. 发布前检查命令

在仓库根目录按顺序执行；任一失败即停止发布。

```bash
# 1. 依赖与工作区
pnpm install --frozen-lockfile

# 2. 生产依赖安全与许可证巡检（critical/high 阻断发布）
pnpm run security:audit
pnpm run deps:license-audit

# 3. 服务端类型检查、构建与运行镜像清单校验
pnpm run server:typecheck
pnpm run server:build
pnpm run check:headless-runtime

# 4. 服务端测试与契约
pnpm exec jest src/server --runInBand
pnpm run docs:openapi:check

# 5. 文档与规则
pnpm run docs:lint
pnpm run rules:check

# 6. 生成桌面端 SBOM 与依赖许可证清单
pnpm run sbom
node -e "const fs=require('fs');const s=JSON.parse(fs.readFileSync('build/legal/sbom.spdx.json','utf8'));if(s.spdxVersion!=='SPDX-2.3'||!s.packages?.length)throw new Error('SBOM 无效');console.log('SBOM ok:',s.packages.length)"

# 7. 校验协议、文件关联、安装器与运行时接线
pnpm run verify:desktop-package

# 7.1 安装后/卸载后只读探测（按平台提供路径；未提供路径的项显示 SKIP）
pnpm run verify:desktop-install -- --expect probe

# 7.2 扩展可发布产物：打包、可复现校验与固定扩展 ID 核对
pnpm run package:extension
pnpm run verify:extension

# 7.3 CLI 真实启动 E2E（需要桌面会话；本地无桌面会话时记录为未执行，不得伪造 PASS）
pnpm run test:e2e:cli

# 8. 打包资源预检（按目标平台追加 --win/--mac/--linux 与架构）
pnpm run package:preflight -- --win --x64

# 9. 生成桌面安装包（每次只执行实际目标平台）
# Windows
pnpm run package:win
# macOS
pnpm run package:mac
# Linux
pnpm run package:linux

# 10. Docker 构建、健康检查与镜像 SBOM 导出
docker build -t yuna-headless-server:0.0.3 .
docker compose up -d --wait
curl -fsS http://127.0.0.1:17800/api/health/ready
docker compose down
docker create --name yuna-legal yuna-headless-server:0.0.3
docker cp yuna-legal:/app/legal ./legal
docker rm yuna-legal
node -e "const fs=require('fs');const s=JSON.parse(fs.readFileSync('legal/sbom.spdx.json','utf8'));if(s.spdxVersion!=='SPDX-2.3'||!s.packages?.length)throw new Error('镜像 npm SBOM 无效');console.log('image npm SBOM ok:',s.packages.length)"
node -e "const fs=require('fs');const s=JSON.parse(fs.readFileSync('legal/system-packages.spdx.json','utf8'));if(s.spdxVersion!=='SPDX-2.3'||!s.packages?.length)throw new Error('系统包 SBOM 无效');console.log('image system SBOM ok:',s.packages.length)"

# 11. 生成并校验发布物料清单（仅桌面时去掉 legal；执行过镜像导出时保留）
pnpm run release:manifest -- release/build build/legal legal --out release-manifest.json
node scripts/verify-download-release.mjs --manifest release-manifest.json

# 12. 记录镜像 digest 与签名状态（未推送/未签名时明确写 unavailable / unsigned）
docker image inspect yuna-headless-server:0.0.3 --format '{{json .RepoDigests}}'
```

补充：

- 扩展、CLI、媒体链路 E2E 在 `.github/workflows/download-server.yml` 中定义；该工作流尚未在真实 CI 首次运行，本地执行不能替代 CI 结果。
- `docker compose up` 需要可用的 `.env`，且 `ARIA2_SECRET`、`YUNA_AUTH_TOKEN` 必须为强随机值；不得使用示例值。
- 归档至少包含：安装包、镜像归档或 digest、桌面 `build/legal/`、镜像导出的 `legal/`（含系统包 SBOM）、物料清单、`SHA256SUMS.txt`、校验报告、签名状态说明与测试日志；目录结构与命令见 4.7。
- `verify-download-release.mjs` 只校验清单中列出的文件；未列入清单的 SBOM、digest 或签名不得视为已校验。

## 8. 待接入项

| 项目 | 当前事实 | 交付要求 |
| --- | --- | --- |
| 桌面安装/卸载实机验收 | 已提供 `verify:desktop-package` 静态校验与 `verify:desktop-install` 只读探测；当前环境未在干净系统执行安装、唤起、卸载与残留复核 | 在各平台干净环境执行 4.8 的人工清单，并保存 `verify:desktop-install` 输出；完成前 `DC-MIG-090`、`DC-ACC-009` 不得勾选 |
| 桌面代码签名与公证 | `mac.notarize=false`，Windows/Linux 无签名配置；`.erb/scripts/notarize.js` 在缺少 Apple 凭据时跳过 | 在生产分发前完成签名、公证与验证；在此之前发布说明需明确系统拦截风险 |
| 桌面二进制 SBOM 覆盖 | Electron 运行时、`resources/bin`、`resources/binaries`、`filee`、daemon、CLI 与构建期 bundle 未形成独立 SPDX 条目 | 保持 `THIRD_PARTY_NOTICES.md` 与物料清单同步；如需完整 SPDX，需为二进制建立来源与许可证映射 |
| Docker 镜像 SBOM 与许可证 | 构建脚本已生成 npm 与 Debian 系统包两套 SBOM；Docker daemon 不可用，未实机构建验证 | 发布时导出 `legal/` 并校验两份 SBOM；系统包许可证结论仍为 `NOASSERTION` |
| 镜像 digest | 未配置镜像仓库；`RepoDigests` 当前为空 | 推送后记录 `RepoDigests` 并写入发布说明；不得使用占位 digest |
| 自动校验和发布 | `release:manifest` 与 `verify-download-release` 已存在，归档仍为手工步骤 | 每次构建后由真实产物生成清单并归档；未执行脚本时不得写“已生成” |
| 隐私政策正文 | 已提供 `docs/download-center-privacy.md`，主体与联系方式待发布方补充 | 发布方补充主体、联系方式与响应期限，并在发布页同步同一版本 |
| NAS 包校验和 | `INFO`/`manifest` 为占位符 | 打包时回填真实校验和并实机安装验证 |
| CI 首跑 | 工作流已定义 | 在真实 CI 完成首跑并留存结果 |
| Safari 扩展 | 未接入 Xcode 工程、无 App Store 包、无配对验证；文档明确不支持 | 如需完整浏览器覆盖，按 `resources/safari-web-extension/README.md` 的接入清单推进后再纳入验收 |

## 9. 相关文档

- 部署与运维命令：[`docs/download-center-operations.md`](./download-center-operations.md)
- 依赖与许可证巡检：[`docs/dependency-license-audit.md`](./dependency-license-audit.md)
- Headless 环境变量与安全边界：[`docs/headless-server.md`](./headless-server.md) 的「4. 环境变量」「5. 安全模型」
- NAS 平台包：[`deploy/nas/README.md`](../deploy/nas/README.md)、[`deploy/nas/synology/README.md`](../deploy/nas/synology/README.md)、[`deploy/nas/fnos/README.md`](../deploy/nas/fnos/README.md)
- 剩余任务与验收门禁：[`docs/download-center-migration-backlog.md`](./download-center-migration-backlog.md) 的「6. P1：交付工程、发布与运维」「8. 交付验收门禁」

## 10. 本机验收证据（2026-11-20）

> 环境：Windows `win32`，Node `v24.13.0`（低于 `engines.node >=24.15.0`，仅告警），pnpm `10.28.2`；`pnpm-lock.yaml` 未修改。Docker daemon 与真实浏览器在本机不可用。

| 检查 | 结果 | 证据与边界 |
| --- | --- | --- |
| `pnpm run verify:desktop-package` | PASS 71/71 | 协议、文件关联、NSIS 安装/卸载宏、托盘/自启/单实例接线均通过 |
| `pnpm run verify:desktop-install -- --expect probe` | PASS（含 SKIP） | `win-installer` 与 `win-app-exe` 因未提供安装包/安装目录显示 SKIP；仅只读探测到本机开发态注册表与自启项，未代表干净系统安装/卸载结果 |
| `pnpm run package:extension` | PASS | 生成 `dist-download-extension` 下 Chrome/Edge/Firefox 目录、zip、`version.json`、`build-report.json`、`SHA256SUMS.txt` 与 `INSTALL.md` |
| `pnpm run verify:extension` | PASS | 两次独立打包 SHA-256 一致：Chrome `43b88f08…c82`、Edge `dc771856…1b0`、Firefox `d1c5c170…f73`；固定扩展 ID：Chrome/Edge `ogfemejcaejnmpkidbcjefgehddmfndh`、Firefox `download-bridge@yuna.local` |
| `pnpm run test:e2e:cli` | PASS（CLI-C01） | 真实启动 Claude Code 并在 OS 进程表命中 `claude.exe`；报告位于 `node_modules/.cache/yuna-e2e-cli/<时间戳>/report.md`。调试会话现已跳过首次引导，避免引导窗口阻塞 nodeServer 就绪 |
| 定向 Jest（扩展/原生主机/插件/引导/SBOM） | PASS | 51 个套件、280 个用例通过；1 个默认跳过套件为 `mediaSegmentNetwork.integration.test.ts`，设置 `YUNA_E2E_MEDIA=1` 后单独运行通过 |
| 插件 SDK 示例流程 | PASS | `plugin:keygen` → `plugin:sign` → `plugin:validate` → `plugin:package` 全部成功，产物 `hello-world.yunaext` 1711 字节；`pluginSdkHeadless.test.ts` 覆盖 Headless 读包/验签/钩子执行 |
| `pnpm run sbom` | PASS（回退路径） | 本机 `pnpm licenses list --json --prod` 因 `xlsx` tarball 的 `ERR_PNPM_MISSING_PACKAGE_INDEX_FILE` 不可用，脚本回退扫描已安装生产依赖并生成 2463 个 SPDX 包条目 |
| `pnpm run deps:license-audit -- --skip-size` | PASS | 生产依赖闭包 933、已安装 905、跨平台可选未安装 28；许可证分布与多版本清单已输出 |
| `pnpm run check:headless-runtime` | PASS | 编译产物 1427 个引用、运行期包 16 个、清单声明 16 个一致 |
| `pnpm run docs:lint` / `docs:openapi:check` / `rules:check` | PASS | 文档完整性 0 问题；OpenAPI 120 操作/120 `operationId`；规则与注释脱敏校验通过 |
| `pnpm run release:manifest -- dist-download-extension build/legal --out build/legal/release-manifest.json` + `node scripts/verify-download-release.mjs --manifest build/legal/release-manifest.json --root .` | PASS 120/120 | 从真实扩展产物与 `build/legal` 生成并逐文件校验 SHA-256；扩展 zip 摘要与 `verify:extension` 输出一致 |

仍未由本机证据覆盖的外部阻塞：

- Docker daemon 不可用：未执行 `docker build`、`docker compose up`、镜像内 npm/系统包 SBOM 导出与镜像 digest 记录。
- 真实浏览器不可用：未执行 `test:e2e:extension` 的 Chrome/Edge/Firefox 安装、原生消息配对与提交流程；`DC-MIG-091` 的实机商店/侧载验收仍待补。
- 无干净系统：未执行真实安装包安装、协议唤起、升级/卸载残留检查，也未执行 Windows 签名、macOS 公证；`DC-MIG-090` 仍以实机结果为准。
- 插件桌面安装 E2E 未执行；当前仅验证脚手架、签名、打包与 Headless 读包链路。
- 桌面 SBOM 仍不含 Electron 运行时与随包二进制的独立 SPDX 条目。
- `.github/workflows/download-server.yml` 尚未在真实 CI 首跑。
