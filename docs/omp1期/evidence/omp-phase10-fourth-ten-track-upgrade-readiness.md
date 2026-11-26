# 第十期第四轮十路探索：升级执行准备（staging 手册、npm 实测、RPC 握手、回滚灰度、消费 API 矩阵、relay 迁移、Bun 版本链、jest 回归、版本上报、CHANGELOG 盲区）

> 上游：`D:\code\oh-my-pi` @ `6f3c2844b5` → `0ba99d7b35`（npm 19.2.1）。
> 本仓：`D:\code\me\yuan-platform` @ `319ab17aa`。
> 时间：2026-11-26。
> 方式：10 路只读并行（R4-5 首次派发被打断，已补发完成）；npm 包内容实测于 %TEMP%。
> 用途：支撑 [60-第十期OMP同步清单](../60-第十期OMP同步清单.md) P10-01 执行手册。

---

## 0. 十路任务与主结论

| 路 | 范围 | 主结论 |
|---|---|---|
| 1 | worker staging 流程全解 | verify 7 阶段 + bundle 链路全解；升级唯一必改点=poc package.json 版本号 |
| 2 | npm 包内容实测 | natives 六平台齐全 19.2.1（**win32-arm64 缺版**）；包内无跨包相对引用；依赖树无 workspace:* 残留 |
| 3 | RPC 握手与版本协商 | 上游握手无行为变化，**兼容**；ensureThemeSync 替换方案定位（两处） |
| 4 | 回滚与双包对齐 | 版本唯一源=poc；产物级回滚=备份 dist 整目录覆盖；natives 错配 fail-loud |
| 5 | 消费 API 面矩阵 | 见补发结果（兼容矩阵） |
| 6 | relay registry 迁移面 | 19.x 选项集变化（删 token/extensionDir，增 installRegistryFile）；**上游已无 extension-assets/，扩展资源生成需换源** |
| 7 | Bun 版本链 | **bundled bun 1.4.2 < floor 1.4.4，升级阻断项，需升 1.4.5** |
| 8 | jest worker 回归套件 | 26 个测试文件盘点；必跑 3 条命令；6 类 OMP mock 需按 19.2.1 校准 |
| 9 | worker 版本上报与 UI | 无版本 UI；staging 测试硬编码 19.0.1 需更新；relay 扩展自动重装机制健全 |
| 10 | CHANGELOG 完整性核查 | 约 40% fix 未被主 CHANGELOG 记录（含被 changelog 重写提交删掉的 RPC 事件契约条目） |

---

## 1. 路 1：worker staging 流程全解

**verify 流程**（scripts/verify-worker-staging.ts，`pnpm verify:worker-staging`）逐版本跑 7 阶段（:356-438）：
1. **prepare**：reset 隔离目录（:148-155，仅允许 `omp-p3-01-worker-staging` 前缀），镜像源码 src/main/utils/ai + relay v2 + shared（:157-172），写 staging package.json 依赖 `@oh-my-pi/pi-coding-agent@<version>`（:174-187）。
2. **install**：`bun install`（:190-195）。
3. **natives**：扫 `node_modules/@oh-my-pi/pi-natives*`，必须有平台子包 `pi-natives-<platform>` 才算 pass（:210-217, :386-393）。
4. **build**：`bun build --target=bun` 双入口，natives 全部 `--external`，产出 `dist/ide-tool-worker.js`（:220-247）。
5. **handshake**：spawn worker，ready 帧后发 `{op:'ping',id:1}` 收 `ok(id=1)` 通过；120s 超时（:78, :250-304）。
6. **native-call**：写 native-probe.ts 调 `hashlineFileHash` + `diffLines` 校验（:306-338）。
7. **daemon-entry**：按文件存在性探测 daemon/server.ts 或 launch/broker.ts（:340-354）。
- 回退版本验证（默认 18.20.2，:514-530）与阻断探测（默认 19.1.0，:441-475）；默认值 scripts/lib/worker-staging-core.ts:5-11（DEFAULT_TARGET=19.0.1）；环境依赖 Bun ≥1.4.4（:133-139），优先 `resources/binaries/<platform>/bun.exe`（:107-123）；证据写 `--evidence` 目录 JSON+MD（:477-491）。

**bundle 链路**（scripts/bundle-ide-tool.mjs）：清 staging（:122-140）→ 从 **build/ide-tool-poc/package.json 读引擎版本**并对齐 build/ide（:142-175，版本漂移自动重写）→ bun install（:177-180）→ `bun build --external=@oh-my-pi/pi-natives* --external=omp-legacy-pi-modules` 双入口（:182-204）+ tab-worker-entry shim（:206-222）→ **写 dist/engine-version.json**（:235-241，消费方 engineVersion.ts:9,47）→ natives 拷贝到 staging/vendor@oh-my-pi/*（:243-256）→ dist/node_modules 临时映射握手自检（:258-327）→ 生成 Browser Relay 扩展资源（:329-335）。

**双 package.json**：build/ide（生产 staging，pin 18.20.2:6）；build/ide-tool-poc（**版本源**，:6 pin 18.20.2）。

**升级动作清单**：① 改 poc package.json:6 → 19.2.1（唯一必改点）；② 删 build/ide/node_modules + bun.lock 强制重装；③ 确认 bun.exe ≥1.4.4（见路 7，当前 1.4.2 不达标）；④ natives 新增 leaf（./path ./desktop ./clipboard ./vcs ./file-poll ./sqlite-locks）无需改代码（--external 动态探测，bundle:184），验收确认 pi-natives-win32-x64@19.2.1 落盘；⑤ verify 默认值同步（worker-staging-core.ts:5-11 DEFAULT_TARGET→19.2.1）。

**手册骨架**：1 预检 bun 版本 → 2 改 poc 版本 → 3 `pnpm verify:worker-staging -- --version 19.2.1 --fallback 18.20.2 --evidence docs/...`（全 pass exit 0）→ 4 删缓存重跑 bundle（engine-version.json=19.2.1 + vendor natives）→ 5 jest worker 套件 + lint + typecheck → 6 实机（worker ready 日志、relay /ext、magic 编辑）。

---

## 2. 路 2：npm 包内容实测（tarball 解包于 %TEMP%）

- **natives 发布状态**：`pi-natives@19.2.1` 已发布；平台子包 win32-x64/linux-x64/linux-arm64/darwin-x64/darwin-arm64 **齐全 19.2.1**（optionalDependencies 六平台声明）；**例外：pi-natives-win32-arm64 缺 19.2.1**（最新 19.2.0），win32-arm64 打包会 exact 解析失败（本机 win-x64 不受影响）。`pi-natives-ai` 不存在（E404）。
- **包内容**：tarball 含 `src/`（全量 TS 源）+ `dist/cli.js`(19.7MB) + dist/*.zst + dist/types；main 指向 `./src/index.ts`，engines `bun>=1.4.4`。`native-host-manifest.ts` 逐行核对**无跨包相对引用**（全内部相对导入）；`internal-urls/docs-index.ts:27` 的 `../../../../docs` 为 monorepo 遗留但有兜底（dist/docs-index.generated.txt 随包发布）；`omp-legacy-pi-modules` 虚拟模块引用仍在（legacy-pi-compat.ts:765），本仓脚本已 --external 处理。
- **依赖树**：全部 `@oh-my-pi/*` 精确锁定 19.2.1（pi-ai/pi-tui/pi-utils/pi-wire/pi-agent-core/pi-natives/omptype/pi-catalog/pi-mnemopi/snapcompact/omp-stats），**无 workspace:* 残留**。
- **bundle 适配判定**：--external 动态探测 + vendor 拷贝对 19.2.1 **无新增问题**；唯一风险=win32-arm64 natives 缺版（跨平台补打时暂用 19.2.0 或等上游补发）。

---

## 3. 路 3：RPC 握手与版本协商

- **本仓握手实现**（自研 worker 协议，非 OMP RPC）：ready 帧 `ideToolVersion` + tools 清单（src/main/utils/ai/tools/ide/protocol.ts:260-264）；IdeToolWorkerClient.ts:342-348 收帧记录版本 resolve（无版本门禁）；ping → pong+bunVersion（:185-188、ideToolWorkerFrames.ts:352）；方法全集 call/describe/lsp-manage/lsp-sync/lsp-save/snapcompact/dispose/freeze/cancel/ping/browser-relay-ensure/resolve-pending（ideToolWorkerFrames.ts:317-364）。
- **上游握手变化**：rpc-mode.ts ready 帧（约 :1611 protocolVersion:1）与 negotiate_protocol（:2221-2224，要求 protocolVersion===2）未动；差异仅 theme 导入、表单去 fieldError 强校验（b9330f5da9）、abort 增 detachTools。**结论：握手兼容。**
- **新转发 3 种 session 事件**（rpc-client.ts 2fa92ed0f1）：本仓全仓无 OMP AgentEvent/session 事件消费点；自研帧分发 switch 有 isWorkerToMainFrame 白名单 + default 静默忽略（IdeToolWorkerClient.ts:337,390-391）；ACP 链路 normalize 对未知 sessionUpdate 透传 agent_specific（codeCliAcp/normalize.ts:129-193）。**不会因未知类型出错。**
- **theme 替换方案（代码级）**：`ensureThemeSync` 上游已删（全仓 0 命中），新 API `packages/coding-agent/src/ui/theme/service.ts:130` `ensureTheme()`（未启动则 initTheme()），经 index.ts 重导出，仍同步初始化；新 `theme/runtime.ts` 模块加载即有默认 dark，不再抛错。替换两处：`worker/lspCapability.ts:98` `omp.ensureThemeSync?.()` → `omp.ensureTheme?.()`；`ideToolVendor.d.ts:62` 声明同步改。

---

## 4. 路 4：回滚与双包对齐

- **双包对齐**：版本唯一源=poc（已提交含 bun.lock）；bundle-ide-tool.mjs:144-175 每次打包读 poc 版本，漂移即重写 staging 并触发 install（:178-180）。升级只改 poc 一处。缓存清理：每次重拷 worker/src/dist（:122-130）、vendor 全量重拷（:245-256）；升级后旧 natives 子包可能残留，建议手动删 build/ide/node_modules 重装。
- **产物链与回滚**：build/ide/dist/ide-tool-worker.js + engine-version.json → electron-builder（package.json:965-970，dist→ide/、vendor→ide/node_modules/）→ 生产 resources/ide/（workerPaths.ts:7-12）。基本回滚 = poc 改回 18.20.2 → 重跑 bundle → 重 package；**更快产物级回滚 = 备份 build/ide/dist（或安装目录 resources/ide/），回滚时整目录覆盖旧 dist**，无需重装包。
- **版本错配机制**：pi-natives 内部 fail-loud（loader-state.js:589-636：.node 印章 vs 包版本，进程残留旧 addon→"restart omp"，磁盘旧文件→"reinstall"；缺符号走 missingNativeExport stub :689-694）。本仓：engineVersion.ts 显式入口不回退（:67-69）；magic 能力按版本门禁回退本地完成器不崩溃（magicWorkerCapabilityCore.ts:59-73）。
- **灰度门禁**：① verify 19.2.1 全 pass → ② poc 改版 + bundle（内含握手自检 mjs:263-325）→ ③ jest：engineVersion/worker/browserRelayUpgrade → ④ 打包后实机冒烟（ready 日志 + relay ensure + magic）。**回滚触发**：任一门禁 fail、握手超时、natives probe 失败、实机 ready 失败 → 覆盖备份 dist 回滚 + poc 改回，禁止带病进 package。

---

## 5. 路 5：消费 API 面矩阵（补发完成）

**Import 点清单**：src/ 集中在 worker/ide 域——ideToolVendor.d.ts（20 个子路径类型声明）、ideToolWorkerRuntime.ts:4-10（BUILTIN_TOOLS/HIDDEN_TOOLS/Settings）、ideToolWorkerFrames.ts:4（pi-ai toolWireSchema）与 :64（tab-supervisor）、:263（snapcompact 五符号）、ideToolWorker.ts:11,16,69,80,85,91,113,126（VERSION/worker-host/browser-relay-cli/eval-js/tab/computer worker-entry/daemon-server/launch-broker）、lspCapability.ts:97-392（lsp 全家）、evalAsyncJobRuntime.ts:8（async）、computerDesktopSession/computerCapabilityTool/computerDesktopWorker（computer）、browserCapabilityTool.ts:33（browser）、browserRelayServer.ts:61（relay/server）；build/ide-tool-poc dump-tools.ts:8-9；scripts/verify-worker-staging.ts:316（pi-natives diffLines/hashlineFileHash）、generate-browser-relay-extension.mjs:11（extension-assets 路径）。

**兼容矩阵（要点）**：BUILTIN_TOOLS/HIDDEN_TOOLS、Settings.isolated、VERSION、toolWireSchema、AsyncJobManager、lsp 全家、createBrowserPrelude/createComputerPrelude/ComputerSupervisor、startRelayServer、daemon/server、pi-natives 两符号、snapcompact 五符号——全部保留，无需动。**3 处必改**：
1. `ensureThemeSync`→`ensureTheme`（lspCapability.ts:98 + ideToolVendor.d.ts:62）；
2. `launch/broker` 子路径已删（ideToolWorker.ts:123-135 tryOld 分支清理，旧入口永不命中）；
3. `generate-browser-relay-extension.mjs:11` 的 extension-assets 读取路径失效（19.2.1 改 embedded-extension/extension-files）。
**1 处需实测**：`tools/browser`、`tools/computer`、`tools/browser/tab-supervisor` 等目录式子路径在 npm 包 exports 通配（`./*`→`src/*.ts`）下的解析（源码树已无目录 index.ts，建议 staging 安装后 import 冒烟）。
**结论**：与"升级无阻断项"一致；硬约束仍是 pi-natives 二进制与 JS 包同版本。

---

## 6. 路 6：relay registry 迁移面

- **上游 relay 变化**（6f3c..origin/main）仅 2 个实质变更：d2106fe6c5（ungroup 修复，19.1.1；extension/worker/groups.ts +16、worker/tabs.ts、panel/app.tsx、panel/sessions/rpc.ts，新增 test/relay-groups.test.ts）；native-host.ts relayPort=0 参数化（2 行）。extension/manifest.json、background.ts、extension-assets/ 零变更。
- **chatOnly 语义**：引入于 4189e22bea（早于 6f3c）。19.x server.ts:30,39 选项集为 `port/chatOnly/onRestart/group/installRegistryFile/log`，**token、extensionDir 已删除**；/ext 无 token 鉴权仅 origin 校验（server.ts:165-169）。`chatOnly:true` 时 installedStamp→null（:100）、updateExtension→false（:108）、/ext 路由不开放（:165）——只用于 native messaging 子 relay（native-host.ts:281）。P9-14 结论正确：主 relay 必须不传 chatOnly。updateExtension 改走注册表（registeredRelayExtensionIds/syncRelayInstalls mode:'relay'，server.ts:110-120）。
- **本仓 relay 面**：vendored 引擎 18.20.2 本地声明 port/token/group/extensionDir/log（ideToolVendor.d.ts:497-508），**19.x 类型失配**；启动点 browserRelayServer.ts:63-68 传 group+extensionDir，需改隔离 installRegistryFile（指向 engine-staging 注册表，严禁指向 Yuna 扩展安装目录）；扩展资源链 bundle-ide-tool.mjs:329-335 → generate-browser-relay-extension.mjs 读 vendored extension-assets/background.js.txt——**19.x 上游已无 extension-assets/，改为 embedded-extension.ts + scripts/embed-relay-extension.ts/extension.generated.json 产物，需换源**；Yuna 扩展升级仍走 browserRelayUpgradeAssembly（按 engineVersion），与引擎自更新隔离不变。
- **升级动作清单**：① ideToolVendor.d.ts RelayServerOptions 更新为 19.x 选项集（删 token/extensionDir）；② browserRelayServer.ts 传隔离 installRegistryFile，不传 chatOnly，group 保留；③ generate-browser-relay-extension.mjs 换 19.x 内嵌扩展资产源 + 同步 ungroup 修复；④ 验收：/ext WS probe、引擎自更新只写 staging 注册目录、真实浏览器冒烟、ungroup 回归。

---

## 7. 路 7：Bun 版本链（**升级阻断项**）

- **本仓二进制**：resources/binaries/ 仅 win32-x64，实测 `bun.exe --version` = **1.4.2**（.bun-version 标记同）；版本锁定 scripts/download-binaries.js:23 `BUN_VERSION='1.4.2'`（GitHub oven-sh/bun releases，可 YUAN_BUN_MIRROR=1 走 npmmirror 镜像，SHA 校验一致）；npm script `download:binaries`。
- **系统 Bun**：PATH 无 bun；本仓运行时完全依赖 bundled bun.exe。
- **上游要求**：coding-agent package.json:576-578 与 natives package.json:55-57 均 engines.bun `>=1.4.4`；floor-pin（3a69c83ccd）语义=engines 是最低门槛，CI 实际运行版本精确 1.4.5（ci.yml 7 处 bun-version: 1.4.5）。
- **结论与动作**：**当前环境不就绪（1.4.2 < 1.4.4）**。将 download-binaries.js 的 BUN_VERSION 提到 **1.4.5**（与上游 CI 精确对齐），运行 `pnpm download:binaries` 重下并同步 .bun-version 标记；脚本按 BUN_VERSION 统一拼接，仅需改一处常量。

---

## 8. 路 8：jest worker 回归套件盘点

**测试清单**（约 26 个，集中 src/main/utils/ai/tools/ide/）：ideToolWorkerRouting（帧分发路由）、ideToolWorkerCapability（describe 契约）、workerLspGateWiring/lspCapabilityGating/lspCapability（LSP 开关）、browserRelayUpgrade（升级判定与版本戳）、browserRelayHost/State、computerDesktopSession*、evalAsyncJobRuntime/evalAutoBackgroundSettings、orphanBrowserReaper、engineVersion.test.ts:28-36（engine-version.json 清单）、protocol.test.ts:164（ready 帧 ideToolVersion 校验）、browserRelayBoot/Core/Status/UpgradeAssembly、browser/v2 install/status、browserRelayRpc。选跑：magicWorkerCapabilityCore、Settings/AboutContent、perf smoke。`aiRuntime/ide/subagents/worker/*` 为 Node worker_threads 池，与引擎版本无关可跳过。

**版本依赖点**：① mock 的 OMP 符号（`@oh-my-pi/pi-coding-agent` 含 VERSION:'test-version'，routing:44、capability:76；/async、/tools/browser、/tools/computer、/tools/computer/supervisor、`@oh-my-pi/pi-ai` 多套）——19.2.1 导出面变化时虚拟替身需同步补齐；② 样例数据硬编码（engineVersion.test.ts '18.20.2'、browserRelayUpgrade.test.ts '18.18.9'、browserRelayState.test.ts '18.20.2'，样例值可改可不改）；③ 常量断言 browserRelayUpgrade.test.ts:96 `RELAY_EXTENSION_RELOAD_MIN_VERSION==='18.13.0'`（上游 bump 才需改）；④ protocol.ts:262,338 ready 帧 schema 与 18.x 强耦合（docs/omp1期/46 已警示 19.x RPC 断裂风险），升级首查 protocol.test.ts。

**分片结构**：package.json:197-292 主配置；perf 独立 jest.perf.config.cjs；分片器 `pnpm omp:shards`（4 片 directory 模式）；门禁 `check:gates:phase6 --jest src/main/utils/aiRuntime,scripts/omp-baseline`。

**必跑回归（3 条命令）**：`pnpm test -- src/main/utils/ai/tools/ide`；`pnpm test -- src/main/utils/aiRuntime/ide/browser`；`pnpm test -- src/main/utils/nodeServer/server/ideAsync`；再加 protocol.test.ts + engineVersion.test.ts；门禁 check:gates:phase6。**需更新**：6 类 OMP mock 替身按 19.2.1 校准；RELAY_EXTENSION_RELOAD_MIN_VERSION 与 ready 帧校验在 19.x 行为变化时同步断言。

---

## 9. 路 9：worker 版本上报与 UI 显示

- **上报链路**：worker ready 帧上报 ideToolVersion（ideToolWorker.ts:191 取自 VERSION）→ IdeToolWorkerClient.ts:344 存 engineVersion + 打日志（:345）→ getEngineVersion()（:205）。
- **engineVersion.ts 调用方**：browserRelayRpc.ts:31（主路径，回退 worker 握手版本 :36）；browserRelay 扩展安装/升级戳（browserRelayBoot.ts:99-101、browserRelayCore.ts:160,166,225、browserRelayUpgradeAssembly.ts:55-134、v2 install.ts:212-261、manifest.ts:166 version_name 戳）；magic 原生能力探测（ideNativeTools.ts:543 → magicNativeRuntime.ts:129，仅透传无断言）。
- **用户可见面**：无 worker 引擎版本直接 UI；唯一版本相关提示在 relay 状态 versionMismatch（browserRelayCore.ts:161），但 BrowserRelayGuideCard 未展示版本字段——升级后仅靠 ensure 动作自动重装扩展。新旧共存：旧扩展触发 installedOutdated 重装 + requestDownloadExtensionReload（browserRelayRpc.ts:78）；staging 校验只收集版本不断言期望值，**测试硬编码旧值 19.0.1（worker-staging-core.test.ts:61,77）需更新**。
- **动作清单**：① worker-staging-core.test.ts:61,77 期望 19.0.1→19.2.1；② 核对 browserRelayUpgrade.test.ts 18.18.9、install.test.ts 19.1.0/19.2.0、magicEditIntegration.test.ts:29 18.20.2、SettingsExternalCallsPanel.test.tsx:29 mock；③ 确认 engine-version.json=19.2.1；④ 实机核对启动日志 `IDE worker 就绪 (IDE=19.2.1…)`、relay 重装后 version_name 与 versionMismatch=false；⑤ 可选：BrowserRelayGuideCard 展示 engineVersion。

---

## 10. 路 10：CHANGELOG 完整性核查（升级回归盲区）

**覆盖统计**：844 提交中 fix 类 444（非 merge 280）；官方主 CHANGELOG 四段约 160 条目且大量聚合句式。抽查 20 个非 merge fix：7 条精确对应、5 条被聚合句吞没、**约 8 条（40%）无精确记录**。

**盲区清单（数据面/RPC/工具结果优先）**：
1. `2fa92ed0f1` fix(rpc)：RpcClient.onSessionEvent 曾静默丢弃 config_warnings_changed/advisor_cost_changed/advisor_yielded——**已写入 CHANGELOG 后被 482c9a872f "chore: rewrite changelog"（-554 行）整条删除**（RPC 事件流契约）。
2. `080ad1965e` fix(daemon)：daemon 工作目录改独立 runtime dir（#20318）——同被 rewrite 抹掉。
3. `5bac5cef1e` fix(task)：task 工具接受 JSON-string payloads 放宽校验——任何包均无记录（工具入参结构变化）。
4. `f1fada3301` fix(ai)：auth-gateway unary 校验错误改回 400——无记录（错误契约变化）。
5. `758714ee56` fix(daemon)：连接关闭丢弃未完成 lease——无记录。
6. `094eec3c64` fix(lsp)：断连客户端不预留实例——无记录。
7. `87e776d87e` gen_ai.response.model / `754b60f687` DSML 泄漏剥离——仅子包 CHANGELOG。
8. `c8fecf2d67` 超时/中止杀整个进程族——仅 natives 子包。

**回归建议**：补 RPC 三类事件可达性回归；补 task JSON-string 入参用例；补 gateway 400 语义测试；补 DSML 剥离与遥测属性断言。**机制建议**：升级前用 git log -S 对子包与主 CHANGELOG 做差集核对；警惕聚合句吞没的 MCP 握手/LSP 启动修复（a7c11a482b、db6582fc08、4f0912a8ca、4f6df4feec）单独补冒烟；监听上游 changelog 重写提交作为"已记录条目丢失"信号。
