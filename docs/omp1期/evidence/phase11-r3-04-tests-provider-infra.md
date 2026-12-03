# 第十一期第三轮 D04：provider / OAuth / catalog / infra 上游测试参照与下游 TDD 清单

> 性质：只读。未运行 pnpm / build / test，未修改任何源码；仅创建本证据文件。
> 上游：`D:\code\oh-my-pi` @ `2c974c4c29`（19.4.1），基线 `0ba99d7b35`（19.2.1）。
> 下游：`D:\code\me\yuan-platform`（React/TS + Electron，jest，样式 styled-components）。
> 输入：`phase11-deep-07-provider-oauth-design.md`、`phase11-deep-08-catalog-infra-design.md`、`phase11-04-provider-auth.md`、`phase11-08-infra-collab.md`。
> 目的：把上游**真实测试与夹具**（路径/用例名/输入/断言）提取出来，与 deep-07/deep-08 推导用例合并去重，形成可直接落地的下游 Jest TDD 清单，并标注下游设施差异与替代方案。

---

## 0. 背景与结论先行

- 上游测试全部基于 `bun:test`（`import { describe, expect, it } from "bun:test"`），大量使用 `it.each` 表驱动；下游强制 **jest**，无法直接拷贝，需改写 `describe/it`（jest 原生兼容）+ 去掉 `bun:sqlite`/`Bun.*`/`Promise.withResolvers` 依赖。
- 上游测试文件规模（本轮精读关键文件）：
  - `packages/ai/test`：~12 个关键文件，约 **300+ 逻辑用例**（含 it.each 展开，rate-limit/overflow 体量最大）。
  - `packages/catalog/test`：~8 个关键文件，约 **200+ 用例**（model-thinking 单文件表驱动 150+ 行）。
  - `packages/utils/test`：4 个关键文件，约 **50 用例**。
  - `packages/stats/test`：~8 个关键文件，约 **45 用例**。
  - `packages/wire`：**无独立 relay-retry 单测**，语义由 collab-web/`socket-reconnect`、coding-agent/`collab/relay-client-reconnect` 间接覆盖；下游必须补纯函数单测。
- 上游「登录后默认模型采纳」**没有独立单测**（逻辑在 `coding-agent/src/session/model-controls.ts` / `agent-session.ts`），deep-07 §3 的 6 条用例属**推导**，非上游测试移植。
- 下游已有可复用测试落点：`src/main/utils/aiHelper/ai/provider/omp/__tests__/{oauthFlow,thinkingProbe,discovery,registry,providerHooks}.test.ts`、`src/main/utils/aiHelper/ai/provider/__tests__/discoveredModelMetadataCore.test.ts`、`src/main/utils/aiRuntime/core/*.test.ts`。

---

## 1. ai 包测试（auth / oauth / error / usage / thinking）

### 1.1 OAuth 回调服务器（`packages/ai/test/`）

**`callback-server-security.test.ts`**（6 个用例；夹具 `helpers/uai2.ts` 提供 `startCallbackFlow` / `ProbeCallbackFlow` / `occupyPort` / `mockIpv4OnlyInterfaces`；断言页面状态用 `parseHTML` 取 `#server-state` JSON）

| 用例 | 输入 | 断言 |
|---|---|---|
| provider 错误中的 markup 作为惰性页面数据（无合法 state） | `error=access_denied&error_description=</ScRiPt><script id=injected>...` | HTTP **500**；`pageState == {ok:false,error:"Authorization failed: <原样文本>"}`；`#injected` 为 null（不执行注入） |
| code 含 markup / 替换模式 | `code=</script>...&state=<正确>` | HTTP **200**；`access == "access-"+code`；`pageState == {ok:true,code,state}` |
| 非法回调后继续等待，接受合法回调 | 依次 `error=access_denied`（无 state）→ 裸 redirectUri → `code=attacker&state=wrong` | 三次均 **500**；最后 `code=legit&state=<正确>` → **200**，access=legit |
| 携带正确 state 的 provider 拒绝立即结束（不等到超时） | `error=access_denied&error_description=User denied&state=<正确>` | HTTP **200**；`pageState` 匹配 `{ok:false,canceled:true}`；`login` reject `"Authorization failed: User denied"` |
| localhost 仅绑定回环字面量，IPv4 优先 | spy `Bun.serve` 记录 hostname | `hostnames[0]=="127.0.0.1"`；全部属于 `{127.0.0.1,::1}`；有 IPv6 时含 `::1` |
| 无 IPv6 回环时只用 IPv4 | `mockIpv4OnlyInterfaces()` | `hostnames == ["127.0.0.1"]` |

**`callback-server-manual-input.test.ts`**（5 用例；`FixedStateFlow` 固定 state=`flow-state`，`onManualCodeInput` 按序返回）

| 用例 | 输入 | 断言 |
|---|---|---|
| 缺 code 重试手动输入 | `...?state=missing-code` 后 `?code=good-code&state=flow-state` | access=good-code；prompts=2 |
| state 不匹配重试 | `?code=first-code&state=wrong-state` 后合法 | prompts=2 |
| 他流程 state 的拒绝重试 | `?error=access_denied&state=other-flow` 后合法 | prompts=2 |
| 手动输入 reject 后不再弹窗 | `onManualCodeInput` 抛错 | 抛同一 error；prompts=1 |
| 粘贴拒绝（本流程 state）结束登录 | `?error=access_denied&state=flow-state` | 抛 `OAuthError`，`code=="access_denied"` |

**`callback-server-port-fallback.test.ts`**（3 用例）

| 用例 | 输入 | 断言 |
|---|---|---|
| 默认回退随机端口 | 预先 `occupyPort(preferredPort)` | 进度含 `Preferred port N unavailable`，`redirectUri` 端口 ≠ 被占用端口 |
| `allowPortFallback=false` 抛配置错误 | preferredPort 被占用 | `ConfigurationError`，消息含 `OAuth callback port 14581 is in use...`；`Bun.serve` 端口恒为 14581；`authUrlCalls==0`（打开浏览器前失败） |
| `redirectUri` 固定端口抛配置错误 | `redirectUri=http://localhost:14581/callback` | 同上，消息含 `oauth.redirectUri (...) requires this exact port` |

**`callback-server-launch-route.test.ts`**（7 用例，多为 UI/TUI 专属，下游可只取安全/路由语义）：`/launch` 302→pending authorize URL、其他路径 404；完成后不再应答 `/launch`；浏览器不关闭时 300ms 后显示「手动关闭」；`callbackPath=='/launch'` 时抑制 launchUrl；非回环/自定义 scheme redirect 抑制 launchUrl。

### 1.2 reasoning / thinking 梯度（`packages/ai/test/`）

**`requires-effort.test.ts`**（9 用例，OpenRouter router model，`requiresEffort:true` + ladder minimal/low/medium/high）

| 用例 | 输入 | 断言 |
|---|---|---|
| mandatory 模型四种输入都发合法 effort | 省略 / `disableReasoning` / `forceReasoningOff` / `reasoning:High` | body.reasoning 分别为 `{effort:'minimal'}`×3、`{effort:'high'}` |
| 普通端点可关闭 | 无 / `disableReasoning` | `reasoning` 为 undefined；关闭时 `{enabled:false}` |
| Qwen3.8 本地模板严格关闭 | `disableReasoning` | `reasoning_effort` undefined；`chat_template_kwargs=={preserve_thinking:true,enable_thinking:false}` |
| effortRouting 按 requiresEffort/请求 effort 选 backing SKU | `{off:id,minimal:thinkingId,high:thinkingId}` × (requiresEffort,reasoning) 三行 | body.model 与 body.reasoning 与期望一致 |

**`thinking-probe.test.ts`**（~12 用例，`TempDir` + `mockFetch` + `readThinkingCapability(dbPath)`；核心：未知模型运行时探测 + 持久化）

- 并发探测全量 ladder → 持久化拒绝项、后续轮次不再探测：保存 `{efforts:[low,high,max],observed:false}`，被拒 attempts=`[medium,minimal,xhigh]`，第二次运行不再新增请求（8→9）。
- Anthropic adaptive 被拒 → 回退 budget：`thinking.type='enabled'`、`budget_tokens=16384`、`max_tokens>16384`、无 `output_config`。
- Google levels 被拒 → `thinkingBudget=8192`，保存 `format='google-budget'`。
- **429/瞬态失败不得保存为「不支持」**：`saved()` 为 undefined。
- 并发两轮共享一次探测，一方 abort 不取消另一方。
- 批量探测中某格式瞬态失败时，保存另一已完成格式（openrouter）。
- 已拒绝格式不重复尝试；不发送被拒 effort；全部控制项被拒后发普通请求（`format:'none',observed:true,efforts:[]`）。

**`max-effort-wire.test.ts`**（4 用例）：chat completions `reasoning_effort:"max"`；responses `reasoning.effort:"max"`；codex transformer `reasoning.effort:"max"`；anthropic adaptive `output_config.effort:"max"`。
**`xhigh.test.ts`**（3 用例，需 API key，skip）：支持 xhigh 模型成功且有 thinking；不支持模型（responses/completions）报错且 message 含 `"xhigh"`。
**`dialect-thinking.test.ts`**（~10 用例）：gemma/gemini/kimi 的 reasoning/tool/visible 三通道隔离且逐字符分片结果一致；渲染 wire 标记；`parseThinking:false` 原样保留；嵌套 Markdown 围栏；未闭合 thinking 在 flush 时闭合。

### 1.3 error 分类（`packages/ai/test/`）

**`overflow-utils.test.ts`**（~70 行 it.each + 多个 describe）

| 场景 | 输入 | 断言 |
|---|---|---|
| Strata 文本证据 | `400 prompt (105522 tokens)+max tokens(25571) exceeds the context (131072)` 等 4 变体 | `isContextOverflow==true`；Flag.ContextOverflow，非 PayloadRejected |
| 输出上限非 overflow | `400 max tokens (25571) exceeds the output limit (16384)` | false |
| 瞬态 vs 文本 | `503 service unavailable` → false；`maximum context length is 128000 tokens` → true |
| 计入 cached input | usage `{input:10,cacheRead:50,cacheWrite:40}`，window 100→false / 99→true |
| 以 contextTokens 判占用 | `{input:458717,cacheRead:404992,contextTokens:49925}` window 256000→false；`contextTokens:256001`→true |
| **429 veto token-cap 文案** | `429 Too many tokens...`（errorStatus/errorId/文本三源） | false |
| model_context_window_exceeded | finish_reason 文案 | true |
| 413 overflow vs payload 仲裁 | `[413,"Content Too Large"]`→payload；`[413,"maximum context length..."]`→overflow；`[413,"image count exceeds limit..."]`→双 flag |
| 状态 400/413 携带 overflow code | `ProviderHttpError(status,{code:'context_length_exceeded'})` | 400/413→overflow true；413 非 payload；429/402→false |
| 双 flag 歧义仲裁 | 低用量媒体预算 → ambiguous true；provider 报 token 超 → false |

**`rate-limit-utils.test.ts`**（最大文件，~150 用例 it.each）

- `parseRateLimitReason`：中英文/Google/Devin/Kimi/OpenRouter/Cursor 等 → `QUOTA_EXHAUSTED` / `RATE_LIMIT_EXCEEDED` / `MODEL_CAPACITY_EXHAUSTED` / `CONCURRENT_LIMIT` / `SERVER_ERROR` / `UNKNOWN`；并发特性拒绝不得误判 CONCURRENT；计费服务 500 不得判 QUOTA。
- `isUsageLimit`：DashScope/TPM/account rate limit/monthly spend/credits/402 opaque body 等矩阵；402 默认 billing cap（除订阅声明）。
- `isUsageLimitOutcome(status,body)`：429 opaque 可轮换；400 不可；402 计费墙；429 并发文案 transient。
- `calculateRateLimitBackoffMs`：`MODEL_CAPACITY_EXHAUSTED` ∈ [45s,75s]（抖动）；`CONCURRENT_LIMIT==5000`。
- 模型级限流：Devin per-model true；account/weekly/daily/per-minute 文案 false。

**`devin-model-rate-limit.test.ts`**（3 用例，`SqliteAuthCredentialStore.open(':memory:')`）
- per-model 限制只 block `model-limit:<model>`，其他模型可用；reset 20h 保留。
- 未标记 model-scoped 的 account cap 整登录 block，其他模型 depleted。
- model-scoped 不被账户 usage 窗口拉伸（20h 而非 72h）。

**`context-overflow.test.ts`**：真实 API e2e（超窗提示词 → stopReason error + isContextOverflow true），下游不复刻网络用例。

### 1.4 usage 与缓存（`packages/ai/test/`）

**`usage-attribution.test.ts`**（~15 用例）
- reasoning 是 completion 子集：`prompt 1000/completion 100/details.cached 200/reasoning 40` → `{output:100,input:800,cacheRead:200,totalTokens:1100,reasoningTokens:40}`。
- OpenRouter cache 读/写与 input 分离：`prompt_tokens=6000` + `cached_tokens/cache_write_tokens` → `{input,cacheRead,cacheWrite,totalTokens:6250}`。
- 原生 DeepSeek `prompt_cache_hit/miss` → input=miss、cacheRead=hit、cacheWrite=0。
- Vertex `cachedContentTokenCount` 回退。
- 无 reasoning_tokens 时 `reasoningTokens` 为 **undefined**（不产键）。
- OpenRouter 上报 `cost` 覆盖目录估算。
- Responses：`input_tokens_details.cached_tokens` → cacheRead；`orchestration_*` 单列；`cache_write_tokens_details` TTL 桶求和（60+40=100；或 scalar 70 优先）。
- Anthropic `cache_creation` 5m/1h 分桶空桶省略；`server_tool_use` 空省略；`message_delta` 无 cache_creation 不清空已填 cttl；null 字段视为缺失。

**`auth-storage-sqlite-busy.test.ts`**（7 用例）
- `isSqliteBusyError`：识别 `SQLITE_BUSY` / `_RECOVERY`(261) / `_SNAPSHOT`(517) / `_TIMEOUT`(773)；拒绝 LOCKED/CORRUPT/非 Error。
- `open()` 跨持锁进程存活（writer 750ms，retry 预算 ~0/100/300/700ms）。
- 瞬态 `SQLITE_BUSY_RECOVERY` 两次后成功。
- 非 BUSY（IOERR）立即短路（runCalls==1）。
- 重试耗尽抛错含 DB path，且 sleep 恰好 3 次（maxAttempts=4）。

**`auth-broker-refresh-backoff.test.ts`**（7 用例）：最近 mint 复用不延长冷却；delegated durable refresh 不建立本地 mint 冷却；仅 `auth-recovery` 复用；generic forceRefresh 每次 mint；scheduled expiry 绕过复用。下游 OAuth signOut/刷新可借鉴「401 恢复才复用 recent mint」语义。

**`empty-completion-retry.test.ts`**（~14 用例）：空完成/EOS-only 丢弃后交付首个内容（EOS 等待 500ms）；重试耗尽交付空；`pause_turn` 不重试；thinking delta 视为已提交；backoff 异常不吞；`onDiscardedAttempt` 理由 `empty-completion`/`provider-error`；**无 token 无费用不上报，`aiu.nano=5000` 才上报**。

---

## 2. catalog 包测试

**`test/model-thinking.test.ts`**（单文件 150+ 行 it.each，最具参照价值）
- `derived thinking metadata`：按 provider/wire id 推导 `thinking`（effort 梯度、effortMap、requiresEffort、supportsDisplay、prefixBinding、transport mode）。
- `effort ladder and wire map`：`getSupportedEfforts` + `model.thinking.effortMap` 的 provider/host 差异（GLM/DeepSeek/Gemini/Claude/Bedrock/Grok/Qwen/Devin）。
- `thinking transport mode`：opus-4.5=budget-effort、sonnet/haiku-4.5=budget、opus-4.6+=adaptive、Bedrock GPT=effort。
- `thinking wire flags`：requiresEffort/supportsDisplay/prefixBinding 推断与显式 false 优先。
- `thinking-related compat`：reasoningEffortMap / supports* 系列 / server compaction / qwen 模板。
- `Gemini 4` / `Claude Haiku 5.5 discovery`：DAG 阶梯 + 定价物化。
- `model thinking runtime helpers`：
  - `clampThinkingLevelForModel`：命中直返、就近向下、低于最小档→最小档、别名为未服务档时继续向下、`minimal→low` 别名、非推理→undefined、映射再重映射时向下（12 行表）。
  - `requireSupportedEffort`：返回合法档；拒绝时消息含 `Supported efforts: medium, high` / `not supported`。
  - `minimumSupportedEffort` / `defaultSupportedEffort`：按 canonical 顺序取 floor；默认取路由到 requestModelId 的档。
  - `mapEffortToGoogleThinkingLevel`：minimal 在折叠族别名时降 LOW。
  - `mapEffortToAnthropicAdaptiveEffort`：不支持抛错；custom minimal→low。

**`test/published-effort-ladders.test.ts`**（13 用例 it.each + 4 独立）
- 仅 reviewed ladder 是 model-scoped；未知模型先中性猜测。
- 目录替换猜测；gateway 前缀解析上游 host；优先本 host；推断 host 优先于外来全 id；host veto（null）生效；忽略分歧外来 host；接受一致外来 host；网络失败保留猜测；无匹配保留猜测。
- reviewed/非 reasoning 行不查目录。
- provider-wide 未知梯度让位已发布梯度。
- 并发 refresh 合并，但按 fetch 实现隔离数据。
- 目录刷新失败保留上次 good ladder。

**`test/thinking-capability.test.ts`**（8 用例）
- 未知受支持 chat API 提供 6 档 provisional + `unverified:true`；显式 `reasoning:false` / image / embeddings 不产 thinking。
- 保留 reviewed unverified 规则；`withoutUnverifiedThinking` 返回 `reasoning:false,thinking:undefined` 但原对象不变。
- 区分「缺省」与「显式 false」。
- 持久化：缺失/undefined reasoning 恢复 cache；按 endpoint/api/provider/wire id 隔离；`baseUrl` 尾斜杠归一。
- 学会 accepted effort 后 clamp + 稀疏 compat 保留；显式 false 不覆盖；已配置 thinking 不覆盖。
- 二元开关（zai/qwen）不发明 effort 参数；native mode 映射。
- `format:'none'` 区分 native reasoning 与 verified nonreasoning。
- 成功 30 天过期、no-dial 1 天过期；损坏 DB 经 model-cache opener 恢复（下游无此设施）。

**`test/long-context-pricing.test.ts`**（3 用例）：`gpt-5.6-sol` 请求在阈值上/下整单按对应档计费（input/output/cacheRead 三腿 + total）。
**`test/time-based-pricing.test.ts`**（~20 用例）：UTC 半开窗边界；工作日 peak/周末 off-peak；每请求冻结时间戳；Pro/Flash 过渡；首方别名 vs 转售；effective rates 先于 context tier；flat 卡片不读时钟；周期/转换；非法 financial payload 抛 `Invalid time-based-cost`；发现/缓存合并保留自定义计划。
**`test/copilot-tier-cache-price.test.ts`**（6 用例）：省略 cache 腿的继承/按输入比例缩放；上报 long-tier `cache_price` 优先；tier 无法解析时保留其他行；显式 `cache_read_price/cache_write_price`；`batch_size:0` 哨兵只保留本 provider bundled 价；promo 到期不双重折扣。
**`test/model-tokenizer.test.ts`**（7 用例）：只路由有内嵌词表的代；Gemini 文档化 wire model；Gemini4 仅 measured/effort 变体；MiMo/MiniMax/Llama4 用户；Gemma 需匹配已发布词表；`buildModel` 物化 wire tokenizer 且显式覆盖优先。
**`test/models-dev-thinking-reference.test.ts`**（3 用例）：`:thinking` 同 id sibling 使 base 具备 reasoning；带级后缀 `:thinking:low` 同样；他 provider 的 sibling 不提升。

---

## 3. SQLite 测试（`packages/utils/test/`）

**`sqlite-schema.test.ts`**（5 用例；`withStore` 预置 WAL + SCHEMA；`holdWriteLock` 用另一连接 `BEGIN IMMEDIATE`）

| 用例 | 输入 | 断言 |
|---|---|---|
| 最新 schema 在他人持写锁时仍可初始化 | holder `BEGIN IMMEDIATE`，`busy_timeout=0` | `apply` 跑 1 次（只读快路径，零写锁）；holder commit 后本连接可写 |
| 需写 schema 等待写锁后单事务应用 | migrate 建 added 表 + 插行；holder 持锁 | `busy_timeout=0` 时抛 `SQLITE_BUSY`，added 未建；commit 后成功且 added 有行；再次在持锁下幂等（无需写） |
| 其他错误传播且连接保持可写 | `apply` 抛 `broken initializer` | 抛错；`inTransaction==false`；随后 INSERT 成功 |
| 调用方事务内则在该事务应用 | `BEGIN IMMEDIATE` → initialize → `ROLLBACK` | `inTransaction==true`；回滚后 entries 不存在 |
| 只读连接保持只读 | `PRAGMA query_only=ON` | `query_only==1`；INSERT 抛 `SQLITE_READONLY` |

**`sqlite.test.ts`**（10 用例，腐败恢复）：异步初始化失败释放并回滚写事务；默认不轮换证据并报 corruption；非 corruption 失败不轮换；同步恢复保留畸形 schema 页（私有 0600 备份）；sidecars 一并私有备份；并发失败 opener 采用同一替代且不丢彼此写入；二次 corruption 不重复备份；多语句脚本隐藏 corruption 仍触发；init 失败但 quick_check 失败按 corruption 保留。

---

## 4. stats 测试（`packages/stats/test/`）

**`ai-credits.test.ts`**（2 用例）
- 未携带 billing frame 时 `getOverallStats().totalAiuNano === null`（非 0）；`copilot aiu.nano=436590000 + 6790000` → `443380000`；`refreshRollups()` 后 live 与 rollup 一致；`openai-codex` provider 为 **null**，copilot 为数值。
- 畸形 charge（`NaN` / `-1` / `"12"`）→ `totalAiuNano:null`，但 `totalPremiumRequests:3` 保留。

**`tool-approvals.test.ts`**（5 用例）
- 索引 requested/resolved（含 eval `parentToolCallId`）；畸形条目忽略不失败。
- 跨增量 tail sync 合并 request+resolution（pending → approved）。
- fork 共享同 toolCallId 去重。
- 仅 fork 中记录的 resolution 在 pending 同步后仍可合并。
- 升级回填近期 transcript（删除 `tool_approvals_v1` sentinel + tool_approvals + 伪造 file_offsets）。

**`dashboard-schema-migration.test.ts`**（2 用例）：pre-aiu_nano 库首次查询前迁移（overview `totalAiuNano:null`、模型行可读、列存在）；锁定 init 时查询报 locked/busy 而非 `no such column: aiu_nano`，失败 init 不发布未迁移句柄，释放后重试完成迁移。

**`live-full-sync-schedule.test.ts`**（3 用例）：full sync 间隔从**上次结束**起算（初始同步超时后仍等满一个间隔）；请求型 full sync 重启日程；**watcher debounce 在持续写入、时钟倒退下仍在 max-wait 内同步一次**。
**`live-watcher.test.ts`**（1 用例，linux）：另一 sessions 目录不可读时仍同步可写 transcript。
**`db-open-lock.test.ts`**（6 用例）：重开已初始化库不抢写锁（<2s）；他人写锁下仍可 `readDailyActivity`；rollup 由其他版本构建 / 无 hourly rollup 时读原始行；无库时返回 null；瞬态写锁失败不发布未迁移单例、重试后补完迁移与 backfill sentinel。
**`sync-serial.test.ts`**（5 用例）：`workers:1` 不起 worker；macOS 串行且 smoke skip；跳过 `.omp-gc-compress-*` 但保留其他 dot 目录；未变化少文件不起 worker；`workers:2` 单文件也起 worker 池。
**`incremental-tail.test.ts`**（~20 用例）：fork 记录保留（message/user/tool/tool-entry）；backfill cursor 失效时重建；中断后二次替换仍检测；缺失/非法 parser_state 重建；跨重启只读增量且保留 priority 计费；设备号变化仍只读新字节；replace/truncate/同 inode 增长重建 totals 且不残留旧 tier；升级 offset-only 保留 active tier；worker 协议与重启携带 service-tier reset；不完整末行重试保留前序 tier；写失败回滚删除+cursor；批量写失败回滚全部；committed-batch 回调中断后恢复不重复；fork 请求在被替换后保留；不可读 fork 恢复；committed replacement 后恢复 fork 协调。

**wire `relay-retry.ts`**（源码 `packages/wire/src/relay-retry.ts`，无单测）：`RETRY_BASE_MS=1000`、`RETRY_MAX_MS=30000`、`delay = min(1000*2^attempt,max) * (0.75+random*0.5)`、`pending` getter、`clear()` 取消。下游应补纯函数测试（见 §5）。

---

## 5. 下游 TDD 清单（合并 deep-07 / deep-08 并去重）

> 说明：★=上游直接有测试可参照；◇=上游无独立测试（推导）；下游路径按 deep-07/08 落点。所有用例走 jest（`testEnvironment: node`），禁用 `any`。

### 5.1 OAuth（`src/main/utils/aiHelper/ai/provider/omp/__tests__/`）

| # | 文件 | 用例 | 断言 | 来源 |
|---|---|---|---|---|
| O1★ | `secureCompare.test.ts` | 等长/不等长/超长字节比较 | 正确 true/false；长度差并入 diff；遍历最长输入不抛错 | deep-07 #9 + upstream timingSafeEqual |
| O2★ | `callbackServer.test.ts` | state 不匹配伪造回调 | 忽略并继续等待（不结束），不误判失败 | deep-07 #1 +#3 |
| O3★ | `callbackServer.test.ts` | `error=access_denied` 且 state 匹配 | 结果为 `canceled`（HTTP 200 语义），不计失败 | deep-07 #2 |
| O4★ | `callbackServer.test.ts` | `error=access_denied` 且 state 不匹配 | 忽略，继续等待（防本地伪造） | deep-07 #3 |
| O5★ | `callbackServer.test.ts` | 自定义 `timeoutMs` 到期 | `failed{code:'timeout'}`，与 cancelled 区分 | deep-07 #4 |
| O6★ | `callbackServer.test.ts` | 只绑 `127.0.0.1`；preferredPort 占用回退 | 非 localhost；redirectUri 记录实际端口 | upstream port-fallback/security |
| O7★ | `oauthSignOut.test.ts` | signOut hook 抛错 | `removed:true` 且带 `signOutError` | deep-07 #5 |
| O8★ | `oauthSignOut.test.ts` | 无凭证 | `removed:false`，不调 hook | deep-07 #6 |
| O9◇ | `oauthSignOut.test.ts` | `deviceBound:true` | 标记不进入共享存储（下游落为存储标记） | deep-07 #7 |
| O10★ | `callbackServer.test.ts` | 手动粘贴 denied（本流程 state / 他流程 state） | 本流程结束登录（OAuthError code access_denied）；他流程忽略重试 | deep-07 #8 + manual-input |
| O11★ | `oauthFlow.test.ts`（已有） | PKCE S256 / 授权 URL / token 交换 / device code | 保持现有断言；补「2xx 缺 access token 报错」 | 已有 + upstream |

### 5.2 reasoning / thinking（`ai/provider/__tests__/discoveredModelMetadataCore.test.ts`、`aiRuntime/core/__tests__/thinkingLadderCore.test.ts`）

| # | 文件 | 用例 | 断言 | 来源 |
|---|---|---|---|---|
| R1★ | `discoveredModelMetadataCore.test.ts` | `reasoning:{supported_efforts:['max','low','high'],default_effort:'high'}` | efforts 归一化、defaultEffort='high'、supportsReasoning=true | deep-07 #10 |
| R2★ | 同上 | 嵌套 `metadata.reasoning:{supported_efforts:[{effort:'low'},...]}` | 解析对象 item | deep-07 #11 |
| R3★ | 同上 | flat + 对象并存 | flat（supported_reasoning_levels）胜出 | deep-07 #12 |
| R4★ | 同上 | `reasoning:true` / `false` | true=native 无梯度；false=supportsReasoning false 且无梯度 | deep-07 #13 |
| R5★ | 同上 | `reasoning_required:true` | requiresEffort=true；mandatory-only 仍可选有效档 | deep-07 #14 + requires-effort |
| R6◇ | 同上 | 非法对象（`supported_efforts:123`） | 返回 undefined，不抛错 | deep-07 §2.5 |
| R7★ | 同上 | normalize/merge 往返旧缓存 | 旧快照无字段不报错；新字段缺省不产键 | deep-08 §3.4 |
| R8★ | `thinkingLadderCore.test.ts` | `getSupportedEfforts` | reasoning=false→[]；无 efforts→[]；正常有序 | deep-08 §2.4-1 |
| R9★ | 同上 | `clampThinkingEffort` | 命中直返；effortMap 别名；就近向下；低于最小→最小；非推理 undefined | deep-08 §2.4-2 + model-thinking |
| R10★ | 同上 | `resolveWireModelId` | effortRouting 按 effort 取；off 键；回退 requestModelId ?? id | deep-08 §2.4-3 |
| R11★ | 同上 | `defaultSupportedEffort` / `minimumSupportedEffort` | 按 effortRouting 默认；无匹配回退最小 | deep-08 §2.4-4 |
| R12★ | 同上 | `withoutUnverifiedThinking` | unverified 清空 thinking 且 reasoning=false | deep-08 §2.4-5 |

### 5.3 默认模型（`ai/provider/omp/__tests__/defaultModel.test.ts`）

| # | 用例 | 断言 | 来源 |
|---|---|---|---|
| D1◇ | 无模型 + ambient bedrock/vertex 凭证，登录 google | 采纳 google 模型而非 ambient | deep-07 #15 |
| D2◇ | 已有模型 | `already-has-model`，不覆盖 | deep-07 #16 |
| D3◇ | 配置 default 角色命中候选 | default 角色优先于 provider 首个 | deep-07 #17 |
| D4◇ | provider 无候选但有其他 concrete | 回退其他；全 stray → `no-candidate` | deep-07 #18 |
| D5◇ | definition.defaultModelId 存在 | preferred 池内优先它 | deep-07 §3.5 |

### 5.4 压缩设置（`aiRuntime/ide/chat/__tests__` 或 `core`）

| # | 用例 | 断言 | 来源 |
|---|---|---|---|
| C1◇ | `summaryMaxTokens` unset | `floor(min(0.8*reserve,16384))`；reserve 16384→13107；大 reserve→16384 | deep-07 #19 |
| C2◇ | `summaryMaxTokens=8000`，模型 maxTokens=4000 | clamp 到 4000；无上限→8000 | deep-07 #20 |
| C3◇ | `handoffTimeoutSeconds` 0/undefined/300 | 0=off；300→300000ms；超时归类 failed 且非取消 | deep-07 #21 |

### 5.5 catalog 扩展（`ai/provider/__tests__/discoveredModelMetadataCore.test.ts`、`core/__tests__`）

| # | 用例 | 断言 | 来源 |
|---|---|---|---|
| L1★ | 长上下文/服务档/能力 flags 解析 | 字段物化；非法腿丢弃；缺省不产键 | deep-08 §3.4 + long-context |
| L2★ | `resolveEffectivePricingCard` 阈值上/下（含 inclusive） | 正确选档 | deep-08 §3.4 + long-context |
| L3★ | `serviceTierCostMultiplierWithSource` | overrides 优先；缺省回落 0.5/2/6；非法回落 | deep-08 §3.4 + service-tier |
| L4★ | `resolveCapabilityFlags` | 发现值优先、缺省回落、全空→{} | deep-08 §3.4 |
| L5◇ | `deriveProviderIdentityKey` / `parse` | 同输入稳定；account/baseUrl 不同键不同；尾斜杠/大小写归一同键；parse 往返 | deep-08 §2.4-6 |
| L6★ | tokenizer 未知族降级 | 未知→undefined/o200k 近似，不声称精确 | deep-08 §5 + model-tokenizer |

### 5.6 SQLite 幂等 schema（`src/main/utils/sqlite3/__tests__/`）

| # | 用例 | 断言 | 来源 |
|---|---|---|---|
| S1★ | 最新 schema | 零写锁；恢复原 query_only（knex 路径：版本未变直接返回不进事务） | deep-08 §4.4-1 + sqlite-schema |
| S2★ | apply 抛 SQLITE_READONLY | 升级 `BEGIN IMMEDIATE` 成功；已在事务内直接 apply | deep-08 §4.4-2 |
| S3★ | `isSqliteBusyError`/`isSqliteReadOnlyError` | 识别 BUSY/_SNAPSHOT/_TIMEOUT/READONLY | deep-08 §4.4-3 + auth-storage-sqlite-busy |
| S4★ | BUSY 两次后成功 | 休眠序列 100/200ms；耗尽抛错；文件 identity 变化返回 undefined | deep-08 §4.4-4 |
| S5★ | `sqliteFileIdentity` | 不存在 null；stat 失败 undefined | deep-08 §4.4-5 |

### 5.7 stats / collab / retry（`aiRuntime/ide/{stats,collab}/__tests__`、`core/__tests__`）

| # | 用例 | 断言 | 来源 |
|---|---|---|---|
| T1★ | `createAsyncSingleton` | 并发 3 次只调 factory 1 次；reject 后可重试 | deep-08 §5.4-1 + initDb 二次判空 |
| T2★ | `toolApprovalMergeCore` | 按 (sessionFile,toolCallId) 合并；跨批；空不覆盖 | deep-08 §5.4-2 + tool-approvals |
| T3★ | aiu 聚合 | undefined→null；`aiuNano=0`→0（≠null）；混合保留 | deep-08 §5.4-3 + ai-credits |
| T4★ | `liveVersionThrottle` | maxWait 强制 bump；syncing 降频；dispose 清定时器 | deep-08 §5.4-4 + live-full-sync |
| T5★ | `RelayRetry` | 1s→2s→…→30s 封顶；抖动 ±25%；clear 后 pending=false 且不触发；重复 schedule 不叠加 | deep-08 §5.4-5 + relay-retry 源码 |
| T6★ | `retryAfterCore` | IMF/RFC850/asctime（无时区按 GMT）/ISO/`retry-after-ms`/标签化 body/`rests until`；负值与过期 undefined | deep-08 §5.4-6 + fetch-retry |

### 5.8 ai 增量（`aiRuntime/core/__tests__`）

| # | 用例 | 断言 | 来源 |
|---|---|---|---|
| A1★ | Responses 缓存 usage | 仅 write TTL 桶→cacheWrite>0；读写均非 0 | deep-08 §6.4-1 + usage-attribution |
| A2★ | `createThinkingBlockTimer` | start→end 正 duration；未 end 不产；多块隔离 | deep-08 §6.4-2 |
| A3★ | `shouldReportDiscardedAttempt` | 无 token 无费用 false；totalTokens>0 true；`aiuNano=0` true | deep-08 §6.4-3 + empty-completion |
| A4★ | `decideTransportRetry` overflow-by-code | `context_length_exceeded`/`model_context_window_exceeded`→不可重试 reason context-overflow；429/402 不误判；cause 链识别 | deep-08 §6.4-4 + overflow-utils |
| A5★ | `isAccountBlockedForModel` | 模型级只锁该模型；账户级全锁 | deep-08 §6.4-5 + devin-model-rate-limit |

**合计**：合并去重后约 **52 条纯核心用例**（OAuth 11、reasoning 12、默认模型 5、压缩 3、catalog 6、SQLite 5、stats/collab 6、ai 增量 5），比 deep-07 的 22 + deep-08 的 30–34 更精简（删除重复的「reasoning 对象解析」「state 比较」「relay 退避」），新增上游直取的 `SQLITE_BUSY` 家族、`aiu NULL≠0`、`access_denied+state`、`429 veto overflow`、`Retry-After HTTP-date` 断言。

---

## 6. 下游设施差异与替代方案

| 上游设施 | 下游现状 | 替代 / 落地策略 |
|---|---|---|
| `agent.db` + OS-vault 凭据库（`SqliteAuthCredentialStore`/`credential-cipher`） | 无；凭据由 Electron `safeStorage`/本地存储管理 | 不引入 SQLite 凭据库；`deviceBound` 落为「本地存储标记 + 不导出共享」；`signOut` 走本地 hook，失败仍删凭证并回传 `signOutError` |
| `packages/utils/src/sqlite.ts` 的 `query_only` 只读快路径（Bun `db.query/pragma/inTransaction`） | `sqlite3` 基于 **knex** + `better-sqlite3`；`sqliteConnectionPragmas` 仅 `busy_timeout=10000`/WAL/NORMAL/foreign_keys | 原生 better-sqlite3 路径（`openclaw-auth-sqlite`）用 `initializeSqliteSchema`；knex 路径新增 `initializeKnexSchema`，以 `schema_meta` 版本号「未变直接返回」近似零写，**承认无真正 query_only 只读事务**（deep-08 §4.3 已标注） |
| `stats` SQLite（`messages.aiu_nano`、`tool_approvals` 表、rollup） | 下游为 **JSONL 账本 + rollup**（`usageJournalStore`/`usageRollupStore`/`costDashboard*`），无 SQLite/无 aiu/无 tool_approvals | `usageJournalCore` 增可选 `aiuNano?`（缺省不产键）与 `toolApprovals?`；聚合层统一 `null ≠ 0`；审批用 `toolApprovalMergeCore` 纯函数按 `(sessionFile, toolCallId)` 合并；文件锁沿用 `statsStoreLock`（已有 timeout/stale/poll） |
| `stats/live.ts` `WATCH_MAX_WAIT_MS=5000`、full-sync 结束重排、`SYNCING_VERSION_THROTTLE_MS=15000` | 下游 `usageStatsPush`/`liveVersionThrottle` 有 1s 节流，无 max-wait/syncing 降频 | 扩展 `liveVersionThrottle` 注入 `maxWaitMs`/`syncingThrottleMs`/`now`/`schedule`，Jest 假定时器覆盖「持续请求不饿死」 |
| `wire/relay-retry.ts`（1000ms 起、30s 封顶、±25%） | `relayClientCore.scheduleReconnect` 指数 500ms/15000ms **无抖动**，内联定时器 | 新增 `relayRetryCore.ts` 委托 `RelayRetry`，主动关闭 `clear()`；行为变更 500/15s→1s/30s 需验证阶段实测 |
| `utils/fetch-retry` Retry-After（RFC9110 三式/asctime/标签化 body/ISO/`rests until`/负值钳制） | `core/retryAfterCore.ts` 已覆盖 header 五源 + body 绝对戳/中文，但缺 HTTP-date/asctime/标签化/`retry-after-ms`/`rests until`/负值钳制 | 直接补 `retryAfterCore` 纯函数并复用上游 `fetch-retry.test.ts` 的相对/绝对/HTTP-date 断言矩阵 |
| `empty-completion-retry.ts` `onDiscardedAttempt` | `core/emptyCompletionRetryCore.ts` 有 `shouldRetryEmptyCompletion`/`PreOutputEventBuffer`，无回调与丢弃计费 | 增 `shouldReportDiscardedAttempt`（`totalTokens>0 || aiuNano!==undefined`）与 `OnDiscardedAttempt`，回调异常吞掉不失败主请求 |
| `types.ts ThinkingContent.duration` 块级 | `core/reasoningTiming.ts` 仅段级 `reasoningDurationMs`（未持久化） | 新增 `createThinkingBlockTimer`，与段级语义分开命名（deep-08 风险 2） |
| `error/flags.ts CONTEXT_OVERFLOW_CODE_PATTERN` | `llmErrorClassifyCore` 有传输/配额/429，overflow 靠文本匹配 | 新增按码分类 `reason:'context-overflow'`，前置排除 429/402（复用 `overflow-utils` 矩阵） |
| `stats initDb` `await mkdir` 后二次判空 | 下游 `getUsageJournalStore` 有 registry 去重，但服务层无并发安全惰性单例 | 新增 `createAsyncSingleton`（缓存 in-flight promise，失败清空可重试） |
| bun:test / `Bun.serve` / `bun:sqlite` / `Promise.withResolvers` / `TempDir` | 下游 jest + Node；jest 无 bun 内建 | 用 `jest.spyOn`/`fs.mkdtemp`/`AbortSignal.timeout`；callback 服务器测试用 Node `http` + `fetch`（127.0.0.1）；SQLite 测试用 `better-sqlite3` 真实临时库（禁用 mock 内存 shim 冒充） |

---

## 7. 风险

1. **测试框架移植成本**：上游 ~600 逻辑用例多为 bun 专用（`TempDir`/`Bun.serve`/`bun:sqlite`/`import.meta.dir`）；直接照搬会大量失败。应只移植**语义与断言**，按下游 jest + better-sqlite3 + Node http 重写，禁止为了跑通而降级断言。
2. **OAuth 回调服务器是新增设施**：上游 `callback-server-security` 依赖 `parseHTML` 验证 XSS 惰性；下游 Electron 渲染层登录 UI 不同，`/launch`、成功页自动关闭、300ms 手动关闭提示等 UI 用例**不适用**；只保留「state 恒定时间、access_denied=取消且需 state、超时=失败、只绑 127.0.0.1、端口 fallback」等安全语义用例。
3. **默认模型采纳无上游单测**：D1–D5 为推导，必须明确 `hasConcreteAuth`（显式 Key/OAuth vs 纯 env）与「会话采纳不持久化」语义，否则 stray 凭证误选与用户配置污染两条老问题会复现。
4. **aiu NULL≠0 是口径红线**：上游 `ai-credits` 明确「无 billing frame → null，畸形 → null，0 是有效值」。下游 JSONL→aggregate→costDashboard 三层任一处 `?? 0` 都会把「未知」显示成「0 credits」，T3 必须三处统一断言。
5. **SQLite 语义不等价**：knex 无 `query_only` 只读事务，`initializeKnexSchema` 的「版本未变直接返回」只是近似；若按上游断言「持写锁下仍零等待初始化」会在 knex 路径失败——S1 需按路径分派断言，不可混用。
6. **`SQLITE_BUSY` 家族识别依赖错误形状**：`better-sqlite3` 抛 `SqliteError`（`code` 字段）与 Bun `errno` 不同；`isSqliteBusyError` 需同时看 `code` 与 `errno`，并覆盖 `SQLITE_BUSY_SNAPSHOT`/`SQLITE_BUSY_TIMEOUT`（上游 261/517/773），否则 WAL 恢复竞态仍会漏重试。
7. **relay 退避参数变更**：1s/30s + 抖动会改变弱网重连体感；T5 需同时断言「封顶 30s」「抖动区间」与「主动关闭立即取消」，实机再核对断线次数。
8. **403/402 与 overflow 的交叉**：上游 `overflow-utils` 明确 429/402 携带 overflow code **不判 overflow**，且 402 默认计费墙。下游 `llmErrorClassifyCore` 若把 overflow 判定插在额度分支之前会误伤计费墙，A4 必须覆盖「400/413 是 overflow、429/402 不是」的矩阵。
9. **未验证**：本轮未运行任何构建/测试；以上「可通过」结论基于源码与既有测试文件名推断，落地前须以下游 jest 全量补跑，并按 AGENTS.md 在明暗两套主题实机核对 yuna thinking 阶梯/长上下文/服务档面板的视觉与文字间距。
