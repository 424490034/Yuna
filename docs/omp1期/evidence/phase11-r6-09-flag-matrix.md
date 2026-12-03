# 第十一轮 OMP 同步第六轮（R6-09）：16 开关 + 4 数值设置的交互矩阵、优先级、熔断与演练

> 只读探索，仅写文档；未改业务源码、未提交、未安装或构建、未触碰上游。
> 上游只读：`D:\code\oh-my-pi`（v19.2.1 → v19.4.0；19.4.1 未发版）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`）。本文所有下游行号均以 `git show HEAD:<path>` 为准；工作区未提交改动不计入。
> 依赖证据：`phase11-r4-06-rollout-flags.md`（开关清单/灰度雏形）、`phase11-r5-09-adapter-contracts.md`（25 条 adapter 契约）、`66` §10（R5 结论）、下游 `settingsRegistryCore.ts` / `defaultSettingsCatalogCore.ts` / `layeredSettingsCore.ts` / `settingsValueGuardCore.ts`。
> 口径：开关 = 16 个布尔/枚举行为开关；数值 = 4 个数值设置；二者合计 20 个可配置项。

---

## 1. 结论摘要

1. **16 开关全部默认关闭，4 数值全部默认等价于现状**（`summaryMaxTokens=0` 不启用、`handoffTimeoutSeconds=0` 关闭、`callbackTimeoutMs=300000` 沿用旧回调、`retainedMessageBudget=64000` 仅在 F08 开启时被读取）。默认全关时逐条等价于 `HEAD` 旧路径（§4.4 给出可机械核对的等价性证明）。
2. **开关之间没有强互斥**：16 个布尔项理论上可同时置 `true`。存在 4 类**顺序/语义依赖**（native 影子依赖 native 能力、摘要窗口依赖 F07、retained 依赖 F08、OAuth 超时依赖 F14）与 **1 个单值枚举互斥**（`runtime.workerChannel` 只能二选一）。
3. **优先级链固定**：`env=false（硬熔断）` > `env=true` > 用户/项目层设置 > 默认值；`agent.compactionModelThresholds` 的 config 型阈值高于 F06 封顶（config 覆盖不被封顶）。该语义可复用现有 `layeredSettingsCore`（`layeredSettingsCore.ts:1,52,79,108`）+ `SettingEnv` 无 `fallback` 声明（`settingsValueGuardCore.ts:213-221`）实现，**无需另造一套解析器**；R4-06 提议的 `resolveRolloutFlag` 仅用于补充 `source/killed` 诊断元数据。
4. **交互矩阵**：可共存 16×15/2 对全部成立；顺序依赖 4 组；语义覆盖 3 组（F02≻F03 事件级、F06⊂config、F13 需 native）；单值枚举互斥 1 个；无意义组合 4 类。组合测试采用「按域 pairwise + 跨域守卫」= **25 + 6 = 31 用例**（§5）。
5. **灰度四阶段 S0→S3**：影子/内部 → 单开 → 渲染接入 → 默认翻转；每阶段有 env 硬回滚闸门，演练可随时 `exit`（§6）。
6. **UI 暴露**：F01/F06~F15 对外（按域挂载），F02/F03/F04/F05 不暴露给用户，F13 仅诊断可见，F16 只读展示（§7）。

---

## 2. 开关清单

> 命名与 env 均取 R4-06 §2。`scope`：main=主进程；both=主+渲染；build=构建期。
> 「消费点」列：已存在的下游文件用 `git show HEAD:path:line` 引用；**当前不存在**的能力显式标 `待新增`（下游 `src/main/utils/aiRuntime/native/` 目录尚未创建，已 `Test-Path=False` 复核）。

### 2.1 行为开关（16）

| # | ID | 默认 | 作用域 | env kill | 目标消费点（证据 / 状态） | 关联 PR/契约 |
|---|---|---|---|---|---|---|
| F01 | `agent.recovery.replayGuard` | false | main | `YUNA_AGENT_RECOVERY_REPLAY_GUARD` | `src/main/utils/aiRuntime/ide/chat/restoreInterruptedTurnCore.ts:52`（`shouldRestoreInterruptedTurn`）、`:279`（`buildInterruptedTurnRestorePlan`）——现有恢复实现，需按开关收敛 tool 重放 | P0-03 / CT-01 |
| F02 | `agent.error.signedContentShortCircuit` | false | main | `YUNA_AGENT_SIGNED_CONTENT_SHORT_CIRCUIT` | `src/main/utils/aiRuntime/core/llmErrorClassifyCore.ts:354`（`decideTransportRetry`）——现有分类入口；签名拒绝识别 `待新增`（当前仓库无 `signedContent` 分类） | P0-04 / CT-02 |
| F03 | `agent.error.retriesExhaustedFallback` | false | main | `YUNA_AGENT_RETRIES_EXHAUSTED_FALLBACK` | `llmErrorClassifyCore.ts:118`（`parseRateLimitReason`）、`:354`——重试链现有；`RetriesExhausted` 终态 fallback `待新增` | P0-04 / CT-02 |
| F04 | `agent.loop.unresolvedGuard` | false | main | `YUNA_AGENT_LOOP_UNRESOLVED_GUARD` | `src/main/utils/aiRuntime/ide/chat/ideToolCallLoopGuard.ts:127`（`IdeToolCallLoopGuard`）、`:182`（`renderLoopRedirect`）；未解决计数/漂移指针 `待新增` | P0-05 / CT-03 |
| F05 | `agent.idleDelivery.takeIdle` | false | main | `YUNA_AGENT_IDLE_DELIVERY_TAKE_IDLE` | `src/main/utils/aiRuntime/ide/chat/ideChatQueue.ts:70`（`takeItem`）、`:82`（`takeQueued`）——现无 `idleWindowMs`/`takeIdle` 参数，`待扩参` | P1-01 / CT-23 |
| F06 | `compaction.thresholdCeiling` | false | main | `YUNA_COMPACTION_THRESHOLD_CEILING` | `src/main/utils/aiRuntime/ide/chat/modelCompactionThresholdCore.ts:108`（`resolveModelCompactionThreshold`）、`:119`（config 阈值优先）、`:134`（`Math.max` 下限）——690K 封顶 `待新增` | P0-07 / CT-11 |
| F07 | `compaction.summaryWindowBudget` | false | main | `YUNA_COMPACTION_SUMMARY_WINDOW_BUDGET` | `src/main/utils/aiRuntime/prompt/compactionSettings.ts:45`（`keepRecentTokens`）、`:73`（默认 20000）；摘要窗口预算 `待新增` | P0-09 / CT-11 |
| F08 | `compaction.retainedPrompts` | false | main | `YUNA_COMPACTION_RETAINED_PROMPTS` | `compactionSettings.ts:261`（`applyCompactionThresholdPair`）——保留用户原文 `待新增` | P1 / CT-11 |
| F09 | `native.diff` | false | both | `YUNA_NATIVE_DIFF` | 目标：`src/main/utils/aiRuntime/native/nativeDiffCore.ts` + `server/ai/piNatives.ts`——**目录不存在，全部待新增** | R1 / CT-14 |
| F10 | `native.token` | false | main | `YUNA_NATIVE_TOKEN` | 目标：`native/nativeTokenCore.ts` + `PiNativesCountTokens`——待新增 | R2 / CT-14 |
| F11 | `native.fs.grep` | false | main | `YUNA_NATIVE_FS_GREP` | 目标：`native/nativeFsCore.ts` + `PiNativesGrep`——待新增 | R3 / CT-14 |
| F12 | `native.fs.glob` | false | main | `YUNA_NATIVE_FS_GLOB` | 目标：`native/nativeFsCore.ts` + `PiNativesGlob`——待新增 | R4 / CT-14 |
| F13 | `native.shadowCompare` | false | main | `YUNA_NATIVE_SHADOW` | 目标：`native/nativeFeatureFlags.ts` + 影子对照——待新增；仅记录不改变返回 | R1-R4 / CT-14 |
| F14 | `auth.oauth.lifecycle` | false | main | `YUNA_AUTH_OAUTH_LIFECYCLE` | `src/main/utils/nodeServer/server/ideAsync/providerOauthRpc.ts:247`（入口）、`:261`（`settings:runProviderOAuthLogin`）、`:312-314`（`callbackTimeoutMs`）；`oauthFlow.ts:19/37`（state）、`:93-97`（timeout）、`oauthPkce.ts:34` | P0-08 / CT-10 |
| F15 | `mcp.legacyTransport` | false | main | `YUNA_MCP_LEGACY_TRANSPORT` | `src/main/utils/aiRuntime/mcp/mcpTransportFailureCore.ts:124`（`classifyMcpTransportFailure`）、`:182-184`（SSE 状态解析）；415/422/`-32022` legacy 降级 `待新增` | P0-06 / CT-05 |
| F16 | `runtime.workerChannel`（enum） | `19.2.1` | build | `YUNA_WORKER_CHANNEL` | `scripts/lib/worker-staging-core.ts:5`（`DEFAULT_TARGET_VERSION='19.2.1'`）——默认值与现网一致 | W0 / CT-21 |

### 2.2 数值设置（4）

| # | ID | 默认 | 范围/枚举 | 生效前置 | 归一化 | 目标消费点 |
|---|---|---|---|---|---|---|
| N01 | `compaction.summaryMaxTokens` | 0 | `0` 或 `[512, 65536]` | F07 | `0` 放行，其余 clamp | `compactionSettings`/`generateHistorySummary`（待新增字段） |
| N02 | `compaction.retainedMessageBudget` | 64000 | `[0, 64000]` | F08 | clamp；0=关闭保留 | `compactionSettings.ts:45,73` 邻域（待新增字段） |
| N03 | `compaction.handoffTimeoutSeconds` | 0 | `{0,300,600,1800}` | F07 | 非枚举回落 0 | handoff 执行点（待新增） |
| N04 | `auth.oauth.callbackTimeoutMs` | 300000 | `[60000, 600000]` | F14 | clamp | `providerOauthRpc.ts:312-314`（现有 `max(30000, payload.timeoutMs)`，需改为读设置） |

> 计数核对：布尔开关 15（F01~F15）+ 枚举 1（F16）= 16；数值 4（N01~N04）。与 R4-06 §2「16 个开关 + 4 个数值」一致。

---

## 3. 交互矩阵

### 3.1 关系分类图例

- **共存 C**：互相独立，可同时开启。
- **依赖 D**：A 生效/有意义以 B 为前提。
- **顺序 O**：同一条处理链上有先后，改变执行次序会改变结果。
- **覆盖 W**：X 优先于 Y（更高优先级源/配置）。
- **事件互斥 E**：配置不互斥，但对同一事件只有一个分支会执行。
- **空转 N**：可设置但无效果（无意义组合）。

### 3.2 关键关系明细

| 关系 | 对/组 | 类型 | 说明与依据 |
|---|---|---|---|
| native 影子 | F13 × (F09∨F10∨F11∨F12) | D / N | F13 只比对「已启用」native 能力；四者全关时 F13 无对照对象 → 空转。S0 只开 F13+任一 native。 |
| worker 通道 × native | F16 × F09~F13 | D / O | 原生产物随 worker 引擎变化（`worker-staging-core.ts:5` 默认 19.2.1）；必须先定通道再判定 addon 可用性；addon 缺失时 native 开关必须 fail-soft 到 JS（`transport` 侧降级语义同构）。 |
| 压缩封顶 × config | F06 × `agent.compactionModelThresholds` | W | config 型逐模型阈值优先且不受封顶影响（`modelCompactionThresholdCore.ts:119`）；F06 只改 tier/fallback 取值。 |
| 压缩摘要 | F07 → N01, N03 | D | 摘要预算与 handoff 超时只挂在 F07 链上；F07 关时二者不读取。 |
| 压缩保留 | F08 → N02 | D | retained 预算只在 F08 开时读取；F08 关时 N02 无效。 |
| 压缩链次序 | F06 → F07 → F08 | O | 封顶决定触发阈值 → 窗口预算决定摘要分批 → retained 决定原文保留；顺序颠倒会改变截断点。 |
| 签名拒绝 × 重试耗尽 | F02 × F03 | E | 同一签名拒绝事件先被 F02 短路（不进重试），F03 只在「重试真正耗尽」时触发；配置可同开，事件层不叠加。 |
| 循环守卫 × 重试 | F04 × 传输重试（`llmErrorClassifyCore.ts:354`） | C | 未解决工具结果计数与传输错误重试是两条轴，互不覆盖。 |
| idle 投递 × 循环守卫 | F05 × F04 | C | 1s takeIdle 与 wait 闸门共享等待窗口但不重复投递（需幂等 take）。 |
| OAuth 生命周期 × 超时 | F14 → N04 | D | 回调超时只在 F14 安全生命周期下读取。 |
| Provider OAuth × MCP OAuth | F14 × F15 | C | 两个独立 OAuth 会话域（provider 回调 vs MCP 传输鉴权），不共享 state。 |

### 3.3 共存矩阵（按域，✓=可共存，—=无关系）

| | F01 | F02 | F03 | F04 | F05 | F06 | F07 | F08 | F09 | F10 | F11 | F12 | F13 | F14 | F15 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| F01 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| F02 | | ✓ | E | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| F03 | | | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| F04 | | | | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| F05 | | | | | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| F06 | | | | | | ✓ | O | O | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| F07 | | | | | | | ✓ | O | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| F08 | | | | | | | | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| F09 | | | | | | | | | ✓ | ✓ | ✓ | ✓ | D | ✓ | ✓ |
| F10 | | | | | | | | | | ✓ | ✓ | ✓ | D | ✓ | ✓ |
| F11 | | | | | | | | | | | ✓ | ✓ | D | ✓ | ✓ |
| F12 | | | | | | | | | | | | ✓ | D | ✓ | ✓ |
| F13 | | | | | | | | | | | | | ✓ | ✓ | ✓ |
| F14 | | | | | | | | | | | | | | ✓ | C |
| F15 | | | | | | | | | | | | | | | ✓ |

> 结论：**强互斥对 = 0**；单值枚举互斥 1（`runtime.workerChannel` 的 `19.2.1` XOR `19.4.0`）；事件级互斥 1 对（F02×F03）；顺序依赖 3 组（F06→F07→F08、F16→native、F06 与 config 覆盖）；前置依赖 4 组（F13、N01/N03、N02、N04）。

---

## 4. 优先级与 kill-switch

### 4.1 逐项解析优先级（布尔/枚举）

| 优先级 | 源 | 说明 | 代码落点 |
|---|---|---|---|
| P0 | `env=false` | **硬熔断**：无视任何用户设置为 `true`，强制关；`source='env'`、`killed=true` | `settingsValueGuardCore.ts:184`（`readSettingEnvValue`，布尔解析 `settingsRegistryCore.ts:68`） |
| P1 | `env=true` | 环境显式开启，覆盖持久层 | `layeredSettingsCore.ts:108`（`effective`：env 优先） |
| P2 | runtime/overlay/project/global | 用户/项目设置层，层内 `runtime>overlay>project>global` | `layeredSettingsCore.ts:52`（`LAYER_ORDER`） |
| P3 | default | 未设置回落 `false` | `layeredSettingsCore.ts:79,146` |

> **关键正确性点**：现有 `SettingEnv` 仅在声明 `fallback` 时让位于已配置层（`settingsValueGuardCore.ts:213-221`）。因此 F01~F15 必须声明为**纯字符串 env（不写 fallback）**，`env=false` 才会成为绝对硬熔断（`envEffective` 直接命中，`settingEnvYieldsToConfigured` 返回 false）。若误加 `fallback:'blank'`，用户 `true` 会反压 `env=false`，kill 失效——列为上线前必检项。

### 4.2 数值设置优先级与钳制

- 同链：`env` > 用户设置 > 默认；`0` 为「未启用」哨兵，先判 0 再判区间。
- N01：`0` 放行；非 0 先 clamp `[512,65536]`，再与 `min(0.8×reserve,16384)` 取较小作为实际上限（R4-06 §2 注释）。
- N02：clamp `[0,64000]`，`0` 关闭保留。
- N03：仅接受 `{0,300,600,1800}`，其余回落 `0`（off）。
- N04：clamp `[60000,600000]`，缺省 300000。

### 4.3 总开关 / kill-switch

| 层级 | 机制 | 粒度 | 落地方式 | 状态 |
|---|---|---|---|---|
| L0 全局急停（建议） | `YUNA_ROLLOUT_DISABLE_ALL=1` | 一次关停全部 F* | 在启动装配处对所有 flag 做 `&& !globalKill` | **建议，未实现**（需新增，勿臆测已存在） |
| L1 域总闸（建议） | `YUNA_ROLLOUT_AGENT=0` / `_COMPACTION=0` / `_NATIVE=0` / `_AUTH=0` / `_MCP=0` | 按域 | 域内 flag 统一与环境变量 AND | **建议，未实现** |
| L2 单项 kill（现有能力） | 每个 `YUNA_*` env=false | 单开关 | `SettingEnv` 无 fallback 的绝对优先 | 随开关落地即生效 |
| L3 默认关 | default=false | 单开关 | `registerCoreSettings` 注册缺省 | 已具备（`defaultSettingsCatalogCore.ts:401-407`） |

> 取舍：L0/L1 为**应急**手段，优先级最高且不写库；L2 是 R4-06 已定义的单项硬回滚；L3 是常态。L0/L1 的实现须与 L2 在**同一次取值**中合并，保证「一次调用只读一次」（R4-06 §3.3「每次调用时读取、不缓存」）。

### 4.4 默认全关的行为等价性证明

命题：在无任何 `YUNA_*` 环境变量、无用户设置、无新增持久键时，装载本批 20 项后系统行为与 `HEAD` 逐位一致。

证明（逐条可核对）：

1. **注册幂等、不就地改旧项**：`registerCoreSettings()` 对已存在 id 跳过（`defaultSettingsCatalogCore.ts:401-407`，`lookupSetting` 判定）；新增定义只是追加，不修改既有 `agent.*`/`memory.*`/`capabilities.*` 等项的 default 与 normalize。
2. **布尔门控分支**：F01~F15 默认 false，实现约定为 `if (flag) {新路径} else {HEAD 旧路径}`；false 时只执行旧分支，旧分支即 `HEAD` 现状（`restoreInterruptedTurnCore.ts:52`、`ideToolCallLoopGuard.ts:127`、`mcpTransportFailureCore.ts:124` 等保持原调用）。
3. **数值仅在特性分支内读取**：N01/N03 只在 F07 分支、N02 只在 F08 分支、N04 只在 F14 分支读取；对应开关 false 时这些值从不参与计算，故其默认值不影响现状。
4. **枚举默认对齐现状**：F16 默认 `19.2.1` 等于当前 `DEFAULT_TARGET_VERSION`（`scripts/lib/worker-staging-core.ts:5`），worker 通道选择/原生产物不变。
5. **无 env 时回落 default**：`envHit` 未命中 → `effective` 走分层 → 各层未配置 → 返回 `handle.default`（`layeredSettingsCore.ts:79-88,108-111`）。
6. **无 schema 变更**：新增键为纯追加；electron-store 读取缺失键回落默认（`StoreStorageKey.IdeYunaSettingsStore='IDE_YUNA_SETTINGS_STORE'`，`src/main/consts/index.ts:338`），无需迁移即等价。

⇒ 默认全关时新增项全部走「未命中 → default → 旧分支」，系统与 `HEAD` 等价。唯一需要实机复核的是第 2 条：确保每个 `else` 分支确实复用了原函数而非重写。

---

## 5. pairwise 测试集

> 方法：先证「域间代码路径隔离」（F01-F05 agent、F06-F08+数值 compaction、F09-F13 native、F14-F16 auth/mcp/worker 四域互不进入对方分支），故对**域内**做二元两两覆盖（贪心覆盖数组，行数达下界附近），再补**跨域守卫**用例覆盖已知依赖/覆盖/事件互斥。
> 记号：`1`=开（数值为「非默认激活值」），`0`=关/默认；每行给出期望。

### 5.1 域 A：agent（F01 F02 F03 F04 F05，6 行）

| # | F01 | F02 | F03 | F04 | F05 | 期望 |
|---|---|---|---|---|---|---|
| A1 | 0 | 0 | 0 | 0 | 0 | 全走 HEAD：恢复按旧策略重放、错误按旧重试、循环无漂移引导、即时投递 |
| A2 | 1 | 1 | 1 | 1 | 0 | 恢复不重放 + 签名拒绝短路 + 重试耗尽 fallback + 未解决循环引导；投递仍即时 |
| A3 | 1 | 1 | 0 | 0 | 1 | 恢复不重放 + 签名短路 + 1s takeIdle 合并；F03/F04 关→重试终态旧、无漂移引导 |
| A4 | 0 | 0 | 1 | 1 | 1 | fallback + 循环引导 + idle 合并；无重放保护、无签名短路 |
| A5 | 1 | 0 | 1 | 0 | 0 | 重放保护 + fallback；其余旧路径 |
| A6 | 0 | 1 | 0 | 1 | 0 | 签名短路 + 循环引导；其余旧路径 |

### 5.2 域 B：compaction（F06 F07 F08 N01 N02 N03，7 行）

> 数值位映射：N01 `0→0 / 1→65536`；N02 `0→0 / 1→64000`；N03 `0→0 / 1→1800`。

| # | F06 | F07 | F08 | N01 | N02 | N03 | 期望 |
|---|---|---|---|---|---|---|---|
| B1 | 0 | 0 | 0 | 0 | 0 | 0 | 阈值走旧公式（如 836_073 档），无摘要预算/保留/handoff |
| B2 | 1 | 1 | 1 | 1 | 1 | 1 | 690K 封顶 + 摘要窗口预算（上限 65536）+ retained 64000 + handoff 1800s |
| B3 | 1 | 1 | 0 | 0 | 0 | 1 | 封顶 + 窗口预算；handoff 1800s；retained 关（N02 无效） |
| B4 | 0 | 0 | 1 | 1 | 1 | 1 | 仅 retained 生效（预算 64000）；封顶/窗口/handoff 关（N01/N03 无效） |
| B5 | 1 | 0 | 1 | 0 | 0 | 0 | 封顶 + retained（预算 0=关闭保留）；窗口/handoff 关 |
| B6 | 0 | 1 | 0 | 1 | 0 | 0 | 窗口预算（上限 65536），handoff off；封顶/retained 关 |
| B7 | 0 | 0 | 0 | 0 | 1 | 0 | 全关，N02 保留但不读（参数空转，仅校验收敛） |

### 5.3 域 C：native（F09 F10 F11 F12 F13，6 行）

| # | F09 | F10 | F11 | F12 | F13 | 期望 |
|---|---|---|---|---|---|---|
| C1 | 0 | 0 | 0 | 0 | 0 | 全 JS；无影子 |
| C2 | 1 | 1 | 1 | 1 | 0 | diff/token/grep/glob 走 native；无影子 |
| C3 | 1 | 1 | 0 | 0 | 1 | diff/token native，grep/glob JS；影子仅比对 diff/token，产 `shadow_mismatch_total{cap=diff/token}` |
| C4 | 0 | 0 | 1 | 1 | 1 | grep/glob native；影子仅比对 grep/glob |
| C5 | 1 | 0 | 1 | 0 | 0 | diff/grep native；无影子 |
| C6 | 0 | 1 | 0 | 1 | 0 | token/glob native；无影子 |

### 5.4 域 D：auth/mcp/worker（F14 F15 F16 N04，6 行）

> F16 `0→19.2.1 / 1→19.4.0`；N04 `0→60000 / 1→600000`。

| # | F14 | F15 | F16 | N04 | 期望 |
|---|---|---|---|---|---|
| D1 | 0 | 0 | 0 | 0 | worker 钉 19.2.1；OAuth 旧回调；MCP 无 415/422 legacy 降级 |
| D2 | 1 | 1 | 1 | 0 | OAuth 安全生命周期（state/取消/超时 60s）+ MCP legacy 降级；worker 19.4.0 |
| D3 | 1 | 0 | 0 | 1 | OAuth 生命周期 + 回调超时 600s；worker 19.2.1；MCP 旧 |
| D4 | 0 | 1 | 1 | 1 | MCP legacy 降级；worker 19.4.0；OAuth 旧（N04 空转） |
| D5 | 0 | 1 | 0 | 0 | MCP legacy 降级；worker 19.2.1；其余旧 |
| D6 | 0 | 0 | 1 | 0 | 仅切 worker 19.4.0 |

### 5.5 跨域守卫（依赖/覆盖/事件互斥，6 例）

| # | 组合 | 期望 | 覆盖关系 |
|---|---|---|---|
| G1 | F13=1 ∧ F09~F12=0 | 影子无对照，不产 mismatch；记录 `shadow skipped` | N（空转） |
| G2 | F16=19.4.0 ∧ F09~F12=1 ∧ addon 缺失 | 全部 fail-soft 到 JS 并告警一次；不抛致命错误 | D（worker→native） |
| G3 | F02=1 ∧ F03=1 ∧ 命中签名拒绝 | F02 短路，F03 不触发；仅 1 条 short-circuit 指标 | E（事件互斥） |
| G4 | F06=1 ∧ `agent.compactionModelThresholds.enabled=true` ∧ 命中该模型 | config 阈值生效且不被 690K 封顶（`ceilingApplied=false`） | W（config>F06） |
| G5 | F04=1 ∧ F05=1 ∧ 队列两项 | wait 闸门与 1s 窗口协同，同一 item 只被 take 一次（幂等） | C/D（共享窗口） |
| G6 | F14=1 ∧ F15=1 | provider OAuth 与 MCP OAuth 会话/state 隔离，互不取消 | C（独立域） |

### 5.6 不可测 / 无意义组合（显式排除）

| 排除项 | 理由 |
|---|---|
| 2^16 全笛卡尔积 | 四域代码路径隔离，跨域全积为纯噪声；以域内 pairwise + 6 守卫替代 |
| F13=1 ∧ native 全关 | 无对照对象，永远空转（G1 仅证空转，不做功能期望） |
| F07=0 ∧ N01/N03 激活 | 不可达分支，仅验证归一化不报错，不测运行时效果（B4/B5/B7） |
| F08=0 ∧ N02 激活 | 同上（B1/B3/B5/B7） |
| F14=0 ∧ N04 激活 | 同上（D4） |
| F16 双值同开 | 单值枚举天然互斥，物理不可表达 |
| native on ∧ addon 缺失 | 属环境前置而非配置组合；以 G2 fail-soft 覆盖 |
| 影子并发压测 | S0 仅内部环境，公网/生产不可测；以内部压测 + 指标替代 |

---

## 6. 灰度与演练

### 6.1 阶段划分（每阶段独立可回滚）

| 阶段 | 开启项 | 观察指标（前缀 `yuna.`） | 通过阈值 | 回滚动作 |
|---|---|---|---|---|
| S0 影子/dry-run | F13 + 单个 native（建议 F10 token，风险最低） | `native.shadow_mismatch_total/call_total`、`native.fallback_total` | mismatch < 0.5%，fallback < 5% | `YUNA_NATIVE_SHADOW=0`（及该 native env=0） |
| S1 单开（内部） | F06~F08、F01~F05 逐项灰度；F09~F12 逐能力 | `compaction.summary_overflow_retry_total`、`agent.recovery_replay_blocked_total`、`native.error_total/call_total` | native error < 1%、p95 < 现网、压缩 p95 增幅 < 50% | 按项 env=0 |
| S2 渲染接入 | F09~F12（diff 进 DiffView）、F14（登录 UI）、F15（MCP 面板） | 渲染侧 loading/错误率、OAuth `outcome_total`、`mcp.transport_fallback_total` | OAuth failed < 10%；无重复提交 | 域总闸 `YUNA_ROLLOUT_*=0`（建议）或逐项 env=0 |
| S3 默认翻转 | 逐项把 default 改 `true`（保留 env kill） | 全量 1 个版本回归 | 无回滚触发、无用户可感知异常 | 改回 default=false 发补丁；或线上 env=0 立即止血 |

> 阶段门禁：每阶段结束须全绿——受影响 Jest 全量、`pnpm run typecheck`、`pnpm run lint -- <改动文件>`、`pnpm run rules:check`、`git diff --check`；UI 改动另须明暗双主题 + 关键页无空白/重复（AGENTS 强制）。

### 6.2 分域回滚顺序

| 域 | 一线回滚顺序 | 说明 |
|---|---|---|
| native | F13 → F09~F12 → F16 回落 19.2.1 | 先停影子，再停各能力，最后回旧 worker |
| compaction | F07/N01/N03 → F08/N02 → F06 | 先摘摘要分批，再摘保留，最后摘封顶 |
| agent | F05 → F04 → F02/F03 → F01 | 先摘投递，再摘循环，再错误，最后恢复 |
| auth | F14（OAuth 回落 stub）→ N04 | 安全生命周期整体退出 |
| mcp | F15 | legacy 降级退出 |

### 6.3 演练步骤（dry-run 可随时退出）

> 前置：按 AGENTS「dev 调试实例 worktree 隔离」，在独立 `git worktree` 内启动 `pnpm start:debug`，避免编辑触发主仓实例重启。
> 全程 `YUNA_ROLLOUT_DISABLE_ALL` 视为 dry-run 开关：置 1 时所有 flag 强制关但不卸载代码，用于「随时退出」。

| 步 | 动作 | 观察 | 退出条件（exit） |
|---|---|---|---|
| D0 | 记录基线：全 env=false，跑一组固定会话采集 p50/p95、压缩次数、native 调用 | 基线快照 JSON | 基线缺失→终止 |
| D1 | 仅设 `YUNA_NATIVE_SHADOW=1` + `YUNA_NATIVE_TOKEN=1` | shadow_mismatch、fallback、耗时 | mismatch ≥0.5% 或 fallback ≥5% → 两 env 置 0，exit |
| D2 | `YUNA_COMPACTION_THRESHOLD_CEILING=1` | threshold_resolved{capped}、压缩 p95 | 压缩 p95 增幅 ≥50% → env=0，exit |
| D3 | `YUNA_COMPACTION_SUMMARY_WINDOW_BUDGET=1` + N01/N03 非默认 | overflow_retry、摘要窗口直方图 | 溢流重试不降或越界告警 → env=0，exit |
| D4 | `YUNA_AGENT_LOOP_UNRESOLVED_GUARD=1` + `YUNA_AGENT_RETRIES_EXHAUSTED_FALLBACK=1` | loop_unresolved、retries_exhausted_fallback | fallback >5% 或 30 分钟持续 → env=0，exit |
| D5 | `YUNA_AUTH_OAUTH_LIFECYCLE=1`（测试 provider）+ `YUNA_MCP_LEGACY_TRANSPORT=1` | oauth_outcome、transport_fallback | OAuth failed ≥10% 或 state 失配告警 → env=0，exit |
| D6 | 置 `YUNA_ROLLOUT_DISABLE_ALL=1` 验证一键全停 | 所有 flag 解析 `value=false,killed=true` | 任一未停 → 判失败，修解析器后重跑 |

> dry-run 保障：全程不写用户库（仅内存 override）、不 `git commit`、不改上游；任一步 `exit` 后按 §6.2 顺序确认指标回落至基线再继续。

---

## 7. UI 暴露与迁移

### 7.1 暴露策略

| 开关 | 暴露 | 位置（R4-06 §4.1） | 说明 |
|---|---|---|---|
| F01 | 是（高级/灰度） | `diagnostics` → `SettingsRolloutMatrixCard` | 只读展示有效值/source，可复制诊断 JSON |
| F02 | **否** | — | agent 错误内部策略，误开可能改变重试语义 |
| F03 | **否** | — | 同上 |
| F04 | **否** | — | 循环/漂移内部行为 |
| F05 | **否** | — | 投递时序内部实现 |
| F06~F08 + N01~N03 | 是 | `agents` → 压缩增强卡（`SettingsCompactionEnhancementsCard`） | 数值走 drawer；N03 仅枚举选项 |
| F09~F12 | 是 | `tools` → 原生加速卡（`SettingsNativeAccelerationCard`） | 每项开关 + `PiNativesStatus` 只读 + 影子开关 |
| F13 | 仅诊断可见 | 原生加速卡折叠区 | 只显示 shadow 状态与 mismatch，不作常规开关 |
| F14 + N04 | 是 | `models` → provider 登录扩展 | 回调超时 + signOut，按钮 loading |
| F15 | 是 | `ecosystem`/MCP 面板 | legacy 开关 + 415/422 说明 |
| F16 | 只读 | `diagnostics` 版本区 | 显示 worker 通道/版本，不提供运行时切换 |

> 强制：控件 `role="switch"`+`aria-checked`+`aria-label`；颜色仅 `--void-*`，字号/字重/间距走 `FontSize/FontWeight/Spacing/Radius`；禁止内联样式与硬编码色；写库/登录/signOut 全部 loading 防重复（AGENTS §Loading 强制规则）。

### 7.2 设置迁移

1. **纯追加、免迁移**：新 id 未出现在旧 electron-store 中 → 回落 `default`；`registerCoreSettings` 跳过已存在 id（`defaultSettingsCatalogCore.ts:401-407`）。无需提升存储版本。
2. **存储位置**：沿用 `StoreStorageKey.IdeYunaSettingsStore`（`src/main/consts/index.ts:338`），由 `getIdeYunaSettingsStore()` 读写；不新建库。
3. **env 命名**：统一新前缀 `YUNA_*`；历史 `YUAN_*`（如 `YUAN_HIDE_SECRETS`、`YUAN_XDEV_TOOLS`，`defaultSettingsCatalogCore.ts:198,213`）保持不动、不迁移、不反写，仅在文档标注并存。
4. **F16 迁移**：既装默认 `19.2.1`（与 `scripts/lib/worker-staging-core.ts:5` 一致），仅诊断页写入；不得运行时切换，切换走发版/通道选择。
5. **数值缺省对齐**：N01=0、N02=64000、N03=0、N04=300000 均等于或弱于现状前值，迁移后无行为漂移（N02 仅在 F08 开时读取）。
6. **config 优先保留**：`agent.compactionModelThresholds`（`defaultSettingsCatalogCore.ts:306`）既有配置继续优先于 F06，迁移不改变其语义。

---

## 8. 风险与待决

### 8.1 风险

1. **env fallback 误用**：若 F* 的 `env` 声明写成 `{name, fallback}`，`env=false` 会被用户 `true` 反压，kill 失效；落地时须统一为纯字符串 env（§4.1）。
2. **native 目录未建**：F09~F13 的消费点当前不存在，行号无法引用；必须先落 `native/` 骨架 + fail-soft，再谈开关，否则开关为孤儿。
3. **默认关等价性依赖实现纪律**：等价证明成立的前提是每个门控都保留 `else` 旧分支；若重写旧逻辑则证明失效，需逐项 code review。
4. **压缩链次序**：F06→F07→F08 顺序改变会移动截断点，灰度须按序单开，不可并推。
5. **F16 与 native 联动**：worker 通道变化影响 addon 可用性，缺 addon 时须 fail-soft 且告警一次，禁止致命崩溃。
6. **数值 0 哨兵**：N01/N03 的 0 语义（未设/off）与区间校验并存，易在 clamp 中误把 0 抬到下限；须先判 0 再 clamp。
7. **OAuth 回调超时**：`providerOauthRpc.ts:312-314` 现为 `max(30000,payload.timeoutMs)`，改为读 N04 时须保留下限保护，避免过短回调窗口。
8. **影子成本**：F13 双跑增加 CPU/时延，S0 即设 mismatch/fallback 闸门，超阈即停。
9. **UI 漂移**：新增卡片须复用 `--void-*` 与共享类，禁止自造外观；明暗双主题须实测。

### 8.2 待决（未确认，禁止臆测）

| # | 待决项 | 现状证据 | 需要确认 |
|---|---|---|---|
| Q1 | `rolloutFlagResolveCore.ts` 是否已落地 | 下游 `git ls-files` 未见该文件 | 是否按 R4-06 新建，还是复用 `layeredSettingsCore` + 轻量包装 |
| Q2 | F02 签名拒绝识别 | 下游无 `signedContent` 分类（全仓 grep 未见对应项） | 分类字段/上游报错形态，需 R5-08 对齐后确认 |
| Q3 | F15 的 415/422/`-32022` 分类 | `mcpTransportFailureCore.ts:182-184` 仅解析 SSE 状态，无显式 415/422 分支 | 是否属 R5-07 新增，需确认后再接开关 |
| Q4 | F05 `takeIdle` 参数 | `ideChatQueue.ts:70` `takeItem` 无 idle 窗口参数 | 是否在 `queue:take` 扩 `idleWindowMs`（CT-23） |
| Q5 | N01 与公式的合并方式 | `min(0.8×reserve,16384)` 与用户上限的先后 | 用户值作硬上限还是参与取 min，需 deep-05 定稿 |
| Q6 | L0/L1 总闸是否立项 | 建议项，未实现 | 是否本期实现 `YUNA_ROLLOUT_DISABLE_ALL`/域总闸 |
| Q7 | F16 是否暴露写入口 | R4-06 定为只读 | 确认永久只读，避免运行期切换 |
| Q8 | F13 mismatch 指标标签集 | R4-06 定 `cap` 维度 | 是否再拆 `encoding`/`size` 维度 |

### 8.3 下游证据索引（`git show HEAD:`）

- `src/main/utils/aiRuntime/ide/settings/settingsRegistryCore.ts:13-36`（`SettingEnv`/`SettingDefinition`）、`:68`（`parseBoolean`）、`:117`（`registerSetting`）、`:127-134`（`allSettings`/`lookupSetting`）
- `src/main/utils/aiRuntime/ide/settings/defaultSettingsCatalogCore.ts:163`（`CORE_SETTINGS`）、`:198/213`（历史 `YUAN_*`）、`:306`（`agent.compactionModelThresholds`）、`:401-407`（`registerCoreSettings` 幂等）、`:410`（`coreSettingIds`）
- `src/main/utils/aiRuntime/ide/settings/layeredSettingsCore.ts:1`（优先级注释）、`:12`（`SettingLayer`）、`:52`（`LAYER_ORDER`）、`:79-111`（`layered`/`effective`）、`:137`（`provenance`）
- `src/main/utils/aiRuntime/ide/settings/settingsValueGuardCore.ts:184`（`readSettingEnvValue`）、`:213-221`（`settingEnvYieldsToConfigured` / fallback）
- `src/main/consts/index.ts:338`（`IdeYunaSettingsStore`）
- `scripts/lib/worker-staging-core.ts:5`（`DEFAULT_TARGET_VERSION='19.2.1'`）
- `src/main/utils/aiRuntime/ide/chat/modelCompactionThresholdCore.ts:108/119/134`
- `src/main/utils/aiRuntime/prompt/compactionSettings.ts:45/73/261`
- `src/main/utils/aiRuntime/ide/chat/restoreInterruptedTurnCore.ts:52/279`
- `src/main/utils/aiRuntime/core/llmErrorClassifyCore.ts:118/354`
- `src/main/utils/aiRuntime/ide/chat/ideToolCallLoopGuard.ts:127/182`
- `src/main/utils/aiRuntime/ide/chat/ideChatQueue.ts:70/82`
- `src/main/utils/aiRuntime/mcp/mcpTransportFailureCore.ts:124/182-184`
- `src/main/utils/aiRuntime/mcp/transport/index.ts:69-70`
- `src/main/utils/nodeServer/server/ideAsync/providerOauthRpc.ts:247/261/312-314`
- `src/main/utils/aiHelper/ai/provider/omp/oauthFlow.ts:19/37/93-97`、`oauthPkce.ts:34`、`deviceCode.ts:12`
- **目录不存在**：`src/main/utils/aiRuntime/native/`（`Test-Path=false`）→ F09~F13 全部待新增

---

## 9. 结论

1. 16 开关 + 4 数值的默认值与门控设计可在**不迁移、不改 schema、默认全关即等价现状**的前提下落地；等价性证明基于注册幂等 + 旧分支复用 + 数值仅特性分支读取 + F16 默认对齐（§4.4）。
2. **无强互斥**，但有 3 组顺序依赖（F06→F07→F08、F16→native、config>F06）、4 组前置依赖（F13、N01/N03、N02、N04）、1 对事件互斥（F02×F03）、1 个单值枚举互斥（F16）；优先级统一为 `env=false 硬熔断 > env=true > 用户层 > 默认`，复用现有分层与 `SettingEnv` 语义即可，勿另造解析器。
3. 测试采用**按域 pairwise（A6+B7+C6+D6=25）+ 跨域守卫 6 = 31 例**，并显式排除 8 类无意义组合；灰度 S0→S3 每阶段有可退出的 env 闸门，演练 D0~D6 全程 dry-run 可退出。
4. 最大落地风险是「native 目录/签名拒绝/MCP 415-422 尚未实现」与「env fallback 误用导致 kill 失效」；这三类在动工前须先作为 Q1~Q3 待决项收敛，再按 F16→native→compaction→agent→auth/mcp 的顺序实施。
5. 本文为纯设计/只读证据，未修改任何业务代码、未提交、未安装构建、未触碰上游。
