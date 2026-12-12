# Phase 12 · 轨道 06 · packages/catalog + packages/omptype 只读分析

> 上游 `D:\code\oh-my-pi` HEAD `ec6b512c22`；区间 `2c974c4c29..HEAD`（交付目标 **v19.5.1**）。
> 本轨范围：`packages/catalog/**`、`packages/omptype/**`、根 `types/**`。
> 下游 `D:\code\me\yuan-platform`（`vite`）；本文件只读，唯一可写为本证据 md；未跑 build/test。

## 1 变更概览

- 区间内触及本轨的提交 **191** 个，文件 **169**（A 26 / D 2 / M 141），`+4655 / -1161`。根 `types/**` 无改动。
- 版本：`@oh-my-pi/pi-catalog` **19.4.1 → 19.5.1**；`@oh-my-pi/omptype` **19.5.1**（CHANGELOG 最近词条仍停在 **19.4.2**）。
- 生成物：`packages/catalog/src/models.json` **1,286,281B → 1,351,930B（+65,649B，约 +5.1%）**，仍为 `version:1` 的 tuple/DAG 压缩格式；`rules.json` 同步扩增。
- 标签口径：`19.4.2 … 19.5.1` 为已发布段；CHANGELOG 顶部 `[Unreleased]` 的 **GPT-6.3 Astra / Muse Ember 1.1 / OpenRouter 下线 / generate_image 搜索模型修复** 属 tag 后提交，按"无争议数据增删"登记。
- 主题命中情况：
  - **模型/价格/上下文分级**：GPT-6.3 Astra（`gpt-6.3-astra`，272K 长上下文价、922K 输入、付费门槛）、Muse Ember 1.1（`muse-ember-1.1`）。
  - **订阅/计划型 provider**：CoralBricks subscription（`coralbricks-subscription`，单请求并发上限）、`google-ai-ultra`（Gemini 4 Hydrogen/Neon/Carbon + 3.5 Flash-Lite）。
  - **下线清理**：OpenRouter `o3/o3-pro/gpt-5-pro/…`、Copilot 旧款、Cloudflare Workers AI、MiMo-V2.5 等 `exclude-models`。
  - **compat 轴破坏性替换**：`prompt-cache-prewarm` → `prompt-cache-refresh("prewarm"|"replay")`。
  - **snapcompact 计费/形状**：1089 tok/图、200 图/请求、`snapcompact-frame-size`/`-dense-max-frame-size`/`-text-archive`/`image-reads:"catalog-endpoint"`。
  - **omptype**：仅内部清理（移除 `compileToSource`、改用 `RegExp.escape`、bench IR 精简），无对外能力变化。

**下游总体定位**：下游**未直接依赖** `@oh-my-pi/pi-catalog` / `@oh-my-pi/omptype`（`@oh-my-pi/catalog` 命中 0），而是自建 provider 目录与运行时核心（`src/main/utils/aiHelper/ai/provider/*`、`src/main/utils/aiRuntime/core/*`、`src/main/utils/aiRuntime/ide/chat/*`）。因此 OMP 的**模型行数据**对下游多为 N-A；真正可比对的是**机制/轴/字段**。下游已具备相当多机制：`DiscoveredModelMetadata`（含 `pricing/longContext/serviceTierCost/pricingStatus/flags/thinking`）、`thinkingLadderCore`（`effortMap/effortRouting/effortBudgets/prefixBinding/suppressWhenOff/requiresEffort/unverified`）、`serviceTierCore`（openai/anthropic/google 家系 + 成本倍率）、`imageTokensCore`（`openai-patch/anthropic-patch/deepseek-patch/fixed` 四 regime）、`providerImageCountBudgetCore`（per-provider 官方图数档）、`snapcompactReaderViewCore`、`cacheWarmerCore/promptCacheWarmer`。

## 2 P0

**本轨 P0 数量：0。**

理由：
- `19.5.0` 的 breaking 是**包级 API** 破坏（`isPromptCachePrewarmSupported` 换成 `promptCacheRefresh`，`prompt-cache-prewarm` 轴变 `prompt-cache-refresh` 枚举）。下游不 import 该包，不构成 P0 阻塞。
- 无安全/数据损坏类破坏；`models.json` 格式 `version:1` 未变，不影响既有快照。
- `types/**` 无改动。

## 3 P1

| 编号 | 主题 | 上游做法（证据） | 下游现状（落点 + 判定） | 级别 |
|---|---|---|---|---|
| P1-1 | snapcompact 图像计费口径 | Google AI Ultra 在权威端点按**每图 1089 固定视觉 token** 计费（`providers/google-ai-ultra.kdl` `image-tokenization { regime "fixed"; verified #true; tokens 1089 }`，仅 `on-api "google-interactions"`）；同文件 `official-image-count-budget 200`、`inline-image-byte-budget 120000000` | `imageTokensCore.ts:162` `GEMINI_FIXED_RULE` 固定 **1120**，按 `vendor∈{gemini,google}`/`protocol∈{google-generative-ai,google-vertex}`/`id.startsWith('gemini')` 一刀切；**无 per-model `image-tokenization` 轴**、无"端点内生效"裁剪。200 图预算机制**具备**（`providerImageCountBudgetCore.ts` 有 gemini 200 档）。**部分**：token 数（1120≠1089）与 per-model/端点作用域缺失 | P1 |
| P1-2 | GPT-6.3 Astra 分级与 persistent 思考 | `openai-codex.kdl:201` `models "gpt-6.3-astra"` 保留 200/10/1000 credits 折 $8/$0.4/$40、`max-context-window 922000`（1.05M 总上下文、922K 输入、128K 输出）；`thinking-efforts "low" "medium" "high" "xhigh" "max" "persistent"` 且 `effortMap { persistent: "disabled" }`；API 侧 `providers/openai.kdl` 对 `gpt-6.3-astra` 走 `long-context-cost { input-threshold 272000; multiplier 2.0; output-multiplier 1.5 }`；service-tier `{ flex 0.5, priority 2 }`（无 ultrafast） | 下游 `thinkingLadderCore.ts` 的 `THINKING_EFFORT_ORDER=[minimal,low,medium,high,xhigh,max]` **不含 `persistent`**，无"persistent 独立于普通深度、映射 disabled"的语义；`DiscoveredModelMetadata` 有 `maxContextWindow/longContext` 机制但**无该模型数据**（下游不携带 OMP 模型行）。922K/长上下文价/$ 档位数据 N-A。**部分**：长上下文机制具备、persistent 令牌缺失 | P1 |
| P1-3 | 按 provider 的服务档位与计划上限 | Codex `service-tier-cost { flex/priority/ultrafast }`（19.4.x 多轮修正：GPT-6.3 Astra priority 2、无 ultrafast；GPT-6.2 Astra/Sol ultrafast 3→6）；CoralBricks subscription `max-in-flight 1`（`auth/coralbricks-subscription.kdl`）；`google-ai-ultra` per-user quota 图像/字节预算 | 下游 `serviceTierCore.ts`/`serviceTierRequestCore.ts` 有家系与成本倍率机制，`DiscoveredModelMetadata.serviceTierCost` 承载数据；但**无 provider 级并发计划上限**（`maxInFlight` 命中均在 `speculativeExecutionCore`/`ideChatService`，非 provider 计划租约）。**部分**：成本倍率具备、provider plan cap（单请求租赁）缺失 | P1 |

## 4 P2 / P3 / N-A

| 编号 | 条目 | 等级 | 说明 / 落点 |
|---|---|---|---|
| P2-1 | `prompt-cache-refresh` 轴（`prewarm`\|`replay`） | P2（部分） | 上游以枚举区分：`prewarm`=仅首方端点 `max_tokens:0`、`replay`=任意基线重放一 token（Bedrock 声明 replay）。下游 `cacheWarmerCore.ts:3` 明确"回放一次真实请求 maxOutputTokens=1"，即**只有 replay**；Anthropic 亦走 replay 而非 prewarm。无轴、无首方 prewarm 分支 |
| P2-2 | `accountAccess` 付费/计划门槛 | P2（缺失） | 上游 `Model.accountAccess`（`types.ts:1704`，含 `serviceTiers` 并集与 plan 门控、`buildGeneratedModel` 剥除本机账号标签）。下游 `accountAccess` 命中 0；无按账号/计划的模型可见性门槛 |
| P2-3 | snapcompact per-model catalog 轴 | P2（缺失） | 上游新增 `snapcompact-frame-size` / `snapcompact-dense-max-frame-size` / `snapcompact-variant` / `snapcompact-text-archive` / `snapcompact-image-reads:"catalog-endpoint"`（`axes.ts`、`image-tokenization.ts` `resolveSnapcompactFrameSize/DenseMaxFrameSize`）。下游 `snapcompact*` 轴命中 0，`snapcompactReaderViewCore` 只做图文两路线选择，无 per-model 帧尺寸/变体/文本归档策略 |
| P2-4 | `endpoint-detection` / `remote-image-urls` | P2（缺失） | 上游新增 `compat/endpoint-detection.ts`（GET-only 指纹识别 serving engine/gateway，7d/1d 缓存）与 `compat/remote-image-urls.ts`（`rejectsRemoteImageUrls`）。下游无对应模块（`endpoint.ts` 为 provider 描述，非指纹探测） |
| P3-1 | CoralBricks subscription provider | P3 / N-A（数据） | 19.5.1 新增 `coralbricks-subscription`：DSv4.1 Flash Value/Abliterated + Amazon Ergo 1.0 Value，`CORAL_SUBSCRIPTION_KEY`/`CORALBRICKS_SUBSCRIPTION_KEY`，`login-subscription`、`max-in-flight 1`。下游无该 provider（数据层 N-A；如需则按 provider 定义 + plan cap 落地） |
| P3-2 | `google-ai-ultra` provider | P3 / N-A（数据） | 19.4.10 新增：Gemini 4 Hydrogen/Neon/Carbon + 3.5 Flash-Lite，`web-search-model gemini-3.5-flash-lite`，thinking 默认 high/medium/low，Flash-Lite 强制思考。下游无该 provider（数据层 N-A） |
| P3-3 | Muse Ember 1.1 | P3 / N-A（数据） | `muse-ember-1.1`：$0.07/$0.35/$0.002 cache-read、1,048,576 ctx、524,288 out、六档 effort、无长上下文卡（1.0 有 >200K 卡）；`opencode-go/muse-ember-1.1-free`。下游无该模型行 |
| P3-4 | OpenRouter 下线 / Copilot / Workers AI / MiMo 清理 | P3 / N-A（数据） | tag 后 `behavior.kdl` `exclude-models`：OpenRouter `openai/o3`、`o3-pro`、`gpt-5-pro`、`gpt-5-nano:batch`、`tencent/hy3`、`hy4-preview`、`particle-1:free`；及 Copilot/Cloudflare/Xiaomi 下线。下游不携带该 roster，N-A |
| P3-5 | omptype 内部清理 | P3 / N-A | `compile.ts` 删除 `compileToSource`；`keywords.ts` 改用 `RegExp.escape`（需现代运行时）；`bench/ir.ts` 大幅精简、`package.json` 调整。下游未使用 omptype，且不使用 `compileToSource`/bench |

## 5 破坏性 / 协议 / 依赖

- **破坏性（包级）**：`19.5.0` 删除 `prompt-cache-prewarm` 轴与 `isPromptCachePrewarmSupported`，改为 `prompt-cache-refresh("prewarm"|"replay")` + `promptCacheRefresh()`（`compat/prompt-cache-refresh.ts`）。仅影响直接消费 `@oh-my-pi/pi-catalog` 的代码，下游不受影响。
- **协议/字段**：
  - `input-modalities` 扩为 `"text"|"image"|"audio"`（GPT-6.3 Astra 原生音频输入），`Model`/`CompiledSeedModel.input` 同步。
  - `supports-reasoning-summary` 扩展到 `bedrock`；新增 `wrap-tool-result-json`、`supports-video-read`、`supports-thinking-display-updates`、`zai-preserved-thinking`、`replays-cursor-thinking-from-content`、`sampling-parameters` 等 wire 轴。
  - `CompiledCompatRules` 新增 `endpointTypes`/`endpointTypeAliases`/`endpointTypeDetection`；`CompiledAuthProvider.maxInFlight`、`CompiledAuthValue.fallbackPort`、`disabledFrom`、models-endpoint `model` 字段。
  - snapcompact `snapcompact-image-reads` 值域由布尔扩为 `true|false|"catalog-endpoint"`。
- **依赖/运行时**：omptype `keywords.ts` 使用 `RegExp.escape`（ES2025，需较新 Node/Bun）；`models.json`/`rules.json` 体积继续增长（+5.1%，约 1.35MB + 规则树），下游若 vendored 需注意包体。
- **生成脚本**：`generate-models.ts` 将 `coralbricks-subscription` 加入 `STATIC_SEED_COMPLETE_PROVIDERS`；`buildGeneratedModel` 剥除 `accountAccess`；`generate-protocols.ts` 增加 namespace import 扫描；`compat-compiler/*` 增加 endpoint-type / 新轴编译。`models.yml` 在 `types.ts` 中作为“自定义 provider `type` 引用 endpoint-type”的语义来源（本仓库未见独立 `models.yml` 数据文件，模型行由 KDL seed + models.dev/发现生成）。

## 6 测试与验收

- 上游新增/更新用例（可直接作比对清单）：
  - `test/prompt-cache-refresh.test.ts`：Anthropic→`prewarm`、自定义 baseUrl→`undefined`、Bedrock→`replay`、OpenRouter→`undefined`。
  - `test/gemini-4-carbon-image-reads.test.ts`：仅 `google-ai-ultra/gemini-4-carbon` 直连端点 `catalog-endpoint`；兄弟模型/前缀 id/其他 host 均 `undefined`。
  - `test/gemini-flash-lite-text-archive.test.ts`：3.5 Flash-Lite 跨 host 文本归档；3.1/3.6/3.5(非 lite) 保持图像帧。
  - `test/coralbricks-provider.test.ts`：订阅 roster、`maxInFlight:1`、`loginSubscription`、发现失败回落 bundled。
  - `test/codex-discovery.test.ts`：GPT-6.3 Astra `persistent` 与普通深度分离、`effortMap.persistent="disabled"`、live 阶梯尊重。
  - `test/endpoint-detection.test.ts`、`test/deletion/delegation-cache.test.ts`、`test/bedrock-ergo-reasoning.test.ts` 等。
  - omptype：`bench/ir.ts` 精简、`compile.ts` 去 `compileToSource`，无新增回归用例。
- 下游验收建议（本项目强制 **jest**、串行门禁）：以 `pnpm run lint` → `pnpm run typecheck` → jest 单文件定位修改点为序；机制落地后补：
  - `imageTokensCore`：为 Gemini interactions 直连新增 per-model `fixed 1089` 与端点作用域，保留 1120 作为通用/非直连回退；断言 via `imageTokensCore.test.ts`。
  - `thinkingLadderCore`：加入 `persistent` 令牌（独立于标准深度，映射 `disabled`），断言 `getSupportedStandardEfforts` 不含 persistent、`effortMap.persistent="disabled"`。
  - `cacheWarmerCore`：抽象 `prewarm|replay` 轴，Anthropic 首方走 `max_tokens:0`、Bedrock/其余走 replay。
  - provider plan cap：新增 per-provider 并发租约（对齐 `maxInFlight`），CoralBricks 类订阅=1。
- 实机验收（如需）：`pnpm run start:debug:ide`，优先真实模型 + 页面操作；不得用接口直调替代；覆盖流式中断/重试/切模型、超长输入、重复点击等反向场景；新数据文件/临时进程清理。

## 7 风险与待决

1. **下游为独立目录，模型行不随 OMP**：GPT-6.3 Astra / google-ai-ultra / CoralBricks / Muse Ember 1.1 / OpenRouter 下线等**数据类**变更对下游默认 N-A。多数走"发现式"目录（`UnrecoveredModelCatalogCore` + 运行时 discovery），不会自动获得 OMP 的 bundled 行与分层价。**待决**：是否将 OMP catalog 行数据作为可选自带清单引入，或仅在 provider 发现层按需补齐。
2. **图像 token 口径漂移（1089 vs 1120）**：直接影响成本估算与压缩预算；Gemini 直连按 1089 才与账单一致，非直连仍应回退。若一刀切改 1120→1089 会低估非直连场景，需按"端点 + 模型"作用域切分（对齐上游 `catalog-endpoint` 语义）。
3. **persistent 思考语义**：下游阶梯无 `persistent`，若接入 Codex GPT-6.3 Astra 会把 persistent 当未知值丢弃或误当普通档；需按"独立模式、映射 disabled"实现，避免影响普通深度序列。
4. **provider plan cap 缺失**：CoralBricks 类"一次一请求"订阅无并发租约时会触发网关 429/拒绝；下游现有 `maxInFlight` 语义是投机执行并发，不可复用为计划租约。
5. **包体增长**：`models.json` +5.1%（≈1.35MB）+ `rules.json`（≈564KB+），若未来 vendored 会推高 Electron 包体；当前下游不 vendored，风险低。
6. **tag 后登记口径**：GPT-6.3 Astra / Muse Ember 1.1 / OpenRouter 下线属 `[Unreleased]`（tag 后），按"无争议数据增删"登记；若有争议以 v19.5.1 tag 内容为准。
7. **未覆盖**：191 提交中 KDL 规则树的逐条审计（cursor/devin/codex/gemini 等 discover 细节）、`endpoint-type` 全量指纹、`models.json` tuple/DAG 精确差值未逐行核对；未实机、未 build/test。

## 8 建议摘要

1. **[P1] snapcompact 计费对齐**：在 `imageTokensCore` 增加 per-model + 端点作用域的 `fixed 1089`（Gemini interactions 直连），保留 1120 作通用回退；图数预算沿用 `providerImageCountBudgetCore` 的 200 档。
2. **[P1] GPT-6.3 Astra 能力面**：`thinkingLadderCore` 引入 `persistent`（独立模式→`disabled`），并让 `modelCapabilities` 透传 `maxContextWindow=922000` + `longContext` 分层（>272K ×2 输入/缓存、×1.5 输出）。
3. **[P1] provider 计划上限**：新增 provider 级并发租约（对齐 `maxInFlight`），CoralBricks 订阅等=1，与既有 speculative 并发解耦。
4. **[P2] prompt-cache 刷新轴**：`cacheWarmerCore` 抽象 `prewarm|replay`，Anthropic 首方用 `max_tokens:0`，Bedrock/网关用 replay，替代当前 replay-only。
5. **[P2] 账号/计划门槛**：如需付费模型可见性，引入 `accountAccess`/`serviceTiers` 门控到下游模型能力层。
6. **[P2] snapcompact per-model 策略**：按需引入 `frame-size/dense-max-frame-size/variant/text-archive/image-reads` 轴，默认回退现状。
7. **[P3/N-A] 数据类**：CoralBricks、google-ai-ultra、Muse Ember 1.1、OpenRouter 下线——下游当前不携带 OMP roster，按 N-A 登记；仅当引入对应 provider 时同步其数据行与 plan cap。
8. **[N-A] omptype / 根 types**：无对外能力变化，下游未使用，忽略。
