# 第十期第八轮十路探索：升级验收与发布体系（冒烟脚本、e2e 盘点、回滚演练、灰度策略、试前清单、回归总清单、应急预案、P0 依赖修正、版本面文档同步、PR 拆分）

> 上游：`D:\code\oh-my-pi` @ `6f3c2844b5` → `0ba99d7b35`（npm 19.2.1）。
> 本仓：`D:\code\me\yuan-platform` @ `319ab17aa`。
> 时间：2026-11-26。
> 方式：10 路只读并行（首批 5 路被中断后重发完成）。
> 用途：支撑 [60-第十期OMP同步清单](../60-第十期OMP同步清单.md) P10-01 执行体系。

---

## 0. 十路任务与主结论

| 路 | 范围 | 主结论 |
|---|---|---|
| 1 | 实机冒烟脚本 | 13 步冒烟表（含 ensureTheme 与新事件两个专项）+ 取证命令 |
| 2 | e2e/自动化盘点 | omp-baseline 6 场景可复用作升级回归；命令序确定 |
| 3 | 回滚演练 | 6 步演练手册；NSIS 升级只覆盖同名文件，回滚必须整目录替换 |
| 4 | 灰度策略 | **升级先行（作为 P0 第一项）**；四阶段灰度表 |
| 5 | 试前清单 | 11 项 pre-flight（含一处路径勘误：测试硬编码在 scripts/__tests__ 非 scripts/lib/） |
| 6 | 回归总清单 | 6 层总清单（A 代码必改→B 试前→C staging→D jest→E 冒烟→F 灰度） |
| 7 | 应急预案 | 8 类故障 × 定位 × 降级 × 回滚触发表 |
| 8 | P0 依赖修正 | P9-01/04/05 无关版本可并行；P9-13 拆两级；**W1 升级先行→W2 并行四路→W3 根修** |
| 9 | 版本面文档同步 | 必改 5 处 + 测试断言 6 组；docs/omp1期 历史期文档默认不改 |
| 10 | PR 拆分 | 5 个 PR 串行（P1 bun+版本源→P2 代码必改→P4 relay→P3 测试→P5 文档），commit 草案齐 |

---

## 1. 路 1：实机冒烟脚本（13 步）

关键链路：IdeToolWorkerClient.start()（spawn Bun → ready 帧 30s 握手）→ ideChatService.ts:17381/17421 订阅 lsp-event/async-result → browser relay 12s 延迟自连（browserRelayBoot.ts）。

| # | 操作 | 预期 | 失败取证 |
|---|---|---|---|
| 1 | `pnpm start:debug:ide`，等待 ready.json 与主窗口 | 主进程无 ERROR | 查主进程 console 尾部 |
| 2 | 打开 yuna 聊天发一句话（触发 worker 懒启动） | 日志 `IDE worker 就绪 (IDE=19.2.1, tools=N)`；engine-version.json=19.2.1 | 重新 bundle；查 stderr 尾环形缓冲 |
| 3 | 同会话继续问答 | 流式回答完整 | RPC 帧日志 /ide/chat/rpc |
| 4 | 读文件→edit 改一行→bash echo | 三张工具卡正常渲染、无 TIMEOUT/CRASHED | 连续 2 次超时熔断重建，查退出 code |
| 5 | edit 制造 TS 类型错误 | 诊断卡出现（lsp-event 回推） | 确认 LSP overrides 注入 |
| 6 | **ensureTheme 专项**：lsp 工具首次调用 | 渲染面带主题色、无运行时异常（lspCapability.ts:94-103） | grep WARN "theme" |
| 7 | 外置浏览器开关开（已装扩展） | 12s 后 relay ensure 连接成功；网页读取文本 | 重试 3 次后 gave-up，查 browserRelayRpc |
| 8 | computer 截图 | 返回图片 | computerDesktopSession 日志 |
| 9 | 后台 eval cell | 作业完成经 async-result 帧回填会话 | evalAsyncJobRuntime |
| 10 | 子任务派发 | 任务卡片按派发时间排序 | 检查 dispatchedAt |
| 11 | rewind 一轮 | 文件回滚、checkpoint 激活 | rewindHost 日志 |
| 12 | 长对话触发 compaction | 摘要卡+`[ide-agent] 压缩`日志，snapcompact 帧落盘 | compactionMethodOrderCore |
| 13 | **转发事件专项**：全程观察 | 3 种新 session 事件被 default 静默忽略（IdeToolWorkerClient.ts:390），无"下行帧不合法"WARN；ACP 链 agent_specific 透传不报错 | grep WARN 协议异常 |

**取证命令**：`YUAN_OMP_SMOKE=1 npx jest ideToolSmoke.real.test.ts`（握手/写读/hashline/P95≤200ms/崩溃自愈）；`node scripts/verify-worker-staging.ts`；`pnpm run typecheck && pnpm run lint`；日志 grep：`IDE worker 就绪|CRASHED|TIMEOUT|协议异常|压缩专用配置生效`。

---

## 2. 路 2：e2e/自动化盘点与升级回归方案

**基建**：`pnpm omp:baseline`（真实启动 IDE vite+CDP 9225、ready-ide.json 探测、6 场景落盘 JSON）；`pnpm verify:worker-staging`；`pnpm test:cdp:e2e`（CDP 连调试实例，A-runtime/B-context/C-tools/D-plan/E-stats 五波 UI 链路断言，C-tools 含工具读文件 HELLO_CDP 断言）；`pnpm omp:c8`（长会话缓存/压缩指标）；Jest e2e：ompCacheCompactionE2E（读 omp-baseline-full.json 阈值断言）、subagentRealWorkerProvider（YUNA_S10_REAL=1）、ideToolSmoke.real（YUAN_OMP_SMOKE=1）、ideToolBrowser/ComputerAccept.real。无 playwright 配置（仅 playwright-core 依赖）。

**升级受影响用例**：protocol.test.ts:164（ready 帧 schema）；IdeToolWorkerClient 三套（握手时序/NOT_READY）；engineVersion.test；worker-staging-core.test；checkIdeToolPrerequisites（build/ide/dist + bun 存在性）；omp-baseline tools/subagent/wait 场景按回复文本命中标记断言。

**可复用场景**（scenarios.ts）：longtask（6 轮缓存前缀）、tools（10 fixture 读取）、subagent（TaskCreate 并行归集）、wait（后台命令唤醒）、browser（内置浏览器读 uuid）、compaction（预热+填充+/compact）、auxservice。

**回归方案**：复用 verify:worker-staging（隔离握手）+ omp:baseline --scenarios tools,subagent,wait,compaction（真实链路，新旧版本 diff JSON 证据）+ Jest 单测。新增：bundle 重建后 assertIdeToolPrerequisites；建议补 engine-version.json 与 package.json 依赖版本一致性的 Jest 断言。**命令序**：`pnpm run bundle-ide-tool` → `verify:worker-staging` → `jest src/main/utils/ai/tools/ide` → `omp:baseline` → `test:cdp:e2e`（C-tools 波）。

---

## 3. 路 3：回滚演练手册（6 步）

**关键事实**：build/ide/dist → 安装目录 resources/ide/；build/ide/vendor → resources/ide/node_modules/（vendor 承载 pi-natives）。NSIS 升级只覆盖同名文件、不清残留，**回滚必须整目录替换**。engine-version.json 与 natives 由同一次 bundle 产出，整目录备份/恢复天然一致；只回滚 dist 不回滚 node_modules 会失配。开发态 worker 入口优先级 build/ide/dist > build/ide/worker > resources/ide；版本清单读 build/ide/dist/engine-version.json 缺失兜底 poc。

| # | 步骤 | 验收 | 取证 |
|---|---|---|---|
| 1 | 备份 resources/ide/（安装态）与 build/ide/dist+vendor（开发态）；记录版本 | 备份完整、版本与基线一致 | 目录清单+版本日志 |
| 2 | 模拟升级：改 poc → bundle | 握手自检通过、新 engine-version=目标 | bundle 日志含 worker ready |
| 3 | 验证新版：开发态启动/安装态 package | ready+ping 成功；读到新版本 | 握手日志+readBundledEngineVersion |
| 4 | 产物级回滚：停应用 → 备份整目录覆盖（先删后拷） | 目录与备份一致、engine-version 回旧版 | 覆盖前后哈希对比 |
| 5 | 验证旧版：重新握手 | ready+ping、版本=基线、natives 无缺失报错 | 握手日志+运行时日志 |
| 6 | 完整回滚：poc 改回基线 → 重 bundle | engine-version 与 vendor 均=基线；步骤 5/6 一致 | bundle 日志+版本比对 |

步骤 4 验证应急快路径、步骤 6 验证最终态；两者版本一致方判定演练通过。任一步失败=回滚路径不可用，升级暂缓。

---

## 4. 路 4：升级窗口与灰度策略

**分支与发布模型**（docs/rules/branch.md + package.json + .github/workflows/publish.yml）：迭代分支制 `iteration/{名}/feat/{子任务}` → 迭代验收 → main；发布靠 push tag `v*` 触发 publish.yml（typecheck→定向 jest→verify:desktop-package→三平台 GitHub Releases）。

**升级窗口：升级先行（作为 P0 第一项落地）**。理由：P9-14 本身即升级项；第十期已复评 npm 19.2.1 直装（路径 A）成立且首选；relay registry 依赖 19.x installRegistryFile；P9-13 需补 commitReconciled 原生修复、P9-11/P9-12 有 19.2.1 现成实现——均以新基线为前提，升级后做避免二次 rebase。

**排期表**：

| 阶段 | 分支 | 前置 | 验收 | 回滚触发 |
|---|---|---|---|---|
| ① staging verify | 功能分支 `iteration/{名}/feat/worker-1921` | bun ≥1.4.4（现 1.4.2 不达标）；poc→19.2.1；删 build/ide 缓存重装 | verify 全 pass；engine-version=19.2.1 | 任一 fail → poc 改回 |
| ② 开发机实机 | 同上 | ① 通过 + bundle 重跑 | start:debug:ide 冒烟；jest + check:gates:phase6 | 握手超时/probe 失败/ready 失败 → dist 覆盖回滚 |
| ③ 内部安装包 | 合并迭代分支 | ② 通过 | package:win 覆盖升级/回滚演练；win32-arm64 暂用 19.2.0 natives | 覆盖升级失败 → 冻结合并 |
| ④ 全量 | main | 迭代验收 + P9-13/P9-11/P9-12 完成 | tag v* → publish.yml 三平台全绿 | Release 回滚上一版 |

**与 P0 其余四项**：MCP host/Skills/Workspace 可并行开工（不依赖运行时）；VCS 冻结与 relay registry 必须排在升级之后。

---

## 5. 路 5：试前清单（pre-flight，11 项，file:line 已核）

**一、代码必改**：
1. `scripts/generate-browser-relay-extension.mjs:11` extension-assets 路径——判定：脚本对 19.2.1 staging 运行不再走 :20 的"资产缺失"分支。
2. `src/main/utils/ai/tools/ide/worker/ideToolWorker.ts:123-137` daemon tryOld 回退 launch/broker（:126）/tryNew daemon/server（:113）——判定：确认 19.2.1 两入口存在性，移除/保留 tryOld 有据（ideToolVendor.d.ts:481-492 同步）。
3. `worker/lspCapability.ts:97-98` ensureThemeSync——判定：19.2.1 包实际导出核对（R4-5 已确认已删→ensureTheme，此处为升级时验证点）。
4. `ideToolVendor.d.ts` 全量核对 18.x 面声明（pi-utils/worker-host:409、eval/js/worker-entry:419、tab-worker-entry:425、computer/worker-entry:431、tools/browser|computer:288,319、relay/server|extension-files:495,548、pi-ai.toolWireSchema:557）——判定：逐子路径在 19.2.1 exports 可解析。

**二、环境**：
5. `scripts/download-binaries.js:23` BUN_VERSION 1.4.2→1.4.5 + 六平台 sha256（:111-145）。
6. win32-arm64 natives——bundle-ide-tool.mjs:63-95 动态探测，验证 19.2.1 是否发布；判定：bun install 后 :93 探测通过。

**三、测试校准**：
7. `scripts/lib/worker-staging-core.ts:5,8,11` DEFAULT_TARGET=19.0.1/PROBE=19.1.0/FALLBACK=18.20.2 → TARGET 19.2.1；`scripts/verify-worker-staging.ts:89-91` 帮助文本同步。
8. `scripts/__tests__/worker-staging-core.test.ts`（**勘误：路径在 scripts/__tests__ 非 scripts/lib/**）:16-17,24-28,61,68,77,110-116 硬编码 → 改期望值。

**四、文档/实测**：
9. 目录式子路径 exports 实测（/async /lsp/* /daemon/server）在 19.2.1 + bun 1.4.5 下解析。
10. xdev 面适配：xdevDispatch.ts、agentChatSegments.ts、scripts/e2e-browser/cases/xdevUi*.ts。
11. `build/ide-tool-poc/package.json:6` pin 18.20.2 → 19.2.1（bundle-ide-tool.mjs:145 由此读版本）。主 package.json 无 @oh-my-pi 直接依赖（已确认）。

---

## 6. 路 6：升级回归总清单（6 层）

- **A 代码必改自检（升级后立即）**：A1 ensureThemeSync→ensureTheme（CRITICAL）；A2 launch/broker tryOld 清理；A3 relay 扩展资源换 embedded-extension；A4 relay 选项集删 token/extensionDir 改 installRegistryFile 不传 chatOnly；A5 poc→19.2.1 + verify 默认值；A6 xd:// 拦截改 resolve/reject + 审批卡/设置页文案。
- **B 环境与试前（升级前）**：B1 bun 1.4.2→1.4.5（唯一阻断）；B2 win32-arm64 natives 暂用 19.2.0；B3 备份 build/ide/dist；删 node_modules+bun.lock 重装；B4 CHANGELOG 盲区差集核对。
- **C staging 自动（回归时）**：C1 verify 7 阶段全 pass；C2 bundle 重跑（engine-version + vendor + 握手自检）。
- **D jest 协议面（回归时）**：D1 必跑 3 命令 + protocol + engineVersion + check:gates:phase6；D2 6 类 mock 校准 + staging 测试 19.0.1→19.2.1 + ready 帧首查；D3 上游参照回归（中断后台化/队列快照/rewind、MCP step-up、auth refresh 十例、task/ask/bash 新字段）。
- **E 实机冒烟（回归时）**：13 步冒烟表全过 + 回滚演练。
- **F 灰度发布（回归时）**：F1 四关门禁（verify→bundle→jest→实机）；F2 四阶段灰度；F3 回滚触发（任一 fail→dist 覆盖回滚+poc 改回，禁带病打包）。

**零适配确认（免检）**：设置面、LSP 8 键、snapcompact 五符号（第六轮）。

---

## 7. 路 7：失败应急预案

**自愈机制现状**：worker 退出→pending 全部 CRASHED（可恢复）收口附 stderr 尾巴、下次调用自动重启；握手超时 30s（clientTypes.ts:49）杀进程报"IDE worker 握手超时"；连续 2 次超时→熔断回收重建；engineVersion 不回退（:67-69）；magic 版本门禁 <19.1.0 回退本地完成器；natives fail-loud（loader-state.js:589-636："restart omp"/"reinstall"）。

**应急预案表**：

| 故障 | 快速定位 | 临时降级 | 根本处置 |
|---|---|---|---|
| 握手失败/超时 | 日志"握手超时/已退出"；手工 verify | 重启重试；YUNA_LSP_OVERRIDES 关 LSP 排除拖慢 | verify fail→覆盖备份 dist 回滚 |
| natives 加载失败 | stderr "restart omp"/"reinstall"；native-probe 失败 | 按提示 restart→重启应用；reinstall→删 vendor 重装重打包 | probe 失败禁带病进 package |
| 工具行为异常 | 启动日志核对 IDE=19.2.1；6 类 mock jest | YUNA_SPECULATIVE_READ=0 关推测读；magic 自动回退 | 单项修复或 poc 改回重 bundle |
| LSP 不可用 | lsp-manage error、lsp-event 告警 | YUNA_LSP_OVERRIDES 会话级关 LSP | 按 P10-07 对齐 |
| relay 连不上 | versionMismatch 日志；/ext probe | ensure 触发扩展自动重装 | 换 embedded-extension 源或回滚 |
| eval cell 崩溃 | CRASHED 日志、后台作业结果丢失 | 重试自动重建；避免 eval 中断后追排队输入 | 复现则回滚 |
| 性能回退 | RPC P95（基线 ≤15ms）、queue chip 异常 | 队列/rewind 自建等价不受影响，观察 | wire 契约回归后按 P10-04 对齐 |
| ensureThemeSync 缺失 | LSP 渲染面主题异常（可选链不炸） | 无需处理 | P10-15 改 omp.ensureTheme?() |

**回滚统一动作**：快路径=备份 dist/resources/ide 整目录覆盖；慢路径=poc 改回→重 bundle→重 package。触发：verify fail/握手超时/probe 失败/实机 ready 失败。

---

## 8. 路 8：P0 五项依赖修正与波次

**逐项依赖**：
- P9-01 MCP host：**无关版本**——host 层本仓 TS 自建，四组补丁 B→A→C→D 均为 TS 补丁，cherry-pick 并入即可，不必等升级（即 P10-09 决策问题的答案：cherry-pick 方式确认）。
- P9-04/P9-05：**无关版本**——TS 自建；pluginRoot/mergeLoadResults/createFileReader/pollFile 等增补已登记（第十期证据），属 TS 增量随补丁取得。
- P9-13 VCS 冻结：**拆两级**——①冻结/草稿+HEAD blob 封顶、②可选加固=无关可独立；③根修锁跨 HEAD CAS 硬依赖 19.x natives commitReconciled，升级后替换 API 并整体删除 TS 对账防双轨。
- P9-14：**=升级本身**。

**波次调整**（按 59 号 worktree/门禁模型）：
- **W1 升级先行**：P9-14 独立 worktree（只动 build/ide*、scripts/bundle、engine-version、bun.exe），门禁加 verify:worker-staging + relay /ext 冒烟 + worker Jest；失败回滚备份 dist。
- **W2 并行四路**：P9-01（含 P9-02/03 补丁）、P9-04、P9-05、P9-13①② 与 W1 同时开工，互不共享文件所有权；W1 合并后按 59 号顺序 --no-ff 依次入集成。
- **W3 根修**：P9-13③ commitReconciled 替换+删 TS 对账，唯一硬依赖 W1，独立审查。

---

## 9. 路 9：版本面文档同步清单

**必须改（活常量/配置）**：build/ide-tool-poc/package.json:6（18.20.2→19.2.1，唯一版本源）；build/ide/package.json:6+bun.lock（重装同步，禁手改）；scripts/lib/worker-staging-core.ts:5,8,11（TARGET→19.2.1、PROBE 解除/删除、FALLBACK 留旧版）；scripts/verify-worker-staging.ts:89-91（帮助文本）；scripts/download-binaries.js:23（1.4.2→1.4.5）。构建产物由 bundle 重新生成不手改。

**测试断言（升级时同步/核对）**：scripts/__tests__/worker-staging-core.test.ts（16-17,24-28,61,68,77,110-116）；engineVersion.test.ts:31,35；browserRelayRpc.test（mock 18.20.2/18.18.9）；browser/v2 install/status/protocol.test（19.1.0/19.2.0 mock）；scripts/e2e-browser/fixtures/browserRelayV2.ts:306,310；browserRelayUpgrade.test 18.18.9、IdeToolWorkerClientRouting.test:159 bunVersion 1.4.2（可不改）；protocol.test.ts:37 语义用例保留。

**不改**：docs/omp1期/** 全部历史期文档（60 号与第四轮证据是升级 SOP 参考本身）；executeCommandShell.ts:5 与 build.mjs:105（Node 18.20.2 CVE 注释，与 worker 无关）；README/AGENTS/docs/rules 无 worker 版本硬编码。

---

## 10. 路 10：升级 PR 拆分（5 个，串行合并）

依据 review-acceptance.md（依赖升级审查人=产品技术方案师；DoD=lint+typecheck+jest 指定文件+tasks.md）与 branch.md（迭代分支、禁 force-push、中文 commit）。

| PR | 范围 | 验收 | commit 草案 |
|---|---|---|---|
| P1 bun 与二进制升级 | download-binaries.js 1.4.2→1.4.5、resources/binaries 重下、poc→19.2.1 | bun.exe=1.4.5；verify 全 pass exit 0 | `chore(deps): 升级内置 Bun 至 1.4.5 并将 worker 版本源锁定 19.2.1` |
| P2 代码必改 3 处 | lspCapability.ts:98 ensureTheme、ideToolVendor.d.ts:62、ideToolWorker.ts:123-135 删 tryOld | jest：lspCapability+Routing+protocol；lint+typecheck | `refactor(ide): 适配 worker 19.2.1 的 ensureTheme 与 daemon 入口变更` |
| P3 脚本默认值与测试校准 | worker-staging-core.ts:5-11、staging 测试、6 类 mock | jest 三条必跑 + check:gates:phase6 | `test(omp): 校准 staging 默认值与 19.2.1 版本断言` |
| P4 extension 换源+relay registry | generate-browser-relay-extension.mjs 换 embedded-extension（含 ungroup）、RelayServerOptions 更新、browserRelayServer 改 installRegistryFile | 实机 /ext probe、重装 version_name=19.2.1、versionMismatch=false、ungroup 回归 | `fix(browser-relay): 适配 19.x 内嵌扩展资产与注册表安装机制` |
| P5 设置与文档 | 可选 GuideCard 展示 engineVersion、docs 证据、tasks.md | 明暗主题实机核对 | `docs(omp): 记录 worker 19.2.1 升级证据与验收结论` |

**合并顺序**：P1→（P2、P4 均触碰 ideToolVendor.d.ts，串行 P2→P4）→P3→P5。P2/P4 必须在重跑 bundle 生成 19.2.1 产物前合入。**回滚独立性**：P1 产物级回滚最快；P2/P4 revert 后回 18.x 兼容路径（须与 P1 同时回滚）；P3/P5 可随时独立回滚。P1/P4 审查人须产品技术方案师/架构师各一名。
