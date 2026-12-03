# 第十一期第三轮 R3-09：跨切面交付 / 安全 / 数据迁移 / 打包（只读）

> 上游：`D:\code\oh-my-pi`，基线 `0ba99d7b35`（19.2.1）→ HEAD `2c974c4c29`（19.4.1，3560 commits）。
> 下游：`D:\code\me\yuan-platform`（Electron + React/TS，`vite`，版本 `0.0.5`）。
> 方法：`git diff/log/show` 精读上游依赖、session/stats/catalog schema、安全相关提交；对下游 `bundle-ide-tool.mjs`、`natives-matrix.mjs`、electron-builder 配置、`generate-sbom.mjs`、session/stats 存储、security 内核逐点核对。**只读，未运行 build/package/test，未改业务代码。**
> 去重（66 号清单及既有证据已覆盖，本报告不重复展开）：P0-01 worker 升级、P0-02 native 单 addon 契约、P0-12 / TC-08-1 SQLite 幂等原语、08 轨道 `aiu_nano`/`tool_approvals` 数据面设计、D10 LSP/SSH/computer 安全、D09 版本单一来源。本轮只补「跨切面」新信息与交付/合规缺口。

---

## 1. 背景与结论摘要

1. 上游 19.3/19.4 的依赖大版本（Babel 8 / OTel 3 / React 19.3 / Vite 8.3 / TS 7 / puppeteer 25.18）对**宿主依赖图无影响**（下游独立栈），但 **worker 捆绑产物会带入上游传递依赖**，因此现有「仅宿主 prod 的 SPDX SBOM」无法覆盖真正出厂的 worker bundle，是本轮最实质的交付/合规缺口。
2. 上游新增的是**可选字段级 schema 演进**（session v3、stats aiu/tool_approvals、catalog 阶梯），下游自有 session/stats/catalog 结构**均为可增量扩展**，无破坏性库迁移；但 `retainedPrompts`/`blocks`、`aiu`、`forkBaseline` 若要落地需补写入端与聚合端。
3. native 单 addon 对 **asar/extraResources/矩阵脚本基本无破坏**（下游复制整包、asarUnpack 用通配、矩阵按 `pi_natives.<platform>.node`），真正风险集中在 **arm64 回退版本偏斜** 与 **多平台 leaf 缺失时的 fail-loud**。
4. 安全面新增大量可借鉴加固（execve 语义、bash AST 审批、浏览器凭据/URL 脱敏、auto-qa PII、repository-relative 校验、凭据加密），其中多数**依赖 19.4 native 或属独立加固**，应按「可独立做 / 随升级做」分流。
5. 可观测新增字段集中在 **AI credits（aiu/aiuUnknownCalls）、成本分档（costNoCacheInput/serviceTier/costUnpriced）、purpose/agentType**；下游 `usageJournal`/`costDashboard` 需增量接线，属 P1。

---

## 2. 依赖与供应链

### 2.1 上游升级面（对下游的实际影响）

| 依赖 | 19.2.1 → 19.4.1 | 下游现状 | 判定 |
|---|---|---|---|
| Babel | 7.29 → **8.1.3**（major） | 不使用 | 宿主 N/A |
| OpenTelemetry | 2.9/0.220 → **3.1.1/0.301**（major） | 仅 trace（`@opentelemetry/sdk-trace-*` 2.x） | 宿主 N/A，独立栈 |
| React / Vite | 19.2.7/8.1.4 → 19.3.1/8.3.8 | 19.2.8/8.3.x | 宿主 N/A |
| TypeScript | 7.0.2（catalog） | 5.2.2 + tsgo | 宿主 N/A |
| puppeteer-core | 25.3.0 → **25.18.1** + 重打补丁 | 无 puppeteer（用 playwright） | 宿主 N/A；**worker 捆绑面有影响** |
| axe-core / katex / yaml | 4.14.1 / 0.19.1 / 新增 `yaml ^2.9` | 视包而定 | 需按包核对 |
| gpt-tokenizer | 4.0.0 → 4.1.2 | 宿主有 gpt-tokenizer | R2 tokenizer 对拍需以 4.1.2 为基线 |

关键事实：`scripts/bundle-ide-tool.mjs:214` 仅把 `pi-natives*` 设为 `--external`，**其余上游依赖（含 puppeteer-core、OTel、Babel 等）全部打进 `ide-tool-worker.js`**。所以上游依赖升级虽不改宿主 `package.json`，却会真实改变**出厂 worker 产物的依赖构成**。

### 2.2 SBOM / 许可证缺口（实锤）

- 下游 `scripts/generate-sbom.mjs` 用 `pnpm licenses list --json --prod`，只覆盖**宿主 pnpm prod 依赖**，输出 `build/legal/sbom.spdx.json`（892 包）与 `build/legal/THIRD_PARTY_LICENSES.txt`。
- 实测该 SBOM **不含** `@oh-my-pi/pi-coding-agent`、`@oh-my-pi/pi-natives`、`puppeteer-core`，即出厂 worker bundle 的主体依赖与 native 包完全缺席。
- 结论：W0 升级 19.4.0 会新增/替换 worker 传递依赖，**必须在打包前补一份 worker staging（bun）SBOM 并合并进 `build/legal/`**，否则许可证与漏洞清单失真。

### 2.3 供应链加固现状对比

| 加固点 | 上游 19.4.1 | 下游 | 建议 |
|---|---|---|---|
| 新包隔离 | `bunfig.toml` `minimumReleaseAge=259200`（3 天） | 无等价设置 | 登记：pnpm 侧评估 `minimumReleaseAge` |
| 遥测 | `telemetry=false` | 无对应 | 无需跟 |
| 安装脚本白名单 | Bun 默认不跑依赖 postinstall | 宿主 `pnpm.onlyBuiltDependencies` 白名单（14 项） | 良好，保持 |
| worker staging 安装 | — | `bundle-ide-tool.mjs:78` 与 `verify-worker-staging.ts:191` 均为裸 `bun install` | **本轮必做**：显式 `--ignore-scripts`（或 trustedDependencies 白名单），避免上游新依赖 postinstall 在构建机执行 |
| 镜像信任 | 官方 registry | `.npmrc` 全量 npmmirror；`build_from_source=false` | 登记：镜像产物与官方 integrity 对齐核对 |
| 完整性 | bun.lock integrity | worker 依赖由 bun.lock 校验；native 复制仅校验版本（`natives-matrix.mjs`） | 可接受；建议打包后对 `ide/vendor` 做一次 sha256 清单 |
| 签名 | 无（Bun 发布链） | `electron-builder` GitHub publish；`notarize:false`、`hardenedRuntime:true`，publish 工作流无 CSC/APPLE 环境 | 登记（存量风险）：更新包未签名，建议至少 Windows 代码签名 + 校验 publisherName |
| 发布清单 | — | `release-manifest.json` = `{generatedAt, files[{path,sha256,bytes}]}` | 见 §4.3 |

### 2.4 本轮取舍

- **本轮做**：worker staging `bun install --ignore-scripts`；补 worker/native SBOM（合并进 `build/legal/`）；native 版本/哈希清单。
- **登记不做**：Babel/OTel/React/Vite/TS7/puppeteer 版本跟随（宿主 N/A）；镜像替换；代码签名（需证书与发布链路，另立任务）。

---

## 3. 数据迁移

> 结论先行：上游是**可选字段/版本号递增式**演进；下游 session（JSONL `SESSION_FILE_VERSION=1`）、stats（JSONL usageJournal）、catalog（可选字段合并）**均无需破坏性迁移**，但写入端与聚合端要补。SQLite 幂等原语见 P0-12/TC-08-1，本报告不重复。

### 3.1 session（上游 `CURRENT_SESSION_VERSION=3`）

上游新增/变化（`session/session-entries.ts`、`agent/src/compaction/messages.ts`）：

| 字段 | 归属 | 语义 |
|---|---|---|
| `retainedPrompts?: TextContent[]` | `CompactionSummaryMessage` / `CompactionEntry` | 被摘要区间内的用户原文，独立于 `blocks`，供文本回退与复制携带 |
| `blocks?: (Text\|Image)[]` | compaction summary | snapcompact 存档块（旧文本区 + 图像中间 + 新文本区） |
| `images?` / `historyRewriteAt?` / `providerPayload?` / `method?` / `tokensAfter?` | compaction summary | 展示/重放元数据 |
| `parentSession?` / `inheritedThroughEntryId?` / `continuationOf?` | `SessionHeader` | fork/续写来源与继承边界 |
| `forkBaseline?: SessionSpend`（`own/subagents/aiu?`） | `SessionHeader` | fork 时已持有的花费基线，成本归因从零起算 |

下游现状：

- `src/main/utils/aiRuntime/ide/session/sessionJsonlCore.ts:19` `SESSION_FILE_VERSION = 1`；`SessionHeaderMeta` 仅有 `continuationOf` 与 `forkedFrom{sessionId,entryId}`（`sessionJsonlCore.ts:70`）。
- `src/main/utils/aiRuntime/ide/session/sessionEntriesCore.ts` 的 `CompactionEntry` 只有 `summary/firstKeptEntryId/tokensBefore/tokensAfter/warning/method/line/signature/provider/apiProtocol/toolsRevision/usage`，**无 `retainedPrompts`/`blocks`/`images`/`historyRewriteAt`**。
- 迁移框架已具备：`sessionMigrationCore.ts` 按 `headerVersion` 逐条 `migrateLegacySessionEntry`，统计 `migrated`/`dropped`。

迁移方案（增量、向后兼容）：

1. 在 `CompactionEntry` 追加可选 `retainedPrompts?: string[]`（或复用 `MessageContentBlock[]`）、`blocks?`、`images?`、`historyRewriteAt?`；旧文件缺省即 undefined，`resolveEntry` 不需改写旧数据，`SESSION_FILE_VERSION` 可保持 1（仅在需要强制新语义时升 2）。
2. `SessionHeaderMeta` 追加 `forkBaseline?: { own: number; subagents: number; aiu?: { nano: number; unknownCalls: number } }`；`forkedFrom.entryId` 已等价 `inheritedThroughEntryId`，无需重命名即可供成本归因。
3. 写入端 `forkSessionCore.ts`/`sessionStoreCore.ts` 在 fork 时记录基线；成本仪表 `costAttributionCore` 消费基线，避免 fork 后重复计费。
4. 验收（Jest）：旧 v1 文件读入 `retainedPrompts` 缺失不报错；新写含 retained/ blocks 往返一致；fork 后父子不重复计费；`migration` 对未知字段丢弃不抛错。

风险：若只加字段不接写入端，则「字段存在但永远 undefined」，07 轨道的 snapcompact 文本回退仍失效；若强行升版而未写迁移用例，旧用户历史会 `dropped`。

### 3.2 stats（上游 `ROLLUP_VERSION 3→4`、新增 `aiu_nano`/`tool_approvals`）

上游新增列/表（`packages/stats/src/db.ts`）：`messages.aiu_nano`（NULL=未知，非 0）、`cost_no_cache_input`、`service_tier`、`cost_unpriced`、`purpose`、`agent_type`、`tool_approvals(session_file,tool_call_id,...)`、`ROLLUP_VERSION/TRIGGER_VERSION` 升版触发 rollup 重建。

下游现状：

- `src/main/utils/aiRuntime/ide/stats/usageJournalCore.ts` 的 `UsageJournalRecord` 有 `input/output/cacheRead/cacheWrite/costTotal/durationMs/ttftMs/failed`、`purpose`，**无 `aiuNano`/`aiuUnknownCalls`/`costNoCacheInput`/`serviceTier`/`costUnpriced`/`agentType`**。
- dashboard 聚合（`costDashboardCore/Buckets/Cost`）只按 `at/threadId/token/purpose`，无 AI credits 与分档成本。
- 存储是 append-only JSONL + rollup，**非上游 SQLite 表**，解析忽略未知字段。

迁移方案：在 `UsageJournalRecord` 追加可选字段（解析器 `readNonNegative` 兜底），rollup 增加 aiu/分档维度；`costDashboard` 增加「AI credits / 无缓存成本 / 未定价」展示。旧记录缺省按「未知」处理（显示 `-`，不得当 0）。**无破坏性迁移**。

### 3.3 catalog（thinking ladder / 长上下文分级 / serviceTierCost）

上游 `packages/catalog` 将 thinking ladder、长上下文分级、`serviceTierCost`、能力标志族编进解析后模型规格（KDL 规则 + `compat/resolve.ts`）。

下游现状：`src/main/utils/aiHelper/ai/provider/discoveredModelMetadataCore.ts` 只有 `contextWindow/supportsReasoning/tools/vision/pricing` 等；`omp/catalogMerge.ts` 的 `OmpModelUsage` 有 `premiumRequests`，无 thinking ladder / 长上下文价格分层。

迁移方案：`DiscoveredModelMetadata` 与 `OmpCatalogModelEntry` 追加可选字段，`merge*` 按「fresh 优先、previous 兜底」合并；持久化 JSON 无 schema 版本，**新增可选字段天然兼容**。thinking ladder 属**运行时映射**（06 轨道），不写死进 session/DB。验收：旧目录加载不丢模型；新字段缺失回落现状；价格分档在 dashboard 正确选择。

### 3.4 本轮取舍

- **随对应轨道做**：07（retainedPrompts/blocks + 基线）、08（aiu/审批数据面）、06（catalog 阶梯）。
- **本轮不单独做**：无独立迁移脚本；不升 `SESSION_FILE_VERSION`（保持可选字段兼容）。

---

## 4. 打包交付

### 4.1 native 单 addon 对 asar / extraResources / 矩阵的影响

上游 19.4.1：每 x64 平台只发一个 **x86-64-v2** addon，文件名 `pi_natives.<platform>-<arch>.node`（去 `-baseline`/`-modern`），删除全局 `PI_NATIVE_VARIANT`/AVX2 探测。

下游核对结果：

| 面 | 现状 | 影响 |
|---|---|---|
| 复制 | `bundle-ide-tool.mjs:276-285` 按包名**整目录复制** `@oh-my-pi/pi-natives*`，不挑文件名 | 单 addon 自动随包，无破坏 |
| 矩阵 | `natives-matrix.mjs:264` 只校验 `leafManifest.main` 指向的入口存在；测试 `scripts/__tests__/natives-matrix.test.ts:65` 已用 `./pi_natives.${platform}.node` | **已兼容新命名**，无破坏 |
| asar | `package.json` `asar:true` + `asarUnpack:["**/*.{node,dll}", ...]` | 单 addon 仍命中 `*.node`，无破坏 |
| extraResources | `build/ide/vendor → ide/node_modules`（asar 外）；`package-resources-manifest.cjs` 的 `ide.vendor.requiredFiles=[]` | 不校验具体文件名，无破坏 |
| 平台矩阵 | `NATIVE_PLATFORMS` 六平台；`--check` 默认全平台 | 上游 19.4.1 darwin leaf 缺失时全矩阵 fail；需按实际发布矩阵或 fail-loud |
| arm64 回退 | `NATIVES_ARM64_FALLBACK_VERSION='19.2.0'`、`ARM64_FALLBACK_VERSION='19.2.0'`，且仅对 `JS=19.2.1` 放行 | 新版 JS + 旧 19.2.0 leaf 会触发版本哨兵/命名不一致，**必须改为 fail-loud 或提供同版 arm64 leaf** |

结论：单 addon **不破坏 asar/extraResources/矩阵脚本**；风险转移为「arm64 回退不可再静默」与「darwin leaf 缺失时的矩阵策略」。

### 4.2 下载中心 / 更新 manifest 版本字段

- 应用更新走 `electron-updater`（GitHub provider），`latest.yml` 由 electron-builder 生成，**已含 `version`+`sha512`+文件列表**，无需改。
- 自定义 `scripts/generate-release-manifest.mjs` 产出 `{generatedAt, files[{path,sha256,bytes}]}`，`scripts/verify-download-release.mjs` 仅校验 sha256；**清单本身无 `version/platform/arch/channel/minAppVersion`**，客户端只能靠文件名（`Yuna_Setup_${version}.exe`）解析。
- 建议（本轮可做，小改动）：清单顶层追加 `version`、`channel`、`platform`、`arch`、`minAppVersion`，并保留现有 `files` 兼容；`verify-download-release.mjs` 同步容忍新增字段。验收：旧客户端读新清单不报错；下载中心能按平台/架构选包。

### 4.3 本轮取舍

- **本轮必做**：W0 打包时跑 `natives:matrix`（按实际平台）、单 addon 实机加载、asar 解包后 `pi_natives.win32-x64.node` 可加载、arm64 回退 fail-loud 用例。
- **本轮做（小）**：release manifest 增版本/平台字段。
- **登记**：darwin/linux 多平台 leaf 发布矩阵（需构建环境）。

---

## 5. 安全加固

| 加固面 | 上游 19.4 新变化 | 下游落点 | 判定 |
|---|---|---|---|
| 命令注入 / execve 语义 | `crates/shell`：空名、目录占用内建名、`#!` 解释器缺失/不可执行按 execve 拒绝（#20930 等） | 下游 bash 经 worker/native | **随 P0-01/02**（native-gated），不手搬 |
| 审批策略 | 新增 `crates/shell/src/approval.rs` + `tools/bash-approval-policy.ts`（AST 审批）、`toolInterceptor`（审批前拦截） | 02 轨道 A-1 | 依赖 native，语义随升级；interceptor 可后置 |
| 脱敏（凭据/URL/PII） | 浏览器 `Authorization/Cookie/Set-Cookie/Proxy-Authorization` 脱敏；relay 隐藏 URL 查询/凭据；auto-qa 剥离标识/密钥/邮箱/UUID/IP；`extraBody` 脱敏；共享会话不保留加密推理 | `src/main/utils/aiRuntime/ide/browser/**`、`tools/browser`、分享/导出 | **P2 可独立审计**：核对下游 relay 摘要/面板是否泄露 header/query |
| URL/文件访问边界 | 新增 `repositoryRelativePath()`：拒绝绝对、盘符、`..`；`session://` 只读访问**调用方 cwd** 的历史会话，支持 id 前缀 | 下游 `securityCore/pathContainmentCore.ts`（fs 层更强，realpath+符号链接+Windows 大小写）；`ideHistoryUrlCore`/SARIF 导入 | fs 层已强；**建议**在导入/存储的「位置引用」加 repository-relative 校验；若暴露 `session://` 必须工作区作用域 |
| 凭据落盘 | `agent.db` 可用 OS vault 加密（`auth.encrypt`/`OMP_AUTH_ENCRYPT`） | 下游已有 `safeStorage`（`gateway/apiKeyStore.ts`、`blobBroker/secretStorage.ts`，plain→cipher 迁移） | 已对齐；**核对所有 provider 凭据**均走 safeStorage，禁止明文降级 |
| SSH 远端编辑 | 同一远端命令内 cksum 校验+原子回写，拒绝符号链接/目录（D10 已登记） | `remoteWriteGuardCore` | P2 加固，登记 |
| 秘密脱敏幂等 | obfuscator 跨 pass 定点，避免 prompt-cache 前缀漂移 | `core/secrets/obfuscatorCore` | P2，命中缓存问题再做 |

本轮取舍：**做**「浏览器 relay/面板 header+query 脱敏审计」「repository-relative 校验（存储层）」「凭据加密覆盖核对」；**随升级做** execve/AST 审批；**登记** SSH cksum、obfuscator 定点。

---

## 6. 可观测性（metrics / 日志字段）

上游新增字段（需下游接线的）：

| 字段/指标 | 上游来源 | 下游落点 | 优先级 |
|---|---|---|---|
| `aiuNano` / `aiuUnknownCalls` | stats `messages.aiu_nano`、session `UsageStatistics.aiuNano`、`SecurityScanMetrics.aiuNano` | `usageJournalCore` + `costDashboard*` + `SecurityScanMeta`（现有 `provenance` 可承载） | P1 |
| `costNoCacheInput` / `serviceTier` / `costUnpriced` | stats `messages` 新列 | `costDashboard*` 聚合 | P1（分档成本） |
| `purpose` / `agentType` | stats `messages` | `usageJournal` 已有 `purpose`，补 `agentType` | P2 |
| `thinking duration` / usage 缓存归属 | ai/session | 05 轨道 | P1（随 05） |
| `omp.tape` / `interrupted` | wire | 下游无 wire | N/A |

OTel 3.x 为上游内部遥测栈，下游 OTel 2.x 独立，**不跟随**。日志字段方面，`SecurityScanMeta` 目前无 AI credits 专列，可先写入 `provenance`，避免动存储 schema。

---

## 7. 本轮取舍表

| 项 | 本轮做? | 下游落点 | 验收 | 风险 |
|---|---|---|---|---|
| worker staging 安装脚本安全 | **是** | `bundle-ide-tool.mjs:78`、`verify-worker-staging.ts:191` | 加 `--ignore-scripts` 后 worker 仍能 ready+ping；日志无脚本执行 | 某些包依赖 postinstall 生成产物，需白名单补 |
| worker/native SBOM 补齐 | **是** | `scripts/generate-sbom.mjs` + 新 worker-staging 扫描 | `sbom.spdx.json` 含 `@oh-my-pi/pi-coding-agent`/`pi-natives`/`puppeteer-core` | bun 生态取许可证方式不同，需兜底 UNKNOWN |

| native 单 addon 打包验证 | **是**（随 W0） | `bundle-ide-tool.mjs`/`natives-matrix.mjs`/asar/extraResources | win32-x64 实机加载；arm64 回退 fail-loud；矩阵按实际平台通过 | 19.4.1 darwin leaf 缺失；旧 arm64 leaf 混搭硬失败 |
| release manifest 版本字段 | **是**（小） | `generate-release-manifest.mjs`/`verify-download-release.mjs` | 旧客户端读新清单兼容；按平台/架构选包 | 客户端未同步升级时忽略字段即可 |
| session `retainedPrompts`/`blocks`/`forkBaseline` | 随 07 | `sessionEntriesCore.ts`/`sessionJsonlCore.ts`/`forkSessionCore.ts`/`costAttributionCore.ts` | 旧 v1 兼容；新字段往返；fork 不重复计费 | 只加字段不接写入端=空转 |
| stats `aiu`/成本分档 | 随 08 | `usageJournalCore.ts`/`costDashboard*` | 未知显示 `-` 不为 0；分档正确 | 需 ingest→rollup→前端三层同改 |
| catalog thinking ladder/分档 | 随 06 | `discoveredModelMetadataCore.ts`/`catalogMerge.ts` | 旧目录不丢模型；缺省回落 | 与封闭枚举映射层并存 |
| 浏览器脱敏 / repository-relative / 凭据覆盖 | **是**（审计+小修） | `browser/**`、`security contracts`、`apiKeyStore`/`secretStorage` | relay 摘要无 header/query；导入路径拒绝 `..`/盘符；无明文凭据 | 改动面广，需回归 |
| execve/AST 审批 | 随 P0-01/02 | native/worker | 升级后冒烟覆盖 #! / 内建名冲突 | native 未升级不可用 |
| Babel/OTel/TS7/React/puppeteer 跟随 | 否 | — | — | 上游独立栈，误跟会破坏宿主 |
| 代码签名 / notarize | 否（登记） | 发布链路 | — | 未签名更新为存量风险 |

---

## 8. 风险

1. **SBOM/许可证失真（高）**：现有 SPDX 只含宿主 prod，worker bundle 主体依赖缺席；19.4 升级会放大偏差，发布前必须补齐。
2. **供应链脚本执行（中）**：worker staging 裸 `bun install`，上游新增依赖若带 postinstall 会在构建机执行；`--ignore-scripts` 后需确认无包依赖构建期生成。
3. **native 版本偏斜（高）**：单 addon 后 `-baseline` 命名消失；`NATIVES_ARM64_FALLBACK_VERSION='19.2.0'` 与 19.4 JS 混搭会硬失败，必须 fail-loud 或提供同版 leaf。
4. **数据迁移空转（中）**：`retainedPrompts`/`blocks`/`aiu`/`forkBaseline` 若只加 schema 不接写入/聚合端，会出现「字段在、功能不在」，验收需以端到端用例兜底。
5. **安全加固误判（中）**：execve/AST 审批依赖 19.4 native，未升级前手搬会引入不兼容；浏览器脱敏与 repository-relative 可独立做，但改动面广需回归。
6. **更新完整性（中，存量）**：`notarize:false` 且发布工作流无签名环境，更新包未签名；建议至少 Windows 代码签名并校验 publisherName。
7. **未验证**：本轮未运行 build/package/test；所有「兼容/无破坏」结论基于源码与既有测试文件，落地前须以 Jest + `natives:matrix` + 13 步冒烟实机复核。
