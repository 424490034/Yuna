# 第三方依赖与许可证巡检报告

> 对应任务：`DC-MIG-120` 第三方依赖与许可证巡检。
> 审计日期：2026-11-19（2026-11-20 验收复跑结果一致：critical 0 / high 0 / moderate 23 / low 2，生产闭包 933、体积 2017.22 MB、重复依赖 85 组）。
> 审计范围：`pnpm-lock.yaml` 中根包与 `packages/dsh-bridge` 的生产依赖闭包；Docker 运行期清单在 2.3 单独审计。不包含 devDependencies、Electron 运行时、随包二进制、Docker 基础镜像与系统包。Docker 系统包由 `deploy/nas/generate-sbom.mjs` 在镜像构建时单独生成 SBOM，覆盖说明见 `docs/download-center-release.md` 的「2.6 SBOM 覆盖矩阵」与「3.5 系统包 SBOM 生成边界」。

## 1. 审计环境

| 项目 | 值 |
| --- | --- |
| 操作系统 | Windows（win32） |
| Node.js | v24.13.0 |
| pnpm | 10.28.2 |
| 仓库版本 | `0.0.3` |
| 依赖锁文件 | `pnpm-lock.yaml`（未修改） |
| 审计 registry | `https://registry.npmjs.org` |

说明：`package.json` 的 `engines.node` 要求 `>=24.15.0`，本次环境为 `v24.13.0`，`pnpm` 输出引擎不匹配告警。审计与脚本仍可执行，但正式发布应在 Node `24.15.0` 及以上环境复跑。

## 2. 生产依赖漏洞统计

执行 `pnpm run security:audit`（内部调用 `pnpm audit --prod`）的结果：

| 级别 | 数量 |
| --- | --- |
| critical | 0 |
| high | 0 |
| moderate | 23 |
| low | 2 |
| 合计 | 25 |

审计元数据：生产依赖总数 936，devDependencies 0。本次必须显式指定官方 registry，镜像源不提供 audit 端点：

```powershell
pnpm audit --prod --registry https://registry.npmjs.org
```

### 2.1 高危状态（已解除）

| 项目 | 内容 |
| --- | --- |
| 公告 | GHSA-fc5q-39xc-vjpf（ReDoS through single-branch repeated extglobs） |
| 包 | `picomatch` |
| 受影响版本 | `<=4.0.7` |
| 当前命中版本 | `picomatch@2.3.2` |
| 依赖路径 | `. > globby@16.2.1 > fast-glob@3.3.3 > micromatch@4.0.8 > picomatch@2.3.2` |
| 上游状态 | 公告已于 2026-11-18T15:38:56Z 撤销（OSV/GHSA 均为 `withdrawn`） |
| 当前审计结果 | 官方 registry 不再返回该高危项，`critical=0`、`high=0` |
| 最新版本 | 截至审计日 registry 最新版本仍为 `4.0.7`，无可引用的修复版本 |

结论：该高危项由上游撤销解除，不需要修改 `pnpm-lock.yaml`，也不存在可通过升级消除的版本。为避免公告撤销后仍保留异常模式风险，生产调用侧新增了模式复杂度守卫（`src/main/utils/ai/tools/openclaw/glob/patternGuard.ts`），对超长模式、过多分组、过深嵌套和过多择一分支直接拒绝，并补充 Jest 回归。该守卫属于纵深防御，不改变依赖解析结果。

复核命令：

```powershell
pnpm why picomatch
pnpm audit --prod --registry https://registry.npmjs.org
```

### 2.2 中危与低危

| 模块 | 当前版本/路径 | 受影响范围 | 修复版本 | 建议 |
| --- | --- | --- | --- | --- |
| `uuid` | 直接依赖 `9.0.1` | `<11.1.1` | `>=11.1.1` | 计划升级到 11.x，属主版本升级，需回归 UUID 调用点 |
| `hono` | `@ai-sdk/devtools > hono@4.12.27` | `<4.13.16`（多条公告覆盖 `<4.12.34`、`<4.13.5`、`<4.13.7`、`<4.13.11`、`<4.13.16`） | `>=4.13.16` | 通过 overrides 或上游升级到 `4.13.19`（已安装的另一路径版本） |
| `@hono/node-server` | `@ai-sdk/devtools > @hono/node-server@1.19.14` | `<1.19.18`、`>=1.19.10 <2.1.3` | `>=1.19.18` 或 `>=2.1.3` | 与 `hono` 一并升级 |
| `@opentelemetry/core` | 直接依赖固定 `2.0.0` | `<2.8.0` | `>=2.8.0` | 升级直接依赖并核对 `sdk-trace-*` 兼容性 |
| `qs` | `@larksuiteoapi/node-sdk > qs@6.15.3` | 多条公告，最高要求 `>=6.16.1` | `>=6.16.1` | 通过 overrides 固定到 `6.17.1` |
| `morgan` | 直接依赖 `1.11.0` | `<1.12.1` | `>=1.12.1` | 升级直接依赖 |
| `smol-toml` | 直接依赖 `1.8.0` | `<=1.8.0` | `>=1.9.0` | 升级直接依赖 |
| `hono`（低危） | `@ai-sdk/devtools > hono@4.12.27` | `<4.13.16` | `>=4.13.16` | 随中危 `hono` 一并修复 |

说明：`pnpm dedupe --check` 同时提示可将 `hono@4.12.27` 提升到 `4.13.19`、`@hono/node-server@1.19.14` 提升到 `1.19.19`、`qs@6.15.3` 提升到 `6.17.1`，与上述修复方向一致。本次未执行 `pnpm dedupe`，锁文件保持不变。

### 2.3 Docker 运行期清单独立审计

Docker 运行镜像使用 `deploy/nas/server-dependencies.json` 与 `deploy/nas/server-runtime-lock.yaml` 作为独立的运行期闭包。本次将该清单中的 `lodash` 从 `4.17.23` 提升到 `4.18.1`，并通过 `pnpm.overrides` 将 `qs` 固定到 `6.17.1`：

```powershell
$tmp = Join-Path $env:TEMP 'yuna-headless-runtime-audit'
Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $tmp | Out-Null
Copy-Item deploy/nas/server-dependencies.json "$tmp/package.json"
Copy-Item deploy/nas/server-runtime-lock.yaml "$tmp/pnpm-lock.yaml"
Push-Location $tmp
pnpm install --prod --frozen-lockfile --ignore-workspace
pnpm audit --prod --registry https://registry.npmjs.org
Pop-Location
```

结果：`No known vulnerabilities found`。运行期闭包包含 16 个直接依赖，安装闭包共 129 个包。

## 3. 许可证清单

### 3.1 统计口径

- 生产依赖闭包：933 个包标识（含 workspace 生产依赖与可选依赖）。
- 依赖层级：直接依赖 216 个、传递依赖 717 个、workspace 导入器 2 个（根包与 `packages/dsh-bridge`）。
- 已检查安装包：905 个。
- 未安装：28 个，均为当前平台未安装的跨平台可选二进制（`@img/sharp-*`、`@koromix/koffi-*`、`@napi-rs/canvas-*` 等）。
- 安装体积：2017.22 MB（包含所有平台可选二进制，不等于安装包体积）。
- `xlsx@0.20.3` 来自 SheetJS 官方 tarball，已按安装目录计入 `Apache-2.0`。
- 逐包许可证清单以 `pnpm run sbom` 生成的 `build/legal/THIRD_PARTY_LICENSES.txt` 为准；本报告只列分布与需关注项，不复制 905 行明细。

### 3.2 许可证分布

| 许可证 | 包数量 |
| --- | --- |
| MIT | 663 |
| Apache-2.0 | 120 |
| ISC | 38 |
| BSD-3-Clause | 28 |
| BSD-2-Clause | 17 |
| MIT OR Apache-2.0 | 7 |
| BlueOak-1.0.0 | 7 |
| LGPL-3.0-or-later | 6 |
| 0BSD | 3 |
| (MIT OR CC0-1.0) | 2 |
| Apache-2.0 AND LGPL-3.0-or-later | 2 |
| MIT/X11 | 2 |
| (AFL-2.1 OR BSD-3-Clause) | 1 |
| Python-2.0 | 1 |
| (MIT OR WTFPL) | 1 |
| (BSD-2-Clause OR MIT OR Apache-2.0) | 1 |
| (MIT OR GPL-3.0-or-later) | 1 |
| (MIT AND Zlib) | 1 |
| BSD | 1 |
| (BSD-3-Clause OR GPL-2.0) | 1 |
| Unlicense | 1 |
| UNKNOWN | 1 |

### 3.3 异常与需关注许可证

| 包 | 版本 | 许可证 | 处理结论 |
| --- | --- | --- | --- |
| `@img/sharp-libvips-darwin-x64`、`@img/sharp-libvips-darwin-arm64`、`@img/sharp-libvips-linux-x64`、`@img/sharp-libvips-linux-arm64`、`@img/sharp-libvips-linuxmusl-x64`、`@img/sharp-libvips-linuxmusl-arm64` | `1.3.4` | `LGPL-3.0-or-later` | 作为 `sharp` 可选原生依赖随平台分发；需在第三方声明与安装包 legal 物料中保留 LGPL 文本与来源说明，动态链接使用不触发源码开放义务 |
| `@img/sharp-win32-x64`、`@img/sharp-win32-arm64` | `0.35.5` | `Apache-2.0 AND LGPL-3.0-or-later` | 同上，Windows 包需保留双许可证声明 |
| `node-forge` | `1.4.3` | `(BSD-3-Clause OR GPL-2.0)` | 选择 BSD-3-Clause 分支使用，无需按 GPL 分发 |
| `jszip` | `3.10.1` | `(MIT OR GPL-3.0-or-later)` | 选择 MIT 分支使用 |
| `json-schema` | `0.4.0` | `(AFL-2.1 OR BSD-3-Clause)` | 选择 BSD-3-Clause 分支使用 |
| `buffers` | `0.1.1` | `UNKNOWN` | 包内无 LICENSE 文件且 `package.json` 未声明许可证；作为 `unzip` 传递依赖存在，建议在发布前定位来源并补充声明，或在后续替换/移除该依赖 |

其余 `MIT OR Apache-2.0`、`MIT OR WTFPL`、`Unlicense`、`CC0-1.0`、`Python-2.0` 等均为宽松或双许可，可按宽松分支使用。未发现生产闭包内的 `AGPL`、`SSPL`、`BUSL` 或 `CC-BY-NC`。

### 3.4 既有合规物料

- 主许可证：`LICENSE`（MIT）。
- 第三方声明：`THIRD_PARTY_NOTICES.md`。
- 依赖许可证清单与 SPDX SBOM：`pnpm run sbom` 生成到 `build/legal/`，发布流程见 `docs/download-center-release.md`。
- Docker 镜像内另由 `deploy/nas/generate-sbom.mjs` 生成 `system-packages.spdx.json` 与 `SYSTEM_PACKAGE_LICENSES.txt`；系统包许可证只提取名称，SPDX 结论为 `NOASSERTION`。
- 本次未重新生成 `build/legal/`，也未修改第三方声明；正式发布仍以实际打包生成的 SBOM 与许可证清单为准。

## 4. 重复依赖与体积风险

### 4.1 重复依赖

生产闭包中同名多版本依赖共 85 组，主要集中如下：

| 包 | 版本 |
| --- | --- |
| `@types/node` | `22.20.0`、`24.13.2`、`24.19.2`、`26.6.6` |
| `onnxruntime-common` | `1.21.0`、`1.22.0-dev.20250409-89f8206ba4`、`1.24.0-dev.20251116-b39e144322`、`1.24.3` |
| `semver` | `5.7.2`、`7.7.4`、`7.8.5`、`7.8.6` |
| `undici-types` | `6.21.0`、`7.18.2`、`7.24.6`、`8.9.0` |
| `cookie-signature` | `1.0.6`、`1.0.7`、`1.2.2` |
| `debug` | `2.6.9`、`4.3.4`、`4.4.3` |
| `iconv-lite` | `0.4.24`、`0.6.3`、`0.7.3` |
| `media-typer` | `0.3.0`、`1.1.1`、`2.0.0` |
| `ms` | `2.0.0`、`2.1.2`、`2.1.3` |
| `qs` | `6.15.3`、`6.16.2`、`6.17.1` |
| `readable-stream` | `1.0.34`、`2.3.8`、`3.6.2` |
| `string_decoder` | `0.10.31`、`1.1.1`、`1.3.0` |
| `tslib` | `1.14.1`、`2.8.1`、`2.9.1` |
| `@hono/node-server` | `1.19.14`、`2.1.8` |
| `@huggingface/transformers` | `3.8.1`、`4.2.0` |
| `@napi-rs/canvas` | `0.1.100`、`1.0.2` |

`pnpm dedupe --check` 退出码为 1，提示锁文件可去重但本次未应用。重复版本主要来自旧版传递依赖和跨平台原生包，不直接等同于运行时加载两份；需在升级 `hono`、`qs`、`picomatch` 时一并收敛。

### 4.2 体积风险

生产闭包安装体积约 2017 MB，包含所有支持架构的可选二进制，实际安装包按平台裁剪。体积前 15：

| 包 | 版本 | 许可证 | 体积(MB) |
| --- | --- | --- | --- |
| `onnxruntime-node` | `1.24.3` | MIT | 210.14 |
| `onnxruntime-node` | `1.21.0` | MIT | 207.82 |
| `onnxruntime-web` | `1.26.0-dev.20260416-b7804b056c` | MIT | 127.69 |
| `onnxruntime-web` | `1.22.0-dev.20250409-89f8206ba4` | MIT | 89.02 |
| `pdf-poppler` | `0.2.3` | ISC | 83.85 |
| `gpt-tokenizer` | `3.4.0` | MIT | 50.64 |
| `@huggingface/transformers` | `3.8.1` | Apache-2.0 | 46.07 |
| `@napi-rs/canvas-win32-x64-msvc` | `0.1.100` | MIT | 36.01 |
| `@napi-rs/canvas-win32-x64-msvc` | `1.0.2` | MIT | 35.95 |
| `pdfjs-dist` | `4.10.38` | Apache-2.0 | 35.62 |
| `@napi-rs/canvas-linux-x64-gnu` | `0.1.100` | MIT | 31.85 |
| `@napi-rs/canvas-linux-x64-gnu` | `1.0.2` | MIT | 31.85 |
| `@napi-rs/canvas-darwin-x64` | `0.1.100` | MIT | 30.07 |
| `@napi-rs/canvas-darwin-x64` | `1.0.2` | MIT | 30.06 |
| `@napi-rs/canvas-win32-arm64-msvc` | `1.0.2` | MIT | 29.33 |

风险点：

- `onnxruntime-node` 与 `onnxruntime-web` 各有两套版本，原生包体积大且跨平台可选包会放大安装目录。
- `@napi-rs/canvas` 同时存在 `0.1.100` 与 `1.0.2`，各平台二进制重复。
- 上述体积为 `node_modules` 统计，不含 Electron 运行时、`resources/` 二进制与安装器压缩差异；发布时应以实际安装包与 SBOM 为准。

## 5. 已知接受风险

| 风险 | 当前状态 | 结论 |
| --- | --- | --- |
| `picomatch` 公告 GHSA-fc5q-39xc-vjpf | 上游已于 2026-11-18T15:38:56Z 撤销；官方 registry 审计不再返回高危 | 已解除，不修改锁文件；生产调用侧保留模式复杂度守卫作为纵深防御 |
| 中危依赖（`uuid`、`hono`、`@hono/node-server`、`@opentelemetry/core`、`qs`、`morgan`、`smol-toml`） | 均有修复版本，但涉及直接依赖主版本升级或 overrides | 沿用既有安全策略“按发布节奏升级”；本次不升级、不改锁，发布前需确认是否接受 |
| `buffers` 许可证缺失 | 传递依赖，包内无 LICENSE | 需人工补充来源与许可证声明；不构成高危漏洞 |
| Node 版本低于 engines 要求 | 本次 `v24.13.0`，要求 `>=24.15.0` | 正式复跑与发布需切换到 Node `24.15.0+` |
| `pnpm licenses list --prod` 失败 | 当前 store 缺少 `xlsx` tarball 索引，报 `ERR_PNPM_MISSING_PACKAGE_INDEX_FILE` | 工具环境问题；`pnpm run sbom` 已回退扫描已安装生产依赖并成功生成 SBOM，许可证巡检仍使用本报告脚本；不影响运行时 |

## 6. 复跑命令

```powershell
# 环境确认（正式发布要求 Node >=24.15.0）
node -v
pnpm -v

# 生产依赖漏洞审计；脚本内部显式使用官方 registry，存在 critical/high 时退出码为 1
pnpm run security:audit

# 直接核对官方 registry 的高危状态（镜像源 audit 端点不可用）
pnpm audit --prod --registry https://registry.npmjs.org

# 核对公告状态与生产依赖路径
pnpm why picomatch

# 许可证、异常许可证、依赖层级、重复版本与体积巡检
pnpm run deps:license-audit

# 需要归档到 build/security 时
pnpm run deps:license-audit -- --out build/security/dependency-license-audit.md

# 官方许可证清单（需 store 完整；当前工作区对 xlsx tarball 会失败）
pnpm licenses list --prod

# 检查锁文件是否可去重（只检查，不写入）
pnpm dedupe --check
```

审计产物：

- `build/security/audit.json`：`pnpm audit --prod --registry https://registry.npmjs.org` 原始 JSON。
- `build/security/audit-summary.md`：漏洞计数与 critical/high 摘要。
- `build/security/dependency-license-audit.md`：按需生成，不随仓库提交。

## 7. 结论

- 官方 registry 生产审计当前为 `critical=0`、`high=0`；`picomatch@2.3.2` 对应公告 GHSA-fc5q-39xc-vjpf 已于 2026-11-18T15:38:56Z 由上游撤销，依赖路径未变、锁文件未改。
- 23 个中危与 2 个低危均有修复版本，但涉及直接依赖升级或 `pnpm.overrides`，本次按要求未修改依赖与锁文件。
- 许可证以 MIT/Apache-2.0/ISC/BSD 为主；需关注 `sharp-libvips` 的 LGPL 声明与 `buffers` 的许可证缺失。
- 依赖层级为直接 216、传递 717、workspace 导入器 2；重复版本 85 组，体积约 2017.22 MB，风险集中在 `onnxruntime-*`、`@napi-rs/canvas` 与旧版传递依赖，需在后续依赖治理中收敛。
