# Phase 11 · 轨道 06 · packages/catalog + packages/omptype 只读分析

> 上游 `D:\code\oh-my-pi` HEAD `2c974c4c`（19.4.1），基线 `0ba99d7b35`（19.2.1），3560 commits，其中触碰本轨范围 221 commits（409 files, +24029 / -50677）。
> 下游 `D:\code\me\yuan-platform`。本文件只读分析，未运行 pnpm/build/test。

## 范围与方法

- 上游范围：`packages/catalog`（553 文件，源码 105 ts）全量 + `packages/omptype`（src/test/bench/CHANGELOG）全量。
- 方法：git diff name-status + CHANGELOG（19.2.1→19.4.1/Unreleased）+ 关键源码（`types.ts` / `model-catalog-format.ts` / `build.ts` / `compat/axes.ts` / `compat/types.ts` / `identity/*` / `provider-models/*` / `model-thinking.ts` / `thinking-capability.ts`）。
- 下游现状：rg `catalog|models.json|providerModelCatalog|ModelCatalog|ThinkingConfig|providerId`，重点 `src/main/utils/aiHelper/ai/provider/*`、`src/main/utils/aiRuntime/core/*`、`src/shared/types/codeCli.ts`、`src/renderer/packages/ide/src/features/yuna/**`。
- 结论前提：**下游并未直接依赖 `@oh-my-pi/catalog` 或 `@oh-my-pi/omptype`**（package.json 仅 zod ^4.6.7）。下游自带 provider 发现目录 + 启发式能力推断 + 588B 级本地 `assets/models.json` 桩（单条 deepseek 模型），与上游 1.29MB 编译目录是两套体系。

## 改动概览

**catalog 结构性改动**
- 模型 schema（`types.ts:1659` `Model`，约 80+ 字段）：新增 `identity: ModelIdentity`（`compat/types.ts:798` class/family/revision/effort/thinkingVariant/logicalId）、`kind/kindConfig`（image/tts/stt/embedding/rerank/video）、`requestModelId`、`priorityLane`、`serviceTiers`、`serviceTierCost`、`reasoningMode`、`accountAccess`、`remoteCompaction`、`applyPatchToolType`、`editPromptVariant`、`webSearchModel`/`imageModel`/`hostedImage`、`omitMaxOutputTokens`、`contextWindowAuthoritative`、`supportsComputerUse`、`requiresGlyphTokenization` 等。
- thinking/binding（`types.ts:149` `ThinkingConfig`）：`mode`（effort/budget/google-level/anthropic-adaptive/anthropic-budget-effort）+ `efforts[]` + `defaultLevel` + `effortMap` + `effortRouting` + `effortBudgets` + `supportsDisplay` + `prefixBinding` + `suppressWhenOff` + `requiresEffort` + `unverified`。
- 轴系统（`compat/axes.ts:101` `AXES`）：catalog 轴 82 个、thinking 轴 11 个（`thinking-efforts/effort-map/effort-budgets/default-level/prefix-binding/requires-effort/suppress-when-off/supports-display/upgrade-neutral/unverified` + `mode`）、wire 轴 1 个；由 KDL → `compat/rules.json`（564KB）+ `models.json` 编译生成（`scripts/generate-models.ts`/`compile-compat.ts`）。
- 发现描述符（`provider-models/descriptor-types.ts` `ProviderDescriptor`/`CatalogProviderDescriptor`）+ 新 `advertised-reasoning.ts` `AdvertisedReasoning`（none/native/ladder，含 acceptsNone/effortMap/requiresEffort）。
- 价格：`ModelCost` 含 longContext tier / peak window（`PeakPricingWindow`）/ `TimeBasedCost` / `serviceTierCost` / `PriorityLane` / dated cards / `pricingStatus`（fixed/free/included/variable/unknown）。

**omptype 改动（范围内仅 Unreleased 一条 + 一条修复）**
- Changed：JSON Schema 发射将无描述的纯字面量 union 成员折叠为单个 `enum` 分支（有描述的保留 `const`）。
- Fixed：draft-07 导出保留含 schema 关键字字面量的属性名与默认值。
- 注意：`fromJsonSchema`（18.17.0）、`withJsonSchema`、Zod/TypeBox 适配等均早于基线，非本期新增。

**数据量/生成方式（任务 4）**
- `models.json` 基线 1,249,131B → HEAD 1,286,281B（+37,150B，+2.97%），格式为紧凑表编码 `CatalogData.version=1`（`model-catalog-format.ts:15`），无版本号变更；运行时经 `openModelCatalog`/`models.ts` 惰性解码。
- 上游目录体积对下游打包**无影响**：下游不 vendored、不 import；`assets/models.json` 为 562B 桩。若未来选择内联，需评估 ~1.29MB 紧凑 JSON + ~564KB `rules.json` 的产物增量与解码开销。

## P0 / P1 / P2 改动表

| 级别 | 领域 | 上游改动 | 下游现状 | 判定 |
|---|---|---|---|---|
| P0 | provider 身份键 | 19.3.0 `Provider = string`，移除 `KnownProvider`/`AuthProviderId`/`LoginProviderId` 与 `compat/auth-ids`/`compat/provider-ids` 生成模块；新增 verda、kimi-code-global、arkanecloud、refuseless 等 | 固定枚举 `PROVIDER_TYPES`（yuna `types/codeCli.ts:5`，17 项，含 refuseless/arkanecloud，缺 verda/kimi-code-global） | 部分 |
| P0 | thinking/binding 控制 | 每模型 effort 阶梯 + effortMap/effortRouting/effortBudgets/prefixBinding/suppressWhenOff/requiresEffort/unverified | 全局 `ThinkingLevel`（`ipcTypes.ts:20` auto/off/low/medium/high/max）+ 正则启发式推理；无每模型阶梯/映射/前缀绑定 | 缺失 |
| P1 | 价格/context 元数据 | 长上下文分级价、peak 窗口、dated cards、serviceTierCost、priorityLane、contextWindowAuthoritative/maxContextWindow | `DiscoveredModelPricing`（input/output/cacheRead/cacheWrite）+ 峰值定价 UI；无长上下文/服务档/日期卡 | 部分 |
| P1 | 能力标志 | supportsComputerUse、hostedImage/imageModel/webSearchModel、omitMaxOutputTokens、requiresGlyphTokenization、toolSchemasInContext、requiresToolResultImageHoisting、supportsAssistantPrefill 等 | `ModelCapabilities`/`ThinkingPresenceCapabilities`（context/vision/reasoning/tools + 思考回传族） | 部分 |
| P2 | session header 协议 | 19.4.1 不再由 baseUrl 推断；xai 需显式 `providerType:xai` 或 `compat.promptCacheSessionHeader` | 已有显式 `sessionHeaderName`/`providerIdentityRuntime.ts` + `sessionAffinityCore` x-session-id | 已有/需核对 |
| P2 | 目录 schema/类型生成 | 紧凑表格式 v1 + KDL 编译 + `AdvertisedReasoning`；omptype JSON Schema enum 折叠 | 自研目录缓存（`providerModelCatalogCore`）+ 手写类型；未用 omptype | 缺失（非必需） |

## 破坏性与协议变更

- **B1（19.4.1）** session header 不再按 provider baseUrl 推断：Morph 走通用 `x-session-id`；自定义指向 `api.x.ai` 仅当 `providerType: xai` 或 `compat.promptCacheSessionHeader` 才发 `x-grok-conv-id`；`promptCacheSessionHeader`/`sessionHeader` 可任意 header 名。→ 下游已有显式 header 配置，需核对 xai 自定义 provider 分支是否仍按 baseUrl 近似推断。
- **B2（19.3.0）** provider ID 变为纯字符串，删除 `compat/auth-ids`/`compat/provider-ids` 及 `AuthProviderId`/`LoginProviderId`。任何按封闭 union 处理 provider 的下游代码/类型会失效。
- **B3（19.3.0）** Moonshot 仅认 `MOONSHOT_API_KEY`，`KIMI_API_KEY` 改指 Kimi Code。→ 下游 moonshot preset 的环境变量映射需迁移/兼容。
- **B4（19.3.0）** `SPEECH_FORMATS`/`SpeechFormat` 从 pi-ai 移到 catalog；`Model.voice`/`Model.speechFormats` 新增。→ 下游 TTS/语音元数据可对齐。
- **B5（19.3.0 / 更早）** 移除未用公开导出、`google-gemini-cli` provider、`wire/gemini-headers.ts`、`discovery/antigravity.ts`。
- **非破坏但需注意**：19.4.0 本地 tokenizer 逐模型化（gemini4 等）；LiteLLM reasoning_effort_levels；Unreleased Google 默认模型改 gemini-4-neon。

## 下游映射与冲突

- **目录来源冲突（根本）**：上游是"编译期 bundled catalog + 运行时 discovery + compat 级联"；下游是"electron-store 缓存发现目录 + 正则能力推断 + 单一 `assets/models.json` 桩"。两套模型字段命名/语义不同（如 `supportsTools` 上游 false 才算不支持，下游默认 true 启发式），跨库复用需转换层。
- **身份键**：下游 `ProviderType` 是封闭枚举，与上游"string 开放集 + KDL 数据驱动"理念相反；每加/删 provider 都需改枚举 + preset + 设置面板。`src/main/utils/aiHelper/ai/provider/config.ts`、`extensions.ts` 需对照上游 provider roster。
- **能力/价格字段**：下游 `DiscoveredModelMetadata`（`discoveredModelMetadataCore.ts:17`）仅 6 字段 + pricing 4 项；`ModelCatalogItem`（yuna `types/codeCli.ts:153`）仅 id/name/provider/context/supportsReasoning/Image/Document/inputPrice/outputPrice/type。上游长上下文/服务档/thinking 阶梯无落点。
- **thinking**：下游面板 `ModelPickerOptionsPanel` 的 effort 标签只覆盖 low/medium/high/max，缺 minimal/xhigh 与每模型可用集；上游 `EFFORT_TIERS=[minimal,low,medium,high,xhigh,max,off]`。
- **不冲突**：omptype 与下游无耦合；session header 方向下游已显式化（大体契合 B1）。

## 建议任务卡

1. **[P0] provider 身份键对齐与 rosters 同步**：把下游 `PROVIDER_TYPES` 从"封闭枚举假设"改为"开放 id + 已知预设表"，补齐 verda / kimi-code-global 等，建立上游 `provider id ↔ 下游 preset/vendor/account` 映射文档；确认无代码再引用 `KnownProvider`/`AuthProviderId` 类封闭类型。
2. **[P0] thinking 控制面建模**：扩展 `DiscoveredModelMetadata` 与 yuna `ModelCatalogItem`/`ModelCapability`，引入每模型 `efforts[]/defaultLevel/effortMap/supportsDisplay/prefixBinding/requiresEffort/unverified`，替换全局 `ThinkingLevel` 的固定六档，补 minimal/xhigh；面板按模型可用集渲染。
3. **[P1] 价格/context 元数据扩展**：在模型目录与价格 UI 增加 longContext 分级价、serviceTierCost、dated cards、priorityLane、`contextWindowAuthoritative`/`maxContextWindow`，避免与上游计费口径漂移。
4. **[P1] 能力标志补齐**：将 supportsComputerUse、hostedImage/imageModel/webSearchModel、omitMaxOutputTokens、requiresGlyphTokenization 等映射进下游 `ModelCapabilities`（含默认值语义与文档）。
5. **[P2] session-header/xai 协议核对**：审计 `providerIdentityRuntime`/`sessionAffinityCore`/`modelFactory`，确保 xai 自定义 provider 不再按 baseUrl 猜测 `x-grok-conv-id`，默认走 `x-session-id`；补 `promptCacheSessionHeader` 任意名支持。
6. **[P2] 目录/类型生成评估**：评估是否内联上游紧凑 `models.json`（~1.29MB）与 omptype JSON Schema 发射做类型生成；当前判定为可选，需先量化打包容积与解码开销。Moonshot `MOONSHOT_API_KEY` 迁移可并入此卡或独立小卡。

## 未纳入与风险

- 未逐条审计 221 commits 的全部 KDL 规则与发现后端（cursor/devin/codex/gemini 等 discovery 细节），仅取 schema/协议/roster/价格/thinking 主线。
- 未核对下游"设置/provider 卡片"运行态 UI 完整性（未实机、未 build/test，按要求不执行）。
- 风险：若下游继续以封闭枚举 + 正则可推测能力推进，上游持续"数据驱动 provider + 每模型 thinking 阶梯"会造成 roster 与思考档位长期滞后；建议优先 P0-1/P0-2 建立可演进的数据契约，再逐步补齐价格/能力元数据。
- 数据量风险低（+3%），但若未来 vendored，需重新评估 Electron 打包体积与冷启动解码。
