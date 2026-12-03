# 第十一期 OMP 同步 · 轨道 04 · coding-agent provider / model / auth / 原生压缩 / tokenizer

> 上游：`D:\code\oh-my-pi` @ `2c974c4c298004bdfd06ec43e153c5c7afabf1f8`（19.4.1）；基线 `0ba99d7b35`（19.2.1）；区间约 3560 commits。
> 下游：`D:\code\me\yuan-platform`（本轮以 `src/main/utils/aiRuntime/`、`src/shared/types/codeCli.ts` 为落点）。
> 方式：只读分析。仅执行 git log/diff 与源码检索，未运行 pnpm/build/test，未改动任何源码。
> 边界：`packages/ai` 主体归轨道 05；本轨道只覆盖 `packages/coding-agent` 侧接线与配置，以及上游变更在本仓库的映射判定。

---

## 1. 范围与方法

- **上游检索路径**：`packages/coding-agent/src/{config,session,prompts,thinking,cli,commands,security}`、`packages/agent/src/compaction`；跨包仅取对 coding-agent 接线有影响的 `packages/ai/src/{providers,auth,registry}`、`packages/catalog`、`crates/natives`、`docs/compaction.md`。
- **判定手段**：
  1. `git log/diff 0ba99d7b35..HEAD -- <路径>` 定位增量提交与实测 diff；
  2. 下游 `src/main/utils/aiRuntime/**` 按关键符号检索（compaction 阈值、nativeCompaction、serviceTier、tokenizer、discovery、OAuth、refusal）；
  3. 以「已有 / 部分 / 缺失 / 不适用」四态标注映射（见 §4）。
- **术语**：原生压缩＝provider 侧 server compaction（Anthropic compaction beta / OpenAI Responses compact）；snapcompact＝把历史渲染成图片供视觉模型读回的本地压缩。

---

## 2. 改动概览（按主题）

### 2.1 原生压缩与会话压缩策略（最高价值）

| 提交 | 变更 | 证据文件 |
|---|---|---|
| `2c324a70c6` | 新增 `DEFAULT_THRESHOLD_CEILING_TOKENS = 690_000`：默认阈值（`thresholdPercent/thresholdTokens` 未配置）在宽窗口上封顶 690K，1M 级窗口由「85% 窗口」改为「690K 固定触发」；模型 base 与显式百分比/固定值不受封顶 | `packages/agent/src/compaction/compaction.ts`、`packages/coding-agent/src/session/model-compaction-threshold.ts` |
| `e2c57a3455` | 新增 `compaction.summaryMaxTokens`（默认 unset→`min(0.8×reserve,16384)`），普通摘要输出预算可配，防大窗口摘要不收敛 | `session/context-settings.ts` |
| `74d0c63d35` | 新增 `compaction.handoffTimeoutSeconds`（默认 0=关闭）；超时按「失败」处理并回落下一压缩方法；handoff 输出受 `MAX_SUMMARY_TOKENS` 限制 | `session/context-settings.ts`、`docs/compaction.md` |
| `374ac685a4` / `79de667589` / `0cfd5983bd` | snapcompact 归档新增 `retainedPrompts` **独立字段**：被摘要区间的用户原文以纯文本块保留，按 `compaction.v2RetainedMessageBudget`（默认 64000）从新到旧裁剪；文本读取者用文本视图替换归档时仍保留该字段；新增 `prompts/system/retained-prompts.md` | `session/session-context.ts`、`session/agent-session.ts`、`prompts/system/retained-prompts.md` |
| `9dd4882ad6` / `2fafa60967` | snapcompact 改用 **系统已安装字体**（整段一个字体，CJK-heavy 用 `cjk16-bw` 16×22），不再内置位图字体/多 shape；安装字体不全时回落文本压缩；字体扫描移到 worker 线程（避免首帧冻结 ~28s） | `session/snapcompact-inline.ts`、`docs/compaction.md` |
| 区间内多处 | 压缩管线 `reset_boundary` 语义调整：Anthropic 空摘要从快照后重新起算（可早于 reset）；预压缩 hook 的 `{cancel:true}` 终止整次尝试（跳过剩余方法）；拒绝自身 reasoning 回灌的模型（Claude）在 history 视图去掉 assistant reasoning | `docs/compaction.md` |
| 既有增量 | Anthropic 原生压缩端点覆盖 official / Vertex / Azure(`.services.ai.azure.com`) / AWS external-anthropic；Bedrock Converse Runtime 侧请求；`supportsServerCompaction` + `remoteCompaction` 声明式启用 | `packages/ai/src/providers/anthropic-compaction.ts` |

### 2.2 Provider / 模型发现与配置

| 提交 | 变更 |
|---|---|
| `a6334dcd1a` / `9dc076d233` / `43661e8d92` / `ef44626792` | `/v1/models` 行新增 **对象形态** reasoning 梯度 `reasoning:{supported_efforts,default_effort}`（OpenRouter 风格）；对象 mandatory 行映射到 `requiresEffort`；`reasoning_required` 否决在 mandatory-only 回退中仍生效 |
| `86311b5455` / `551f44f70b` | LiteLLM `reasoning_effort_levels` 改从 deployment `model_info` 读取（含 review 修正） |
| `20a2eccb59` | ollama `tools` capability 映射到 `supportsTools` |
| `c28434de2a` | 无法拼出请求地址的模型（Claude-on-Vertex 模板缺 project/location）不再上架 |
| `d2135f0649` | `omp models` 列表**不得**执行 `!command` 凭据 |
| `ba797451cd` / `c3a89f15d1` | 保存的 web-search runner 不再被恢复为会话模型，回退默认 chat 模型 |
| `5b2a20ee22` / `5c682b5fbd` | fixed `registerProvider` 模型应用 provider transport；Bedrock profile ARN 剥离 `:max` thinking 后缀 |

### 2.3 Auth / OAuth

| 提交 | 变更 |
|---|---|
| `81472a22dc` | 新增 `sign-out hook` + `OAuthApi.signOut`（调用失败仍移除登录，返回 `signOutError`）；`device-bound`（本机密钥登录不进入 auth broker）；`connected-name`/`active-notice`；hook 登录 `window-ms`；**access_denied 视为「取消」而非失败**；回调 `state` 改为 **恒定时间比较**；回调 `timeoutMs` 可配 |
| `2016e05669` | `agent.db` 凭据用 OS 凭据库主密钥加密；`auth.encrypt`/`OMP_AUTH_ENCRYPT`，`omp auth key` 打印/安装主密钥（凭据存储实现属 `packages/ai`） |
| `412e55c17f` | **登录后默认模型采纳**：签入后对该 provider 做 `online` 发现并 `adoptDefaultModel`，优先已登录 provider 的模型，避免误选 stray `amazon-bedrock`/`google-vertex` 凭据 |
| `47f579a73a` / `b9dc25eeca` | catalog auth 规则新增 required-scope / manage-url / login-notice；plan-required 拒绝归类为 account policy |

### 2.4 Thinking / reasoning / 错误分类

| 提交 | 变更 |
|---|---|
| `b23952aaf3` / `0feb36a40d` | 未识别的 Claude 模型 id 也重试 `reasoning_extraction` 拒绝；resume 会话不再混入其它模型 reasoning |
| `d143dae5a0` | Anthropic signed-content（`compaction_content_mismatch`）拒绝停止恢复重试 |
| `1e11e9f1b8` / `9ec9329fb9` | 限流/封禁按 **模型** 计数，不整条登录 |
| `5c59c2ad33` / `37730522cc` / `d17a2e9f13` | 由 provider error code 识别 context overflow；402 信用余额不足判为 usage limit；含 overflow code 的 429/402 不误判 |
| `6f0910dd9a` / `e87ec8c608` | opencode zen 免费层拒绝不轮换密钥；Gemini daily-cap 封禁限定到被限模型 |

### 2.5 Tokenizer 与 prompt

| 提交 | 变更 |
|---|---|
| `b086cbe7e3` | 新增 tokenizer 族：`gemini4`/`gemma3`/`gemma4`/`llama4`/`minimax`/`muse`（`crates/natives` + `packages/catalog/model-tokenizer.ts`，`MODEL_TOKENIZERS` 枚举化） |
| `6f4420a6e5` | **破坏性**：system prompt 覆盖与命令模板由 Handlebars 改为 **Jinja 风格**（`{{var}}`/`$1` 仍兼容） |
| `050461d8a2` | capability 驱动的显式 prompt caching：`compat.supportsPromptCacheBreakpoints`，agent loop 自动注入 `promptCache:{mode:"explicit",breakpoint:"latest-stable-message"}` |

---

## 3. P0 / P1 / P2 表格

| 级别 | 主题 | 上游增量性质 | 下游现状 | 结论 |
|---|---|---|---|---|
| **P0** | 默认压缩阈值 690K 封顶 | 成本/稳定：1M 窗口不再 85% 压缩 | `modelCompactionThresholdCore.ts` 仅三档比例 tiny 0.7/32k、small 0.75/128k、standard 0.85/∞ | **缺失** |
| **P0** | OAuth 安全与生命周期（取消语义/恒定时间 state/超时/signOut） | 安全+正确性 | 下游 `omp/oauthFlow.ts`、`oauthPkce.ts`、`deviceCode.ts` 为自研实现 | **部分**（无 access_denied 取消、无恒定时间比较、无 signOut/device-bound） |
| **P1** | `compaction.summaryMaxTokens` + `handoffTimeoutSeconds` | 配置增量，防摘要不收敛/挂死 | 下游压缩设置无这两个字段 | **缺失** |
| **P1** | snapcompact `retainedPrompts` 独立字段 + 安装字体/文本回落 | 数据完整性（切文本模型不丢用户指令） | 下游仅有 `snapcompactReaderViewCore`，无归档渲染/保留字段 | **缺失**（若下游不做图片归档则部分不适用） |
| **P1** | reasoning 梯度对象形态发现（supported_efforts/default_effort/required） | 新供应商标注、thinking 选项 | `discoveredModelMetadataCore.ts` 仅 `supportsReasoning` 布尔，无梯度 | **缺失** |
| **P1** | 登录后默认模型采纳（provider-scoped online） | 体验/正确性（避免 no-model、避免 stray 凭据） | 下游 OMP provider 有自有登录流程，无 `adoptDefaultModel` 等价 | **缺失** |
| **P2** | tokenizer 新族（gemini4/gemma3/gemma4/llama4/minimax/muse） | 计量精度 | `tokenCounterCore.ts` 仅 claude/qwen3/deepseek/kimi/glm5/cl100k/o200k，未知回落 o200k | **缺失**（下游无 native addon，计量本为近似） |
| **P2** | 新 compat 字段 `supportsPromptCacheBreakpoints`/`promptCacheSessionHeader`/`sessionHeader`/`neutralizeDeepseekSpecialTokens` | 协议/配置增量 | 下游自有模型配置，无同名 compat | **缺失** |
| **P2** | `tier.devin` service-tier 家族 + `Model.priorityLane` | 新 provider 快速车道 | `serviceTierTypes.ts` 仅 openai/anthropic/google；`gatewayRoutingCore.ts` 同 | **缺失** |
| **P2** | 限流按模型计数 / overflow-by-code / plan-required 归 account policy | 错误分类细化 | 下游 `llmErrorClassifyCore.ts`、`providerRefusalCore.ts` 较完备 | **部分** |
| **N/A** | `images.autoResize`→`noAutoResize` | 破坏性设置 | 下游自有图片管线，无 `autoResize` | **不适用** |
| **N/A** | prompt Handlebars→Jinja | 破坏性模板 | 下游 `promptAssembler.ts` 自有装配，不读 OMP 模板 | **不适用** |
| **N/A** | `agent.db` OS-vault 加密 / 凭据存储 | 存储实现 | 下游自身用 Electron `safeStorage`；`agent.db` 属轨道 05 | **不适用/转 05** |

---

## 4. 破坏性与协议/配置变更

1. **API 枚举移除**：`models-config-schema-bundle.ts` 删除 `"google-gemini-cli"`（连同 `8203466db6` 移除 Google Antigravity / Gemini CLI transport）。下游 `ResolvedProviderConfig.apiProtocol` 使用 `google-gemini`，当前未受影响，但若同步 catalog 需屏蔽该 api。
2. **`MODEL_TOKENIZERS` 枚举化**：tokenizer 从硬编码联合改为 `catalog` 导出数组（新增 6 族）。下游若照抄旧联合会与 catalog 漂移。
3. **模型配置字段新增**：`compat.promptCacheSessionHeader`、`compat.sessionHeader`、`compat.supportsPromptCacheBreakpoints`、`compat.neutralizeDeepseekSpecialTokens`、`providerIcons`、模型 `voice`/`speechFormats`。旧构建遇到未知 `provider` 条目会拒绝加载，故 `providerIcons` 放在顶层而非 `providers`。
4. **`compaction.thresholdPercent = -1` 语义变化**：由「窗口减 reserve」变为「且不超过 690K」；下游若按旧语义硬编码比例会与 OMP 行为分叉。
5. **snapcompact shape 语义重写**：内置位图字体/多 shape 评估变体 → 单一安装字体 + 简并 `cjk16-bw` 自动；既有 `snapcompact.shape` 选项描述与几何不再一致。
6. **`buildServiceTierByFamily` 签名变化**（`92290c8159`）：`(openai,anthropic,google)` → `Record<ServiceTierFamily,string>` + `cfgTiers` 合并；`SERVICE_TIER_FAMILIES` 新增 `devin`。
7. **prompt 模板破坏（19.4.0）**：Handlebars → Jinja；下游自带 prompt，功能上不冲突，但若迁移 OMP 提示词需按其新语法。
8. **`images.autoResize` 破坏（19.4.0）**：改为 opt-out `images.noAutoResize`；下游无此设置。

---

## 5. 下游映射与冲突

### 5.1 已有（无需新增，仅核对）
- **原生压缩端点矩阵**：`nativeCompaction/nativeCompactionEndpointCore.ts` 已覆盖 official/Vertex/Azure/AWS-external/Bedrock Runtime/PrivateLink，含 `aws-external-anthropic` 正则；`nativeCompactionModelRules.ts` 有 Claude 版本梯度（fable/mythos/opus/sonnet/haiku）；方法顺序 `remote→snapcompact→handoff→shake→soft` 与上游一致。
- **响应式 prompt cache**：`ide/chat/anthropicCacheCore.ts` 有 system/工具头/尾消息断点与端点拒斥闩锁；OpenAI 侧由显式缓存路径处理。
- **reasoning/refusal 分类**：`ide/session/providerRefusalCore.ts` 已含 `reasoning_extraction` 类别；`core/encryptedReasoningReplayCore.ts` 有 encrypted reasoning 回放重试；`leakedThinkingCore.ts`/`thinkingReplayGuard.ts` 覆盖泄漏/签名回放。
- **service tier（三族）**：`core/serviceTierTypes.ts` / `gatewayRoutingCore.ts` / `serviceTierRequestCore.ts` 完整，缺 `devin`。
- **OAuth PKCE/Device Code**：`aiHelper/ai/provider/omp/{oauthPkce,oauthFlow,deviceCode}.ts` 为自研实现，流程可用但缺少上游的生命周期与安全细节。

### 5.2 冲突点
- 下游 `protocolCapabilityMatrix.ts` 以自定义 `google-gemini`/`bedrock-converse` 键描述能力，与上游 `models.yml` 的 api 联合不同源；同步 catalog 时需在入口做协议映射，不可直接套用上游 api 名。
- 下游压缩阈值走 `MODEL_WINDOW_TIERS` 比例模型，上游改为「默认封顶 690K + 可配 summary 预算」；两套口径并存会使同一 1M 模型触发点不同（下游 850K vs 上游 690K）。
- 下游 `serviceTierTypes.isServiceTierFamily` 为硬编码三值，上游改为 `SERVICE_TIER_FAMILIES` 数组；若新增 devin 需同步改 5 处（types/core/request/inherit/settings catalog）。

---

## 6. 建议任务卡（3–6 条）

### TC-04-01（P0）默认压缩阈值 690K 封顶
- **目标**：宽上下文窗口（>~812K）默认触发点封顶 690K；显式百分比/固定值/模型 base 不封顶；`/models` 预览显示为固定 690K。
- **上游证据**：`2c324a70c6`（`DEFAULT_THRESHOLD_CEILING_TOKENS`、`resolveThresholdTokens`、`model-compaction-threshold.ts`）。
- **下游落点**：`core/modelCompactionThresholdCore.ts`（`MODEL_WINDOW_TIERS`/`computeCompactTokenLimit` 调用链）。
- **验收**：1M 窗口解析触发=690_000；128K/32K 保持原比例；单测覆盖封顶与不封顶两分支。

### TC-04-02（P0）OAuth 安全与生命周期对齐
- **目标**：①持票回调 `state` 恒定时间比较；②`error=access_denied` 归「取消」而非失败；③回调等待可配超时（默认 5min）；④登出执行 provider sign-out（失败仍移除并返回错误）；⑤支持 device-bound 凭据不进入共享池。
- **上游证据**：`81472a22dc`（`callback-server.ts`、`auth/types.ts`、`auth/oauth.ts`）。
- **下游落点**：`aiHelper/ai/provider/omp/{oauthFlow,oauthPkce,deviceCode}.ts` + 登出入口（session/auth 相关）。
- **验收**：state 不匹配拒绝、取消文案正确、超时返回、登出后凭据删除且返回 `signOutError`（若有）。

### TC-04-03（P1）压缩预算与超时设置
- **目标**：新增 `compaction.summaryMaxTokens`（unset→`min(0.8×reserve,16384)`）与 `compaction.handoffTimeoutSeconds`（0=off）；超时按失败回落下一方法。
- **上游证据**：`e2c57a3455`、`74d0c63d35`（`context-settings.ts`、`docs/compaction.md`）。
- **下游落点**：`ide/settings/defaultSettingsCatalogCore.ts` + `ide/chat/compactionBudgetCore.ts` / `compactionGuardCore.ts`。
- **验收**：设置项序列化往返；摘要超预算截断；handoff 超时触发回落。

### TC-04-04（P1）reasoning 梯度对象发现
- **目标**：`/v1/models` 对象形态 `reasoning:{supported_efforts,default_effort}` 解析为 thinking 梯度；`reasoning_required` 否决在回退中保留；mandatory 对象行映射 `requiresEffort`。
- **上游证据**：`a6334dcd1a`、`9dc076d233`、`43661e8d92`、`ef44626792`。
- **下游落点**：`aiHelper/ai/provider/omp/discovery.ts`、`discoveredModelMetadataCore.ts`、`listModelsParse.ts`；消费端 `ide/chat/thinkingProviderOptionsCore.ts`。
- **验收**：对象行产出 effort 列表与默认值；与扁平 `supported_reasoning_levels` 同时出现时扁平优先。

### TC-04-05（P1）登录后默认模型采纳
- **目标**：OMP provider 登录成功后对该 provider 做 online 发现并按「已登录 provider 优先 → default 角色 → 首个有凭据可用模型」采纳默认模型，消除 `no-model` 与 stray bedrock/vertex 误选。
- **上游证据**：`412e55c17f`（`refreshAfterLogin`/`adoptDefaultModel`）。
- **下游落点**：`aiHelper/ai/provider/omp/index.ts`（登录回调）、`ide/chat/modelResolveCore.ts` / `modelContextWindowCore.ts`。
- **验收**：登录后无需手动选模型即有默认；登录 provider 的模型优先于 ambient 凭据。

### TC-04-06（P2）计量/配置/服务档位收尾
- **目标**：①补 tokenizer 新族（gemini4/gemma3/gemma4/llama4/minimax/muse，无 native addon 时按族近似）；②`tier.devin` 服务族 + `priorityLane`；③compat `supportsPromptCacheBreakpoints` 等字段；④限流按模型计数、overflow-by-code。
- **上游证据**：`b086cbe7e3`、`92290c8159`、`050461d8a2`、`1e11e9f1b8`、`37730522cc`。
- **下游落点**：`core/tokenCounterCore.ts`、`core/serviceTierTypes.ts`、`core/serviceTierCore.ts`、`core/llmErrorClassifyCore.ts`、`core/gatewayRoutingCore.ts`。
- **验收**：新 tokenizer 族有映射与兜底；devin `priority` 只在有 fast lane 时生效；限流封禁粒度到 model。

---

## 7. 未纳入与风险

- **未纳入**：`packages/ai` 的凭据存储（`sqlite-credential-store`/`credential-cipher`/OS-vault）、`packages/catalog` 新 provider（如 `kimi-code-global`）与 pricing 修正归轨道 05；TUI/`provider icon picker`（`a0fc96efd5`）属 UI 轨道；prompt Jinja 渲染与 system prompt 装配属 prompt 轨道。
- **风险 1**：下游压缩阈值为自研比例模型，直接照搬 690K 封顶会改变既有用户已调优的行为，需保留「显式配置不受封顶」并做回归对比。
- **风险 2**：下游 OMP OAuth 为自研，无法直接 cherry-pick 上游 `packages/ai` 代码；TC-04-02 是「对齐语义」而非移植，需按下游流程重写并补安全测试（state 恒定时间、取消语义）。
- **风险 3**：下游无 native tokenizer addon，TC-04-06 的 tokenizer 新族只能做近似映射，不能声称精确计量；如后续引入 addon 需重新评估。
- **风险 4**：snapcompact 上游已从内置位图字体改为安装字体，若下游从未实现图片归档渲染（仅有 reader view），TC-04-04 的「retainedPrompts」应降级为「文本视图保留用户原文」，不宜强上图片链路。
- **风险 5**：`images.autoResize`/prompt Jinja 为上游破坏性变更，本仓库不读 OMP 配置与模板，判定不适用；若未来接入 `models.yml` 直读，必须建立字段白名单与版本闸门。
