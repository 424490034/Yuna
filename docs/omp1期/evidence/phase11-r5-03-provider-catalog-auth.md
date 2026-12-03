# R5-03 第十一轮 OMP 同步：Provider / 模型目录 / 鉴权 OAuth 差异分析

> 性质：只读探索产出。未改业务代码、未提交、未改上游、未在上游执行 `bun install`；仅写本 evidence 文件。
> 上游只读仓：`D:\code\oh-my-pi`，基线 tag `v19.2.1` → 目标 tag `v19.4.0`（`v19.4.1` 未发布，未使用）。
> 下游：`D:\code\me\yuan-platform`，分支 `vite`，worker 锁 `@oh-my-pi/pi-coding-agent 19.2.1`（`build/ide-tool-poc/package.json:6`）。
> 范围：`packages/ai`、`packages/catalog`（含 models.dev 快照与生成脚本）在 v19.2.1→v19.4.0 的 Provider/模型目录/OAuth 差异。
> 口径：所有结论附上游 `文件:行号` 或命令输出；未确认项单列 §8。

---

## 1. 结论摘要

1. **模型目录规模扩张**：bundled `models.json` 从 84 provider / 6236 model 增至 86 provider / 6304 model；新增 3 个 provider（`kimi-code-global`、`refuseless`、`verda`），删除 1 个 provider（`google-antigravity`，22 model）。体积 1,248,987 → 1,275,644 字符。
2. **Provider 注册体系「去类型化」**：删除 `KnownProvider`、`AuthProviderId`、`LoginProviderId`、`compat/auth-ids`、`compat/provider-ids`，provider id 全部改为 `string`。这是 19.3.0 的显式 Breaking Change（`packages/catalog/CHANGELOG.md`）。
3. **Google 家族重构**：`google-gemini-cli` API 被 `google-interactions` 取代；`google-antigravity` provider（provider KDL + OAuth + usage + images + discovery）整体删除；新增 `/login google`（AI Studio API key）。
4. **新增 4 家 Provider**：`verda`（Verda Inference）、`arkanecloud`（ArkaneCloud）、`refuseless`（Refuseless）、`kimi-code-global`（kimi.ai 全球版 Kimi Code）；`kimi-code` 重命名展示为「Kimi Code (China)」。
5. **Moonshot 环境变量收紧（破坏性）**：Moonshot 仅接受 `MOONSHOT_API_KEY`，删除历史 `KIMI_API_KEY` 回退；`KIMI_API_KEY` 改为专属于 `kimi-code`。
6. **鉴权/凭据强化**：OAuth 回调 state 常量时间比较、`access_denied` 取消态、可配置回调超时；新增 DPoP（RFC 9449）设备密钥；新增 `signOut` API 与 `sign-out` hook；认证 SQLite schema v8→v9 增列 `salt` 并支持静态加密（OS vault 主密钥 + HKDF/AES-256-GCM）。
7. **模型/兼容 schema 增字段**：`Model` 新增 `priorityLane`、`voice`、`speechFormats`；`Usage` 新增 `aiu`/`aiuMissing`；响应体新增 `reasoningSummaryDefault`；Anthropic 新增 `additiveSessionHeader`；DeepSeek 新增 `neutralizeDeepseekSpecialTokens`；新增 `xai-stt` runner API 与 `SPEECH_FORMATS`。
8. **下游映射**：下游为基于 `@ai-sdk` 的自研实现，非直接依赖上游包；需同步的是 provider 注册表、OAuth 模型清单、兼容族、凭据刷新/存储与目录来源（详见 §7）。

---

## 2. 证据与命令

### 2.1 使用命令（只读）

```powershell
# 标签确认
git -C D:\code\oh-my-pi tag --list "v19.*"     # v19.2.1 / v19.4.0 / v19.4.1
git -C D:\code\oh-my-pi log --oneline -3 v19.4.0  # b28a3d938d chore: bump version to 19.4.0

# 源码差异（排除 test）
git -C D:\code\oh-my-pi diff --stat v19.2.1 v19.4.0 -- packages/catalog/src packages/catalog/scripts packages/ai/src
# 277 files changed, 15707 insertions(+), 57521 deletions(-)

# 模型目录统计：解析两版 models.json 的 providers[]（每 provider = [id, constRef, rows[]]）
node -e "…对比 keys/rows 计数…"

# 精确行号
git grep -n "<symbol>" v19.4.0 -- <path>
```

### 2.2 模型目录计数（命令实测）

```
19.2.1 providers: 84  models: 6236
19.4.0 providers: 86  models: 6304
ADDED providers: kimi-code-global(6), refuseless(9), verda(2)
REMOVED providers: google-antigravity(22)
model-count changed providers:
  aiand:12->14, amazon-bedrock:235->239, azure:46->47, cloudflare-ai-gateway:136->140,
  deepinfra:96->97, google-vertex:40->39, huggingface:91->124, kilo:743->749, local:14->15,
  mistral:44->45, modular:5->9, nanogpt:1251->1267, novita:78->43, nvidia:175->177,
  openai:75->80, opencode-go:59->60, opencode-zen:139->141, openrouter:612->615,
  stepfun:4->5, synthetic:12->13, together:43->55, venice:197->201,
  vercel-ai-gateway:427->429, xai-oauth:12->13, zai:20->21, zenmux:323->324
```

### 2.3 关键源码摘录

`packages/catalog/src/types.ts`（KnownApi 与 runner API）：`google-gemini-cli` → `google-interactions`，新增 `xai-stt`。

```ts
// packages/catalog/src/types.ts:19 (v19.4.0)
	| "google-interactions"
// packages/catalog/src/types.ts:69 (v19.4.0)
	"xai-stt",
```

`packages/ai/src/api-registry.ts:29`：

```ts
	"google-interactions",
```

`packages/catalog/src/model-catalog-format.ts`（目录 v1 增可选 `providerHashes`，旧快照仍可读）：

```ts
// packages/catalog/src/model-catalog-format.ts:21-22
	/** Digest of each decoded slice in runtime row/property order, not encoder input order. */
	providerHashes?: Record<string, string>;
// :196
	return JSON.stringify({ ...data, providerHashes: hashes } satisfies CatalogData);
```

`packages/catalog/src/compat/rules/auth/_order.kdl:4`（登录列表增删）：

```kdl
login-order "openai-codex" "anthropic" "anthropic-long-lived" "zai" "zai-coding-plan" "kimi-code-global" "kimi-code" "openrouter" "github-copilot" \
	"cursor" "devin" "devin-cli" "devin-windsurf" "antigravity-cli" "google" "openai-codex-device" "xai" "xai-oauth" \
	"kiro" "gitlab-duo" "gitlab-duo-agent" "alibaba-coding-plan" "alibaba-token-plan" "aiand" "abliteration" "arkanecloud" "refuseless" "zhipu-coding-plan" \
```

---

## 3. 模型目录变化

### 3.1 Provider 增删

| 变更 | Provider | 依据 |
|---|---|---|
| 新增 | `kimi-code-global`（6 model） | `packages/catalog/src/compat/rules/providers/kimi-code-global.kdl:4` |
| 新增 | `refuseless`（9 model） | `packages/catalog/src/compat/rules/providers/refuseless.kdl:4` |
| 新增 | `verda`（2 model） | `packages/catalog/src/compat/rules/providers/verda.kdl:1` |
| 删除 | `google-antigravity`（22 model） | v19.2.1 存在 `providers/google-antigravity.kdl`，v19.4.0 已删；models.json 计数 22→0 |
| 展示改名 | `kimi-code` → "Kimi Code (China)" | `packages/catalog/src/compat/rules/auth/kimi-code.kdl`（name 改动） |

### 3.2 代表性模型增删（按 provider 取自 rows[].id 差异）

| Provider | 新增 | 删除 |
|---|---|---|
| openai | `gpt-6-*` 系列 4 个 healthcare、`gpt-transcribe` | — |
| deepinfra | `Qwen/Qwen3-TTS`、`sesame/csm-1b`、`tencent/Hy4-flash`、`thinkingmachines/Inkling-2-Mini`、`inclusionAI/LingSante-3.1-air-VL` | `ByteDance/Seed-1.8`、`Seed-2.0-mini`、`granite-4.2-8b`、`Nemotron-Content-Safety-3.5` |
| openrouter | 5 个 STT（`openai/gpt-transcribe`、`whisper-large-v3-turbo`、`nvidia/nemotron-3.5-transcribe`、`elevenlabs/scribe-v2`、`assemblyai/universal-3-6-pro`、`deepgram/nova-3`、`qwen/qwen3-asr-1.7b`、`x-ai/grok-stt-2.0` 等）、`mistralai/*-2512:batch` | `moonshotai/kimi-k2*`、`mistral-medium-3/3.1`、`qwen3-235b-a22b-thinking`、`unbiased/pareto-*`（含 `~unbiased/pareto-latest`） |
| google-vertex | `deepseek-ai/deepseek-v4.1-flash-1017-maas` | `claude-opus-4-5@20251101`、`gemini-3.7-flash` |
| together | `Qwen4-Max`、`Qwen3.8-Flash`、`DeepSeek-V4.1-Flash-1017`（含 `-fast`）、`MiniMax-M3.1-Flash`、`Muse-Glimmer-30B` 等 12 个 | — |
| local | `fluid-speech-pro`（新默认听写）、`parakeet-tdt-0.6b-v2` | `parakeet-tdt-0.6b-v3` |
| modular | `Muse-Glimmer-30B`、`Nemotron-3.5-Lightning`、`qwen3.8-27b`、`glm-5.3` | — |
| zai | `glm-4-32b-0414-128k` | — |
| stepfun | `step-5` | — |
| novita | — | 大量削减 78→43（需逐条核对，见 §8） |

> 证据：`packages/catalog/CHANGELOG.md`（19.4.0/19.3.0 条目明确：Verda、ArkaneCloud、Refuseless、kimi-code-global、`gpt-transcribe` 替代 whisper/4o-transcribe、OpenRouter 8 个 STT、DeepInfra TTS、Factory Droid Gemini 4 Neon/Hydrogen、Devin 改为 lead 模型 + `/fast`）。

### 3.3 上下文窗口 / 最大输出 / 价格 / 能力标志变化（规则层代表）

- `factory-droid`：新增 `gemini-4-neon`（context 1,048,576 / max 65,536 / credit input 1.2 output 5）、`gemini-4-hydrogen`（context 1,000,000 / max 65,536 / credit input 0.6 output 5），均在 `packages/catalog/src/compat/rules/providers/factory-droid.kdl`（新增 seed 与 `models` 段）。
- `gitlab-duo-agent`：按模型族钉死上下文窗口（anthropic opus/sonnet → 1,000,000；gemini → 1,000,000；gpt_5/gpt-5 → 400,000），`packages/catalog/src/compat/rules/providers/gitlab-duo-agent.kdl`。
- `github-copilot`：long-context `-1m` 行新增 `tier-cache-follows-input #true`（cache-read/write 随 input 2×），`packages/catalog/src/compat/rules/providers/github-copilot.kdl`。
- `alibaba-token-plan`：`deepseek-v4.1-flash` / `deepseek-v4.1-flash-1017` 增加 image 输入（class deepseek family flash revision `>=4.1 <4.2` → `input-modalities "text" "image"`），`packages/catalog/src/compat/rules/providers/alibaba-token-plan.kdl`。
- `antigravity-cli`：新增 `pricing-status "included"`（计划内零费率不再渲染为 free），`packages/catalog/src/compat/rules/providers/antigravity-cli.kdl`。
- `verda`：seed `kimi-k3-1-pro` context 1,048,576/max 131,072、`deepseek-4-1-flash-1017` context 1,048,576/max 393,216；`verda.kdl` 注释说明 `deepseek-4-1-flash-1017` 启用 `none-effort` 关闭思考 + image。

### 3.4 Schema 字段增删（`packages/catalog/src/types.ts`）

| 类型 | 变化 | 行号 |
|---|---|---|
| `Model` | 新增 `priorityLane?: PriorityLane`（Devin `-fast/-priority/-lightning` 快车道） | :1708 |
| `Model` | 新增 `voice?: string`、`speechFormats?: SpeechFormat[]` | :1835 / :1837 |
| `Usage` | 新增 `aiu?: {...}`、`aiuMissing?: boolean`（GitHub Copilot AI credit） | :284 / :300 |
| `ResolvedOpenAIResponsesCompat` | 新增 `reasoningSummaryDefault?: "auto"\|"detailed"\|"concise"` | :1250 |
| `AnthropicCompat` | 新增 `additiveSessionHeader?: "x-client-session-id"` | :881 |
| `OpenAICompat` | 新增 `neutralizeDeepseekSpecialTokens?: boolean` | :618 |
| `ModelTokenizer` | 由联合类型改为 `MODEL_TOKENIZERS` 常量元组，新增 `qwen2/minimax/llama4/gemma3/gemma4/gemini4` | :1596–1614 |
| `SPEECH_FORMATS`/`SpeechFormat` | 新增并从 `pi-ai` 迁至 `@oh-my-pi/catalog` | :100–101 |
| `AntigravityModelWireProfile` / `Model.antigravityWireProfiles` | 删除 | （移除） |
| `dropUnsignedThinking`/`ccaLegacyParametersSchema`/`flashStreamLeakWorkaround`/`claudeThinkingBetaHeader`/`antigravityClaudeToolMode`/`antigravityUsageLabel` | 删除（GoogleCompat 精简） | （移除） |

`model-catalog-format.ts` 的目录版本仍为 `version: 1`，仅新增可选 `providerHashes`；旧快照无需重编码即可读。

---

## 4. Provider 变化

### 4.1 新增 Provider（注册 + 鉴权 + 发现）

- **verda**：`provider "verda"`（`providers/verda.kdl:1`）默认模型 `kimi-k3-1-pro`，`env VERDA_INFERENCE_API_KEY`，`base-url https://inference.verda.com/v1`；鉴权 `login "api-key"` + `validate models-endpoint url=https://inference.verda.com/v1/models`（`auth/verda.kdl:1`）。
- **arkanecloud**：`provider "arkanecloud"`（`providers/arkanecloud.kdl:2`）默认 `deepseek-ai/DeepSeek-V4-Flash`，`env ARKANECLOUD_API_KEY`，`thinking-format "openai"`，`reasoning-disable-mode "cline-enabled-false"`；鉴权 `validate models-endpoint url=https://console.arkanecloud.com/api/v2/models`（`auth/arkanecloud.kdl:1`）。
- **refuseless**：`provider "refuseless"`（`providers/refuseless.kdl:4`）默认 `glm-5.3-abliterated`，`env REFUSELESS_API_KEY`，`base-url https://api.refuseless.com/v1`，`dynamic-models-authoritative`；鉴权 `validate models-endpoint url=https://api.refuseless.com/v1/models`（`auth/refuseless.kdl:1`）。
- **kimi-code-global**：`provider "kimi-code-global"`（`providers/kimi-code-global.kdl:4`）默认 `kimi-for-coding`，`env KIMI_CODE_GLOBAL_API_KEY`，`base-url https://api.kimi.ai/coding/v1`，`kimi-code-endpoint #true`；鉴权为 `device-code` OAuth，`client-id 17e5f671-…`，host 覆盖 `KIMI_GLOBAL_OAUTH_HOST`/`KIMI_GLOBAL_AUTH_HOST`（`auth/kimi-code-global.kdl:3`）。

发现工厂注册在 `packages/catalog/src/provider-models/descriptors.ts`：新增 `arkaneCloudModelManagerOptions`、`refuselessModelManagerOptions`、`verdaModelManagerOptions`，以及 `"kimi-code-global": config => kimiCodeModelManagerOptions(config, "kimi-code-global")`。

### 4.2 端点 / baseURL 变化

- `hosts.ts`：`moonshotNative` 新增 `kimi-code-global` 与 `api.kimi.ai`：`urlMarkers: ["api.moonshot.ai", "api.kimi.com", "api.kimi.ai"]`（`packages/catalog/src/hosts.ts`）。
- `kimi-code`：base-url 显式化为 `https://api.kimi.com/coding/v1`（带 `env KIMI_CODE_BASE_URL` 覆盖），并把 `env KIMI_API_KEY` 提升到 provider 级（不再只在 `discovery` 内）。
- `moonshot`：仅 `env "MOONSHOT_API_KEY"`（`providers/moonshot.kdl:9`），删除 `KIMI_API_KEY` 回退。
- `hosts.ts` 新增 `hasLocalLoopbackBaseUrl()`（localhost/RFC1918/`.local` 判定），并删除 `isAzureDeploymentsUrl()`。

### 4.3 流式 / Responses / header 约定

- `github-copilot`（`providers/github-copilot.kdl`）：
  - `on-api "anthropic-messages" "openai-responses" { reports-aiu #true }` —— 终态 usage 帧上报 AI credit。
  - `on-api "openai-responses" { models "gpt-6.2-sol" "gpt-6.2-sol-1m" { reasoning-summary-default "detailed" } }`。
  - `on-api "anthropic-messages" { additive-session-header "x-client-session-id" }` —— 修复 Business `/v1/messages` 缺该头返回 HTTP 200 但 `msg_blocked`。
- `openai-responses` provider（`packages/ai/src/providers/openai-responses.ts`）改为共享 `assistant-stream.ts` 的 `processResponsesStream`/`assertStreamSucceeded`/`stampStreamTiming`；新增流式 tool-call block 累积（`functionCallStreamingBlock`/`computerCallStreamingBlock`/`customToolCallStreamingBlock`）与 `reasoning items removed` 告警。
- `register-builtins.ts`：删除 `providerHandlesFirstEventTimeouts`；`streamGoogleGeminiCli` → `streamGoogleInteractions`（默认首事件/idle 超时 3,600,000 ms）。
- 新增 `google-interactions` provider（`packages/ai/src/providers/google-interactions.ts`，stateless、`store:false`、`thought` 步骤逐字重放）。
- 新增 `xai-stt` runner API（`types.ts` `RUNNER_APIS`）。

### 4.4 Google Antigravity 删除（重点）

v19.2.1 → v19.4.0 删除：
- `packages/catalog/src/compat/rules/providers/google-antigravity.kdl`（provider KDL）
- `packages/catalog/src/compat/rules/auth/google-antigravity.kdl`
- `packages/ai/src/registry/oauth/google-antigravity.ts`（-330）
- `packages/ai/src/providers/google-gemini-cli.ts`（-1463，被 `google-interactions.ts` +837 取代）
- `packages/catalog/src/discovery/antigravity.ts`（-367）
- `packages/ai/src/usage/google-antigravity.ts`（-773）、`packages/ai/src/images/google-antigravity.ts`（-179）

保留 `antigravity-cli`（ACP，`base-url https://antigravity.google`，默认 `gemini-4-carbon`），并在 CHANGELOG 注明「Antigravity 模型改为计入 Google AI 套餐、零成本、可作最便宜视觉回退」。**未发现** `google-antigravity` 凭据/模型到 `antigravity-cli`/`google` 的自动迁移映射（§6、§8）。

---

## 5. 鉴权 / OAuth 变化

### 5.1 OAuth 回调安全与生命周期（`packages/ai/src/registry/oauth/callback-server.ts`）

- 引入常量时间比较 `timingSafeEqual`，state 校验改为 `stateMatches()`；所有比较点（native 回调、HTTP 回调、手动粘贴）统一。
- 用户拒绝授权 `error === "access_denied"` 视为「取消」而非失败：返回 HTTP 200、`{ ok:false, canceled:true }`，避免等待 5 分钟超时。
- `parseCallbackInput` 返回增加 `error`；粘贴的 redirect 若带 `error` 且 state 匹配，立即抛 `OAuthError`（`code` 透传）。
- 新增 `OAuthCallbackFlowOptions.timeoutMs`（`callback-server.ts:130`），`#waitForCallback` 用 `this.timeoutMs` 取代固定 `DEFAULT_TIMEOUT`。
- `ipv6LoopbackAvailable` 对 `os.networkInterfaces()` 抛错（Android EACCES）做兜底返回 false。
- 新增 `packages/ai/src/registry/oauth/dpop.ts`（RFC 9449）：ES256/P-256 设备密钥、`generateDpopKey`/`signDpopProof`/`randomDpopJti`，私钥 JWK 持久化到凭据。
- `OAuthCredentials` 新增 `dpopKey?: DpopPrivateJwk`、`dpopNonce?: string`（`registry/oauth/types.ts:54`）；`RemoteOAuthCredential` 明确剥离 `dpopKey`。

### 5.2 凭据存储与静态加密（`packages/ai/src/auth/`）

- `AUTH_SCHEMA_VERSION = 8 → 9`（`sqlite-credential-store.ts:124`）；新增 `auth_credentials.salt TEXT DEFAULT NULL`。
- `#ensureAuthCredentialSaltColumn()` 每次打开都检查列（`ALTER TABLE auth_credentials ADD COLUMN salt TEXT DEFAULT NULL`），不依赖版本行（注释：部分库记录 v9 但缺列）。
- 新增 `credential-cipher.ts`：主密钥存 OS 凭据库（`VAULT_ENTRY = { service: "sh.omp.agent", name: "credential-key" }`，`credential-cipher.ts:28`），HKDF-SHA256（info `"omp credential v1"`，`:33`）+ 每行随机 salt 派生 AES-256-GCM key/nonce；提供 `loadCredentialCipher`/`credentialVaultAvailable`/`readCredentialMasterKey`/`storeCredentialMasterKey`。
- 存储层 `open(dbPath, { encrypt })`：`true` 始终加密（首次生成密钥）、`false` 不加密并解封旧行、`"auto"` 依 sealedRows 决定；`rekey(masterKey)` 事务内重封。
- `#reveal`：本机无法解封的行按「不可解析」跳过（打一次 warning），他人密钥封存的行不会崩库。

### 5.3 登录/登出/刷新

- 新增 `OAuthApi.signOut(provider, credentialId)`（`auth/oauth.ts:155`）：先调 provider `sign-out` hook 撤销上游授权，再 `removeById`；hook 失败仍删除并回传 `signOutError`（`OAuthSignOutResult`）。
- `OAuthLoginIdentity` 新增 `accessOff`（缺 `required-scope` 仍登录但 provider 关闭）；`OAuthProviderInfo` 新增 `loginGroup`。
- `refresh.ts`：`oauthRefreshSkewMs` 支持非 `request` 的 `window-ms`；抽出 `#refreshTarget`/`#storedOutcome`，刷新前后各 re-read；无 lease 或自有 lease 仍存活时保存被拒 → 终止（不再空等）。
- `rotation.ts`：新增 `isModelScopedLimitText`/`modelUsageLimitBlockScope`，仅模型级限流只封锁该 `modelId`，不污染账户口径；`markReached` 透传 `errorMessage`。
- `cascade.ts`：`recordSelection`（`pinGeneration`）防止选择过程中被 `/session pin` 覆盖；`learnBillingMode` 后台学习 Copilot 计费模式。
- 规则层新增能力（`packages/catalog/src/compat/rules/README.md:407-453`）：`window-ms`（提前刷新，默认 60000）、`device-bound`（要求本机密钥的登录不进 auth broker）、`sign-out hook`、`login-group`、`required-scope`、`connected-name`、`active-notice`、`login-notice`、`manage-url`。

### 5.4 API key 校验

- 新 provider 统一使用 `validate "models-endpoint"`（verda/refuseless/arkanecloud），以 `/models` 401 判断无效 key、不耗 token。
- `auth/google.kdl` 新增 `/login google`（AI Studio key），但**不加 probe**——注释明确 models-endpoint 用 `Authorization: Bearer`，Gemini API 对 API key 会拒绝（需 `x-goog-api-key` 或 `?key=`）。

---

## 6. 兼容性与迁移

### 6.1 上游配置/凭据在 19.4.0 的直接可读性

| 对象 | 结论 | 依据 |
|---|---|---|
| 认证 SQLite 旧行（v8，无 `salt`） | **可读**；打开时 `ALTER TABLE` 补列，旧行 `salt=NULL` 按明文解析 | `sqlite-credential-store.ts` `#ensureAuthCredentialSaltColumn` / `#reveal` |
| 旧明文凭据 | **可读**；`encrypt=false` 不封存，`auto` 仅在已有封存行时封存新写 | `credential-cipher`/`open` 注释 |
| models.json 旧快照 | **可读**；`version:1` 未变，`providerHashes` 可选 | `model-catalog-format.ts:22` |
| Moonshot 用 `KIMI_API_KEY` 存的 key | **不再被 moonshot 读取**（仅 `MOONSHOT_API_KEY`） | `providers/moonshot.kdl:9` |
| `google-antigravity` 凭据/模型 | **不再被识别**；未发现迁移映射 | provider/oauth/usage/discovery 文件删除；CHANGELOG 无迁移条目 |
| OAuth 凭据无 `dpopKey` | **可用**（仅需 DPoP 的 provider 才要求） | `registry/oauth/types.ts:54` 为可选 |

### 6.2 迁移逻辑（上游是否内置）

- 内置：认证 schema v8→v9 自动补 `salt` 列；`identity_key` 回填改为只处理 `credential_type='oauth'`；`salvageQuarantinedCredentials` 迁移列包含 `salt`。
- 内置（可选）：`rekey()` 将现有封存行迁移到新主密钥；`encrypt=false` 解封回明文。
- **未内置**：`KIMI_API_KEY`（Moonshot）→`MOONSHOT_API_KEY` 的自动改写；`google-antigravity`→`antigravity-cli`/`google` 的凭据或模型映射；`kimi-code` 中国账户与 `kimi-code-global` 全球账户的账号迁移（两者账号/令牌独立）。

### 6.3 需迁移项（配置/凭据/数据）

1. Moonshot key 从 `KIMI_API_KEY` 改到 `MOONSHOT_API_KEY`。
2. 全球 Kimi Code 用户：改用 `kimi-code-global` + `KIMI_CODE_GLOBAL_API_KEY` 或 device-code 重新登录（`KIMI_API_KEY` 已归中国版 `kimi-code`）。
3. `google-antigravity` 登录/模型：改用 `antigravity-cli`（ACP）或 `google`（API key）重新登录（无自动迁移）。
4. 认证 SQLite schema v8→v9：打开即自动加 `salt` 列（若下游镜像该库需同步迁移）。
5. 凭据静态加密策略：按需选 `encrypt=true/false/auto`；跨机搬密钥用 `readCredentialMasterKey`/`rekey`。
6. 模型目录快照重生成（新增 provider/model；仅需重跑生成脚本，格式向后兼容）。

> 结论：需迁移项 **6** 项；其中 1–3 为“必须人工动作”，4–6 为“自动/按需”。

---

## 7. 下游影响与动作

> 下游为基于 `@ai-sdk` 的自研实现，**不直接依赖** `@oh-my-pi/pi-ai`/`pi-catalog` 包；差异以“能力映射”落地。下列为主进程 `src/main/utils/aiRuntime` 及邻近模块需同步的落点。

### 7.1 Provider 注册与默认值

| 上游变化 | 下游落点 | 动作 |
|---|---|---|
| 新增 verda/arkanecloud/refuseless/kimi-code-global | `src/main/utils/openclaw/shared/providers/registry.ts`（provider 定义 + 内联模型表）、`src/main/utils/aiHelper/ai/provider/omp/definitions.ts`（OMP provider 定义） | 按产品取舍登记 definition、`defaultBaseUrl`、`envVar`、默认模型 |
| moonshot 仅 `MOONSHOT_API_KEY` | `openclaw/shared/providers/registry.ts`（moonshot/moonshot-global 段）、env 读取 | 去掉 `KIMI_API_KEY` 到 moonshot 的别名（若存在） |
| kimi-code 展示改名 / 全球版拆分 | `openclaw/shared/providers/registry.ts` | 同步中国/全球两条 provider，避免共用 key |
| `google-antigravity` 删除 | `openclaw/shared/providers/registry.ts`、`core/antigravityEnvelopeCore.ts`、`core/antigravityResponseCore.ts`、`core/oauthRequestAdapter.ts`、`nodeServer/server/ideAsync/antigravityOauth.ts`、`oauthModelDiscover.ts` | 决策保留（下游现状支持）或迁移到 `antigravity-cli`/`google` |
| antigravity-cli `pricing-status included` | 价格/目录展示（`pricingCatalog*`、成本面板） | 计划内零费率避免显示 free |

### 7.2 模型目录与能力

| 上游变化 | 下游落点 | 动作 |
|---|---|---|
| `Model.priorityLane/voice/speechFormats`、`Usage.aiu/aiuMissing` | `core/types.ts`、`core/modelCapabilities.ts`、`core/types/providerConfig.ts`、`superagent/modelCatalogSource.ts` | 按需扩可选字段；`aiu` 可接 05-P1-a 用量面板 |
| `ReasoningSummaryDefault` / `additiveSessionHeader` | `core/nativeResponsesLanguageModel.ts`、`compat/providerCompatRegistry.ts`、`core/anthropicHeaders.ts` | Responses 摘要级别、Anthropic 附加 session header |
| `neutralizeDeepseekSpecialTokens` | `core/dialect/*`（deepseek 族）、`core/nativeRequestBody.ts` | DeepSeek 特殊 token 中和 |
| 新 tokenizer 族（qwen2/minimax/llama4/gemma3/gemma4/gemini4） | tokenizer 映射（`core/tokenizerFacade`/`gptTokenizerCounter` 或等价） | 本地计数精度对齐（与 11-R2 协同） |
| 目录来源（models.json / models.dev 生成脚本） | `superagent/modelCatalogSource.ts`（读 IDE settings 的 `models.entries/enabledIds`） | 维持下游惰性目录；不需要搬运上游编码格式（见 §8-U5） |

### 7.3 鉴权 / OAuth / 凭据

| 上游变化 | 下游落点 | 动作 |
|---|---|---|
| OAuth state 常量时间 + 取消态 + 超时选项 | `src/main/utils/aiHelper/ai/provider/omp/oauthFlow.ts`、`oauthPkce.ts`、`deviceCode.ts`、`types.ts` | 对齐安全语义（对应 P0-08） |
| `signOut` API / `sign-out` hook | `omp/providerHooks.ts`、`nodeServer/server/ai/ompProvider.ts`（handleLogout） | 登出先 revoke 再删（对应 P0-08） |
| DPoP 设备密钥 | `omp/oauthFlow.ts`、`omp/oauthPkce.ts`、凭据模型 | 仅对需要 DPoP 的 provider 实现（见 §8-U4） |
| 凭据刷新（lease / 无 lease 终止 / 模型级限流） | `core/providerTokenRefreshHook.ts`、`ide/chat/providerTokenRefreshCore.ts`、`providerTokenRefreshService.ts`、`core/oauthRefreshLeaseCore.ts`、`compat/providerCompatRegistry.ts` | 对齐刷新终止与模型级 block（对应 04-P1-c） |
| 凭据静态加密/存储 | 下游凭据存储（Electron safeStorage 等，非 SQLite `salt`） | 评估是否引入（见 §8-U3） |
| OAuth 模型清单（Claude/Codex/Antigravity） | `ide/chat/providerOAuthDiscovery.ts`（`CLAUDE_OAUTH_MODELS`、`CODEX_BASE_MODELS`、antigravity 摘要） | 按上游新模型/删除补齐 |
| API key 校验（models-endpoint/无 probe） | `aiHelper/ai/provider/omp/apiKeyValidation.ts`、`discovery.ts` | 新 provider 校验策略对齐 |

### 7.4 设置 / 迁移

- 设置目录：`ide/settings/defaultSettingsCatalogCore.ts`、`phase7SettingsCatalog.ts`（若新增 provider/speech 相关设置项）。
- 迁移脚本/兼容：`superagent/migrationCore.ts`（若需将旧 provider 默认模型/凭据映射到新 provider）。

---

## 8. 风险与待决

### 8.1 风险

- **R1（高）**：`google-antigravity` 整体删除且无迁移——既有用户登录态失效、模型不可用；下游若沿用 antigravity 链路会与上游分叉。
- **R2（高）**：`KnownProvider`/`AuthProviderId` 去类型化——任何依赖枚举完备性的编译期断言（上游 `registry.ts` 的 `_CheckRegistryComplete`）消失，遗漏 provider 只能运行期暴露。
- **R3（中）**：Moonshot env 收紧——使用 `KIMI_API_KEY` 的存量配置静默失效（无读取、不报错）。
- **R4（中）**：凭据静态加密依赖 OS vault `Bun.secrets`（macOS Keychain/Windows Credential Manager/Secret Service）；headless/未签名 macOS 构建退化为明文，跨机需 `rekey`。
- **R5（中）**：`google-gemini-cli`→`google-interactions` 与 Responses 流式重构，回归面大（tool-call 累积、reasoning 重放、Watchdog 语义）。
- **R6（低）**：novita 模型从 78 降到 43，可能影响下游已启用的 novita 模型解析。

### 8.2 待决项（需 Sir 决策）

| ID | 待决问题 | 影响 |
|---|---|---|
| U1 | 是否采纳 4 个新 provider（verda/arkanecloud/refuseless/kimi-code-global） | 注册表/默认模型/设置面 |
| U2 | `antigravity` 去留：保留下游自有链路，还是跟随上游删除并迁移到 `antigravity-cli`/`google` | 影响 antigravity OAuth/CLI/成本展示 |
| U3 | 是否引入凭据静态加密（Electron safeStorage / OS vault）及迁移策略 | 安全合规 vs 兼容成本 |
| U4 | DPoP 支持范围（仅需方实现 / 全量） | OAuth 流程与凭据字段 |
| U5 | 模型目录形态：维持下游惰性目录（IDE settings entries），还是采纳上游 models.json 编码格式与 `providerHashes` | 目录生成/缓存/刷新 |
| U6 | speech runner（`xai-stt`/OpenAI `gpt-transcribe`/TTS/`Model.voice`）是否纳入下游 | 语音能力与模型目录 |

---

## 9. 结论

- 本轮 Provider/目录/鉴权的核心变化集中在：**Google 家族重构（删 antigravity、gemini-cli→interactions）**、**去类型化的 provider 注册**、**4 家新 provider**、**Moonshot/Kimi 环境变量与区域拆分**、**OAuth 安全/生命周期 + DPoP + 凭据静态加密**、**目录与兼容 schema 的可选字段扩张**。
- 对上游消费者而言，破坏性变更集中在类型/API 层面（provider id 去枚举、KnownApi 替换、speech 导出位置）与配置层面（Moonshot env、antigravity 删除）；运行时数据（SQLite/目录）均向后兼容并提供自动/可选迁移。
- 下游为自研 `@ai-sdk` 实现，**不能照搬上游包**，应按 §7 的落点做“能力映射”，并以 §8 的 6 项待决先行定调，再进入实现。
- **破坏性变更：10 项；需迁移项：6 项；待决项：6 项。**
