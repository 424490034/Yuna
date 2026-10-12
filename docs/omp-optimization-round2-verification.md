# 第二期未推送提交 · 真实模型端到端验收报告

> 验证方式：CDP 驱动调试实例（渲染层 9223 / 主进程 Inspector 9230 / nodeServer 13114），
> 调用**真实模型 `deepseek-v4.1-flash`**（`b8257bf4-6964-4018-9c70-8938be5371cf`，provider `custom-custom98`，
> `baseUrl=https://api.ai.996day.com/v1`）发起真实对话，并抓取发往 provider 的**真实请求体**作为证据。
> 验证脚本：`scripts/verify-round2-commits.mjs`（新增，可复用）。
> 日期：2026-10-12；分支 `vite`。

## 一、验证环境与方法

| 项 | 内容 |
| --- | --- |
| 调试实例 | `pnpm start:debug:ide`（userdata `node_modules/.cache/yuna-debug-userdata-ide`，**非生产 userdata**） |
| 真实模型 | `deepseek-v4.1-flash`（`chat:send` 显式传 `modelId`） |
| 抓取点 | 主进程 `electron.net.fetch`（应用经 `observability/customFetch` 走 Electron net，**非** `globalThis.fetch`） |
| 探针 | 渲染层 `window.yunaShell.subscribeChat` / `subscribeUsageStatsChanged` |
| 会话 | nodeServer RPC `POST /api/ide/chat/rpc` → `threads:create` → `chat:send` → `threads:delete` |

**关键机制发现（排障用）**：
1. `customFetch` 的 `cachedNetFetch` 为**模块级懒缓存**——必须在**首次 AI 调用前**包装 `electron.net.fetch`，否则补丁不生效；
2. 主进程 Inspector 的 `Runtime.evaluate` **不支持动态 `import()`**（`ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING`），须用 `process.mainModule.require('electron')`。
3. **验证必须显式指定测试模型**（`chat:send` 传 `modelId` / 脚本传 `--model <entryId>`）：
   调试实例的 `defaultModel` 会被 IDE 自身重写（本轮实测被写回
   `31b70b09-7e6d-43d8-83d6-823e2444467a` = `custom-custom98/deepseek-v4-flash`），
   而该模型在当前中转被拒（HTTP 5xx → 界面文案 `AI 服务暂时不可用，请稍后重试`）。
   不显式指定时会**静默退化**成该默认模型，把「模型不可用」误判为上游不稳定。

## 二、逐提交验收结果

### ✅ 已用真实模型验证

#### 1. `ebfa8f66` feat(aiRuntime): 搬运并接线第二期优化项（含 imageTokensCore）

**验证**：真实对话完整跑通，未因 40+ 新模块引入而回归。

**证据（真实请求体抓取，`promptChars=2000`）**：

| # | model | 请求体字符 | max_tokens | messages |
| --- | --- | --- | --- | --- |
| 1-3 | `deepseek-v4-flash` | 8121 | 256 | 2 |
| **4** | **`deepseek-v4.1-flash`** | **129441** | **16384** | 2 |
| 5 | `deepseek-v4.1-flash` | 129739 | 16384 | 4 |
| 6 | `deepseek-v4.1-flash` | 880 | 120 | 2 |

模型真实回复（`done` 事件）带真实用量：`inputTokens ≈ 120257`、`outputTokens 465`、`cacheReadTokens 117888`。
→ **真实模型链路（含新增模块）无回归**。

> 表中 1-3 行是**辅助调用**（记忆抽取等）发出的请求：它们不接收 `chat:send` 的 `modelId`，
> 而是按**实例默认模型**解析，因此当时显示为 `deepseek-v4-flash`。把实例默认模型切到
> `deepseek-v4.1-flash` 后复跑，同一位置的辅助调用模型随之变为 `deepseek-v4.1-flash`
> （见下第三节证据 B）——即 8121/8139 字符、`max_tokens 256` 这一路与第 3 项失败**同源**。

#### 2. `c25fa27b` feat(aiRuntime): 接线输出预算拟合

**验证结论（本轮修正）：原「发现真实缺陷」判定**不成立** —— IDE 主对话根本不经过该拟合接线，
观测值 `16384` 是 IDE 路径自身的输出上限，与本次接线无因果关系。**

**证据 A（同一实例、同一模型，两档提示词的真实调用）**：

| 提示词 | 主对话请求体 | 观测 `max_tokens` | 上游真实用量 | 说明 |
| --- | --- | --- | --- | --- |
| 2000 字符 | 129441 字符 | **16384** | 请求成功 | 未超窗 |
| 215000 字符 | 349614 字符 | **16384** | 请求成功，`inputTokens=159501` | `159501 + 16384 + 64 = 175949 < 200000` → **未超窗，不应下调** |

> 原报告据「349515 字符」推断「远超窗」是把**字符数当成 token 数**。上游真实 usage 为 159501 token，
> 加输出上限后仍小于 200k 窗口，故 `max_tokens` 保持 16384 是**正确行为**。

**证据 B（源码坐实：IDE 主对话不消费该接线）**：

- `fitOutputTokensToContextWindow` / `applyOutputBudget` 的**唯一消费点**是 `AiRuntimeCore.streamChat`
  （`src/main/utils/aiRuntime/core/AiRuntimeCore.ts:329`、`:896`）；
- IDE Agent 主对话由 `ideChatService` **直接调用 AI SDK `streamText`**
  （`ideChatService.ts:10284` 建模型 → `:10403` 起流），以 `maxOutputTokens: resolution.maxOutputTokens` 直出请求，
  **从不进入 `AiRuntimeCore`**；
- 因此 IDE 场景观测到的 `max_tokens` 与该接线无因果关系，**本场景无法验证该提交**。

**证据 C（当时的未提交改动在现有调用路径下不可达，已按决策撤回）**：该改动把读取源改为
`budgetConfig.contextWindowTokens ?? runtimeConfig.capabilities?.contextWindow`（`AiRuntimeCore.ts:330`）；
但全仓**没有任何生产者**向 `AiRuntimeCore` 的 runtimeConfig 写入顶层 `contextWindowTokens`：
`resolveAIAssistantRuntimeConfig` 把窗口放在 `capabilities.contextWindow`，
`createFeatureAgent` 的 `runtimeConfigOverride` 取自 `featureAgentModelResolution` 的 config（同样无顶层字段）。
⇒ 该改动在当前所有调用路径下**行为等价于改动前**（不可达分支）。

**证据 D（按用户决策补齐接线，随后真实模型复测 —— 端到端通过）**：

用户决策为「把拟合接入 IDE 主对话」，已在 IDE 发送侧完成接线：

- 新增 `src/main/utils/aiRuntime/ide/chat/ideOutputBudgetCore.ts`（纯函数：思考约束优先 → 窗口拟合 → 下限 1024），
  单测 `__tests__/ideOutputBudgetCore.test.ts` **7/7 通过**；
- `ideChatService.ts` 的 `streamBaseParams.maxOutputTokens` 改用 `sendMaxOutputTokens`
  （窗口取轮次预算窗口 `budgetWindow`，缺省回退 `contextWindowTokens`；prompt 量含 system + 工具 + 待发消息）；
- `pnpm run lint:changed && pnpm run typecheck` → **exit 0**。

**同一调试实例、同一模型（`deepseek-v4.1-flash`）复测两档提示词 —— 主对话多步请求全程拟合**：

| 提示词 | 主对话逐步请求体（字符） | 每步观测 `max_tokens` | 判定 |
| --- | --- | --- | --- |
| 215000 字符 | 349648 → 356659 → 360607 → 352216（messages 2 → 5 → 8 → 10） | **1024 / 1024 / 1024 / 1024** | 本地估算远超窗口 → 收敛到下限，**拟合生效** |
| 2000 字符 | 129602 → 131525 → 137251 → 138200（messages 2 → 5 → 7 → 9） | **16384 / 16384 / 16384 / 16384** | 未超窗 → 原样返回，**无回归** |

两轮均 `轮次完成：true`，未出现 provider 400 或轮次中断，`usagePushCount: 1`（与第 4 项互证）。
大提示词轮次另观测到渲染层事件 **`context_budget_exceeded { modelId: 'deepseek-v4.1-flash',
kind: 'usage-backed' }`**，且终态 `done` 的 `usage` 为 `inputTokens 644729 / cacheReadTokens 512896`
—— 说明该轮窗口**确实被真实用量突破**，拟合不是空转；同时 `captured: 9` 中所有请求
（含辅助调用 8139/256、17910/700）模型均为 `deepseek-v4.1-flash`。

**结论**：`c25fa27b` 的 `AiRuntimeCore` 接线本身正确；其缺口「IDE 主对话不受保护」已按用户决策补齐，
**真实模型端到端确认**：超窗请求 `max_tokens` 16384 → 1024，未超窗请求保持 16384。

#### 3. `806deb85` test(ide): 工具并发调度 CDP 脚本

**验证结论（本轮二次修正）：✅ 真实模型端到端通过。此前的 `INCONCLUSIVE_NO_MULTI_TOOL` 并非
「上游不稳定」，而是**测试模型没被指定，脚本静默用了实例默认模型 `deepseek-v4-flash`**，
该模型在当前中转被拒（HTTP 5xx）→ 轮次从未跑到工具阶段。**

**当时的错误归因（已被推翻）**：两次执行均得 `INCONCLUSIVE_NO_MULTI_TOOL`、错误事件
`["AI 服务暂时不可用，请稍后重试"]`（`streamErrorHandler.ts:121-129` 的 5xx 文案），
原报告据此判定「上游服务端错误、非本地逻辑问题」。

**证据 A（决定性对照：同一脚本、同一实例、仅换 `modelId`）**

| 项 | 用 `31b70b09…`（`custom-custom98/deepseek-v4-flash`） | 用 `b8257bf4…`（`custom-custom98/deepseek-v4.1-flash`） |
| --- | --- | --- |
| 发往 provider 的 `model` | `deepseek-v4-flash` | `deepseek-v4.1-flash` |
| 请求次数 | **3 次**（同请求体 129554 字符、`max_tokens 16384` 反复重试） | 正常单轮 |
| 轮次终态 | `error: AI 服务暂时不可用，请稍后重试` → session `status: failed` | `done`，session `status: completed` |
| 脚本 | `verify-round2-commits.mjs --scenario budget --model 31b70b09…` | 同脚本，仅换 `--model` |

→ **失败与模型强相关**：同一实例、同一脚本、仅切换 `modelId`，一个 5xx 失败、一个正常完成。
`31b70b09…` 正是实例 `defaultModel` 被重写成的值，也是不加 `--model` 时 `chat:send` 的落点。

**证据 B（默认模型来源核实）**：`ide-yuna-settings.json` 实测
`defaultModel = "31b70b09-7e6d-43d8-83d6-823e2444467a"` → `models.entries[0] =
custom-custom98/deepseek-v4-flash`（`entries[4]` 才是 `custom-custom98/deepseek-v4.1-flash`）；
`yuanx-providers.json` 中该账号 `custom-custom98.model = "deepseek-v4-flash"`（账号默认值同源）。
经 `POST /api/ide/settings/rpc { action: 'set', settings: { defaultModel } }` 切到 `b8257bf4…`
后回读确认，辅助调用（8121/8139 字符、`max_tokens 256`）的模型随之从 `deepseek-v4-flash`
变为 `deepseek-v4.1-flash`，与证据 A 相互印证。

**证据 C（修正后显式指定模型 → 通过）**：

```bash
node scripts/verify-ide-tool-concurrency.mjs --real-model --model b8257bf4-6964-4018-9c70-8938be5371cf
```

| 指标 | 观测 |
| --- | --- |
| 判定 | **`PASS_SHARED_PARALLEL_EXCLUSIVE_SERIAL`**（exit 0） |
| `tool_result` 序列 | `[shared] web__fetch +0.0ms` → `[exclusive] TaskStop +1.3ms` → `[shared] web__fetch +1.5ms` |
| shared 最小相邻完成间隔 | **1.5ms**（阈值 500ms → 并行） |
| exclusive 早于最后一个 shared | `false`（间隔 0.2ms，在 50ms 容差内 → 视为同簇，不判越界） |
| 并行收益 | 2 个同批 600ms 等耗时只读工具：串行预期跨度 600ms → 实测 **1.5ms**；工具阶段 1200ms → **≈601.5ms**，加速比 **≈2.00×** |

原始事件：`.yuna/tmp/ide-tool-concurrency-events-1791781887758.json`。

**结论**：调度器行为（shared 并行 / exclusive 独占）在真实模型下**通过**；
`806deb85` 的脚本本身也暴露出一个**验证方法缺陷**——不显式指定模型就无判据可言，
已写入第一节「关键机制发现」第 3 条。

### 其余提交（含本轮补验）

#### 4. `de460ce4` feat(aiRuntime): 接线用量统计版本推送

**验证结论（本轮修正）：✅ 真实模型端到端通过 —— 推送链路贯通；原 `afterCount: 0` 是调试实例
「用量统计开关未开启」导致写入短路，**不是**链路缺陷。**

**证据（同一实例、真实模型、双通道订阅）**：

1. **通道对照**：主进程直接向全部 `BrowserWindow` 合成发送一次
   `yuna-shell:usageStatsChanged { version: 999 }`，渲染层**同时**经原始
   `window.electron.ipcRenderer.on` 与 `window.yunaShell.subscribeUsageStatsChanged` 各收到 1 次
   → 通道与订阅均真实可用（`windows=1 sent=1`）。
2. **前置条件定位**：调试实例 `usageStats.enabled=false` →
   `recordUsageEvent` 在 `usageStatsService.ts:201` 直接短路（不递增版本 → 不推送）。
   经 `POST /api/ide/settings/rpc { action: 'set', settings: { usageStats: { enabled: true, dataDir } } }`
   开启后复跑。
3. **真实对话结果**：模型 `deepseek-v4.1-flash`，轮次终态 `done` 后收到 **1 次真实推送
   `{ version: 2 }`（数值型）**，双通道计数一致；渲染层消费点
   `SettingsUsageStatsPanel.tsx:264-271` 据此重取 `usageStats:get`。

**结论**：`de460ce4` 的推送链路在真实 preload 下贯通；原报告「可能需 preload 侧通道登记」的疑虑排除
（`src/main/preload.ts:185-193` 的 `ipcRenderer.on` **无通道白名单**）。

#### 5. `77ecfcbe` fix(ide): 编辑器终端 shell integration 崩溃

**验证结论：✅ 单测层 + 源码层 + 运行时负面对照通过；⚠️ 终端 OSC 633 数据路径本身未在本轮运行时触发。**

| 层 | 方法 | 结果 |
| --- | --- | --- |
| 单测 | `npx jest …/pty/commandDetection` | **10 suites / 72 tests 全过**（含 `shellIntegrationOscCodec` / `shellIntegrationOsc` / `shellIntegrationCommandDetection`） |
| 源码 | `grep 'process\.'`（pty 目录） | **零命中**（残留仅在 jest 测试文件，Node 环境本就有 `process`） |
| 运行时负面对照 | 在真实 Editor 布局窗口把 `window.process` 换成「访问即抛 `ReferenceError('process is not defined')`」的 getter | **成功复刻打包渲染层崩溃条件**；该窗口运行期间错误捕获 **零命中**（`errors: []`、`rejections: []`） |

**未闭环**：本轮自动化**未定位到 Editor 窗口的「新建终端」入口**（只找到终端标签的「关闭」按钮），
**OSC 633 数据路径本身未被触发**；打包产物级（`PtyTerminalView-*.js`）端到端仍属历史遗留未闭环项。

#### 6. `9766c5b0` fix(ide): 未命名组合工作区入口保留

**验证结论：✅ RPC 级端到端通过（真实运行实例，`/api/ide/workspace/rpc`）。**

| 步骤 | RPC | 观测 |
| --- | --- | --- |
| 基线 | `workspace:get` | `root = d:\code\me\yuan-platform` |
| 建未命名组合工作区 | `workspace:createUntitled [[主根, 参考根]]` | 返回 `configPath = …\1791780148540-5c866afe.yuna-workspace`、`root = 主根` |
| **入口保留断言** | `workspace:listRecents` | `recents[0] = { path: <该 configPath>, kind: 'workspace' }` → **入口已保留** |
| 清理 | `workspace:removeRecent [configPath]` | `ok` |
| 还原 | `workspace:openPath [主根]` | `ok`；`workspace:get` 显示主根与参考目录均已回位 |

**说明**：脚本打印的 `inRecents=false` 是字符串比对未处理 JSON 反斜杠转义导致的脚本瑕疵；
原始返回中该条目确为 `recents[0]`（以上表为准）。

#### 7. `7b9d062a` chore(build): 门禁并行执行器

**验证**：`pnpm run check:fast` 已在多轮提交中执行（pre-commit 4/4 通过），属**确定性验证**，
与模型调用无关。

### ⛔ 无运行时行为（无需模型验证）

`6e3cb59a` / `70f37a06` / `e7833a14` / `2944365e` / `8b89085d`：均为 `docs(...)` 台账文档提交，
无可执行行为。

## 三、结论

| 提交 | 结论 |
| --- | --- |
| `ebfa8f66` | ✅ 真实模型验证通过（无回归） |
| `c25fa27b` | ✅ 真实模型端到端通过（接线补齐后超窗 16384 → 1024，未超窗保持 16384） |
| `806deb85` | ✅ 真实模型端到端通过（显式 `--model` 指定后 `PASS_SHARED_PARALLEL_EXCLUSIVE_SERIAL`，shared 间隔 1.5ms、加速比 2.00×）；原失败＝未指定模型导致落到被拒的默认模型 |
| `de460ce4` | ✅ 真实模型验证通过（推送链路贯通，原 0 推送为开关未开所致） |
| `77ecfcbe` | ✅ 单测 72/72 + 源码零 `process.` + 运行时负面对照通过；⚠️ OSC 633 路径未触发 |
| `9766c5b0` | ✅ RPC 级端到端通过（未命名入口保留 + 工作区还原） |
| `7b9d062a` | ✅ 门禁全绿（非模型相关） |
| 5 个 docs 提交 | ⛔ 无运行时行为 |

**必须说明的边界**：本次验证**未能覆盖全部提交的运行时层**。
`77ecfcbe` 的 OSC 633 数据路径**未在运行时触发**（仅单测 + 源码 + 负面对照）；
`c25fa27b` 的 `AiRuntimeCore` 分支**只有单测覆盖、无端到端证据**（IDE 场景不经该接线）；
`6e3cb59a` 等 5 个 docs 提交**无运行时行为**。这些项**不应视为已验收**。

**环境前提（影响结论复现）**：验证必须显式指定测试模型
`deepseek-v4.1-flash`（`b8257bf4-6964-4018-9c70-8938be5371cf`）；
调试实例 `defaultModel` 会被 IDE 重写为 `custom-custom98/deepseek-v4-flash`，
该模型在当前中转返回 5xx，静默使用会把「模型被拒」误判为「上游不稳定」。

## 四、后续待办

1. `c25fa27b`：已按用户决策实施方案 (b)（拟合接入 IDE 主对话）并完成真实模型复测；
   当时那笔**不可达改动**（`AiRuntimeCore.ts` 顶层 `contextWindowTokens` 读取）**已按决策撤回**
   （全仓无生产者，行为等价于改动前），`AiRuntimeCore` 侧接线正确性由既有单测覆盖。
2. `806deb85`：已复跑通过（须带 `--model b8257bf4-6964-4018-9c70-8938be5371cf`）；
   建议给该脚本加一道**前置断言**——例如未显式传 `--model` 时直接报错或打印实际模型名，
   避免再次退化成「用错模型 → 误判上游不稳定」；
3. `77ecfcbe`：补打包产物级端到端——`pnpm run build` 后核验 `PtyTerminalView-*.js` 内已无 `process.platform`，
   并在安装版打开编辑器终端触发 OSC 633；本轮**未在调试实例的 Editor 布局窗口定位到「新建终端」入口**；
4. 调试实例副作用：
   - 为验证 `de460ce4` 已开启 `usageStats.enabled=true`、`dataDir=D:\code\me\yuan-platform\.yuna\tmp\usage-stats`，
     如需还原请在设置页关闭；
   - Editor 布局窗口（`yunaWinId=2ee0457e…`）当前装载着「`process` 访问即抛 `ReferenceError`」的负面对照 getter，
     **刷新或关闭该窗口即可复原**（实例重启后该窗口已不存在）；
   - 实例 `defaultModel` 已切到 `custom-custom98/deepseek-v4.1-flash`（`b8257bf4…`），
     与验证用模型一致，如需还原到 `deepseek-v4-flash` 请在模型选择器切换。

## 五、本轮新增/变更的证据文件

| 文件 | 用途 |
| --- | --- |
| `.yuna/tmp/diag-usage-channel.mjs` | 用量推送通道诊断（合成推送对照 + 真实对话 + 双通道订阅） |
| `.yuna/tmp/enable-usage-stats.mjs` | 调试实例用量统计开关读写（验证前置条件） |
| `.yuna/tmp/read-diag.mjs` | 读取渲染层 `__diag` 推送明细（不发起模型调用） |
| `.yuna/tmp/inspect-tool-events.mjs` | 解析工具并发脚本事件 JSON（错误事件与类型分布） |
| `.yuna/tmp/list-targets.mjs` | CDP page target 枚举（区分 agent / Editor 布局窗口） |
| `.yuna/tmp/diag-terminal-probe.mjs` | Editor 页面只读探测（终端入口 / pty 容器） |
| `.yuna/tmp/verify-editor-terminal.mjs` | Editor 窗口打开 + `process` 负面对照装载 |
| `.yuna/tmp/verify-editor-terminal2.mjs` | Editor 窗口入口枚举（第二轮） |
| `.yuna/tmp/verify-untitled-workspace.mjs` | `9766c5b0` 未命名组合工作区入口保留 RPC 级验证 |
| `.yuna/tmp/ide-tool-concurrency-events-1791778317905.json` | `806deb85` 复跑原始事件（错误归因用的旧证据） |
| `.yuna/tmp/ide-tool-concurrency-events-1791781887758.json` | `806deb85` 显式指定模型后的通过事件（`PASS_SHARED_PARALLEL_EXCLUSIVE_SERIAL`） |
| `.yuna/tmp/probe-models.mjs` / `.yuna/tmp/probe-models2.mjs` | 读调试实例 `defaultModel` 与模型条目，定位 `deepseek-v4-flash` 来源 |
| `.yuna/tmp/set-default-model.mjs` | 经 `settings/rpc` 切默认模型并回读校验 |
| `.yuna/tmp/probe-env.ps1` | 端口/进程状态探测（9223/9230/13114/8787 + electron/node） |
