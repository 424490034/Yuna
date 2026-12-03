# 第十一期第四轮 R4-06：灰度开关 / 设置面 / UI 入口设计（只读）

> 只读代理。未运行 build/test，未改业务源码；仅写本 evidence 文件。
> 输入：`66-第十一期OMP同步清单.md`、`67-第十一期并行搬运计划.md`、`phase11-deep-04/05/07`、`phase11-r3-08/09`。
> 下游基线：`vite`，设置持久层 `getIdeYunaSettingsStore()`（electron-store 键 `StoreStorageKey.IdeYunaSettingsStore`），
> 设置声明单一真源 `defaultSettingsCatalogCore.ts` + `settingsRegistryCore.ts`（`SettingDefinition`）。
> UI 规范：`features/yuna` 下沿用 `--void-*` 令牌与 `ref-settings-*` 共享类；颜色禁止硬编码，字号/间距/圆角走
> `FontSize/FontWeight/Spacing/Radius`，禁止内联样式（参照 `SettingsCompactionThresholdsCard.tsx/.styles.ts`）。

---

## 1. 背景

本轮（第十一期）高风险行为变更分四组，灰度诉求不同：

| 组 | 变更 | 证据 | 风险特征 |
|---|---|---|---|
| A agent 正确性 | P0-03 恢复不重放、P0-04 签名内容拒绝短路 + `RetriesExhausted` 允许 fallback、P0-05 未解析连击/漂移指纹、P1 空闲投递 `takeIdle` | deep-04 §2~4、67 §4.01 | 误判会改变重试/回退/恢复语义，成本与正确性双向 |
| B 压缩 | P0-07 690K 封顶、P0-09 摘要分窗折叠、P1 retainedPrompts、`summaryMaxTokens`/`handoffTimeoutSeconds` | deep-05 §2~4、deep-07 §4 | 成本/延迟显著变化，摘要内容变化 |
| C native | diff / token / grep / glob（R1~R4） | r3-08 §8、67 §2 W2 | 同步阻塞、版本偏斜、结果集语义差异 |
| D 认证/传输 | P0-08 OAuth 生命周期、P0-06 MCP legacy GET SSE 保活 + 415/422 | deep-07 §1、66 P0-06 | 安全边界、外部服务兼容 |

设计原则：
1. 每个行为变更独立开关，默认关闭，灰度验证后逐级放量，最终翻转默认。
2. 开关只控制“是否走新路径”，不改变数据结构；新字段一律可选，旧数据零漂移（deep-05 §5、r3-09 §3）。
3. 支持“硬回滚”：环境变量 killed 优先于设置，单次调用读取，无需重启。
4. 可观测先行：shadow/dry-run 阶段只记录不产出，先建立对拍与指标再放量。

---

## 2. 开关清单

> 命名约定：设置 id 走点分域；环境变量沿用仓库现有 `YUNA_*`（少数历史 `YUAN_*` 仅保留别名）。
> 默认 `false`（关闭）。有效值解析顺序（见 §3.3）：`环境硬开关` > `用户设置` > `内置默认`。
> `scope`：main=仅主进程；both=主+渲染；build=打包期通道。

| # | 开关 ID | 环境变量（kill/灰度） | 覆盖行为 | 默认 | 作用域 | UI 暴露 | i18n key 前缀 |
|---|---|---|---|---|---|---|---|
| F01 | `agent.recovery.replayGuard` | `YUNA_AGENT_RECOVERY_REPLAY_GUARD` | P0-03 已启动工具批次不重放 + 续跑子代理隐藏通知 | false | main | 是（诊断·灰度矩阵） | `settings.rollout.agentRecovery` |
| F02 | `agent.error.signedContentShortCircuit` | `YUNA_AGENT_SIGNED_CONTENT_SHORT_CIRCUIT` | P0-04 Anthropic 签名内容拒绝短路所有重试/回退/压缩 | false | main | 是 | `settings.rollout.signedShortCircuit` |
| F03 | `agent.error.retriesExhaustedFallback` | `YUNA_AGENT_RETRIES_EXHAUSTED_FALLBACK` | P0-04 传输重试耗尽仍允许回退链 | false | main | 是 | `settings.rollout.retriesExhaustedFallback` |
| F04 | `agent.loop.unresolvedGuard` | `YUNA_AGENT_LOOP_UNRESOLVED_GUARD` | P0-05 未解析连击 + 参数漂移指纹 + wait 豁免 | false | main | 是 | `settings.rollout.unresolvedGuard` |
| F05 | `agent.idleDelivery.takeIdle` | `YUNA_AGENT_IDLE_DELIVERY_TAKE_IDLE` | P1 空闲投递 1s 窗口 + `takeIdle` 准入优先 | false | main | 是 | `settings.rollout.idleDelivery` |
| F06 | `compaction.thresholdCeiling` | `YUNA_COMPACTION_THRESHOLD_CEILING` | P0-07 默认压缩阈值 690K 封顶（仅 tier 分支） | false | main | 是（智能体·压缩卡） | `agentSettings.compactionCeiling*` |
| F07 | `compaction.summaryWindowBudget` | `YUNA_COMPACTION_SUMMARY_WINDOW_BUDGET` | P0-09 摘要分窗折叠 + 预算对齐 | false | main | 是 | `agentSettings.compactionWindow*` |
| F08 | `compaction.retainedPrompts` | `YUNA_COMPACTION_RETAINED_PROMPTS` | P1 用户原文保留（预算裁剪） | false | main | 是 | `agentSettings.compactionRetained*` |
| F09 | `native.diff` | `YUNA_NATIVE_DIFF` | R1 native diff（回退 jsdiff v9） | false | both | 是（工具·原生加速） | `settings.native.diff*` |
| F10 | `native.token` | `YUNA_NATIVE_TOKEN` | R2 native token（回退 gpt-tokenizer） | false | main | 是 | `settings.native.token*` |
| F11 | `native.fs.grep` | `YUNA_NATIVE_FS_GREP` | R3 native grep（回退旧递归实现） | false | main | 是 | `settings.native.grep*` |
| F12 | `native.fs.glob` | `YUNA_NATIVE_FS_GLOB` | R4 native glob（回退 globby） | false | main | 是 | `settings.native.glob*` |
| F13 | `native.shadowCompare` | `YUNA_NATIVE_SHADOW` | 四项 native 影子对拍（只记录不产出） | false | main | 否（仅诊断只读展示） | `settings.native.shadow*` |
| F14 | `auth.oauth.lifecycle` | `YUNA_AUTH_OAUTH_LIFECYCLE` | P0-08 回调服务器 + 恒定时间 state + access_denied=取消 + signOut | false | main | 是（模型·OAuth） | `settings.oauth.*` |
| F15 | `mcp.legacyTransport` | `YUNA_MCP_LEGACY_TRANSPORT` | P0-06 legacy GET SSE 保活 + 415/422（-32022）回退 | false | main | 是（MCP 面板） | `settings.mcp.legacyTransport*` |
| F16 | `runtime.workerChannel` | `YUNA_WORKER_CHANNEL`（`19.2.1`/`19.4.0`） | W0 worker 通道（打包期选择，不运行时切换） | `19.2.1` | build | 否（版本页只读） | `settings.diagnostics.workerChannel` |

**数值设置（非布尔开关，随 F06~F08/F14 生效）**

| 设置 ID | 类型 | 默认 | 范围 | 语义 |
|---|---|---|---|---|
| `compaction.summaryMaxTokens` | number | 0 | `0` 或 `[512, 65536]` | 0=未设置→`min(0.8×reserve,16384)`；显式值 clamp 到摘要模型 maxTokens |
| `compaction.retainedMessageBudget` | number | 64000 | `[0, 64000]` | retained 原文 token 预算；0 等于关闭保留 |
| `compaction.handoffTimeoutSeconds` | number | 0 | `{0,300,600,1800}` | 0=off；超时=失败→下一压缩方法（非取消） |
| `auth.oauth.callbackTimeoutMs` | number | 300000 | `[60000, 600000]` | 回调等待超时；超时=失败 |

> F15 与 W0 的 worker 升级同批交付，`runtime.workerChannel` 属打包选择而非运行时灰度；运行时灰度为业务开关本身。
> F01~F16 共 **16 个开关**，另有 **4 个数值设置**。

---

## 3. 设置 schema

### 3.1 定义形态（对齐 `settingsRegistryCore.ts:26-47`）

```ts
// 新文件 src/main/utils/aiRuntime/ide/settings/rolloutFlagsCatalog.ts
export function rolloutFlagDefinitions(): readonly SettingDefinition[] {
  return [
    {
      id: 'compaction.thresholdCeiling',
      type: 'boolean',
      default: false,
      description: '默认压缩阈值 690K 封顶（灰度）',
      env: { name: 'YUNA_COMPACTION_THRESHOLD_CEILING' },
    },
    // ... F01~F15 同形态
    {
      id: 'compaction.summaryMaxTokens',
      type: 'number',
      default: 0,
      description: '摘要输出预算（0=按 reserve 推导）',
      normalize: normalizeSummaryMaxTokens, // 0 或 [512,65536] 钳制，非法回落 0
    },
    {
      id: 'auth.oauth.callbackTimeoutMs',
      type: 'number',
      default: 300_000,
      description: 'OAuth 回调等待超时（毫秒）',
      normalize: (v) => clampInt(v, 300_000, 60_000, 600_000),
    },
  ];
}
```

- 在 `registerCoreSettings()` 中并入 `...rolloutFlagDefinitions()`（`defaultSettingsCatalogCore.ts:170` CORE_SETTINGS）。
- `type:'boolean'` 复用 `parseBoolean`；`env` 复用注册表 `SettingEnv` 解析（`settingsRegistryCore.ts:16-23`）。
- 所有新键可选、旧配置缺省=default，不升存储版本（r3-09 §3.4）。

### 3.2 字段表

| 字段 | 类型 | 默认 | 范围/枚举 | 校验/归一 | 迁移 |
|---|---|---|---|---|---|
| F01~F05 布尔 | boolean | false | true/false | `parseBoolean` | 缺省 false |
| F06~F08 布尔 | boolean | false | true/false | 同上 | 缺省 false |
| F09~F13 布尔 | boolean | false | true/false | 同上 | 缺省 false |
| F14~F15 布尔 | boolean | false | true/false | 同上 | 缺省 false |
| `runtime.workerChannel` | enum | `19.2.1` | `19.2.1`/`19.4.0` | 打包期只读 | 不在设置 UI 写入 |
| `compaction.summaryMaxTokens` | number | 0 | 0 或 [512,65536] | 0 语义=未设置 | 缺省 0 |
| `compaction.retainedMessageBudget` | number | 64000 | [0,64000] | clamp | 缺省 64000 |
| `compaction.handoffTimeoutSeconds` | number | 0 | {0,300,600,1800} | 非枚举回落 0 | 缺省 0 |
| `auth.oauth.callbackTimeoutMs` | number | 300000 | [60000,600000] | clamp | 缺省 300000 |

### 3.3 有效值解析（关键，先落地）

```ts
// src/main/utils/aiRuntime/ide/settings/rolloutFlagResolveCore.ts（纯函数）
export type RolloutFlagSource = 'env' | 'setting' | 'default';
export interface RolloutFlagResolution {
  id: string;
  value: boolean;
  source: RolloutFlagSource;
  /** 环境硬关：env=false 时即使设置为 true 也强制 false */
  killed: boolean;
}
export function resolveRolloutFlag(input: {
  id: string;
  settingValue: boolean | undefined;
  envValue: boolean | undefined;
}): RolloutFlagResolution;
```

- `envValue === false` → `{value:false, killed:true, source:'env'}`（硬回滚，最高优先）。
- `envValue === true` → `{value:true, source:'env'}`。
- 否则 `settingValue` 显式 → setting；否则 default。
- 消费点**每次调用时**读取（不在模块加载期缓存），保证改 env/设置即时生效（r3-08 §8.3）。

### 3.4 迁移

- electron-store 深合并，旧快照缺新键 → 读取返回 default。
- `agent.compactionModelThresholds`（既有）与 `compaction.thresholdCeiling` 并存：前者为显式按模型覆盖（`source:'config'`），**不受封顶影响**（deep-05 §2.2）。
- 旧 `YUAN_*` 若曾用于同类语义，只保留为 env 别名登记，不写回设置。

---

## 4. UI 入口

### 4.1 落位与组件

| 灰度域 | 设置页导航 | 面板/卡片 | 组件 | 说明 |
|---|---|---|---|---|
| F01~F05 | `diagnostics` | 灰度矩阵 | 新 `SettingsRolloutMatrixCard` | 只读展示 id/有效值/来源（env/setting/default），提供“复制诊断 JSON” |
| F06~F08 + 4 数值 | `agents` → 行为 | 压缩增强 | 新 `SettingsCompactionEnhancementsCard` | 开关 + 数值字段，复用 drawer 编辑 |
| F09~F13 | `tools` → 内置工具 | 原生加速 | 新 `SettingsNativeAccelerationCard` | 每项开关 + 状态（`PiNativesStatus` 只读）+ 影子对拍开关 |
| F14 | `models` → 提供商 | OAuth | 扩展 provider 登录区 | 回调超时数值 + signOut 按钮 loading；已登录名展示 |
| F15 | `ecosystem`/`MCP` | MCP 传输 | 扩展 `SettingsMcpPanel` | legacy 保活开关 + 415/422 回退说明 |
| F16 | `diagnostics` | 版本通道 | `SettingsDiagnosticsPanel` 只读行 | 显示 worker 通道/版本，不提供开关 |

放置位置：
- `SettingsRolloutMatrixCard` 挂入 `SettingsDiagnosticsPanel.tsx`（`<SettingsDiagnosticsPerfSection />` 之后）。
- `SettingsCompactionEnhancementsCard` 挂入 `SettingsAgentBehaviorPanel.tsx:924`（`SettingsCompactionThresholdsCard` 之后）。
- `SettingsNativeAccelerationCard` 挂入 `ToolsSettingsPanel` 内置工具 tab。
- OAuth 数值/登出挂入模型 provider 编辑区。

### 4.2 视觉与主题（强制）

- 颜色只用 `--void-*`：`--void-bg-1/2/3`、`--void-fg-0/1/2/3`、`--void-border-soft`、`--void-border`、`--void-ring`、`--void-status-success/danger`。
- 尺寸只用令牌：`FontSize.Small/SmallMedium/Medium`、`FontWeight.Medium/SemiBold`、`Spacing.XS/SM/SMD/MD/LG/XXL`、`Radius.Medium/XLarge`。
- 复用共享类：`ref-settings-agent-card`、`ref-settings-agent-card-title`、`ref-settings-agent-card-desc`、`ref-settings-field`、`ref-settings-toggle`/`ref-settings-toggle-knob`。
- 卡片样板：`1px solid var(--void-border-soft)` + `var(--void-bg-1)` + `--void-radius-lg`（镜像 `SettingsCompactionThresholdsCard.styles.ts:12-21`）。
- 明暗双主题实机核对（AGENTS 强制）；禁止内联 style、禁止硬编码色值。
- Drawer 用 `SettingsOverlayDrawer`，弹窗用 `ThemeModal`/`SettingsOverlayModal`，禁止 antd 默认外观裸用。
- 所有写后端/落盘动作按钮必须有 loading（如“保存中…”），参照 `SAVE_FEEDBACK_MS` 思路。

### 4.3 i18n 键（zh-CN / en 双写）

| key | zh-CN 文案 |
|---|---|
| `settings.rollout.title` | 灰度特性（实验） |
| `settings.rollout.desc` | 以下开关用于分级放量，关闭即回退旧路径。 |
| `settings.rollout.source.env` | 环境变量覆盖 |
| `settings.rollout.source.setting` | 用户设置 |
| `settings.rollout.source.default` | 默认值 |
| `settings.rollout.copyDiagnostics` | 复制诊断 JSON |
| `settings.native.diffLabel` | 原生 diff 引擎 |
| `settings.native.tokenLabel` | 原生 token 计数 |
| `settings.native.grepLabel` | 原生 grep |
| `settings.native.globLabel` | 原生 glob |
| `settings.native.shadowLabel` | 影子对拍（只记录） |
| `settings.native.statusUnavailable` | 原生模块不可用，将回退 JS 实现 |
| `agentSettings.compactionCeilingTitle` | 压缩阈值封顶 |
| `agentSettings.compactionCeilingDesc` | 1M 级窗口默认触发点封顶 690K；显式按模型覆盖不受影响。 |
| `agentSettings.compactionWindowTitle` | 摘要分窗折叠 |
| `agentSettings.compactionRetainedTitle` | 保留用户原文 |
| `settings.oauth.callbackTimeoutLabel` | 登录回调超时（毫秒） |
| `settings.oauth.signOut` | 退出登录 |
| `settings.oauth.signOutFailed` | 已退出登录，但上游撤销失败：{message} |
| `settings.mcp.legacyTransportLabel` | legacy SSE 保活与 415/422 回退 |

> 文案落 `i18n/messages.zh-CN.ts`、`i18n/messages.en.ts`，禁止散落硬编码中文（现有 `agentSettings.compactionThresholds*` 同范式，见 messages.zh-CN.ts:4879）。

---

## 5. 灰度阶段

统一四阶段；每个开关可独立推进，但同一组需整组回滚。

| 阶段 | 名称 | 行为 | 放量/验证 |
|---|---|---|---|
| S0 | shadow / dry-run | 主链走旧实现；新实现并行计算或决策仅记录（F13 开启） | 对拍差异率、耗时、fallback；不改变用户可见结果 |
| S1 | 主进程 | 开关打开，仅主进程走新实现（F09~F12 的 diff/token/grep/glob、F06~F08、F01~F05） | 内部账号/单一工作区，观察错误码与耗时 |
| S2 | 渲染 | nodeServer 暴露新能力，渲染侧接入（native diff 的 `acpToolDiff`/DiffView；OAuth 登录 UI） | 明暗主题 + loading + 交互验收 |
| S3 | 默认开启 | 翻转 `default` 为 true，保留环境硬关与设置回退 | 全量观察 1 个版本；连续无回滚触发后移除旁路代码 |

阶段内门禁（每阶段进入下一阶段前必须全绿）：
- 受影响 Jest 全过；`pnpm run typecheck`、`pnpm run lint -- <改动文件>`、`pnpm run rules:check`、`git diff --check`。
- 指标满足回落阈值（§6.3 见下）。
- 明暗双主题 + 关键页面无空白/重复（AGENTS 验收）。

回滚触发条件（任一命中即 `env=0` 或设置关，组内一起回）：
1. 新路径错误率高于旧路径基线 2 倍，或出现未分类 5xx。
2. p95 耗时比基线上升 >30%（native）或摘要单次延迟上升 >50%（压缩）。
3. native 影子差异率 >0.5%（diff/token/grep/glob 任一）。
4. fallback 率 >5% 且持续 30 分钟。
5. OAuth 登录失败率 >10%，或出现 state 校验绕过告警（立即全回）。
6. 压缩后出现可见内容缺失/重复注入/预算越界。
7. 用户可感知功能异常（工具不可用、会话无法续跑）。

组级回滚矩阵：

| 组 | 一键回滚顺序 |
|---|---|
| native | F13 先关 → F09~F12 逐项关 → 确认回退 JS |
| 压缩 | F07 → F08 → F06（保留旧摘要链路） |
| agent | F04/F05 → F02/F03 → F01 |
| 认证 | F14（OAuth 立即回 stub） |
| MCP | F15 |

---

## 6. 可观测指标与日志字段

### 6.1 指标（命名 `yuna.<域>.<指标>`）

| 指标 | 类型 | 标签 | 用途 |
|---|---|---|---|
| `yuna.native.call_total` | counter | `cap`(diff/token/grep/glob), `source`(native/js) | 命中率 |
| `yuna.native.duration_ms` | histogram | `cap`, `source` | p50/p95 耗时 |
| `yuna.native.error_total` | counter | `cap`, `code` | 错误码分布 |
| `yuna.native.fallback_total` | counter | `cap`, `reason`(disabled/unavailable/encoding/error) | fallback 次数 |
| `yuna.native.shadow_mismatch_total` | counter | `cap` | 影子对拍差异 |
| `yuna.native.encoding_unavailable_total` | counter | `encoding` | 缺编码探测 |
| `yuna.compaction.threshold_resolved_total` | counter | `tier`, `capped`, `source` | 阈值来源/封顶 |
| `yuna.compaction.summary_windows_total` | histogram | `mode`(first/extend) | 窗口数 |
| `yuna.compaction.summary_overflow_retry_total` | counter | — | 溢出减半 |
| `yuna.compaction.retained_truncated_total` | counter | — | 原文预算截断 |
| `yuna.agent.recovery_replay_blocked_total` | counter | `reason` | 不重放次数 |
| `yuna.agent.signed_rejection_short_circuit_total` | counter | `api` | 短路次数 |
| `yuna.agent.retries_exhausted_fallback_total` | counter | `model` | 回退次数 |
| `yuna.agent.loop_unresolved_total` | counter | `threshold` | 连击命中 |
| `yuna.agent.idle_delivery_total` | counter | `outcome`(taken/dropped) | 空闲投递 |
| `yuna.auth.oauth_outcome_total` | counter | `provider`, `outcome`(ok/canceled/failed), `code` | OAuth 结果 |
| `yuna.auth.oauth_callback_duration_ms` | histogram | `provider` | 回调耗时 |
| `yuna.auth.oauth_signout_error_total` | counter | `provider` | 登出失败 |
| `yuna.mcp.transport_fallback_total` | counter | `reason`(415/422/-32022) | 回退次数 |

### 6.2 日志字段（结构化）

每条灰度路径日志统一携带：
`flagId`、`flagValue`、`flagSource`（env/setting/default）、`flagKilled`、`stage`（S0~S3）、
`threadId`、`requestId`、`durationMs`、`errorCode`、`fallbackTo`、`nativeVersion`、`workerChannel`。

分域补充：
- native：`cap`、`source`、`textBytes`、`encoding`、`mismatch`（shadow 摘要）、`timeoutMs`。
- 压缩：`tier`、`capped`、`thresholdTokens`、`summaryMaxTokens`、`windows`、`retainedTokens`、`truncated`。
- agent：`replayToolsAllowed`、`restoredSubagentIds`、`providerFailureKind`、`transportExhausted`、`unresolvedCount`、`idleWindowMs`。
- OAuth：`provider`、`authMode`、`stateMatched`、`outcome`、`signOutError`（脱敏）。

### 6.3 回落阈值（与 §5 回滚触发同源）

- native：`error_total / call_total < 1%`、`p95 < 旧实现 p95`、`shadow_mismatch/call < 0.5%`、`fallback < 5%`。
- 压缩：`summary_overflow_retry` 占比稳定、单次摘要 p95 增幅 <50%、无越界告警。
- agent：`signed_rejection_short_circuit` 仅命中 400 签名用例、`recovery_replay_blocked` 无副作用重复。
- OAuth：`oauth_outcome_total{outcome=failed}` <10%，`canceled` 不计失败。

---

## 7. 验收

### 7.1 每开关验收用例（Jest 主 / CDP 手测辅）

| 开关 | 验收用例（关键） |
|---|---|
| F01 `recovery.replayGuard` | 1) 最后一批 tool 有 `result===''` → `replayToolsAllowed=false`；2) 有 startedToolCallIds 命中 → false；3) 旧检查点无字段 → true 零漂移；4) 隐藏通知含 id 且不自动 dispatch；5) 关闭开关 → 与现状 bit 一致 |
| F02 `signedContentShortCircuit` | 1) anthropic 400 不可变 thinking → 短路；2) `compaction_content_mismatch`+quota → 短路；3) 429/非 anthropic/普通 400 → 不短路；4) 关闭 → 走旧重试分类 |
| F03 `retriesExhaustedFallback` | 1) 传输耗尽标志 → 允许回退一次；2) 签名拒绝仍禁回退；3) 关闭 → 耗尽即终态 |
| F04 `unresolvedGuard` | 1) 变名变参 unresolved 达阈值命中；2) 路径/分页参数变化不误伤；3) wait/vibe_wait 豁免；4) 关闭 → 旧精确 hash 行为 |
| F05 `idleDelivery.takeIdle` | 1) 1s 窗口内准入优先；2) 超窗投放；3) 关闭 → 旧投递时序 |
| F06 `thresholdCeiling` | 1) 1M/16k → 690_000 capped=true；2) 200K → 156_073 不变；3) 显式 config → 不封顶；4) 关闭 → 836_073 旧值 |
| F07 `summaryWindowBudget` | 1) 单窗快路径；2) 大历史跨窗折叠全覆盖；3) 溢出减半；4) 关闭 → 60K 字符截断旧链 |
| F08 `retainedPrompts` | 1) 倒序保留最新用户原文；2) 预算截断不切代理对；3) 排除 agent/synthetic/summary；4) 关闭 → 摘要不含原文 |
| `summaryMaxTokens`/`handoffTimeoutSeconds` | unset=0 → 现状 bit 一致；显式值 clamp；handoff 0=off/300=300000；超时=失败触发下一方法 |
| F09~F12 native | 1) 关闭 → JS（mock 断言 native 未调用）；2) 不可用 → JS + 单次告警；3) 金样对拍逐项一致（CRLF/emoji/中文）；4) grep hidden/glob sort 语义对齐；5) 小文本走 JS 阈值 |
| F13 `shadowCompare` | 1) 只记录不产出；2) 差异写 `shadow_mismatch_total`；3) 关闭 → 零额外开销 |
| F14 `auth.oauth.lifecycle` | 1) state 不匹配拒绝；2) access_denied+state 匹配=canceled（200）；3) 超时=failed{timeout}；4) signOut 抛错仍移除并回传 error；5) 恒定时间比较等长/不等长/超长；6) 关闭 → `oauth_not_configured` stub |
| F15 `mcp.legacyTransport` | 1) 415/422 先判 `-32022` 再回退；2) legacy SSE 保活；3) 关闭 → 旧 400/404/405 判定 |
| F16 `workerChannel` | 打包矩阵 `--check`；13 步冒烟；旧 `19.2.1` 可回滚 |

### 7.2 UI 验收（强制）

- 明暗双主题：卡片边框/背景/文字对比正常，字间行间不粘连。
- 每个开关控件有 `role="switch"` + `aria-checked` + `aria-label`；数值输入有 label/hint。
- 保存/登出/测试连接按钮请求期 loading，禁止重复点击。
- 关闭开关后刷新页面，值持久且实际行为回退（CDP 手测一条主链）。

---

## 8. 风险

1. **开关爆炸与语义分叉**：16 个开关易漏测；以“组”为单位回滚，矩阵卡只读展示有效值与来源，避免用户层层猜测。
2. **env 与设置冲突**：必须实现 §3.3 `resolveRolloutFlag`（env=false 硬关），否则运维 kill 无效。
3. **shadow 成本**：F13 双算会额外 CPU/耗时；仅 S0 短期开启，差异率达标即关。
4. **静默 fallback 掩盖缺陷**：native/压缩 fallback 必须计数+告警一次，禁止无声降级（r3-08 §8.2）。
5. **误判高风险**：F02 签名拒绝、F04 漂移指纹、F06 封顶都曾明确误判面（deep-04 §8.4/8.9、deep-05 §8.1），默认关闭、先写失败用例复现再开。
6. **成本/延迟变化**：F07/`summaryMaxTokens` 放宽输出会显著增本（deep-05 §8.1/8.2），灰度期严格看 p95 与单会话成本。
7. **OAuth 不可搬运**：下游为纯函数存根，F14 是重写而非复用；安全用例（恒定时间、state、超时、登出失败仍移除）必须单独门禁（deep-07 §1.6）。
8. **数据兼容**：`retainedPrompts`/`blocks` 只加可选字段不接写入端会“字段在功能不在”（r3-09 §8.4），验收须端到端。
9. **native 同步阻塞**：diff/countTokens 同步执行，大文本阻塞主进程（r3-08 §11.2），必须保留小文本阈值与开关回退。
10. **UI 主题漂移**：新卡片禁止自造外观，必须走 `--void-*` 与共享类，否则明暗切换与风格一致性失败。
11. **打包通道**：F16 与 W0 强绑定，19.4.1 未发版且 darwin leaf 缺失（66 §6 版本修正），本轮回退目标固定 19.2.1，禁止混搭。
12. **未验证**：本文只读设计，未跑 Jest/typecheck/实机；落地前须按 §7 先补失败用例与 CDP 灰度演练。
