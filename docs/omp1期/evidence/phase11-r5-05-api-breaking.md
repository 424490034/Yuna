# 第十一轮 R5-05：上游公共 API 破坏性 / 删除 / 重命名清单

- 上游只读仓库：`D:\code\oh-my-pi`
- 基线 tag：`v19.2.1`；目标 tag：`v19.4.0`（`v19.4.1` 未发布，本文不采用）
- 下游：`D:\code\me\yuan-platform`（分支 `vite`，当前 HEAD `6e08cd925`），`build/ide/package.json` 与 `bun.lock` 均锁 `19.2.1`
- 本文只做只读比对与文档记录，未改业务代码、未提交、未改上游

## 1. 结论摘要

- 上游 19.2.1 → 19.4.0 的公共 API 破坏集中在 **ai / catalog / utils / natives / mnemopi** 五个包；`agent`、`wire`、`stats`、`omptype` 为增量或等价变更。
- 已确认 **17 项 BREAKING** 公共 API 变更（整模块删除 3 项、符号删除/合并约 10 项、行为/配置契约变化 4 项）。
- 下游 `src/main` 与 `build/ide/src` 实际只 import `@oh-my-pi/pi-ai`、`@oh-my-pi/pi-coding-agent`（含 `async`、`lsp/*`、`tools/*`、`cli/*`、`daemon/*`、`eval/*` 子路径）、`@oh-my-pi/pi-utils/worker-host`、`@oh-my-pi/pi-natives`、`@oh-my-pi/snapcompact`，**未直接 import `agent`、`catalog`、`omptype`、`wire`、`mnemopi`、`stats`**。
- 下游实际使用的约 **45 个上游符号**逐一核对：**全部在 19.4.0 仍存在，且签名未变**（VCS 原生方法、LSP 全套、async 任务、capability prelude、snapcompact、`toolWireSchema`、`worker-host`）。
- 结论：**下游直连面零破坏**；风险主要来自“整包同步 + 重新打包 worker”时的传递依赖、`build/ide` 原生 vendor 版本、以及下游 `ideToolVendor.d.ts` 的 ambient 声明需要对齐。

## 2. 证据与命令

### 2.1 上游基线探测

```powershell
git -C D:\code\oh-my-pi tag --list "v19.*"
# v19.2.1 / v19.3.0 / v19.4.0 / v19.4.1（19.4.1 未发布，不采用）

git -C D:\code\oh-my-pi ls-tree -d --name-only v19.4.0 packages/
# agent ai browser-relay catalog coding-agent collab-web metaharness mnemopi
# natives omptype snapcompact stats tui typescript-edit-benchmark utils wire
```

### 2.2 各包 `src/index.ts` 直接对比

```powershell
$repo='D:\code\oh-my-pi'
$pkgs=@('agent','ai','coding-agent','catalog','omptype','utils','wire','mnemopi','stats')
foreach($p in $pkgs){
  git -C $repo show "v19.2.1:packages/$p/src/index.ts" | Select-String -Pattern '^\s*export '
  git -C $repo show "v19.4.0:packages/$p/src/index.ts" | Select-String -Pattern '^\s*export '
}
```

`src/index.ts` 实际差异（`git diff v19.2.1 v19.4.0 -- packages/*/src/index.ts`）：

```diff
# packages/agent/src/index.ts
+export * from "./inherited-tool-descriptions";

# packages/ai/src/index.ts
-export type * from "./providers/google-gemini-cli";
-export * from "./usage/google-antigravity";

# packages/catalog/src/index.ts
-export * from "./wire/gemini-headers";

# packages/coding-agent/src/index.ts:20
-export { keyHintPlatform, setKeyHintPlatform } from "./ui/keys/format";
+export { keyHintPlatform, setKeyHintPlatform } from "@oh-my-pi/pi-tui/theme/keys";

# packages/wire/src/index.ts:665
+export * from "./spotlight";
```

### 2.3 `package.json` exports 键对比

```powershell
$repo='D:\code\oh-my-pi'
$old=(git -C $repo show 'v19.2.1:packages/coding-agent/package.json'|ConvertFrom-Json).exports
$new=(git -C $repo show 'v19.4.0:packages/coding-agent/package.json'|ConvertFrom-Json).exports
Compare-Object $old.PSObject.Properties.Name $new.PSObject.Properties.Name
```

结果（10 个重点包）：

```
agent:         removed=0 added=0
ai:            removed=0 added=0
coding-agent:  removed=1 (./web/scrapers) added=1 (./autolearn/settings)
catalog:       removed=0 added=0
omptype:       removed=0 added=0
utils:         removed=0 added=0
wire:          removed=0 added=0
natives:       removed=0 added=0
mnemopi:       removed=0 added=0
stats:         removed=0 added=1 (./client/ThemeToggle)
```

### 2.4 上游 CHANGELOG 权威说明（v19.4.0 快照）

```powershell
git -C D:\code\oh-my-pi show 'v19.4.0:packages/ai/CHANGELOG.md'
git -C D:\code\oh-my-pi show 'v19.4.0:packages/catalog/CHANGELOG.md'
git -C D:\code\oh-my-pi show 'v19.4.0:packages/utils/CHANGELOG.md'
git -C D:\code\oh-my-pi show 'v19.4.0:packages/natives/CHANGELOG.md'
git -C D:\code\oh-my-pi show 'v19.4.0:packages/mnemopi/CHANGELOG.md'
```

关键原文摘录（含行号）：

```
ai/CHANGELOG.md:38   Removed `KnownProvider` and `OAuthProvider`. Use `Provider` and `OAuthProviderId`, respectively; provider IDs are plain strings.
ai/CHANGELOG.md:91   Removed the paused Google Antigravity provider (`google-antigravity`) and the Gemini CLI Cloud Code Assist transport (`google-gemini-cli`). Gemini remains available through a Gemini API key or Vertex AI.
catalog/CHANGELOG.md:23  Provider IDs are now plain strings. Removed `KnownProvider` and the generated `compat/auth-ids` and `compat/provider-ids` modules, including `AuthProviderId` and `LoginProviderId`.
catalog/CHANGELOG.md:26  Removed unused public compatibility, model-ID, host, and utility exports.
utils/CHANGELOG.md:9     Replaced the Handlebars-style prompt template engine with a strict Jinja2-subset engine ... `prompt.registerHelper`, partials and `{{{ }}}` have been removed.
utils/CHANGELOG.md:25    Removed the `getToolsDir()` export. Custom tool discovery is unchanged.
utils/CHANGELOG.md:26    `@oh-my-pi/pi-utils/chalk` ... Replace `supportsColor` and `supportsColorStderr` with `detectColorLevel(...)`.
natives/CHANGELOG.md:41  Removed `htmlToMarkdown`, `htmlToText`, and `LynxSession`. Use `renderHtml` for offline HTML conversion or `Reader` for URLs.
mnemopi/CHANGELOG.md:18  Removed unused public exports from `@oh-my-pi/pi-mnemopi/config`.
```

### 2.5 删除模块/文件实证

```powershell
git -C D:\code\oh-my-pi cat-file -e 'v19.2.1:packages/ai/src/providers/google-gemini-cli.ts'   # 存在
git -C D:\code\oh-my-pi cat-file -e 'v19.4.0:packages/ai/src/providers/google-gemini-cli.ts'   # 不存在
git -C D:\code\oh-my-pi cat-file -e 'v19.4.0:packages/ai/src/usage/google-antigravity.ts'      # 不存在
git -C D:\code\oh-my-pi cat-file -e 'v19.4.0:packages/catalog/src/wire/gemini-headers.ts'      # 不存在
git -C D:\code\oh-my-pi cat-file -e 'v19.4.0:packages/catalog/src/compat/provider-ids.ts'      # 不存在
git -C D:\code\oh-my-pi cat-file -e 'v19.4.0:packages/catalog/src/compat/auth-ids.ts'          # 不存在
```

### 2.6 下游实际 import 探测

```powershell
$root='D:\code\me\yuan-platform'
$files=Get-ChildItem "$root\src\main","$root\build\ide\src" -Recurse -Include *.ts,*.tsx -File |
  Where-Object { $_.FullName -notmatch '\\__tests__\\|\\node_modules\\|\\vendor\\|\\dist\\|\\.test\\.' }
$files | Select-String -Pattern "@oh-my-pi/[A-Za-z0-9._\-/]+" -AllMatches |
  ForEach-Object { $_.Matches.Value } | Sort-Object -Unique
```

结果（去掉 `build/ide/src` 与 `src/main` 重复项后）：

```
@oh-my-pi/pi-ai
@oh-my-pi/pi-coding-agent
@oh-my-pi/pi-coding-agent/async
@oh-my-pi/pi-coding-agent/cli/browser-relay-cli
@oh-my-pi/pi-coding-agent/daemon/server
@oh-my-pi/pi-coding-agent/eval/js/worker-entry
@oh-my-pi/pi-coding-agent/lsp
@oh-my-pi/pi-coding-agent/lsp/client
@oh-my-pi/pi-coding-agent/lsp/config
@oh-my-pi/pi-coding-agent/lsp/diagnostics
@oh-my-pi/pi-coding-agent/lsp/diagnostics-ledger
@oh-my-pi/pi-coding-agent/lsp/servers
@oh-my-pi/pi-coding-agent/tools/browser
@oh-my-pi/pi-coding-agent/tools/browser/relay/server
@oh-my-pi/pi-coding-agent/tools/browser/tab-supervisor
@oh-my-pi/pi-coding-agent/tools/browser/tab-worker-entry
@oh-my-pi/pi-coding-agent/tools/computer
@oh-my-pi/pi-coding-agent/tools/computer/supervisor
@oh-my-pi/pi-coding-agent/tools/computer/worker-entry
@oh-my-pi/pi-natives
@oh-my-pi/pi-utils/worker-host
@oh-my-pi/snapcompact
```

> 另在 `src/main/utils/ai/tools/ide/ideToolVendor.d.ts` 中存在 `@oh-my-pi/pi-coding-agent/tools/computer/worker` 与 `tools/browser/relay/extension-files` 的 ambient `declare module`，但业务代码无运行时调用（详见 §5.3）。

## 3. 各包导出差异

### 3.1 agent（兼容，仅增量）

`agent/src/index.ts:6` 新增 `export * from "./inherited-tool-descriptions"`。CHANGELOG 19.3.0 增 `Agent.inheritToolDescriptions()`、`Agent.normalizedTools()`、`CompactionSettings.summaryMaxTokens`。自动扫描 19.2.1→19.4.0 的 `-export interface/type/function` 行，**真正消失的导出为 0**（`AgentOptions`、`AgentLoopConfig`、`ToolApproval` 等均为文件搬移，仍在 `agent.ts`/`types.ts` 导出）。

### 3.2 ai（破坏）

| 变化 | 证据 |
| --- | --- |
| 删除模块 `./providers/google-gemini-cli` | `ai/src/index.ts:34`（19.2.1）→ 19.4.0 无该行；文件已删除 |
| 删除模块 `./usage/google-antigravity` | `ai/src/index.ts:55`（19.2.1）→ 19.4.0 无该行；文件已删除 |
| `KnownProvider` 删除 | CHANGELOG:38 |
| `OAuthProvider` 删除（`OAuthProviderUnion` 一并消失） | CHANGELOG:38；`ai/src/registry/registry.ts:53`（19.2.1） |
| `SPEECH_FORMATS` 迁出到 `@oh-my-pi/pi-catalog/types` | CHANGELOG；`catalog/src/types.ts:100` 现有定义，`ai` 仅保留 `SpeechFormat` |
| prompt 扰动 API 删除 | `ai/src/prompts/perturbation.ts:101/250/385/397/414`（19.2.1）无对应导出于 19.4.0 |
| OAuth 工具导出删除 | `ai/src/registry/oauth/google-oauth-shared.ts:20/34`、`ai/src/registry/oauth/types.ts:67`（19.2.1） |

19.2.1 被删/移出模块的符号（`git show v19.2.1:...` 提取）：

```
google-gemini-cli.ts:
  GoogleThinkingLevel, GoogleGeminiCliOptions, AntigravityProviderSessionState,
  getAntigravityProviderSessionState, parseGeminiCliCredentials,
  shouldRefreshGeminiCliCredentials, streamGoogleGeminiCli, buildRequest, GeminiCliApiError
usage/google-antigravity.ts:
  antigravityUsageProvider, getAntigravityCounterKeyForModel,
  scopeAntigravityLimitsForModel, antigravityRankingStrategy
perturbation.ts:
  PromptFragment, promptFragments, perturbPromptText, isPromptPerturbationEnabled,
  perturbContext, resetPromptPerturbation
oauth:
  OAuthFetchOptions, oauthFetch, OAuthProvider, OAuthProviderUnion, throwIfLoginCancelled
```

### 3.3 catalog（破坏）

- 删除生成模块 `compat/auth-ids`、`compat/provider-ids`：`AuthProviderId`、`LoginProviderId`、`KnownProvider` 全部消失（CHANGELOG:23）。
- 删除 `./wire/gemini-headers`（`catalog/src/index.ts:18` 19.2.1 → 19.4.0 无）：`DEFAULT_ANTIGRAVITY_VERSION`、`getAntigravityVersion`、`parseAntigravityManifestVersion`、`ensureAntigravityVersion`、`getAntigravityPlatform`、`getAntigravityUserAgent`、`getAntigravityHeaders`、`ANTIGRAVITY_MODEL_WIRE_PROFILES`、`getAntigravityModelWireProfile`。
- 各 provider 的 `*ModelManagerConfig` 接口统一收敛为 `ProviderConfig`（`catalog/src/provider-models/openai-compat.ts:633` 19.4.0）；自动比对约 **80 个** `*ModelManagerConfig` 接口名在 19.4.0 不再导出（如 `OpenAIModelManagerConfig`、`OpenRouterModelManagerConfig`、`GroqModelManagerConfig` 等）。原函数名多保留（如 `openaiModelManagerOptions`），但参数类型由专属 Config 改为 `ProviderConfig`。
- 其他公共工具/兼容导出删除（CHANGELOG:26）：`allSeeds`、`hasQuotaTierPolicy`、`hasRoutingVariants`、`isAzureDeploymentsUrl`、`toFirepassPublicModelId`、`resolveZaiApi`、`resolveWaferServerlessThinkingFormat` 等。

### 3.4 utils（破坏）

- `getToolsDir()` 删除（CHANGELOG:25）。
- `@oh-my-pi/pi-utils/chalk`：`supportsColor`、`supportsColorStderr` 删除，改 `detectColorLevel`（`utils/src/chalk.ts:175` 19.4.0；旧 `:220/:223`）。
- prompt 模板引擎由 Handlebars 风格改为 Jinja2 子集：`prompt.registerHelper`、partials、`{{{ }}}` 删除，`undefined` 渲染默认抛错（CHANGELOG:9）。
- `utils/src/index.ts` 顶层 `export` 行 19.2.1→19.4.0 无差异；破坏均发生在子模块及 `./chalk`、`./prompt` 子路径。

### 3.5 wire（兼容）

- `wire/src/index.ts:665` 新增 `export * from "./spotlight"`（增量）。
- `AgentProgress` 新增可选字段/注释：`requests`、`tokens` 原已存在；本次新增 `contextTokens`、`contextWindow`、`cost`、`resolvedModel` 的语义注释，未删字段。
- `TspTrayStatus` 成员集合不变（仅顺序调整为 `"failed" | "queued" | "running" | "done" | "stopped"`，`wire/src/tsp.ts:297`），字面量集合等价。

### 3.6 natives（破坏）

- 删除 `htmlToMarkdown`、`htmlToText`、`LynxSession`（CHANGELOG:41）；替代为 `renderHtml`（`native/index.d.ts:4174`）与 `Reader`（`native/index.d.ts:794`）。
- 下游使用的 VCS 符号未变（见 §5.2）。

### 3.7 mnemopi（破坏）

- `@oh-my-pi/pi-mnemopi/config` 删除 27 个公共导出（CHANGELOG:18），自动比对确认 19.4.0 不再导出：
  `FASTEMBED_CACHE_DIR`、`MODEL_CACHE_DIR`、`DEFAULT_LLM_MODEL_REPO`、`DEFAULT_LLM_MODEL_FILE`、`HOST_LLM_TIMEOUT_SECONDS`、`beamOptimizationsEnabled`、`embeddingsViaApi`、`isApiEmbeddingModel`、`apiEmbeddingsAvailable`、`workingMemoryMaxItems`、`episodicRecallLimit`、`sleepBatchSize`、`scratchpadMaxItems`、`tier2Days`、`tier3Days`、`degradeBatchSize`、`smartCompressEnabled`、`tier3MaxChars`、`veracityWeightOverrides`、`autoMigrateEnabled`、`llmThreads`、`llmRepo`、`llmFile`、`llmModelFiles`、`hostLlmProvider`、`hostLlmModel`、`hostLlmContext`。
- `configureRecallFeatures`、`RecallFeatureFlags` 仍在（`mnemopi/src/config.ts:190/208`）。

### 3.8 stats（兼容）

- `stats/src/index.ts:83-84` 新增 AI Credits 输出（`totalAiuNano`），无签名变化。
- `package.json` 新增 `./client/ThemeToggle` 导出键；`ThemeToggle`/`ThemePreference`/`useSystemTheme` 等从 index 可见面移到 `client/theme-store`（对 index 公共签名无影响）。

### 3.9 omptype（兼容）

`omptype/src/index.ts` 19.2.1→19.4.0 未变更；自动扫描真正消失导出为 0。

### 3.10 coding-agent

- `index.ts:20` 的 `keyHintPlatform`/`setKeyHintPlatform` 名称不变，但来源从 `./ui/keys/format` 改为 `@oh-my-pi/pi-tui/theme/keys`（`tui/src/theme/keys.ts:48/53`，由 `pi-tui` 的 `./*` 通配导出解析）。属“同符号、换实现”。
- `package.json` 删除 `./web/scrapers`（保留 `./web/scrapers/*`），新增 `./autolearn/settings`。
- `tools/index.ts` 重写为纯 re-export（`export * from "./registry"` 等），`BUILTIN_TOOLS`/`HIDDEN_TOOLS` 从 `tools/index.ts` 迁到 `tools/registry.ts:594/627`，仍经根 barrel 导出。`ToolFactory` 定义 `(session: ToolSession) => Tool | null | Promise<Tool | null>` 不变。

## 4. 破坏性变更清单

| # | 包 | 符号/模块 | 变化 | 级别 | 下游影响 | 迁移 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | ai | `./providers/google-gemini-cli` | 模块文件删除、index 去导出 | BREAKING | 无（未 import） | 改用 `google`/`google-vertex` 或 Gemini API key |
| 2 | ai | `./usage/google-antigravity` | 模块文件删除、index 去导出 | BREAKING | 无 | 删除引用；用通用 usage 路径 |
| 3 | ai | `KnownProvider` | 删除 | BREAKING | 无 | 用 `Provider`（`catalog/src/types.ts:215`） |
| 4 | ai | `OAuthProvider` / `OAuthProviderUnion` | 删除 | BREAKING | 无 | 用 `OAuthProviderId`（`ai/src/registry/oauth/types.ts:81`） |
| 5 | ai | `SPEECH_FORMATS` | 从 ai 迁到 `@oh-my-pi/pi-catalog/types` | BREAKING | 无 | 改 import 路径；`SpeechFormat` 仍可从 ai 取 |
| 6 | ai | prompt 扰动 API（`PromptFragment`/`promptFragments`/`perturbPromptText`/`isPromptPerturbationEnabled`/`perturbContext`/`resetPromptPerturbation`） | 删除 | BREAKING | 无 | 不再对外暴露；如需扰动走内部实现 |
| 7 | ai | `oauthFetch`/`OAuthFetchOptions`/`throwIfLoginCancelled` | 删除 | BREAKING | 无 | 改用内部 OAuth 流程或 `OAuthProviderId` |
| 8 | catalog | `compat/auth-ids`、`compat/provider-ids`（`AuthProviderId`/`LoginProviderId`/`KnownProvider`） | 模块删除 | BREAKING | 无（未 import） | provider id 用 `string`/`Provider` |
| 9 | catalog | `./wire/gemini-headers`（`getAntigravityHeaders` 等 9 个） | 模块删除 | BREAKING | 无 | 不再提供 Antigravity wire headers |
| 10 | catalog | 约 80 个 `*ModelManagerConfig` 接口 | 合并为 `ProviderConfig` | BREAKING | 无 | 用 `ProviderConfig` 作为参数类型 |
| 11 | catalog | `allSeeds`/`hasQuotaTierPolicy`/`hasRoutingVariants`/`isAzureDeploymentsUrl`/`toFirepassPublicModelId`/`resolveZaiApi` 等 | 删除 | BREAKING | 无 | 删除引用或改写为本地逻辑 |
| 12 | utils | `getToolsDir` | 删除 | BREAKING | 无 | 用 `pi-utils/dirs` 现有目录函数 |
| 13 | utils | `supportsColor`/`supportsColorStderr` | 删除 | BREAKING | 无 | `detectColorLevel(process.env, Boolean(stream.isTTY))` |
| 14 | utils | prompt 模板引擎 | Handlebars→Jinja2 子集；`registerHelper`/partials/`{{{ }}}` 删除 | BREAKING | 无直连 import；worker 内模板需实机验证 | 模板改写为 `{% if %}`/`{% for %}`/`\| filter` |
| 15 | natives | `htmlToMarkdown`/`htmlToText`/`LynxSession` | 删除 | BREAKING | 无（下游自带实现，未 import 这三个） | `renderHtml` / `Reader` |
| 16 | mnemopi | `config` 27 个导出 | 删除 | BREAKING | 无（未 import） | 用 `configureRecallFeatures` / 环境变量 |
| 17 | coding-agent | 包导出键 `./web/scrapers` | 删除（保留 `./web/scrapers/*`） | BREAKING | 无 | 改 `./web/scrapers/<file>` 深路径 |

> 兼容项（非 BREAKING，不入上表）：agent `inherited-tool-descriptions`；wire `./spotlight` 与 `AgentProgress` 注释；stats AI Credits 与 `./client/ThemeToggle`；coding-agent `keyHintPlatform` 换源与 `./autolearn/settings`；omptype 无变化。

## 5. 下游实际使用面

### 5.1 直连符号核对（19.2.1 vs 19.4.0 均存在，签名一致）

| 下游文件 | 上游模块 | 使用的符号 | 19.4.0 结论 |
| --- | --- | --- | --- |
| `worker/ideToolWorker.ts` | `pi-coding-agent` | `VERSION` | 存在（`index.ts:6`） |
| `worker/ideToolWorker.ts` | `pi-utils/worker-host` | `declareWorkerHostEntry`、`installWorkerInbox`、`isWorkerHostSelector` | 存在，签名不变 |
| `worker/ideToolWorkerRuntime.ts` | `pi-coding-agent` | `BUILTIN_TOOLS`、`HIDDEN_TOOLS`、`Settings` | 存在（`registry.ts:594/627`、`config/settings.ts:29`） |
| `worker/capabilitySession.ts` | `pi-coding-agent` | `Settings.isolated(...)` | 存在（`settings.ts:992`） |
| `worker/lspCapability.ts` | `pi-coding-agent` | `ensureTheme` | 存在（`ui/theme/service.ts:110`） |
| `worker/lspCapability.ts` | `pi-coding-agent/lsp` | `getLspStatus`、`warmupLspServers`、`discoverStartupLspServers` | 存在，签名不变 |
| `worker/lspCapability.ts` | `pi-coding-agent/lsp/client` | `holdSharedLsp`、`shutdownStaleClients`、`clearInitializationFailure`、`shutdownAll` | 存在，签名不变 |
| `worker/lspCapability.ts` | `pi-coding-agent/lsp/config` | `configCache`、`getConfig`、`getServersForFile` | 存在，签名不变 |
| `worker/lspCapability.ts` | `pi-coding-agent/lsp/diagnostics` | `formatContent`、`getDiagnosticsForFile`、`deferredDiagnosticsWaitMs` | 存在，签名不变 |
| `worker/lspCapability.ts` | `pi-coding-agent/lsp/servers` | `syncFileContent`、`notifyFileSaved` | 存在，签名不变 |
| `worker/lspCapability.ts` | `pi-coding-agent/lsp/diagnostics-ledger` | `new DiagnosticsLedger()`、`.reduce(path, result)` | 存在，签名不变 |
| `worker/evalAsyncJobRuntime.ts` | `pi-coding-agent/async` | `AsyncJobManager`、`AsyncJob`、`AsyncJobDeliverySink` | 存在；`new AsyncJobManager({})`、`registerDeliverySink`、`dispose` 不变 |
| `worker/browserCapabilityTool.ts` | `pi-coding-agent/tools/browser` | `createBrowserPrelude(session)` | 存在（`browser/host-prelude.ts:8`） |
| `worker/browserRelayServer.ts` | `pi-coding-agent/tools/browser/relay/server` | `startRelayServer(opts)` | 存在，`RelayServerOptions` 字段不变 |
| `worker/ideToolWorkerFrames.ts` | `pi-coding-agent/tools/browser/tab-supervisor` | `freezeTabsForOwner(ownerId)` | 存在 |
| `worker/computerCapabilityTool.ts` | `pi-coding-agent/tools/computer` | `createComputerPrelude(session, createController)` | 存在（`computer.ts:191`），签名不变 |
| `worker/computerDesktopWorker.ts` | `pi-coding-agent/tools/computer/supervisor` | `ComputerSupervisor` | 存在 |
| `worker/ideToolWorkerFrames.ts` | `pi-ai` | `toolWireSchema` | 存在（`utils/schema/wire.ts:598`），签名不变 |
| `worker/ideToolWorkerFrames.ts` | `snapcompact` | `compact`、`getPreservedArchive`、`historyBlocks`、`viewWithoutFrames`、`FRAME_TOKEN_ESTIMATE` | 全部存在，签名不变 |
| `aiRuntime/ide/chat/commit/piNativesVcs.ts` | `pi-natives` | `vcsGitDiscover`、`vcsJoinPatches`（可选）；`commitReconciled`/`diffBlobs`/`operationKind`/`readTreeKeepingSparse`/`applyPatch` | 全部存在，签名不变（`native/index.d.ts` 19.4.0 `:5527/5572/1118/1100/1037/1144/1148`） |

### 5.2 VCS 原生方法对比（下游最敏感）

```powershell
git -C D:\code\oh-my-pi grep -n "vcsGitDiscover\|commitReconciled\|diffBlobs\|operationKind\|readTreeKeepingSparse\|applyPatch\|vcsJoinPatches" v19.4.0 -- packages/natives/native/index.d.ts
```

```
5527: export declare function vcsGitDiscover(dir: string): VcsGitRepo | null
5572: export declare function vcsJoinPatches(parts: Array<string>): string
1118: commitReconciled(message: string, options: VcsCommitOptions, selection: string, signal?: ...): Promise<VcsReconciledCommit>
1100: diffBlobs(change: VcsBlobChange, binary: boolean, signal?: ...): Promise<string>
1037: operationKind(signal?: ...): Promise<"merge" | "cherry-pick" | "revert" | "rebase" | "am" | "unmerged-index" | null>
1144: readTreeKeepingSparse(treeish: string, indexPath: string, signal?: ...): Promise<undefined>
1148: applyPatch(patch: string, options: VcsApplyOptions, signal?: ...): Promise<undefined>
```

与 19.2.1（`:5201/5246/1060/1042/979/1086/1090`）逐字一致，**下游 `piNativesVcs.ts` 无需改**。

### 5.3 仅 ambient 声明、无运行时调用

- `ideToolVendor.d.ts:544` 声明 `@oh-my-pi/pi-coding-agent/tools/browser/relay/extension-files`（`writeRelayExtension` 等），业务代码未调用（下游用自己的 `aiRuntime/ide/browser/browserRelayExtensionFiles.ts`）。
- `ideToolVendor.d.ts:373` 声明 `@oh-my-pi/pi-coding-agent/tools/computer/worker`，仅类型层，未 import。
- `ideToolVendor.d.ts` 另声明 `IdeToolVendorTool*`、`IdeBrowserPrelude`、`IdeComputer*`、`IdeSharedLspHold` 等类型；这些**不是上游导出**（上游 `git grep` 为 MISSING），是下游自建 ambient 契约，需随 19.4.0 实包形状人工校正（见 §6）。

### 5.4 下游未直连、但随包同步的依赖

`agent`、`catalog`、`omptype`、`wire`、`mnemopi`、`stats`、`tui`、`snapcompact` 为 `pi-coding-agent`/`pi-ai` 的传递依赖。下游通过 `build/ide` 打包 worker 时会整体升级；其内部破坏（§4 第 1/2/6/7/8/9/10/11/16 项）由上游同版本自洽消化，只要**同步整组包**即可，不需下游改代码。

## 6. 风险与待决

| # | 类型 | 说明 | 处置建议 |
| --- | --- | --- | --- |
| 1 | 待决 | `build/ide/package.json:6`、`bun.lock`、`build/ide/vendor/@oh-my-pi/*` 仍锁 `19.2.1`；本文只做 API 比对，未验证 vendor 原生包与 worker 锁升级路径 | 由打包/版本同步任务统一升级，并重建 `build/ide/dist` |
| 2 | 待决 | coding-agent `index.ts:20` 新依赖 `@oh-my-pi/pi-tui/theme/keys`，靠 `pi-tui` 的 `"./*"` 通配导出解析；下游 worker 打包器（bun build）是否解析该通配需实机确认 | 打包后冒烟：`keyHintPlatform` 可调用 |
| 3 | 待决 | 下游 `ideToolVendor.d.ts` 为 ambient 声明，覆盖 browser/computer/lsp 的类型形状；本次只核对上游函数签名，未逐字段核对 prelude `invoke` 结果类型与 `Ide*` 接口 | 用 19.4.0 实包 `.d.ts` 对 `ideToolVendor.d.ts` 做差异体检 |
| 4 | 待决 | utils prompt 模板引擎语义变化（undefined 抛错、插值不再格式化）可能影响 worker 内由 coding-agent 渲染的 prompt；下游未直接 import `pi-utils/prompt` | worker 实机跑一轮 IDE 工具会话，核对 prompt 正常 |
| 5 | 观察 | 上游 `v19.4.1` tag 存在但未发布；若后续发布可能再带入补丁 | 本轮锁定 `v19.4.0`，不采用 19.4.1 |
| 6 | 观察 | natives 删除 `htmlToMarkdown`/`htmlToText`/`LynxSession`；下游虽有同名函数，但均为自有实现（`openclaw/utils/webFetchUtils.ts`、`websearch/scrapers/utils.ts`） | 无需改；同步后确认未误引 pi-natives 版本 |

## 7. 结论

- 共识别 **17 项 BREAKING** 公共 API 变更，全部集中在上游 **ai/catalog/utils/natives/mnemopi**，以及 coding-agent 一个包导出键。
- 下游实际直连的上游符号约 **45 个**（不含下游自建 ambient 类型），**在 19.4.0 全部保留且签名一致**；VCS 原生、LSP、async 任务、浏览器/桌面 capability、snapcompact、`toolWireSchema`、`worker-host` 均无破坏。
- 因此**从公共 API 角度，下游业务代码无需因 19.2.1→19.4.0 修改**；真正的工作量在“整包同步 + `build/ide` worker 重打包 + ambient 类型对齐 + 实机冒烟”，不在符号迁移。
- 若未来需要直接使用被删符号（如 `getAntigravityHeaders`、`hasQuotaTierPolicy`、mnemopi config 项），应按 §4 迁移列改用替代 API，禁止回填上游旧实现。
