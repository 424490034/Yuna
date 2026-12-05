# 第十一期第六轮 R6-03：Wave 2（P1 能力/性能）TDD 红测规格

> 性质：**只读探索 + 测试规格**。未改业务代码、未提交、未改上游、未运行上游 `bun install`/`cargo build`。
> 上游只读仓：`D:\code\oh-my-pi`，基线 `0ba99d7b35`（v19.2.1）→ 交付目标 **v19.4.0**（v19.4.1 未发版，不采用）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，本文件写作时 HEAD `362b6a8b7`）。
> 行号口径：下游引用均为**目标文件当前工作区行号**；写作前已核对 `git status`，下列目标文件均未被其他会话改动，等价于 `git show HEAD:` 行号。若后续被改动，以重新 `git show HEAD:<path>` 为准。
> 输入证据：`66` §3/§10、`67` §4/§8、`phase11-r3-01`~`04`、`phase11-r4-03`、`phase11-r5-03/05/07/08/09/10`。
> 约束：只写**测试规格**不写实现；禁止 `any`；禁止空测/过度 mock；上游用例名按 `bun:test` 原文；未确认项单列 §6。

---

## 1. 结论摘要

1. 本文件覆盖 Wave 2 的 **10 个 P1 主项**（按轨道归并），共 **86 条用例规格**：压缩分窗折叠与预算（28）、provider 身份键/thinking 阶梯（15）、usage/aiu NULL≠0（6）、stats 并发（6）、relay 退避（5）、edit notice/bash 围栏（6）、版本单一来源（5）、browser relay（4）、catalog 价格/能力（5）、Rust grep/glob 语义（6）。
2. 其中 **26 条是「扩展既有测试文件」**，**60 条是「新增测试文件」**；新增文件多数对应下游**尚不存在**的纯核心（`summaryWindowBudgetCore`、`thinkingLadderCore`、`asyncSingletonCore`、`relayRetryCore`、`sqliteSchemaGuard`、`nativeAddonLoader`、`engine-version`），首红形态是**模块导入失败/类型缺字段**，天然红，不需要人为 mock 制造失败。
3. 关键事实纠正（避免照抄过时证据）：
   - 下游 `retryAfterCore.ts` **已实现** `retry-after-ms`、HTTP-date、负值/过期返回 `undefined`（`retryAfterCore.ts:59-81`、`:122-132`）。R3-04 的 T6 大部分**已绿**，净新增只剩 asctime、`rests until` 文案与 relay 客户端接线。
   - 下游 `pricingCatalogCore.ts` **已有** `longContext` 分档与 `resolveEffectivePricingCard`（`pricingCatalogCore.ts:27-53`、`:231-252`）。catalog P1 的净新增是 **serviceTierCost**、**capability flags 聚合**、**未知 tokenizer 降级**。
   - 下游 `mcpToolsCore.ts` 命名规则已对齐上游（R5-07 §4.2），不在本轮重复。
4. 下游压缩阈值当前公式为 `floor((window − min(maxOutput,20000)) × tier.ratio)`：1M/16384 → **836_073**（`modelCompactionThresholdCore.test.ts:70`），加 690K 封顶后应变 **690_000**；800K/16384 仍为 **666_073**（不封顶）。测试必须按下游公式断言，禁止照抄上游 680K。
5. 所有用例默认 Jest（`ts-jest`/CommonJS），服务端文件头 `@jest-environment node`；慢用例用第三参数 `}, 10_000)`；不引入 `globalSetup`。

---

## 2. 测试矩阵（P1×PR×文件）

> PR 归属按 `67` §5 的 13 PR 合并顺序（PR-00..PR-12，具体编号见 `phase11-r3-06`）；下表用「PR 轨」表达，避免臆造编号。

| # | P1 项 | 轨道 / PR 轨 | 测试文件 | 新/扩 | 用例数 |
|---|---|---|---|---|---|
| 1 | 压缩分窗折叠与预算 | 07-agent-memory / 04-provider / 01-wiring | `ide/chat/__tests__/modelCompactionThresholdCore.test.ts` | 扩 | 4 |
| 1 | 〃 | 〃 | `ide/chat/__tests__/summaryWindowBudgetCore.test.ts`（新） | 新 | 12 |
| 1 | 〃 | 〃 | `ide/chat/__tests__/summaryFoldIntegration.test.ts`（新） | 新 | 8 |
| 1 | 〃 | 〃 | `ide/chat/__tests__/compactionAbortCore.test.ts` | 扩 | 4 |
| 2 | provider 身份键/thinking 阶梯 | 06-catalog-core → 04-provider | `aiHelper/ai/provider/__tests__/discoveredModelMetadataCore.test.ts` | 扩 | 6 |
| 2 | 〃 | 〃 | `ide/chat/__tests__/thinkingLadderCore.test.ts`（新） | 新 | 5 |
| 2 | 〃 | 〃 | `aiHelper/ai/provider/__tests__/providerIdentityKey.test.ts`（新） | 新 | 4 |
| 3 | usage/aiu NULL≠0 | 08-infra / 05-ai | `ide/stats/__tests__/usageJournalCore.test.ts` | 扩 | 2 |
| 3 | 〃 | 〃 | `ide/stats/__tests__/usageJournalAggregate.test.ts` | 扩 | 3 |
| 3 | 〃 | 〃 | `ide/stats/__tests__/costDashboardCore.test.ts` | 扩 | 1 |
| 4 | stats 并发 | 08-infra | `core/__tests__/asyncSingletonCore.test.ts`（新） | 新 | 2 |
| 4 | 〃 | 〃 | `sqlite3/__tests__/sqliteSchemaGuard.test.ts`（新） | 新 | 4 |
| 5 | relay 退避 | 08-infra → 09-peripheral | `core/__tests__/relayRetryCore.test.ts`（新） | 新 | 4 |
| 5 | 〃 | 〃 | `core/__tests__/retryAfterCore.test.ts` | 扩 | 1 |
| 6 | edit notice/bash 围栏 | 02-tools | `ide/chat/__tests__/toolResultFences.test.ts`（新） | 新 | 4 |
| 6 | 〃 | 〃 | `renderer/packages/ide/src/features/yuna/utils/__tests__/agentChatSegments.toolResultFences.test.ts`（新） | 新 | 2 |
| 7 | 版本单一来源 | 10-delivery | `scripts/__tests__/engineVersionSource.test.ts`（新） | 新 | 5 |
| 8 | browser relay | 09-peripheral | `ide/browser/v2/__tests__/browserRelayPastSessions.test.ts`（新） | 新 | 4 |
| 9 | catalog 价格/能力 | 06-catalog-core | `ide/stats/__tests__/pricingCatalogCore.test.ts` | 扩 | 3 |
| 9 | 〃 | 〃 | `aiHelper/ai/provider/__tests__/discoveredModelMetadataCore.test.ts` | 扩 | 2 |
| 10 | Rust grep/glob 语义 | 11-rust | `native/__tests__/nativeFsCore.test.ts`（新） | 新 | 4 |
| 10 | 〃 | 〃 | `native/__tests__/nativeAddonLoader.test.ts`（新） | 新 | 2 |
| **合计** | | | | | **86** |

> 路径前缀统一为 `src/main/utils/aiRuntime/`（第 6 项渲染层路径除外，第 7 项为仓库根 `scripts/`）。`aiHelper` 前缀为 `src/main/utils/aiHelper/`。

---

## 3. 逐项规格

### 3.1 压缩分窗折叠与预算（P0-07 / P0-09 / P1-04 / P1-07）

#### 3.1.1 阈值封顶（扩展 `modelCompactionThresholdCore.test.ts`）

**现状锚点**：`resolveModelCompactionThreshold` 见 `modelCompactionThresholdCore.ts:108-141`；结果类型见 `:41-50`；档位表见 `:34-38`。现有断言 `1M → 836_073`（`modelCompactionThresholdCore.test.ts:66-71`）、`200K → 156_073`（`:43-45`）。

新增 `describe('默认阈值 690K 封顶', ...)`：

| 用例名 | Arrange | Act | Assert | 红灯原因 |
|---|---|---|---|---|
| `1M 窗口裸默认封顶 690K 并标记 capped` | `resolveModelCompactionThreshold(1_000_000, 16_384)` | 同左 | `thresholdTokens===690_000`；`source==='tier'`；`tierKey==='standard'`；`capped===true` | 现返回 836_073 且结果类型无 `capped` |
| `800K 窗口不封顶，按 85% 计算` | `(800_000, 16_384)` | 同左 | `666_073`；`capped` 缺省或 `false` | 现返回 666_073（此条应绿），用于锁死「只封裸默认 1M」 |
| `显式 fixedTokens 不被封顶` | `overrides={config:{enabled:true,entries:[{match:'*',fixedTokens:900_000}]},model:{id:'x'}}`，窗口 1M | 同左 | `900_000`；`source==='config'`；`capped` 不出现 | 现无 `capped` 字段、无封顶逻辑 |
| `capped 仅在裸默认被截断时出现` | 1M 裸默认 / 800K 裸默认 | 两次调用 | 前者 `capped===true`，后者 `capped!==true` | 现无 `capped` |

- 上游来源：`packages/agent/src/compaction/compaction.ts:216`（`DEFAULT_THRESHOLD_CEILING_TOKENS=690_000`）、`:462`（`Math.min(budget, DEFAULT_THRESHOLD_CEILING_TOKENS)`）；上游用例 `packages/agent/test/compaction-base-window.test.ts`「caps the bare default on wide windows, but not a configured trigger or base」。
- PR/依赖：07-agent-memory（阈值核心）+ 04-provider（设置消费）；**依赖** `ModelCompactionThreshold` 增可选 `capped?: boolean` 与 `DEFAULT_THRESHOLD_CEILING_TOKENS` 常量（先改类型再落测）。

#### 3.1.2 摘要预算纯核心（新增 `summaryWindowBudgetCore.test.ts`）

**目标模块**：`ide/chat/summaryWindowBudgetCore.ts`（当前不存在）。建议导出 `resolveSummaryOutputBudget`、`resolveSummaryInputBudget`、`computeSummaryWindow`、`resolveOverflowBudget`、`MIN_SUMMARY_INPUT_TOKENS`。令牌计数**必须注入** `countTokens`（见 F5），不得依赖 `estimateTextTokens`。

| # | 用例名 | Arrange | Act / Assert | 上游来源 |
|---|---|---|---|---|
| B1 | 默认输出预算 | `reserve=16384` | `===13_107`（`min(floor(0.8*16384),16384)`） | compaction.ts:248-254 |
| B2 | 输出预算 MAX 封顶 | `reserve=30000` | `===16_384` | 同 |
| B3 | 配置值受模型钳制 | 配置 `32768`、模型 `maxTokens:20000` | `===20_000` | 同 |
| B4 | 配置值正常生效 | 配置 `8192`、安全上限充足 | `===8192`；`source==='configured'` | 同 |
| B5 | 非法配置回落 | `0/NaN/-1` | 回落默认值 | 同 |
| B6 | 输入预算公式 | `resolveSummaryInputBudget(200000,16384)` | `===143_616` | compaction.ts:941 |
| B7 | 窗口未知兜底 | 窗口 `0` | 按 `200_000` 计算 | 同 |
| B8 | 输出挤压下限 | 输出 ≥ `0.8*window` | 输入预算下限 `1` | 同 |
| B9 | 溢出新预算 | `carried=1000,sent=100000,min=16384` | `===51_000` | 上游 oversized 减半 |
| B10 | sent 小于 min | `carried=0,sent=1000,min=16384` | 取 `min` | 同 |
| B11 | 小窗下限随窗口缩放 | 窗口 `40_000`，默认 floor | `min(16384,max(1024,floor(40000/8)))===5_000` | compaction.ts:928-933 |
| B12 | 单窗快路径只序列化一次 | 注入 `countTokens` 计 1 token/字符，条目总长 fit | `fits===true`；`countTokens.calls.length===1`；`end===items.length` | 上游 oversized「summarizes a fitting conversation in one call」 |

- 红灯原因：模块不存在，`import` 直接失败。
- PR/依赖：07-agent-memory；依赖 F5 tokenizer mock 与 `summaryMaxTokens` 设置（04-provider）先注册。

#### 3.1.3 折叠集成（新增 `summaryFoldIntegration.test.ts`）

**约定**：注入 `completeImpl(prompt) => {text, maxTokens}` 与 `countTokens`，不依赖真实 provider/网络；断言按字符/token 预算，不按真实 tokenizer。

| # | 用例名 | Arrange | Assert | 上游来源 |
|---|---|---|---|---|
| F1 | 12 轮大历史全量折叠 | 12 条 user+assistant，窗口 40K | 窗口数 >1；首窗含 turn0、末窗含 turn11；每窗 prompt 长度 < 上界 | `compaction-oversized-input.test.ts`「folds a conversation larger than the summarizer window across calls」 |
| F2 | 每窗按上一窗真实摘要装填 | 首窗返回大摘要文本 `summary 1` | 次窗 prompt 含 `<previous-summary>summary 1</previous-summary>`；首窗不含 | 「packs each window for the actual summary returned by the previous request」 |
| F3 | 调用方 prevSummary 携带 | 传 `prevSummary="earlier"` | prompt 含 `<previous-summary>\nearlier\n</previous-summary>` | 「summarizes a fitting conversation in one call, carrying a caller-supplied previous summary」 |
| F4 | 大消息 + 大输出单窗 | 单条 30_000 词、`maxTokens:64_000`、`summaryMaxTokens:50_000` | 只 1 窗；prompt 含全文 | 「preserves a whole message that fits beside a large output allowance」 |
| F5 | provider 拒绝时窗口减半且有界 | 注入 `completeImpl` 对超阈值 prompt 抛 `prompt is too long`（400） | `rejected` 次数 >0 且 <4；最终覆盖首/末轮 | 「shrinks windows when the provider rejects a prompt the catalog said would fit」 |
| F6 | 非溢出失败原样抛 | `completeImpl` 抛 `provider exploded` | `rejects.toThrow('provider exploded')`；仅 1 次调用 | 「propagates a non-overflow failure instead of shrinking」 |
| F7 | summaryMaxTokens 转发远端 | remote 端点 + 捕获 fetch body | `requests[0].body.maxTokens === 解析值` | `compaction-summary-cap.test.ts`「forwards the cap to remote compaction」 |
| F8 | 精确分段装填 | 注入 table tokenizer，5 段已知 token | 分段 `[[0,1],[2],[3,4]]` | 「packs each window…」 |

- 红灯原因：模块不存在；F5 的「只认 `prompt is too long`/ContextOverflow」还需下游 `llmErrorClassifyCore` 提供判定（当前无该分支）。
- PR/依赖：07-agent-memory；依赖 3.1.2 与 05-ai 的 overflow-by-code（`decideTransportRetry` 的 context-overflow reason）。

#### 3.1.4 折叠取消（扩展 `compactionAbortCore.test.ts`）

**现状**：仅 `CompactionAbortError`/`isCompactionAbort`（`compactionAbortCore.ts:8-26`），无 `throwIfCompactionAborted`。

| 用例名 | Arrange | Assert | 红灯原因 |
|---|---|---|---|
| `预取消信号不开首窗` | 已 `abort()` 的 signal | 抛 `CompactionAbortError`；注入 `completeImpl` **0 次调用** | 无守卫函数 |
| `首窗中止后不再开窗` | 首窗请求后 abort，reason=自定义 | 仅 1 次请求；抛 abort；后续窗不发起 | 无 |
| `stopReason==='aborted'` 归一为取消 | `completeImpl` 返回 `stopReason:'aborted'` | 抛 `CompactionAbortError`，不开下一窗 | 无 |
| `非溢出失败停止后续且保留首错` | 第 N 窗抛 `provider exploded` | 无第 N+1 请求；首错原样上抛 | 无 |

- 上游来源：`packages/agent/test/compaction-error-status.test.ts`（「generateSummary starts no window on an already-aborted signal」「starts no further history window once a turn-prefix failure aborts the fold」）。
- PR/依赖：07-agent-memory；**明确不做** split-turn 兄弟取消（TC-59/60），避免孤儿功能。

---

### 3.2 provider 身份键 / thinking 阶梯（P0-10 / P1-04）

#### 3.2.1 reasoning 梯度解析（扩展 `discoveredModelMetadataCore.test.ts`）

**现状**：`DiscoveredModelMetadata` 只有 `supportsReasoning?: boolean`（`discoveredModelMetadataCore.ts:17-30`），`parseSupportsReasoning` 只做布尔探测（`:205-226`）；**无** `supported_efforts`/`default_effort`/`reasoning_required` 解析。新增 `describe('reasoning 梯度对象解析', ...)`：

| 用例名 | Arrange | Assert | 红灯原因 |
|---|---|---|---|
| `解析 flat supported_efforts 为归一化阶梯` | `{reasoning:{supported_efforts:['max','low','high'],default_effort:'high'}}` | `efforts` 归一化去重保序；`defaultEffort==='high'`；`supportsReasoning===true` | 现只读 `supports_reasoning`，对象被忽略 |
| `解析嵌套对象项 supported_efforts:[{effort:'low'},…]` | 同上对象数组 | 提取 `effort` 值 | 无 |
| `flat 与对象并存时 flat 胜出` | `supported_reasoning_levels`（flat）+ 对象 | flat 值胜出 | 无 |
| `reasoning:true/false` | `{reasoning:true}` / `{reasoning:false}` | true=native 无梯度；false=`supportsReasoning:false` 且无梯度 | 现 `reasoning` 对象/布尔混用无区分 |
| `reasoning_required:true` | `{reasoning_required:true}` | `requiresEffort===true` | 无字段 |
| `非法对象不抛错` | `{reasoning:{supported_efforts:123}}` | 返回 `undefined`（或空）不抛 | 无 |

- 上游来源：`packages/ai/test/requires-effort.test.ts`（mandatory 模型四输入、effortRouting）；`packages/catalog/test/model-thinking.test.ts`。
- PR/依赖：06-catalog-core；**依赖** `DiscoveredModelMetadata` 增可选 `reasoningLadder`（CT-12）。先改类型。

#### 3.2.2 thinking 阶梯纯核心（新增 `thinkingLadderCore.test.ts`）

**目标模块**：`ide/chat/thinkingLadderCore.ts`（不存在）。建议导出 `getSupportedEfforts`、`clampThinkingEffort`、`resolveWireModelId`、`defaultSupportedEffort`、`minimumSupportedEffort`、`withoutUnverifiedThinking`。**输入/输出禁止 `any`**，用 `ThinkingModelMeta` 接口。

| # | 用例名 | Arrange | Assert | 上游来源 |
|---|---|---|---|---|
| T1 | `getSupportedEfforts` 边界 | `reasoning:false` / 无 efforts / 正常 | `[]` / `[]` / 有序数组 | model-thinking.ts:33 |
| T2 | `clampThinkingEffort` 命中直返与就近向下 | `efforts:['low','high']`，请求 `high`/`medium` | `high`/`low`（向下） | model-thinking.ts:60-100 |
| T3 | `clampThinkingEffort` 低于最小与别名 | 请求 `minimal`，映射 `minimal→low` | 返回最小合法档 | 同（minimal→low 别名） |
| T4 | `resolveWireModelId` effortRouting | `effortRouting:{off:id,minimal:thinkingId,high:thinkingId}` | 按 effort 取，缺省回退 `requestModelId ?? id` | model-thinking.ts:196 附近 |
| T5 | `withoutUnverifiedThinking` | `{reasoning:true,thinking:{unverified:true}}` | 返回 `{reasoning:false,thinking:undefined}`，原对象不变 | model-thinking.ts:45 |

- 红灯原因：模块不存在。
- PR/依赖：06-catalog-core → 04-provider；依赖 3.2.1 类型。

#### 3.2.3 provider 身份键（新增 `providerIdentityKey.test.ts`）

**现状**：只有 `ideProviderIdentityStore.readProviderIdentitySettings()`（`ideProviderIdentityStore.ts:17-29`）读取设置，**无** `deriveProviderIdentityKey`/`parse`。

| 用例名 | Arrange | Assert | 红灯原因 |
|---|---|---|---|
| `同输入稳定` | `{providerId:'anthropic',modelId:'claude',baseUrl:'https://a/v1'}` 两次 | 键相等 | 无函数 |
| `尾斜杠/大小写归一同键` | baseUrl 大小写/尾 `/` 变体 | 键相等 | 无 |
| `account/baseUrl 不同键不同` | 不同 account 或 baseUrl | 键不相等 | 无 |
| `parse 往返` | `derive` 后再 `parse` | 字段还原 | 无 |

- 上游来源：`packages/catalog` 去枚举化（R5-03 §1、R5-05 §3.3），无独立单测；下游自建。
- PR/依赖：06-catalog-core；依赖 CT-13 类型。

---

### 3.3 usage / aiu NULL≠0（P1-05 / P1-08）

**现状**：`UsageJournalRecord` 无 `aiuNano`（`usageJournalCore.ts:11-48`）；`normalizeUsageJournalRecord` 逐字段白名单，未知字段直接丢弃（`:86-131`）；`usageJournalAggregate` 无 `totalAiuNano`（`usageJournalAggregate.ts:21-93`）。上游语义为「无 billing frame → `null`，`0` 是有效值」。

#### 3.3.1 记录解析（扩展 `usageJournalCore.test.ts`）

| 用例名 | Arrange | Assert | 红灯原因 |
|---|---|---|---|
| `保留 aiuNano=0` | 原始行含 `aiuNano:0` | 解析结果 `aiuNano===0`（键存在） | 现白名单丢字段 |
| `丢弃负值/非法 aiuNano` | `-1`、`"12"`、`NaN` | 结果无 `aiuNano` 键 | 现无字段 |

#### 3.3.2 聚合（扩展 `usageJournalAggregate.test.ts`）

| 用例名 | Arrange | Assert | 红灯原因 |
|---|---|---|---|
| `无任何 aiu 记录时 totalAiuNano 为 null` | 全部记录无 `aiuNano` | `totalAiuNano===null`（不是 0） | 聚合无该字段 |
| `aiuNano=0 有效，聚合为 0` | 单条 `aiuNano:0` | `===0` | 无 |
| `多记录求和、畸形保留其他计数` | `436590000 + 6790000`；另 `NaN/-1/"12"` | 有效和为 `443380000`；畸形使合计为 `null` 但 `premiumRequests` 保留 | 无 |

#### 3.3.3 面板不降级（扩展 `costDashboardCore.test.ts`）

| 用例名 | Arrange | Assert | 红灯原因 |
|---|---|---|---|
| `null 不得被 ?? 0 降级` | `totalAiuNano:null` 的聚合输入 | dashboard 输出保持 `null`，非 `0` | 现无 aiu 字段，链路任一处 `?? 0` 都会误显示 0 |

- 上游来源：`packages/stats/src/rollup.ts:718`（`totalAiuNano: row?.aiu_nano ?? null`）、`db.ts:248`（`aiu_nano REAL`）；用例 `packages/stats/test/ai-credits.test.ts`（「未携带 billing frame 时 totalAiuNano 为 null」「copilot 436590000+6790000=443380000」「畸形 charge → null 但保留 premiumRequests」）。
- PR/依赖：08-infra（最先合）；依赖 JSONL 记录 + aggregate + dashboard **三层同口径**，缺一层即判红。

---

### 3.4 stats 并发（P0-12）

**现状**：`statsStoreLock` 已有文件锁（`statsStoreLock.ts:17-48`），但**无** `createAsyncSingleton`、无幂等 schema 原语、无 `sqliteSchemaGuard`。

#### 3.4.1 并发惰性单例（新增 `asyncSingletonCore.test.ts`）

| 用例名 | Arrange | Assert | 红灯原因 |
|---|---|---|---|
| `并发三次只调 factory 一次` | `Promise.all([get(),get(),get()])`，factory 返回 deferred | factory `calls===1`，三者同结果 | 模块不存在 |
| `reject 后清缓存可重试` | 首次 factory reject，第二次成功 | 第二次重新调用并成功 | 模块不存在 |

#### 3.4.2 幂等 schema（新增 `sqliteSchemaGuard.test.ts`，用 F4 真实临时库）

| 用例名 | Arrange | Assert | 红灯原因 |
|---|---|---|---|
| `schema 已最新零写锁直接返回` | 预置最新版本；第二连接 `BEGIN IMMEDIATE` 持写锁 | `apply` 不写事务（changed=false）；不抛 BUSY | 无幂等原语；knex 无 query_only，需「版本未变直接返回」 |
| `BUSY 有界重试后成功` | 持锁 750ms，retry 预算 0/100/300/700ms | 重试后成功；sleep 次数符合上限 | 无 |
| `非 BUSY 立即短路` | 注入 `SQLITE_IOERR` | `runCalls===1`，不重试 | 无 |
| `BUSY 家族识别` | `classifySqliteError` 输入各 code | `SQLITE_BUSY/_RECOVERY/_SNAPSHOT/_TIMEOUT` → BUSY；`LOCKED/CORRUPT/非 Error` 拒绝 | 模块不存在；better-sqlite3 只有字符串 `code` 无 `errno` |

- 上游来源：`packages/utils/test/sqlite-schema.test.ts`（5 例）、`sqlite.test.ts`（10 例）、`packages/ai/test/auth-storage-sqlite-busy.test.ts`（7 例：识别 5/6/261/517/773、跨持锁存活、瞬态两次后成功、非 BUSY 短路、耗尽抛错含路径且 sleep 3 次）；`packages/stats/test/db-open-lock.test.ts`（6 例）。
- PR/依赖：08-infra（最先合）；**依赖 F4** `tempSqlite`（真实文件 + `classifySqliteError` 映射表）；S1 必须按 knex/native 路径分派断言（knex 无真正 query_only）。

---

### 3.5 relay 退避（P1-08）

**现状**：下游无 `relayRetryCore`（`src/main/utils/aiRuntime/ide/browser/relayClientCore.ts` 不存在）；R3-04 记录的 `retryAfterCore` 缺口已被实现，仅剩 asctime/`rests until`。

#### 3.5.1 RelayRetry（新增 `relayRetryCore.test.ts`）

| 用例名 | Arrange | Assert | 红灯原因 |
|---|---|---|---|
| `指数退避 1s→2s→4s，封顶 30s` | 用 fake timers，`Math.random` 固定 0.5 | attempt 0/1/2 延迟 1000/2000/4000；attempt 10 延迟 30000 | 模块不存在 |
| `抖动 ±25%` | `Math.random` 分别 0 与 1 | 延迟分别为基数 0.75 与 1.25 倍 | 无 |
| `clear 后 pending=false 且不触发` | schedule 后 clear，推进时钟 | 回调未调用 | 无 |
| `重复 schedule 不叠加` | 连续 schedule 两次 | 只有最后一个计时器触发（或先 clear 后设） | 无 |

#### 3.5.2 Retry-After 补口（扩展 `retryAfterCore.test.ts`）

| 用例名 | Arrange | Assert | 红灯原因 |
|---|---|---|---|
| `asctime/rests-until 解析` | `Retry-After: Sun Nov  6 08:49:37 1994`；body 含 `rests until ...` | 前者正确相对毫秒（无时区按 GMT）；后者解析出正延迟 | 现 `Date.parse` 依赖引擎实现，asctime 与 `rests until` 未覆盖（此条可能部分绿，需先跑基线） |

- 上游来源：`packages/wire/src/relay-retry.ts`（`RETRY_BASE_MS=1000`、`RETRY_MAX_MS=30000`、`delay = min(1000*2^attempt,max) * (0.75+random*0.5)`、`pending`、`clear()`；**无独立单测**）；`packages/utils/test/fetch-retry.test.ts`（HTTP-date/asctime）。
- PR/依赖：08-infra → 09-peripheral；**行为变更** 500ms/15s → 1s/30s 需灰度开关并在验证阶段实机核对断线体感。

---

### 3.6 edit notice / bash 围栏（P1-02）

**现状**：渲染层已有 `EDIT_RESULT_DIFF_FENCE_OPEN='```yuna-edit-diff'`（`agentChatSegments.ts:537`）与 `extractEditResultDiff`（`:545-565`）；主进程 `appendEditResultDiff` 已注入 diff 围栏（`ideNativeTools.ts:368-375`），测试已覆盖（`ideNativeTools.test.ts:228`）。**缺**：edit `checkoutNotice`、bash `access`/`changes`、write 截断、glob `limit` 的围栏化与解析。

#### 3.6.1 主进程围栏产出（新增 `toolResultFences.test.ts`）

| # | 用例名 | Arrange | Assert | 红灯原因 |
|---|---|---|---|---|
| E1 | `edit checkoutNotice 写入围栏` | edit 结果含 `checkoutNotice:'worktree differs'` | 输出含围栏标记与 notice 文本；无 notice 时不产围栏 | 现仅 diff 围栏 |
| E2 | `bash access/changes 围栏` | bash 结果含 `access:'write'` + `changes:[{tool:'edit',path,diff}]` | 输出含结构化围栏载荷；`changes` 逐条保留 | 无实现 |
| E3 | `write 截断围栏` | write 结果 `requestedBytes/writtenBytes/truncated` | 围栏含三字段 | 无 |
| E4 | `glob limit 钳制围栏` | `limit:500` 被钳 200 | 围栏含 `requested:500,returned,limit:200,truncated:true` | 无 |

#### 3.6.2 渲染层解析（新增 `agentChatSegments.toolResultFences.test.ts`）

| 用例名 | Arrange | Assert | 红灯原因 |
|---|---|---|---|
| `解析围栏为分段卡片` | 含 E1/E2 围栏的 assistant 文本 | 产出 `file_changes` / 提示段，正文不残留标记 | 无对应 segment 类型/解析 |
| `围栏超限截断且失败降级纯文本` | 单段 >64KB；畸形 JSON | 截断并 `truncated:true`；畸形时降级为 markdown 不抛 | 无 |

- 上游来源：`packages/coding-agent/src/tools/details/edit.ts:22-40`（`PerFileDiffPreview.notice`、`EditToolPerFileResult.checkoutNotice`）、`:83`；`glob.ts:49-51/304`（`DEFAULT_LIMIT/MAX_LIMIT`、`clampedFrom`）；`details/glob.ts`（`resultLimitReached`）；`details/bash.ts`（notice 族）；`tools/registry.ts:161/580` 与 `commit/selective/journal.ts:131`（`recordFileChange`/`shellChangeSnapshots`）。上游无「渲染围栏」独立单测，本项为下游展示契约（R5-09 CT-25 定形）。
- PR/依赖：02-tools；依赖渲染层 segment 类型扩展 + `ideChatService` 下发字段。**只做展示，不改工具语义**。

---

### 3.7 版本单一来源（P1-10）

**现状**：版本常量分散硬编码——`worker-staging-core.ts:5`（`'19.2.1'`）、`natives-matrix.mjs:26/28`（`'19.2.0'`/`'19.2.1'`）、`piNativesVcs.ts:45`（`REPAIR_HINT` 写死 `19.2.1`）、`build/ide-tool-poc/package.json:6`（`19.2.1`）；**无** `scripts/lib/engine-version.mjs`。

新增 `scripts/__tests__/engineVersionSource.test.ts`：

| 用例名 | Arrange | Assert | 红灯原因 |
|---|---|---|---|
| `从 package.json 读取版本与来源` | 临时目录写 `build/ide-tool-poc/package.json`（`pi-coding-agent:'19.4.0'`）；注入根 | `readCanonicalEngineVersion()` 返回 `{version:'19.4.0',source:'build/ide-tool-poc/package.json'}` | 模块不存在 |
| `缺失/非法版本抛错` | 删除文件 / 写 `'latest'` | `engine-version-missing` / `engine-version-invalid` | 无 |
| `natives-matrix 读同一来源` | 读 `natives-matrix.mjs` 常量 | 与 canonical 相等（不再硬编码） | 现常量独立 |
| `arm64 回退 fail-loud` | canonical 为 19.4.0，leaf 仅 19.2.0 | `resolveArm64Fallback` 返回 `{leafVersion:'19.2.0',jsVersion:'19.2.1'}`；canonical 不匹配时返回 `null` 并告警 | 现无函数 |
| `消费方常量一致` | 读 `worker-staging-core.ts` / `piNativesVcs.ts` | 版本来自同一导出，无字面量 `19.2.1` | 现散落 |

- 上游来源：上游交付结构无同名单一来源模块（`scripts/stamp-native-version.ts`、`install-tests/native-version.ts` 为版本戳脚本），本项为下游治理项（R5-09 CT-21、`67` §4 10-delivery）；**不套用上游测试名**。
- PR/依赖：10-delivery；依赖 09-peripheral 的 W0 vendor 落点与 arm64 fail-loud 产品决策。

---

### 3.8 browser relay（P1-09）

**现状**：`PanelCall` 仅 `collabHosts/collabLink/installs`（`protocol.ts:85-88`）；`ToNativeHostMessage.open` 无 `resume`（`:162-166`）；`isToNativeHostMessage` 不校验 `resume`（`:317-332`）。R5-09 CT-17 推荐**方案 A（基于 Yuna thread store 自研，不移植 omp RPC 会话模型）**，故本项为**条件项**。

新增 `browserRelayPastSessions.test.ts`（方案 B 时启用）：

| 用例名 | Arrange | Act | Assert | 红灯原因 |
|---|---|---|---|---|
| `PanelCall pastSessions 携带 cwds` | `{op:'pastSessions',cwds:['~','~/tmp']}` | 协议校验 | 通过；缺 `cwds` 被拒 | 类型无该 op |
| `缺 cwds 报可读错误` | `{op:'pastSessions'}` | bridge dispatch | 错误含 `pastSessions requires the cwds to list` | 无 |
| `open 接受可选 resume` | `{t:'open',cwd,extensionId,resume:'r1'}` | `isToNativeHostMessage` | `true`；`resume` 保留 | 现校验忽略/拒绝 |
| `历史列表按 cwd 过滤去重` | 两个 cwd，重复会话 | `listPanelPastSessions(cwds)` | 只返回匹配项且按 path 去重 | 无 |

- 上游来源：`packages/coding-agent/src/tools/browser/relay/protocol.ts:73`（`pastSessions` op）、`:266`（`open ... resume?`）；`bridge.ts:164-172`（`PanelPastSession`）、`:850-853`（dispatch 报错）；上游用例 `packages/coding-agent/test/tools/browser-relay-bridge.test.ts:2484-2507`（`pastSessions` 按 cwds 返回、缺 cwds 报错）。
- PR/依赖：09-peripheral；**待决**：方案 A/B。方案 A 下本组不计入交付，仅在文档登记。

---

### 3.9 catalog 价格 / 能力（P1-06）

**现状**：`pricingCatalogCore.ts` 已有 `PricingCard`、`LongContextPricingTier`、`resolveEffectivePricingCard`、`computeCatalogCost`（`:15-53`、`:231-252`）；**缺** serviceTierCost、capability flags 聚合、未知 tokenizer 降级。

#### 3.9.1 价格（扩展 `pricingCatalogCore.test.ts`）

| 用例名 | Arrange | Assert | 红灯原因 |
|---|---|---|---|
| `长上下文阈值上下按对应档（inclusive）` | 卡片 `longContext:{threshold:272000, input:...}`，输入 `272000` 与 `272001` | 等于阈值走上档；超出也走上档；阈值下走基础档 | 现有边界用例可能已覆盖（`:135`），需先跑基线；若已绿则降为回归 |
| `serviceTierCostMultiplierWithSource` | overrides / 缺省 / 非法 | overrides 优先；缺省回落 0.5/2/6；非法回落 | 无导出 |
| `cache 腿缺省按输入比例缩放` | 卡片只给 input | cacheRead/cacheWrite 按 input 比例派生 | 部分可能在 `computeCatalogCost` 已覆盖，需核对 |

#### 3.9.2 能力（扩展 `discoveredModelMetadataCore.test.ts`）

| 用例名 | Arrange | Assert | 红灯原因 |
|---|---|---|---|
| `resolveCapabilityFlags 优先级` | 发现值 / override / fallback | 发现值优先、缺省回落、全空 `{}` | 无函数 |
| `未知 tokenizer 降级为近似` | 未知模型族 | 返回近似标记，不声称精确 | 无 tokenizer 族映射 |

- 上游来源：`packages/catalog/test/long-context-pricing.test.ts`（3）、`time-based-pricing.test.ts`（~20）、`copilot-tier-cache-price.test.ts`（6）、`model-tokenizer.test.ts`（7）、`compat-capability-axes.test.ts`；`catalog/src/types.ts`（`ServiceTier`/能力位）。
- PR/依赖：06-catalog-core → 04-provider；**依赖** `DiscoveredModelMetadata` 扩可选字段；长上下文定价下游已存在，避免重复造。

---

### 3.10 Rust grep / glob 语义（P1 / R3/R4）

**现状**：`src/main/utils/aiRuntime/native/` **不存在**；`nativeAddonLoader/nativeFsCore` 均需新建（R3-08）。本组**只做 JS 语义对拍**，不跑 cargo（禁止上游 `cargo build`）。

#### 3.10.1 grep/glob 语义（新增 `nativeFsCore.test.ts`）

| # | 用例名 | Arrange | Assert | 上游来源 |
|---|---|---|---|---|
| R1 | `gitignore 级联裁剪目录但保留匹配兄弟` | 临时仓库 `.gitignore` 写 `ignored/`，同时存在 `ignored.ts` | glob 结果不含 `ignored/` 内文件，含 `ignored.ts` | `crates/xfs/src/glob.rs:524`（`gitignore_prunes_ignored_directory_but_keeps_matching_sibling`） |
| R2 | `grep 读 .ignore/.git/info/exclude，hidden 默认 true` | 三种忽略文件各写一条；隐藏文件 | 被忽略项不出现；grep 默认含隐藏文件 | `crates/xfs/src/grep/tests.rs`；R3/D03 |
| R3 | `glob hidden 默认 false` | 隐藏文件 | 默认不返回；`hidden:true` 才返回 | `glob.rs:397`（`walk: Options{hidden:true}` 仅显式） |
| R4 | `大文件 4MiB 窗口不整文件加载` | 构造 >4MiB 文件，命中在后段 | 命中窗口正确，内存/读取量受限（用计数包装 file read） | R3/D03「大文件 4MiB 窗口」 |

#### 3.10.2 加载兜底（新增 `nativeAddonLoader.test.ts`）

| 用例名 | Arrange | Assert | 红灯原因 |
|---|---|---|---|
| `import.meta.dir undefined 时 createRequire 兜底` | 注入 `importMetaUrl` 为空/无效 | 成功解析 `.node`；`source==='require'` | 模块不存在 |
| `缺导出 fail-loud` | 假 addon 缺 `grep`/`glob` | 抛 `NativeUnavailable` 并列出 `missing` | 无 |

- 上游来源：`crates/xfs/src/glob.rs:223/524`、`crates/xfs/src/grep/tests.rs:145/170/190/240/312`（上下文只报一次、行裁剪、`max_columns`、`search_limits_count_one_match_past_the_cap`、多行合并）；D11 实测 19.2.1 addon 足够 R1-R4。
- PR/依赖：11-rust（最后合）；依赖 `nativeAddonLoader`（R3-08 签名）+ nodeServer `PiNatives*` 路由；**对拍**旧实现，不一致即红，禁止直接切换。

---

## 4. 夹具与开关依赖

| 夹具 | 来源/建议路径 | 服务项 | 关键约束 |
|---|---|---|---|
| F5 确定性 tokenizer | `src/main/utils/aiRuntime/testing/tokenizerMock.ts`（R5-10 F5，净新增） | 3.1.2 / 3.1.3 | 注入 `countTokens(text,provider?)`；禁止依赖 `estimateTextTokens`；`table` 策略断言临界 `budget±1` |
| F4 临时 SQLite | `src/main/utils/sqlite3/testing/tempSqlite.ts`（R5-10 F4，净新增） | 3.4.2 | 真实 `better-sqlite3` 临时文件；`holdWriteLock()` 触发 BUSY；`classifySqliteError` 映射扩展码 5/6/261/517/773 |
| fake timers | Jest `jest.useFakeTimers` + `jest.setSystemTime` | 3.1.4 / 3.5.1 | 每次 `afterEach` 恢复真实计时器；`Math.random` 用 `jest.spyOn` 固定 |
| 注入式摘要 provider | 测试内 `completeImpl`/`countTokens`（不新建文件） | 3.1.3 | 只认 `prompt is too long`/ContextOverflow 为溢出；其他原样抛 |
| 临时 git 仓库 | 复用 `testing/tempGitRepo.ts`（R4-03 已存在） | 3.10.1 | 不重复造；固定提交时间 |
| 临时版本目录 | 测试内 `fs.mkdtempSync` | 3.7 | `readCanonicalEngineVersion` 允许注入根，禁止读真实构建产物 |
| 结构化日志/围栏样例 | 测试内常量 | 3.6 | 样例 diff 不超 64KB；畸形 JSON 单列 |
| `@jest-environment node` | 文件头 docblock | 3.4 / 3.5 / 3.10 | 网络/子进程/SQLite/原生加载；UI 围栏走默认 jsdom |

**灰度开关（R4-06，默认全关，支持环境 kill）**：压缩封顶、`summaryMaxTokens`、`handoffTimeoutSeconds`、relay 退避、grep/glob 原生、browser relay `pastSessions`、aiu 展示、thinking 阶梯。**开关精确名称以 R4-06 为准，本文件不臆造标识符**；落地前逐项核对（§6-U1）。

---

## 5. 红灯验证清单

> 原则：每条先在目标分支跑基线（确认无既有红灯），再加本文件用例；「首红」优先选**模块不存在/类型缺字段**，避免「字符串存在即以为已实现」。

| 顺序 | 首个红灯 | 预期失败形态 | 判定命令（示意） |
|---|---|---|---|
| 1 | `usageJournalAggregate.test.ts`「无任何 aiu 记录时 totalAiuNano 为 null」 | 字段不存在 → `undefined !== null` | `pnpm jest src/main/utils/aiRuntime/ide/stats/__tests__/usageJournalAggregate.test.ts` |
| 2 | `asyncSingletonCore.test.ts`「并发三次只调 factory 一次」 | 模块导入失败 | 同上路径换文件 |
| 3 | `sqliteSchemaGuard.test.ts`「BUSY 家族识别」 | 模块导入失败 / `classifySqliteError` 未定义 | 同上 |
| 4 | `modelCompactionThresholdCore.test.ts`「1M 窗口裸默认封顶 690K」 | 836_073 ≠ 690_000；`capped` 缺 | `.../ide/chat/__tests__/modelCompactionThresholdCore.test.ts` |
| 5 | `summaryWindowBudgetCore.test.ts` B1 | 模块导入失败 | `.../summaryWindowBudgetCore.test.ts` |
| 6 | `thinkingLadderCore.test.ts` T1 | 模块导入失败 | `.../thinkingLadderCore.test.ts` |
| 7 | `discoveredModelMetadataCore.test.ts`「解析 flat supported_efforts」 | 返回无 `reasoningLadder` | `.../provider/__tests__/discoveredModelMetadataCore.test.ts` |
| 8 | `relayRetryCore.test.ts`「指数退避 1s→2s→4s」 | 模块导入失败 | `.../core/__tests__/relayRetryCore.test.ts` |
| 9 | `toolResultFences.test.ts` E2 | 无 bash changes 围栏 | `.../ide/chat/__tests__/toolResultFences.test.ts` |
| 10 | `engineVersionSource.test.ts`「从 package.json 读取」 | 模块导入失败 | `node --experimental-vm-modules` 或 jest 脚本根路径 |
| 11 | `browserRelayPastSessions.test.ts`「PanelCall pastSessions」 | 类型无该 op | `.../browser/v2/__tests__/browserRelayPastSessions.test.ts` |
| 12 | `pricingCatalogCore.test.ts`「serviceTierCostMultiplierWithSource」 | 导出缺失 | `.../stats/__tests__/pricingCatalogCore.test.ts` |
| 13 | `nativeFsCore.test.ts` R1 | 模块导入失败 | `.../native/__tests__/nativeFsCore.test.ts` |

**验收门禁**：`pnpm run typecheck`、受影响目录 `pnpm jest <files>`、`pnpm run lint -- <改动文件>`、`pnpm run rules:check`、`git diff --check`。测试代码同样受「禁止 `any`」「禁止 eslint 关闭」约束。

---

## 6. 风险与待决

### 6.1 风险

1. **690K 口径**：上游封顶只作用于「裸默认」，配置/base 分支不封（`compaction.ts:462` 的 `scaledFromBase` 分支）。下游若把封顶放进统一出口会把 800K 误压到 690K；测试必须锁定「800K→666_073 不封顶」。R3-02 §2.1 已给出上游 680K vs 下游 666_073 的差异，禁止照抄。
2. **预算默认值改变成本**：上游默认输出 `min(0.8*reserve,16384)`、输入 `0.8*window` 会显著提高摘要成本；D05 建议未配置 `summaryMaxTokens` 时保持下游 4000，需产品确认（R3-02 风险 7）。测试用注入值，不把新默认写死为期望。
3. **retainedPrompts 硬前置**：retained 依赖 `IdeChatHistoryItem.attribution`/`synthetic`（R3-02 §6.1），当前类型无（`ideChatService.ts` 历史项）。本文件**不列 retained 用例**，避免不可表达的空测；待类型补齐后按 R3-02 TC-37..54 追加。
4. **aiu 三层一致**：`usageJournalCore → aggregate → costDashboard` 任一处 `?? 0` 都会把「未知」显示成「0 credits」；测试需三层同时断言（§3.3）。
5. **SQLite 语义不等价**：knex 无 `query_only`，「版本未变直接返回」只是近似；S1 必须按路径分派，禁止沿用上游「持写锁仍零等待」的绝对断言。
6. **relay 参数变更**：500ms/15s → 1s/30s + 抖动会改变弱网重连体感，`clear()` 与重复 schedule 需实机验证（R3-04 风险 7）。
7. **围栏体积与安全**：bash changes/diff 可能很大，需 64KB/256KB 上限与 `truncated:true`；解析失败必须降级纯文本，不能影响主消息（R5-09 风险 6）。
8. **版本单一来源跨语言**：`natives-matrix.mjs` 为 ESM 脚本、`worker-staging-core.ts` 为 TS，需同一导出被两者消费；arm64 fail-loud 删除 19.2.0 回退会影响现有打包，需 W0 同步。
9. **Rust 只做语义对拍**：禁止上游 `cargo build`；native 加载在当前 Electron/Node 可能 `import.meta.dir` 为 undefined，`createRequire` 兜底与 fail-loud 必须首红覆盖（R3-08）。
10. **计数漂移**：R3 证据的「现有 N 例」已过时；落地前以当前文件 `describe/it` 实际数量为准（本文件只固定新增用例名）。

### 6.2 待决（未确认，禁止臆测）

| ID | 待决问题 | 影响 |
|---|---|---|
| U1 | R4-06 的 16 个开关 + 4 个数值设置的**精确标识符**与默认值 | 各用例的开关前置；本文件不写死名称 |
| U2 | 690K 是否暴露为可配 `thresholdCeilingTokens`（R5-09 CT-11 待决 5） | 阈值核心测试是否增加 overrides 参数 |
| U3 | `summaryMaxTokens` 未配置时的默认（4000 vs 上游公式） | F1..F8 的期望值来源 |
| U4 | bash `access`/`changes` 的上游结果字段是否已稳定（`recordFileChange` 之外） | E2 围栏载荷形状 |
| U5 | browser relay 方案 A（不移植）vs 方案 B（移植 pastSessions/resume） | §3.8 是否计入交付 |
| U6 | catalog serviceTierCost 下游是否有产品位（成本面板） | §3.9 是否本轮落地 |
| U7 | 上游是否有 `rests until` 具体文案样例（未在 fetch-retry 测试中确认） | 5.2 第二行断言 |
| U8 | 是否引入 `sqliteSchemaCore` 到 `aiRuntime/core/storage/` 还是复用现有 stats 路径 | 3.4 落点 |

---

## 7. 结论

1. 本文件给出 Wave 2 十个 P1 主项的 **86 条可直接照写的 Jest 用例规格**，逐条包含文件、`describe/it`、Arrange/Act/Assert、红灯原因与上游出处；覆盖压缩预算、身份/thinking、aiu、SQLite 并发、relay、工具围栏、版本治理、browser relay、catalog、Rust 语义。
2. 首红策略以「模块不存在/类型缺字段」为主，先于人为 mock；`retryAfterCore`、`pricingCatalog.longContext`、`mcpToolsCore` 等**已实现项已明确纠偏**，不重复造红测。
3. `retainedPrompts`（依赖 `attribution`）、split-turn 兄弟取消、browser relay 方案 B、serviceTierCost 属**条件/待决**，已在 §6 单列，未计入 86 条硬规格，避免孤儿功能。
4. 建议执行顺序：**08-infra → 06-catalog-core → 07-agent-memory → 04-provider → 02-tools → 09-peripheral → 10-delivery → 11-rust**，与 `67` §5 合并顺序一致；每步先建夹具（F4/F5/临时版本目录），再落红，再接线。
