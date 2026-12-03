# Phase 11 · 深挖 08 · catalog 映射 + infra/stats 可实施方案

> 只读分析产出，未修改仓库代码、未运行 pnpm/build/test。
> 上游：`D:\code\oh-my-pi` HEAD `2c974c4c`（19.4.1），基线 `0ba99d7b35`（19.2.1）。
> 下游：`D:\code\me\yuan-platform`。落点：`src/main/utils/aiRuntime/core`、`src/main/utils/aiHelper/ai/provider`、`src/main/utils/sqlite3`、`src/main/utils/aiRuntime/ide/{stats,collab}`、`src/renderer/packages/ide/src/features/yuna`。
> 依据：`phase11-05-ai-package.md`、`phase11-06-catalog-omptype.md`、`phase11-08-infra-collab.md` + 本轮对上游真实源码/测试与下游目标文件的逐行核对。

---

## 1. 背景与总体判断

- 下游**不直接依赖** `@oh-my-pi/{catalog,omptype,ai,utils,stats,wire}`（`package.json` 无相关依赖），同步语义是「移植设计/实现」而非升级依赖。`@oh-my-pi/pi-ai` 仅在 IDE worker 运行期经 bundle 解析，worker 版本锁 19.2.1。
- 两套体系存在结构差异：上游「开放 provider 字符串 + 编译期 KDL/`models.json` 数据驱动 + 每模型 thinking 阶梯」；下游「封闭 `PROVIDER_TYPES` 枚举 + electron-store 发现目录 + 正则能力推断 + 全局 `ThinkingLevel` 六档」。
- 因此本轨道一律采取「**建可演进数据契约 + 纯函数适配层**」，不照搬上游封闭/生成物：
  - provider 身份从「UI 枚举」升级为「开放字符串键 + 预设表」，枚举仅保留 UI 展示；
  - thinking 从「全局档位」升级为「每模型阶梯（efforts/defaultLevel/effortMap/effortRouting/budgets/…）+ 桥接下游既有 `ReasoningEffortOption`」；
  - 价格/能力字段在现有 `DiscoveredModelMetadata` / `ModelCapabilities` 上做**向后兼容的可选扩展**；
  - SQLite/stats/relay 原语按下游 `better-sqlite3`/knex/JSONL 技术栈重写语义，不搬 Bun API。

---

## 2. catalog 映射（P0-10：provider 身份键 + thinking 阶梯映射层）

### 2.1 上游真实实现

- `provider-models/descriptor-types.ts`、`compat/axes.ts`、`compat/types.ts:798 ModelIdentity`：provider 是 `type Provider = string`（`types.ts:215`），框定身份的字段为 `class/family/revision/effort/thinkingVariant/logicalId`。
- `effort.ts`：`Effort = minimal|low|medium|high|xhigh|max`，`THINKING_EFFORTS` 有序。
- `types.ts:149 ThinkingConfig`：`mode` + `efforts[]` + `defaultLevel` + `effortMap` + `effortRouting` + `effortBudgets` + `supportsDisplay` + `prefixBinding` + `suppressWhenOff` + `requiresEffort` + `unverified`。
- `model-thinking.ts` 纯函数：`getSupportedEfforts` / `clampThinkingLevelForModel`（effortMap 别名→就近降档）/ `resolveWireModelId`（`effortRouting[effort??"off"] ?? requestModelId ?? id`）/ `minimumSupportedEffort` / `defaultSupportedEffort` / `requireSupportedEffort`。
- `provider-models/advertised-reasoning.ts`：`AdvertisedReasoning = none | native | ladder`，端点广告的阶梯压过借用参考。
- 测试：`test/model-thinking.test.ts`、`test/published-effort-ladders.test.ts`、`test/models-dev-thinking-reference.test.ts`、`test/thinking-capability.test.ts`。

### 2.2 下游现状与精确落点

- `src/renderer/packages/ide/src/features/yuna/types/codeCli.ts:5` `PROVIDER_TYPES`（17 项封闭枚举）→ `ProviderType`；`ProviderConfig.type`、`ProviderAccount.vendorId` 均引用该封闭类型。
- `src/renderer/packages/ide/src/features/yuna/types/ipcTypes.ts:20` `ThinkingLevel = auto|off|low|medium|high|max`，`coerceThinkingLevel` 把 `minimal` 降为 `low`，`ALL_THINKING` 固定六档。
- `src/main/utils/aiRuntime/core/reasoningConstants.ts:7` `ReasoningEffortOption` 已是 `default|none|minimal|low|medium|high|xhigh|auto`（**已含 minimal/xhigh**，但无每模型可用集）。
- `discoveredModelMetadataCore.ts:17` `DiscoveredModelMetadata` 仅 `contextWindow/maxOutputTokens/supportsVision/supportsReasoning/supportsTools/pricing` 6 字段，无 thinking 阶梯。
- `providerModelCatalogCore.ts:11 CatalogModelEntry.metadata` 是上述元数据；缓存已兼容「旧条目无 metadata」。
- `ModelPickerOptionsPanel.tsx:93` 直接遍历 `THINKING_EFFORT_IDS`，无按模型可用集过滤。
- 身份键相关：`core/providerAccountIdentityCore.ts`（accountKey→uuid 哈希）、`core/sessionAffinityCore.ts`、`core/providerSessionStateCore.ts`。无「provider 身份键」统一概念。

### 2.3 设计（不照搬封闭枚举）

**A. provider 身份键（开放字符串，不复用封闭枚举）**

新增 `src/main/utils/aiRuntime/core/providerIdentityKeyCore.ts`：

```ts
/** 参与 provider 身份判定的输入（UI 枚举仅作一维，不充当唯一身份） */
export interface ProviderIdentityInput {
  /** 供应商类型（既有封闭枚举，仅一个维度） */
  providerType: string;
  /** 配置协议（openai-completions / openai-responses / anthropic-messages / google-gemini …） */
  apiProtocol?: string;
  /** 端点地址（沿用现有规范化，去尾斜杠/小写 host） */
  baseUrl?: string;
  /** 账户键（多账户隔离） */
  accountKey?: string;
  /** 构建版本（可选，用于隔离物化差异） */
  buildVersion?: string;
}

/** 开放身份键（用于 thinking 能力缓存 / 价格 / serviceTier 键） */
export type ProviderIdentityKey = string;

/** 派生稳定身份键：provider|protocol|host|account|build，不枚举 provider */
export function deriveProviderIdentityKey(input: ProviderIdentityInput): ProviderIdentityKey;

/** 拆解身份键（诊断/日志用，缺字段安全返回） */
export interface ParsedProviderIdentityKey {
  providerType: string;
  apiProtocol?: string;
  host?: string;
  accountKey?: string;
  buildVersion?: string;
}
export function parseProviderIdentityKey(key: ProviderIdentityKey): ParsedProviderIdentityKey;
```

- **兼容策略**：`PROVIDER_TYPES` 保持现状（UI 预设、表单校验、图标映射继续用）；身份键是**新增并行维度**，不改现有枚举消费点。新增 provider（verda / kimi-code-global）只需在 preset 映射表加项，不触发类型崩溃（因为身份键是 string）。
- **迁移**：先落 `deriveProviderIdentityKey` 纯函数 + 单测；thinking 能力缓存、价格缓存、serviceTier 键逐步切到该键；UI 枚举与身份键之间建立 `providerType → identity 前缀` 的映射放 `core/providerPresetRegistry.ts`（新增，数据表，不含逻辑分支）。

**B. thinking 阶梯映射层（移植 model-thinking 语义）**

新增 `src/main/utils/aiRuntime/core/thinkingLadderCore.ts`：

```ts
import type { ReasoningEffortOption } from './reasoningConstants';

/** 阶梯档位（复用下游既有 ReasoningEffortOption，去掉 default/auto 等非 wire 值） */
export type ThinkingEffort = Exclude<ReasoningEffortOption, 'default' | 'auto' | 'none'>;
// = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh'

/** 规范顺序（最小→最大） */
export const THINKING_EFFORT_ORDER: readonly ThinkingEffort[] = [
  'minimal', 'low', 'medium', 'high', 'xhigh',
];

/** thinking 传输模式（对齐上游 ThinkingControlMode 的子集，不含封闭枚举） */
export type ThinkingControlMode =
  | 'effort'
  | 'budget'
  | 'google-level'
  | 'anthropic-adaptive'
  | 'anthropic-budget-effort';

/** 每模型 thinking 阶梯（纯数据，无 any） */
export interface ThinkingLadderConfig {
  mode: ThinkingControlMode;
  /** 可用档位（有序，非空；无阶梯的推理模型应省略本字段） */
  efforts: readonly ThinkingEffort[];
  /** 该模型被选中时的默认档 */
  defaultLevel?: ThinkingEffort;
  /** effort → wire 值重映射（缺省恒等） */
  effortMap?: Partial<Record<ThinkingEffort, string>>;
  /** 折叠变体的 effort → wire model id（含 "off"） */
  effortRouting?: Partial<Record<ThinkingEffort | 'off', string>>;
  /** budget 模式下每档 token 预算 */
  effortBudgets?: Partial<Record<ThinkingEffort, number>>;
  supportsDisplay?: boolean;
  prefixBinding?: boolean;
  suppressWhenOff?: boolean;
  requiresEffort?: boolean;
  /** 未验证阶梯（请求无 effort 时按非推理发） */
  unverified?: boolean;
}

/** 从模型目录解析可用档位；非推理/无阶梯返回空数组 */
export function getSupportedEfforts(ladder: ThinkingLadderConfig | undefined, reasoning: boolean): readonly ThinkingEffort[];

/** 钳制请求档到模型阶梯：先走 effortMap 别名，否则就近向下；非推理恒 undefined */
export function clampThinkingEffort(
  ladder: ThinkingLadderConfig | undefined,
  reasoning: boolean,
  requested: ThinkingEffort | 'off' | undefined,
): ThinkingEffort | undefined;

/** 解析实际 wire model id：effortRouting[effort??off] ?? requestModelId ?? id */
export function resolveWireModelId(input: {
  ladder?: ThinkingLadderConfig;
  requestModelId?: string;
  modelId: string;
}, effort: ThinkingEffort | 'off' | undefined): string;

/** requiresEffort 模型在无 effort 时的钳制目标 */
export function defaultSupportedEffort(ladder: ThinkingLadderConfig | undefined): ThinkingEffort | undefined;

/** 未验证阶梯的「中性视图」：请求不带 reasoning 字段 */
export function withoutUnverifiedThinking<T extends { reasoning?: boolean; thinking?: ThinkingLadderConfig }>(model: T): T;
```

- **全局档位桥接**：新增 `bridgeGlobalThinkingLevel(level: ThinkingLevel): ThinkingEffort | 'off' | 'auto'` 放同文件；`auto`/`off` 透传，`low/medium/high/max` 直映，`minimal/xhigh` 由阶梯层提供。保持 `coerceThinkingLevel` 现有 `minimal→low` 行为不变（旧设置读入兼容），仅模型选择面板按阶梯可用集渲染。
- **wire 映射**：`core/reasoning.ts`、`core/modelParameters.ts` 目前用 `reasoning_effort`/`thinking.budget_tokens`/`thinkingConfig` 分支。新增 `applyThinkingLadderToReasoningParams(input)`：以 `clampThinkingEffort` 结果驱动既有 `ReasoningParams`（`reasoningEffort`/`thinking`/`thinkingConfig`），**不改** 现有 provider 适配分支，只在入口做一次解析。`effortRouting` 结果供 `messageBuilder`/模型工厂在请求时替换 wire model id。

### 2.4 TDD 用例（新增 `core/thinkingLadderCore.test.ts`、`core/providerIdentityKeyCore.test.ts`）

1. `getSupportedEfforts`：`reasoning=false` 恒 `[]`；有 `thinking` 无 `efforts` 时 `[]`；正常返回有序档位。
2. `clampThinkingEffort`：命中直返；未命中且 `effortMap` 映射到可用 tier 返回别名；否则就近向下；低于最小档返回最小档；`reasoning=false` 返回 `undefined`。
3. `resolveWireModelId`：有 `effortRouting` 按 effort 取；`off` 走 `"off"` 键；无 routing 回退 `requestModelId ?? id`。
4. `defaultSupportedEffort`：按 `effortRouting` 匹配默认 wire id；无匹配回退最小档。
5. `withoutUnverifiedThinking`：`unverified` 时清空 thinking 且 `reasoning=false`；否则原样返回。
6. 身份键：同输入稳定；不同 account/baseUrl 不同键；尾斜杠/大小写归一同键；`parse` 往返一致。

---

## 3. 价格与能力（P1：长上下文分级 / serviceTierCost / 能力标志族）

### 3.1 上游真实实现

- `types.ts:1537 TokenCost`、`:1553 LongContextTokenCost`（`inputThreshold` + `inputThresholdInclusive`）、`:1560 PeakPricingWindow`、`:1567 EffectiveTokenCost`、`:1573 TimeBasedCost`、`:1587 ModelCost`（`longContext?`/`timeBased?`）、`:1593 PriorityLane`。
- `types.ts:1914 Model.serviceTierCost?: Partial<Record<"flex"|"priority"|"ultrafast", number>>`；`:1900 serviceTiers?: readonly string[]`。
- 能力标志（`types.ts` Model）：`supportsComputerUse`、`hostedImage`、`imageModel`、`webSearchModel`、`omitMaxOutputTokens`、`requiresGlyphTokenization`、`toolSchemasInContext`、`requiresToolResultImageHoisting`、`supportsAssistantPrefill`、`contextWindowAuthoritative`、`longContextWindowUncapped`、`maxContextWindow`、`pricingStatus`。
- `pricing.ts`：`dueDatedCard`、`dueEffectiveRate`、`datedCost`、`applyDueDatedCostCard`、`NO_RECURRING_TARIFF`、`EARLIEST_EFFECTIVE_FROM`。
- 测试：`test/long-context-pricing.test.ts`、`test/copilot-tier-cache-price.test.ts`。

### 3.2 下游现状与精确落点

- `discoveredModelMetadataCore.ts`：`DiscoveredModelPricing` 四腿（每百万），无长上下文/时间/服务档。`parsePricing` 支持 OpenRouter 按 token 报价换算每百万。
- `pricingCatalogCore.ts`：`PricingCard` 四腿、`LongContextPricingTier { inputThresholdTokens, inputThresholdInclusive?, ... }`、`PricingCatalogEntry`；`pricingCatalog.ts` 用 `resolveEffectivePricingCard` + `lookupDiscoveredPricing` 合并（目录→设置→未知）。
- `serviceTierRequestCore.ts`：`serviceTierCostMultiplier`（flex 0.5 / priority 2 / ultrafast 6 硬编码）、`serviceTierCostHint`、`resolveServiceTierForRequest`（支持 `advertisedTiers`/`modelSupportsUltrafast`）。
- `core/types.ts ModelCapabilities`：已有 `contextWindow/supportsTools/supportsReasoning/supportsVision/temperatureRange/supportsTopP/supportsTopK/maxOutputTokens/requiresReasoningContent*…`，**无** 上述 catalog 能力族。
- `ide/stats/costDashboardTypes.ts`：`CostDashboardPricingRow` 只有四腿单价 + `source`；`CostMoneyBuckets` 四腿金额。

### 3.3 设计

**A. 目录元数据扩展（向后兼容）**

扩展 `discoveredModelMetadataCore.ts`：

```ts
export interface DiscoveredLongContextTier {
  inputThreshold: number;
  inputThresholdInclusive?: boolean;
  inputPerMillion: number;
  outputPerMillion: number;
  cacheReadPerMillion?: number;
  cacheWritePerMillion?: number;
}

export interface DiscoveredServiceTierCost {
  flex?: number;
  priority?: number;
  ultrafast?: number;
}

export interface DiscoveredCapabilityFlags {
  supportsComputerUse?: boolean;
  hostedImage?: boolean;
  imageModel?: string;
  webSearchModel?: string;
  omitMaxOutputTokens?: boolean;
  requiresGlyphTokenization?: boolean;
  toolSchemasInContext?: boolean;
  requiresToolResultImageHoisting?: boolean;
  supportsAssistantPrefill?: boolean;
}

export interface DiscoveredModelMetadata {
  contextWindow?: number;
  maxOutputTokens?: number;
  maxContextWindow?: number;
  contextWindowAuthoritative?: boolean;
  longContextWindowUncapped?: boolean;
  supportsVision?: boolean;
  supportsReasoning?: boolean;
  supportsTools?: boolean;
  pricing?: DiscoveredModelPricing;
  /** 长上下文分级价（有可靠数据才登记） */
  longContext?: DiscoveredLongContextTier;
  /** 服务档成本倍率（catalog 声明，覆盖 API 默认） */
  serviceTierCost?: DiscoveredServiceTierCost;
  /** 全零价卡语义 */
  pricingStatus?: 'free' | 'included' | 'variable' | 'unknown';
  /** 能力标志族（缺省未知，不产生键） */
  flags?: DiscoveredCapabilityFlags;
  /** 每模型 thinking 阶梯（见 §2） */
  thinking?: ThinkingLadderConfig;
}
```

- `parseDiscoveredModelMetadata` / `normalizeDiscoveredModelMetadata` / `mergeDiscoveredModelMetadata` 逐字段扩展：**新增字段一律可选、缺省不产键**，旧缓存（无这些字段）照常解析。`merge` 对子对象做浅合并（`longContext`/`serviceTierCost`/`flags`/`thinking` 按子字段 merge）。
- `pricingCatalogCore` 现有 `LongContextPricingTier` 与上游 `LongContextTokenCost` 对齐：字段语义保持下游命名，新增从 `DiscoveredLongContextTier` 的转换函数 `toPricingLongContextTier(discovered)`。`resolveEffectivePricingCard` 已按 inputTokens 选档，只需接入目录来源。
- `CostDashboardPricingRow` 可追加 `serviceTierCost?: DiscoveredServiceTierCost`，成本核算在 `computeEventCost` 侧乘 `serviceTierCostMultiplier(tier, overrides)`。

**B. serviceTierCost 覆盖**

改造 `serviceTierRequestCore.ts`（保持现有导出签名不破坏，新增可选参数对象入参）：

```ts
export interface ServiceTierCostSource {
  /** catalog/模型声明的倍率覆盖 */
  overrides?: Partial<Record<'flex' | 'priority' | 'ultrafast', number>>;
}

/** 倍率解析：overrides 命中优先，否则回落 API 默认 0.5/2/6/1 */
export function serviceTierCostMultiplierWithSource(
  tier: ServiceTier | undefined,
  source?: ServiceTierCostSource,
): number;
```

- 兼容：原 `serviceTierCostMultiplier(tier)` 保留（内部调用新函数不传 source），现有调用点无需改；需要 catalog 精度的成本路径逐步改用新函数。
- `resolveServiceTierForRequest` 增加可选 `advertisedTiers` 已存在；补充 `serviceTierCost` 字段随决策返回（`ServiceTierRequestDecision.costMultiplier` 已存在，仅改为可传 source）。

**C. 能力标志族落点**

- 扩展 `core/types.ts ModelCapabilities`（可选字段）与 `core/modelCapabilities.ts` 的 `ThinkingPresenceCapabilities` 映射；`modelFactory` 从目录 `flags` 注入。
- 新增 `capabilityFlagsCore.ts`（纯函数）：`resolveCapabilityFlags(input: { discovered?: DiscoveredCapabilityFlags; fallback?: DiscoveredCapabilityFlags }): DiscoveredCapabilityFlags`，逐字段「发现值优先，回落默认」，默认值语义写死为显式常量表（避免正则猜测扩散）。

### 3.4 TDD 用例

1. `discoveredModelMetadataCore`：解析长上下文/服务档/能力标志；非法腿丢弃；`normalize` 旧缓存返回 `undefined` 不崩；`merge` 子字段深合并、fresh 覆盖 previous。
2. `pricingCatalogCore`：`toPricingLongContextTier` 往返；`resolveEffectivePricingCard` 在阈值上/下选对档（含 inclusive 边界）。
3. `serviceTierCostMultiplierWithSource`：overrides 优先、缺省回落、非法值回落。
4. `resolveCapabilityFlags`：发现值优先、缺省回落、全空返回空对象。

---

## 4. SQLite（P0-12：幂等 schema 原语 + 有界 BUSY 重试）

### 4.1 上游真实实现

- `utils/src/sqlite.ts`：`initializeSqliteSchema(db, apply)` —— 已在事务中直接 `apply`；否则先 `PRAGMA query_only=ON` + `BEGIN` 只读跑幂等 apply，仅当抛 `SQLITE_READONLY` 才 `BEGIN IMMEDIATE` 重跑（写锁经 busy handler 等待）；恢复原 `query_only` 值。
- `initializeSqliteConnection(dbPath, {db, identity}, initialize)` —— 有界 BUSY 重试（4 次、100ms 指数）、`sqliteFileIdentity`（`dev:ino:birthtimeMs`）前后校验，文件被替换返回 `undefined`，绝不隔离活动库。
- `openSqliteDatabase` / `openWithBusyRetries`：打开前 `PRAGMA busy_timeout`，BUSY 重试；损坏隔离与 `registerSqliteQuarantineRelease`。
- 测试：`test/sqlite-schema.test.ts`、`test/sqlite.test.ts`。

### 4.2 下游现状与精确落点

- `src/main/utils/sqlite3/sqliteConnectionPragmas.ts`：`busy_timeout=10000` + WAL/NORMAL/foreign_keys，`createSqliteAfterCreate` 供连接池逐连接应用；**无** query_only 只读快路径、无显式有界重试语义。
- `src/main/utils/sqlite3/knex.ts`：`DatabaseService`（knex）有 `hasTable`/`hasColumn`/`alterTable`/`createTable`/`transaction`/`createIndex`，迁移靠调用方串联，无「最新 schema 零写」。
- `src/main/utils/sqlite3/sqliteKnexCore.ts`：纯逻辑（建索引语句、keyset、分页），可作为 `apply` 的语句供给。
- `src/main/utils/openclaw/utils/openclaw-auth-sqlite.ts`：better-sqlite3，`PRAGMA user_version` + `ensureDatabaseSchema`，`busy_timeout=5000`。这是原生 better-sqlite3 的典型落点。
- `aiRuntime/ide/stats/statsStoreLock.ts` 是 **JSONL 文件锁**，非 SQLite；与本卡无直接冲突，但「有界重试 + 陈旧回收」语义可共享。

### 4.3 设计（适配 better-sqlite3，不搬 Bun API）

新增 `src/main/utils/sqlite3/sqliteSchemaCore.ts`（纯语义核心，单独可测）：

```ts
/** better-sqlite3 最小能力面（pragma + exec + transaction + inTransaction） */
export interface SqliteExecConnection {
  readonly inTransaction: boolean;
  exec(sql: string): unknown;
  pragma(source: string): unknown;
  transaction<T>(fn: () => T): () => T;
}

/** BUSY 重试策略（可注入时钟/休眠，便于确定性测试） */
export interface SqliteBusyRetryPolicy {
  maxAttempts?: number; // 缺省 4
  baseDelayMs?: number; // 缺省 100
  sleep?: (ms: number) => Promise<void>;
}

/** 判断是否 BUSY（SQLITE_BUSY* 家族） */
export function isSqliteBusyError(error: unknown): boolean;
/** 判断是否 query_only 触发的 SQLITE_READONLY */
export function isSqliteReadOnlyError(error: unknown): boolean;

/** 幂等 schema 升级：最新 schema 时零写入、不抢写锁；需写才 BEGIN IMMEDIATE */
export function initializeSqliteSchema(connection: SqliteExecConnection, apply: () => void): void;

/** 文件身份（dev:ino:birthtimeMs；无文件 null；stat 失败 undefined） */
export type SqliteFileIdentity = string | null | undefined;
export function sqliteFileIdentity(dbPath: string): SqliteFileIdentity;

/** 连接初始化（有界 BUSY 重试）；文件被替换返回 undefined */
export async function initializeSqliteConnection<T>(input: {
  dbPath: string;
  identity: SqliteFileIdentity;
  /** 打开/复用连接（由调用方提供，避免核心耦合驱动） */
  getConnection: () => SqliteExecConnection;
  initialize: (connection: SqliteExecConnection) => T | Promise<T>;
  policy?: SqliteBusyRetryPolicy;
}): Promise<T | undefined>;
```

- **与 knex 的集成**：knex 层无法直接拿 better-sqlite3 句柄，因此新增两条路径：
  1. 原生 better-sqlite3 落点（`openclaw-auth-sqlite` 等）直接用 `initializeSqliteSchema`，`apply` 内部用 `db.exec(CREATE ... IF NOT EXISTS)` + 读 `PRAGMA user_version`；
  2. knex 落点新增 `sqlite3/knexSchemaInit.ts`：`initializeKnexSchema(db, apply, schemaVersion)`，用 `db.transaction` + `hasTable`/`hasColumn` 幂等 apply，读写版本存在 `schema_meta` 表（不依赖 query_only，因为 knex 统一走写事务；但保留「版本未变直接返回、不进事务」的快路径）。
- **文件替换检测**：`initializeSqliteConnection` 只做「打开后 identity 与调用方持有 identity 对比」，不搬上游损坏隔离（下游 `openclaw` 已有自己的恢复策略，避免重复）。
- **兼容**：`sqliteConnectionPragmas` 不动；新原语作为可选迁移入口，逐步替换手写迁移，不强制一次性切换。

### 4.4 TDD 用例（新增 `sqlite3/__tests__/sqliteSchemaCore.test.ts`、`sqlite3/__tests__/sqliteBusyRetry.test.ts`）

1. `initializeSqliteSchema`：schema 已最新（apply 只读 no-op）时**零写锁**、`query_only` 恢复原值。
2. apply 抛 `SQLITE_READONLY` 时升级到 `BEGIN IMMEDIATE` 并成功；已在事务中直接 apply。
3. `isSqliteBusyError`/`isSqliteReadOnlyError`：识别 `SQLITE_BUSY`/`SQLITE_BUSY_SNAPSHOT`/`SQLITE_BUSY_TIMEOUT`、`SQLITE_READONLY`。
4. `initializeSqliteConnection`：模拟 BUSY 两次后成功（休眠序列 100/200ms）；重试耗尽抛错；文件 identity 变化返回 `undefined`。
5. `sqliteFileIdentity`：不存在 null；stat 失败 undefined（可注入）。

---

## 5. stats + credits（P1）

### 5.1 上游真实实现

- `stats/src/db.ts:199 initDb`：`await fs.mkdir` 后**二次判空**（`if (db) return db`）防并发重复打开泄漏。
- `db.ts:460 tool_approvals` 表（`(session_file, tool_call_id)` 主键 `WITHOUT ROWID` + 3 索引）；`parser.ts:159 extractToolApproval` 解析 `tool_approval_requested/resolved`，按 `(sessionFile, toolCallId)` 合并字段（跨增量 sync）；`TOOL_APPROVALS_BACKFILL_KEY`。
- `messages.aiu_nano REAL`（`NULL=未知≠0`），贯穿 rollup/`AggregatedStats.totalAiuNano`/`ProviderAggregate`；`shared-types.ts:42`。
- `live.ts`：`WATCH_MAX_WAIT_MS=5000`（debounce 永不 settle 时兜底）、full-sync 结束才排下一次（`#scheduleFullSync` 在 `finally`）、`WATCH_DEBOUNCE_MS=800`、`VERSION_THROTTLE_MS=1000`、`SYNCING_VERSION_THROTTLE_MS=15000`、`SYNC_RETRY_MS=10000`；watcher `error` 对 `EACCES/EPERM` 跳过且保留其余。
- `wire/src/relay-retry.ts`：`RelayRetry` —— 1s 起、30s 封顶、±25% 抖动、`pending`/`clear`。
- 测试：`stats/test/{tool-approvals,ai-credits,dashboard-schema-migration,live-full-sync-schedule,live-watcher}.test.ts`。

### 5.2 下游现状与精确落点

- 下游 stats 是 **JSONL 账本 + rollup**：`usageJournalStore.ts`（`withStatsStoreLock` 跨进程写锁、`ensureTrailingNewline`、损坏行跳过）、`usageJournalCore.ts`、`usageRollupStore.ts`、`costDashboard*`、`discoveredPricingRegistry.ts`，**无 SQLite、无 tool_approvals、无 aiu_nano**。
- `statsStoreLock.ts` 已有有界等待（`timeoutMs`/`staleMs`/`pollMs`）但**没有** live 的 `maxWait` 兜底与 full-sync 重排；`liveVersionThrottle.ts` 有 1s 节流（可注入 `now`/`schedule`），无 syncing 期 15s 降频。
- `usageStatsPush.ts` / `statsRangeClient.ts`：推送/拉取，无 max-wait。
- `collab/relayClientCore.ts`：`RELAY_RECONNECT_BASE_MS=500`、`RELAY_RECONNECT_MAX_MS=15000`、`scheduleReconnect` 指数无抖动、`reconnectTimer`/`reconnectAttempts` 已内联（未抽共享原语）。
- 事件模型：`IdeUsageEvent`（`chat/usageStatsService.ts:72`）四腿 token + `cacheRead/cacheWrite/contextTokens`，**无 aiu**。`CostDashboardTypes` 无 aiu。
- Retry-After：`core/retryAfterCore.ts` 已覆盖 header 五源 + body 绝对戳（中文 `将在…重置`），但**未覆盖** RFC 9110 的 asctime/RFC850 HTTP-date、`retry-after-ms`/标签化 body 值、`rests until`、负值钳制。

### 5.3 设计

**A. 并发初始化（对应 `initDb`）**

下游无 SQLite stats，但有多实例单例：`getUsageJournalStore` 已有 `storeRegistry` 去重。对 rollup/服务层新增统一异步单例工具 `ide/stats/statsSingletonCore.ts`：

```ts
/** 惰性异步单例（并发安全）：首次初始化 promise，失败清空可重试 */
export interface AsyncSingleton<T> {
  get(): Promise<T>;
  /** 测试注入/重置 */
  reset(): void;
}
export function createAsyncSingleton<T>(factory: () => Promise<T>): AsyncSingleton<T>;
```

- 语义：`get()` 缓存 in-flight promise；factory 失败时清空并抛出；二次 mkdir 类延迟不再重复打开。用于 `usageJournalService`、`usageRollupService`、`statsQueryWorkerClient` 的连接/初始化。

**B. 审批表 + AI credits（JSONL 账本扩展，不引入 SQLite）**

- `usageJournalCore.ts` 记录扩展（可选）：
  ```ts
  export interface UsageJournalApprovalFields {
    toolApprovals?: readonly ToolApprovalRecord[];
  }
  export interface ToolApprovalRecord {
    toolCallId: string;
    parentToolCallId?: string;
    toolName: string;
    approvalMode?: string;
    requestedAt?: number;
    requestReason?: string;
    approved?: boolean;
    resolvedAt?: number;
    resolveReason?: string;
    sessionFile: string;
    folder: string;
  }
  ```
- 合并规则（纯核心 `ide/stats/toolApprovalMergeCore.ts`）：按 `(sessionFile, toolCallId)` 合并，`requested` 与 `resolved` 分段可落在不同记录，字段「后到非空覆盖，空保留」——精确对齐上游 `parser.ts:876` 合并语义。
- **AI credits**：`usageJournalCore` 记录新增 `aiuNano?: number`（**缺省不产生键**）；聚合 `usageJournalAggregate` / `usageRollupCore` / `costDashboard` 传播 `aiuNano: number | null`（**NULL/缺省 = 未知，必须与 0 区分**）：
  - `totalAiuNano`（区间无任何上报 → `null`，UI 显示 `-`）；
  - `CostDashboardRow.aiuNano?: number`（有上报才出现），`CostDashboardProviderRow` 同理。
- 迁移：旧账本无字段，解析时缺失保留 `undefined`；聚合层 `null` 当未知，**不做 0 兜底**。

**C. live 稳健性（移植语义到下游 push 管线）**

- `liveVersionThrottle.ts` 扩展：
  - 新增 `maxWaitMs`（缺省 5000）：节流窗口内若持续请求，max-wait 到点强制 bump；
  - 新增 `syncingThrottleMs`（缺省 15000）：`phase==='syncing'` 时降频；
  - 依赖保持可注入（`now`/`schedule`），新增单测覆盖「持续请求不饿死」。
- `usageStatsPush.ts` / `statsQueryWorkerClient.ts`：full-sync 改为「结束后再排下一次」（链式调度），不可读 session 文件按错误 `code`（`EACCES`/`EPERM`/`ENOENT`）跳过并 warn，保留 `replayPending`；错误对象透传 `code`。

**D. relay 共享重连退避**

新增 `ide/collab/relayRetryCore.ts`（移植 `RelayRetry` 语义，下游 `setTimeout` 类型）：

```ts
export interface RelayRetryDeps {
  setTimeout: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeout: (handle: ReturnType<typeof setTimeout>) => void;
  random?: () => number; // 注入便于确定性测试
  baseMs?: number; // 缺省 1000
  maxMs?: number; // 缺省 30000
}
export class RelayRetry {
  constructor(deps?: Partial<RelayRetryDeps>);
  get pending(): boolean;
  schedule(attempt: number, retry: () => void, maxMs?: number): void;
  clear(): void;
}
```

- `relayClientCore.ts` 的 `scheduleReconnect`/`clearReconnectTimer` 改为委托 `RelayRetry`：**基址从 500ms → 1000ms、加 ±25% 抖动、封顶 30s**（下游现 500/15000，需在迁移说明中标注行为变化）；`closed=true` 时 `clear()`，主动关闭立即取消。

**E. Retry-After 解析增强**

扩展 `core/retryAfterCore.ts`：
- `parseRetryAfterHeader` 增加 RFC 9110 HTTP-date 三式：IMF-fixdate / RFC 850 / asctime（无时区按 `GMT` 追加），复用 `Date.parse` 失败回退；
- 新增 body 解析：`retry-after-ms` 数值、`"retry-after": "<value>"` 标签化、ISO-8601、`rests until <ISO>`（现只 `will reset at`/中文）；
- 所有来源负值/已过期钳制为 `undefined`（沿用现有「>0 才返回」口径）；保留 `getRetryAfterMsFromHeaders` 取最大值。

### 5.4 TDD 用例

1. `createAsyncSingleton`：并发 3 次 `get()` 只调 factory 1 次；factory reject 后下次可重试。
2. `toolApprovalMergeCore`：requested 记录先到、resolved 后到按 `(sessionFile,toolCallId)` 合并；跨批次合并；空字段不覆盖。
3. aiu：`undefined` 聚合出 `null`；有 `aiuNano=0` 时结果为 `0`（不等于 `null`）；混合区间 `null` 与数值分别保留。
4. `liveVersionThrottle`：持续 `request()` 在 `maxWaitMs` 内强制 bump 一次；`syncing` 期降频；`dispose` 清定时器。
5. `RelayRetry`：`schedule` 退避 1s→2s→…→30s 封顶；抖动在 ±25%；`clear()` 后 `pending=false` 且回调不触发；重复 `schedule` 不叠加。
6. `retryAfterCore`：IMF-fixdate/RFC850/asctime（无时区按 GMT）/ISO/`retry-after-ms`/标签化 body/`rests until`；负值与过期返回 `undefined`。

---

## 6. ai 增量（P1：缓存 usage / thinking duration / onDiscardedAttempt / overflow / 模型级限流）

### 6.1 上游真实实现

- usage 缓存：Responses/Codex 解析 `input_tokens_details.cached_tokens`（读）与 `cache_write_tokens_details` TTL 桶（写），不再置 `undefined`（#20955）。
- Thinking 块 `duration`：`types.ts:996 ThinkingContent.duration?`（thinking_start→thinking_end，落盘保留）；`AssistantMessage.duration/ttft`（`types.ts:1534/1535`）。
- `onDiscardedAttempt`：`utils/empty-completion-retry.ts:64` 回调签名 `(message, reason: "empty-completion"|"provider-error") => void`；`:200` 仅当 `usage.totalTokens>0 || usage.aiu !== undefined` 才回调（无 token 无费用省略）。
- overflow 按码：`error/flags.ts:132 CONTEXT_OVERFLOW_CODE_PATTERN = /^(context_length_exceeded|context_window_exceeded|model_context_window_exceeded)$/`，码命中即 overflow（无需文案）；`Flag.ContextOverflow`。
- 模型级限流：`error/finalize.ts:37 modelScoped`、`error/rate-limit.ts isModelScopedLimit`；`#21057` 每模型块只锁该模型。
- 测试：`ai/test/context-overflow.test.ts`、`overflow-utils.test.ts`、`rate-limit-utils.test.ts`、`devin-model-rate-limit.test.ts`。

### 6.2 下游现状与精确落点

- `core/usageObserver.ts`：`extractStepUsage` 已从 AI SDK `inputTokenDetails.cacheReadTokens/cacheWriteTokens` 提取 cached/cachedWrite；**但** `nativeResponsesSseParser.ts`/`nativeResponsesLanguageModel.ts` 的 Responses 路径把 `cacheRead/cacheWrite` 置 `undefined`（05 报告已验证）。`AccumulatedUsage` 无 aiu。
- `core/reasoningTiming.ts`：`ReasoningTimingTracker` 仅测「reasoning 段总时长」`reasoningDurationMs`（**未接入生产持久化**），无块级 `duration`；`ide/chat/contextEntries/messageBlocks.ts` 无 `ThinkingContent.duration`。
- `core/emptyCompletionRetryCore.ts`：有 `shouldRetryEmptyCompletion` 与 `PreOutputEventBuffer`，**无** `onDiscardedAttempt` 回调与「丢弃尝试计费」。
- `core/llmErrorClassifyCore.ts:354 decideTransportRetry`：有传输/配额/429 分类，**无 overflow 按码分类**；overflow 兜底分散在 `chat/contextOverflowFallbackCore.ts`、`runtimes/dsh/dshSessionMaintenance.ts`（文本匹配）。
- `core/accountPoolCore.ts` / `accountPoolPolicy.ts`：无 model-scoped 限流维度。

### 6.3 设计

**A. 缓存 usage（Responses 路径）**

- `nativeResponsesSseParser.ts`/`nativeResponsesLanguageModel.ts`：解析 `input_tokens_details.cached_tokens` → `cacheRead`；`cache_write_tokens_details`（含 TTL 桶）求和 → `cacheWrite`，不再置 `undefined`。统一经 `core/usageObserver.ts` 的 `AccumulatedUsage`（已有 `cachedTokens`/`cachedWriteTokens`），避免双路径契约分裂（05 报告风险点 1）。新增可选 `aiuNano?: number` 到 `AccumulatedUsage`（缺省不产生），供 credits 上报。

**B. thinking duration（块级）**

- `core/reasoningTiming.ts` 新增逐块计时器（不改现有段级 API）：
  ```ts
  export interface ThinkingBlockTiming {
    startedAt: number;
    endedAt?: number;
    durationMs?: number;
  }
  /** 逐块计时：thinking_start 开、thinking_end 关；未关闭不定 duration */
  export function createThinkingBlockTimer(now?: () => number): {
    start(blockId: string): void;
    end(blockId: string, nowMs?: number): number | undefined;
  };
  ```
- `ide/chat/contextEntries/messageBlocks.ts` 的 `ThinkingContentBlock` 增 `duration?: number`；流消费处（`chatStreamAdapter`/`nativeLanguageModel` 的 thinking_start/end）写入；会话持久化随消息落盘，重载读持久值，缺失回退实时 `reasoningDurationMs`。语义与现有 `reasoningDurationMs` 分离（前者块级、后者段级总时长）。

**C. onDiscardedAttempt**

- `core/emptyCompletionRetryCore.ts` 扩展：
  ```ts
  export type DiscardedAttemptReason = 'empty-completion' | 'provider-error';
  export interface DiscardedAttemptAccounting {
    usage?: { totalTokens?: number; aiuNano?: number };
  }
  /** 丢弃前是否值得上报（无 token 且无费用 → 不上报） */
  export function shouldReportDiscardedAttempt(usage: DiscardedAttemptAccounting | undefined): boolean;
  export type OnDiscardedAttempt = (
    message: { usage?: DiscardedAttemptAccounting },
    reason: DiscardedAttemptReason,
  ) => void;
  ```
- 重试执行处（`llmTransportCore.ts`/空完成重试调用点）在 wait 之后、`continue` 之前调用回调，接入 `usageObserver` 累加与日志；回调异常吞掉（不得失败主请求）。

**D. overflow 按码**

- `core/llmErrorClassifyCore.ts`：在 `decideTransportRetry` 的额度/认证之后、传输匹配之前插入 overflow 判定：
  - 新增 `CONTEXT_OVERFLOW_CODE_PATTERN`（复用上游三码），扫描 `error.code`/`error.type` 及 cause 链；
  - 命中返回 `{ retryable: false, reason: 'context-overflow' }`（`TransportRetryDecision.reason` 联合扩展）；文本兜底继续复用 `contextOverflowFallbackCore`，但 core 分类器以码为准，排除 429/402（额度/计费墙已在前置分支拦截）。
  - 新增 `TransportRetryDecision.reason` 联合成员 `'context-overflow'`（向后兼容：新增成员不破坏既有 switch，需补 default）。

**E. 模型级限流**

- `core/accountPoolPolicy.ts`/`accountPoolCore.ts`：限流块增加 `modelId?: string` 维度：
  ```ts
  export interface RateLimitBlockScope {
    accountKey: string;
    /** 缺省=整登录；有值=仅该模型 */
    modelId?: string;
  }
  export function isAccountBlockedForModel(blocks: readonly RateLimitBlockScope[], input: { accountKey: string; modelId?: string }): boolean;
  ```
- 语义：模型级块只匹配同 `modelId`；账户级块匹配全部。配额/计费墙仍整登录（对齐上游「每模型块只锁该模型，配额仍账户级」）。`isModelScopedLimit` 的判定逻辑放 `llmErrorClassifyCore` 旁（按文案/码识别）。

### 6.4 TDD 用例

1. `nativeResponsesSseParser`：仅报 `cache_write_tokens_details` TTL 桶时 `cacheWrite>0`、`cacheRead` 正确；同时报读/写均非 0。
2. `createThinkingBlockTimer`：`start→end` 得到正 duration；未 end 不产 duration；多块互不干扰。
3. `shouldReportDiscardedAttempt`：无 token 无费用 false；有 `totalTokens>0` true；有 `aiuNano=0` true（AIU 存在即上报）。
4. `decideTransportRetry`：错误码 `context_length_exceeded`/`model_context_window_exceeded` → `retryable=false, reason='context-overflow'`；429 仍走限流；cause 链包裹仍识别。
5. `isAccountBlockedForModel`：模型级块只锁该模型；账户级块全锁；不同模型不受模型级块影响。

---

## 7. 接口清单（新增/扩展汇总，均无 any）

| 文件 | 变更 | 说明 |
|---|---|---|
| `core/providerIdentityKeyCore.ts`（新） | `ProviderIdentityInput` / `deriveProviderIdentityKey` / `parseProviderIdentityKey` | 开放字符串身份键 |
| `core/providerPresetRegistry.ts`（新） | provider 预设数据表 | UI 枚举 → 身份前缀映射 |
| `core/thinkingLadderCore.ts`（新） | `ThinkingLadderConfig` + clamp/routing/map | 每模型阶梯映射层 |
| `core/reasoningConstants.ts` | 复用 `ReasoningEffortOption` | 不改 |
| `aiHelper/ai/provider/discoveredModelMetadataCore.ts` | 扩展 `DiscoveredModelMetadata` | 长上下文/服务档/能力/thinking |
| `core/serviceTierRequestCore.ts` | `serviceTierCostMultiplierWithSource` | catalog 倍率覆盖 |
| `core/types.ts` + `modelCapabilities.ts` | `ModelCapabilities` 可选能力族 | 能力标志落点 |
| `sqlite3/sqliteSchemaCore.ts`（新） | `initializeSqliteSchema` / `initializeSqliteConnection` / identity | 幂等 schema + 有界 BUSY |
| `sqlite3/knexSchemaInit.ts`（新） | `initializeKnexSchema` | knex 迁移快路径 |
| `ide/stats/statsSingletonCore.ts`（新） | `createAsyncSingleton` | 并发初始化 |
| `ide/stats/toolApprovalMergeCore.ts`（新） | `ToolApprovalRecord` 合并 | 审批数据面 |
| `ide/stats/usageJournalCore.ts` | `aiuNano?` / 审批字段 | credits + 审批 |
| `ide/stats/costDashboardTypes.ts` | `aiuNano?: number \| null` | NULL≠0 |
| `ide/stats/liveVersionThrottle.ts` | `maxWaitMs`/`syncingThrottleMs` | live 稳健性 |
| `ide/collab/relayRetryCore.ts`（新） | `RelayRetry` | 共享重连退避 |
| `core/retryAfterCore.ts` | HTTP-date/body 扩展 | Retry-After |
| `core/usageObserver.ts` | `aiuNano?` | 缓存 usage/credits |
| `core/reasoningTiming.ts` | `createThinkingBlockTimer` | 块级 duration |
| `core/emptyCompletionRetryCore.ts` | `onDiscardedAttempt`/`shouldReportDiscardedAttempt` | 丢弃重试计费 |
| `core/llmErrorClassifyCore.ts` | overflow 按码 | 错误分类 |
| `core/accountPoolPolicy.ts` | `RateLimitBlockScope` | 模型级限流 |
| `renderer/.../yuna/types/codeCli.ts` | `ModelCapability`/`ModelCatalogItem` 扩展 | 契约面 |
| `renderer/.../yuna/types/ipcTypes.ts` | 阶梯可用集（不删旧六档） | UI 契约 |

---

## 8. TDD 总量与执行顺序

- 纯核心单测合计约 **30–34 条**（§2.4 6 条、§3.4 4 条、§4.4 9 条、§5.4 10 条、§6.4 5 条）。
- 推荐落地顺序（先纯函数、后接线、每步先红后绿）：
  1. §2 `thinkingLadderCore` + `providerIdentityKeyCore`（无 IO，最低风险）；
  2. §3 `discoveredModelMetadataCore` 扩展 + `serviceTierCostMultiplierWithSource` + `resolveCapabilityFlags`；
  3. §4 `sqliteSchemaCore` + `knexSchemaInit`；
  4. §5 `statsSingletonCore` → `toolApprovalMergeCore` → aiu 聚合 → live throttle → `RelayRetry` → `retryAfterCore`；
  5. §6 `usageObserver`/`reasoningTiming`/`emptyCompletionRetryCore`/`llmErrorClassifyCore`/`accountPoolPolicy`。
- 每步完成后按项目强制 `jest` 跑对应测试文件 + `tsc`/eslint 仅检查改动文件。

---

## 9. 风险与未决

1. **上游封闭枚举 vs 下游开放键**：本方案以「开放身份键 + 保留 UI 枚举」并存，避免一次性重构 `PROVIDER_TYPES` 消费面；风险是两套标识并存造成认知负担，需在 `providerPresetRegistry` 建立唯一映射文档。
2. **thinking 双语义**：现有 `reasoningDurationMs`（段级）与新 `ThinkingContent.duration`（块级）语义不同，勿混用命名（05 报告已提示）；持久化路径需同时保留两者，UI 读取时明确来源。
3. **usage 双路径**：`usageObserver`（AI SDK 嵌套 details）与 `nativeResponses*`（原生 SSE）两条 usage 契约需先统一到 `AccumulatedUsage` 再改，否则 Responses 主路径回归；建议先加契约测试锁死。
4. **knex 无 query_only 快路径**：knex 统一走写事务，`initializeKnexSchema` 只能以「版本号未变直接返回」近似「零写」，无法获得 SQLite 层真正的只读事务；需在文档中标注语义差异，避免误以为等价上游 `initializeSqliteSchema`。
5. **relay 退避参数变化**：下游现 500ms/15s → 改用 1s/30s + 抖动，可能改变弱网重连体感；需在验证阶段实测断线重连次数与恢复时延，必要时保留可配置。
6. **aiu NULL≠0**：聚合层若任何一处用 `?? 0` 兜底即破坏口径（UI 会出现「0 credits」而非「-」）；需在 `usageJournalAggregate`、`usageRollupCore`、`costDashboardCore` 三处统一 `null` 语义并加断言。
7. **未验证**：本轮未运行 pnpm/build/test；所有「可通过」结论基于源码与既有测试文件名推断，落地前须以 Jest 全量补跑，并实机核对 yuna 设置面板（thinking 阶梯可用集/长上下文/服务档）明暗两套主题视觉与文字间距。
