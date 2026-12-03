# 第十一期第二轮并行深挖 D07：provider / OAuth / reasoning 实施设计

> 性质：只读设计（不改代码、不运行 pnpm/build/test）。
> 上游：`D:\code\oh-my-pi` @ `2c974c4c29`（19.4.1），基线 `0ba99d7b35`（19.2.1）。
> 下游：`D:\code\me\yuan-platform`，`src/main/utils/aiHelper/ai/provider/omp/**`、`src/main/utils/aiRuntime/**`、`src/main/utils/nodeServer/server/ai/ompProvider.ts`。
> 输入证据：`docs/omp1期/evidence/phase11-04-provider-auth.md`（含提交号）。
> 关联：D05（压缩预算 settings）协同项在「4」「6」标注。

---

## 0. 背景与现状判断（下游）

上游本轮涉及 4 条主线：OAuth 安全加固（`81472a22dc`）、reasoning 梯度对象发现（`a6334dcd1a`）、登录后默认模型采纳（`412e55c17f`）、压缩设置（`e2c57a3455`/`74d0c63d35`）。下游现状与缺口：

| 域 | 下游文件 | 现状 | 缺口 |
|---|---|---|---|
| OAuth 基元 | `omp/oauthPkce.ts`、`oauthFlow.ts`、`deviceCode.ts` | 已实现 PKCE/授权 URL/token 交换/device code 轮询 | **无回调服务器 / 无 state 校验 / 无 access_denied 语义 / 无 signOut / 无 device-bound** |
| OAuth 接线 | `nodeServer/server/ai/ompProvider.ts` | `handleLogin` 仅识别凭证/API Key，OAuth 直接返回 `{skipped:true, reason:'oauth_not_configured'}` | OAuth 函数为**孤儿**，未进入登录流程 |
| reasoning 发现 | `ai/provider/discoveredModelMetadataCore.ts`、`listModelsParse.ts`、`omp/discovery.ts` | 只解析 `supportsReasoning: boolean`（capabilities/supported_parameters） | **不解析梯度（supported_efforts/default_effort/required）** |
| 默认模型 | `omp/registry.ts` 有 `defaultModelId`，`ompProvider.ts` 无采纳逻辑 | 登录成功不选模型，状态栏可能 `no-model` | **无 `adoptDefaultModel` 等价实现** |
| 压缩设置 | `aiRuntime/prompt/compactionSettings.ts` | 有 `reserveTokens`/`MAX_SUMMARY_TOKENS=16384`/`COMPACTION_RECOVERY_BAND` | **无 `summaryMaxTokens`、无 `handoffTimeoutSeconds`** |
| service tier | `aiRuntime/core/serviceTierTypes.ts` 等 | family 仅 `openai/anthropic/google`，硬编码 `isServiceTierFamily` | **缺 `devin`，无 `priorityLane`** |
| tokenizer | `aiRuntime/core/tokenCounterCore.ts` | `TOKENIZER_FAMILY_ENCODINGS` 10 族，未知降级 `o200k` | **缺 gemini4/gemma3/gemma4/llama4/minimax/muse（P2，依赖 native）** |

关键结论：OAuth/默认模型属于**流程级缺失**（不是改一个函数），需要新建回调服务器 + 登录态迁移；reasoning/设置属于**解析层/配置层增量**，可低风险落地。

---

## 1. P0-08 OAuth（`81472a22dc`：state 恒定时间 / access_denied=取消 / 回调超时 / signOut / device-bound）

### 1.1 上游真实实现要点（`git show 81472a22dc`）

1. **恒定时间 state 比较**：`callback-server.ts` 新增
   ```ts
   const STATE_ENCODER = new TextEncoder();
   function stateMatches(state: string, expectedState: string): boolean {
     return timingSafeEqual(STATE_ENCODER.encode(state), STATE_ENCODER.encode(expectedState));
   }
   ```
   `timingSafeEqual` 来自 `auth-gateway/http.ts`：优先 `node:crypto.timingSafeEqual`，不可用时**手动 XOR 累加且遍历较长输入全部字节**，长度差并入 `diff`，不因长度短路泄漏时序。HTTP 回调（`#handleCallback`）、native scheme 回调（`parseNativeCallback`）、手动粘贴（`#waitForCallback`）三处 state 比较全部替换。
2. **access_denied=取消（不是失败）**：
   - HTTP：`const genuine = !expectedState || stateMatches(state, expectedState); const canceled = error === "access_denied" && genuine;` → 回 `{ ok:false, canceled:true, error:"Sign-in canceled..." }`，HTTP 状态码由 500 改 **200**，页面走 `canceled` 分支（`oauth.html` 新增 `status-canceled`）。
   - 拒绝仍 `reject` 一个 `OAuthError`（带 `code: error`），但 `message` 统一为 `Authorization failed: ${errorDescription}`。
   - 注意：**错误但 state 不匹配的伪造回调继续被忽略**（`else if (error && genuine)` 才 reject），防止本地任意进程伪造 `#4106`。
   - 手动粘贴：`parseCallbackInput` 新增返回 `error`，粘贴串带本流程 state 且含 `error` 时直接结束登录；`value.includes("code=") || value.includes("error=")` 才按 query 解析。
3. **回调超时**：`OAuthCallbackFlowOptions.timeoutMs?`（默认 `DEFAULT_TIMEOUT = 300_000` = 5min），`#waitForCallback` 用 `AbortSignal.timeout(this.timeoutMs)` 取代硬编码常量;构造器两条分支都赋 `this.timeoutMs`。
4. **signOut（登出失败仍移除）**：
   - `auth/oauth.ts`：`OAuthAccounts.signOut(provider, credentialId, options)`：找 credential → `getProviderDefinition(provider)?.signOut` → 仅 `credential.type === "oauth"` 且 hook 存在时 `await signOut(credential,{signal})`；**catch 捕获为 `signOutError`**；随后**无条件** `pool.removeById`；返回 `{ removed }` 或 `{ removed, signOutError }`。
   - 类型：`OAuthSignOutOptions{ signal? }`、`OAuthSignOutResult{ removed:boolean; signOutError?:string }`，`OAuthApi` 增 `signOut`。
   - hooks：`registry/hooks/types.ts` 增 `SignOutOptions`/`SignOutHook=(credentials,options)=>Promise<void>`；`HookTables` 增 `signOut`；`hooks/index.ts`/`custom.ts` 增 `CUSTOM_SIGN_OUT_HOOKS`（本提交为空表）；`registry/build.ts` 在 `policy.signOut?.hook` 存在时挂 `signOut`；catalog `CompiledAuthProvider` 增 `signOut?:{hook}`。
5. **device-bound**：catalog `deviceBound?:boolean`；`auth-broker/hybrid-store.ts` 用 `DEVICE_BOUND_PROVIDERS = authProviders().filter(p=>p.deviceBound).map(p=>p.id)`，构造时并入 `#localProviders`，`#returnToBrokerIfEmpty` 对 device-bound provider 直接 return（**永不回流 broker**）。
6. **connected-name / active-notice / window-ms**：catalog 增 `connectedName`/`activeNotice`；`CompiledRefresh` 增 `windowMs`（hook 刷新提前续期）。这些偏 UI/展示，下游可暂缓。

### 1.2 下游精确落点

| 目标 | 文件 | 落点 |
|---|---|---|
| 恒定时间比较 | 新建 `omp/secureCompare.ts` | 导出 `timingSafeEqualBytes(a:Uint8Array,b:Uint8Array):boolean`（纯 XOR 实现，不依赖 `node:crypto` 可选性；Node 环境可优先 crypto） |
| 回调服务器 | 新建 `omp/callbackServer.ts` | `OmpOAuthCallbackFlow`：本地 `127.0.0.1` HTTP server，`#handleCallback` 解析 `code/state/error`，`stateMatches` 校验，`access_denied+genuine=canceled`，`timeoutMs` 默认 300000 |
| 回调结果 | `omp/oauthFlow.ts` | 新增/扩展 `parseOmpCallbackInput(input):{code?,state?,error?}`（现 `oauthFlow.ts` 只有 build URL / exchange，无回调解析，需新增） |
| state/取消语义类型 | `omp/oauthFlow.ts` 或新 `omp/oauthTypes.ts` | `OmpOAuthCallbackOutcome` 判别联合（见 6.1） |
| 登录接线 | `nodeServer/server/ai/ompProvider.ts` `handleLogin` | 用 `definition.authModes` 分派 `oauth_browser`→回调流程、`oauth_device`→`pollOmpDeviceCodeFlow`、`oauth_paste`→手动输入；结果落凭证 |
| signOut | `omp/types.ts` 增 `signOut?`；`ompProvider.ts` 增 `action:'logout'` | `OmpProviderDefinition.signOut?: OmpSignOutHook`；logout 先 `try signOut` 捕获 `signOutError`，再删凭证 |
| device-bound | `omp/types.ts` 增 `deviceBound?:boolean`；`definitions.ts` 按 provider 标注 | 凭证存储层据此决定是否走 broker（下游当前以 Electron `safeStorage`/本地存储为主，天然 device-bound，落点更偏“标记 + 不共享”） |
| 已登录展示 | `omp/uiView.ts` | 增 `connectedName`/登录态展示（可选，低优先） |

> 注意：下游 OAuth 三文件**当前是纯函数库**，没有 `getProviderDefinition().signOut`、没有 broker 抽象。设计需按下游存储模型**重写语义**，不能照搬 `OAuthAccounts` 类。

### 1.3 接口/类型草案（无 any）

```ts
// omp/types.ts 追加
export interface OmpSignOutOptions { signal?: AbortSignal; }
export interface OmpSignOutResult { removed: boolean; signOutError?: string; }
export type OmpSignOutHook = (
  credential: OmpOAuthCredential,
  options: OmpSignOutOptions,
) => Promise<void>;

export interface OmpProviderDefinition {
  // ...既有字段
  /** 仅本机密钥绑定：凭证不进入任何共享/代理存储 */
  deviceBound?: boolean;
  /** 移除登录时上游撤销 + 本机额外密钥清理；失败不得阻止移除 */
  signOut?: OmpSignOutHook;
  /** 登录后展示名（可选） */
  connectedName?: string;
}
```

```ts
// omp/callbackServer.ts 新增
export interface OmpCallbackServerOptions {
  redirectPath: string;            // e.g. '/callback'
  hostname?: string;               // 固定 '127.0.0.1'
  preferredPort?: number;
  allowPortFallback?: boolean;
  timeoutMs?: number;              // 默认 300_000
  signal?: AbortSignal;
  manualInput?: () => Promise<string>;  // 粘贴兜底
}
export type OmpCallbackResult =
  | { kind: 'ok'; code: string; state: string }
  | { kind: 'canceled'; reason: string }
  | { kind: 'failed'; message: string; code?: string };
export interface OmpCallbackHandle {
  redirectUri: string;
  waitForCallback(expectedState: string): Promise<OmpCallbackResult>;
  close(): void;
}
```

```ts
// omp/secureCompare.ts
/** 恒定时间字节比较：长度差并入 diff，遍历最长输入全部字节 */
export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean;
```

### 1.4 时序（OAuth 浏览器 + signOut）

```
登录:
  UI → handleLogin(provider)
    → resolveDefinition → hasOAuth?
    → generateOmpPkce() + createOmpOAuthState()
    → startCallbackServer({redirectPath,timeoutMs})
    → buildOmpOAuthAuthorizeUrl(...) → 打开/交给 UI
    回调到达:
      parseOmpCallbackInput(url)
        ├ error=access_denied 且 stateMatches → resolve {kind:'canceled'}     // 200，不计失败
        ├ error 且 state 不匹配             → 忽略，继续等（防伪造）
        ├ code 且 stateMatches               → exchangeOmpOAuthCode → 落凭证
        └ 超时（timeoutMs）                  → {kind:'failed',code:'timeout'}
    → 成功后返回 refreshed provider 模型（见 §3 采纳默认模型）

登出:
  UI → handleLogout(provider, credentialId)
    → definition.signOut?.(credential,{signal})   // try/catch → signOutError
    → 无条件删除本地凭证                            // removed 必达
    → 返回 { removed, signOutError? }
```

### 1.5 不可直接 cherry-pick 说明

- `OAuthAccounts`/`AuthCredentialStore`/`HybridAuthCredentialStore`/`getProviderDefinition` 属 `packages/ai` 认证栈，下游无同名抽象（下游凭证由 Electron 侧管理）；只能移植**语义**（恒定时间、canceled、超时、失败仍移除、device-bound 标记）。
- `timingSafeEqual` 上游放在 `auth-gateway/http.ts`，下游无该模块；需在 `omp/` 内新建 `secureCompare.ts`。
- `oauth.html` 页面属 TUI/浏览器端，下游 Electron 渲染层需在自身登录 UI 实现 `canceled` 态，不能复制 html。
- device-bound 的 broker 分流逻辑在下游不成立（无 broker），需落地为“凭证存储标记 + 不导出共享”。
- 安全语义可全部移植：**state 恒定时间比较、access_denied=取消、超时默认 5min、登出失败仍移除、device-bound 不入共享存储**。

### 1.6 安全风险

- 恒定时间比较若退化为 `===` 会泄漏 state 前缀长度；必须用 `secureCompare.ts` 且单测覆盖等长/不等长/超长。
- `access_denied` 判定必须同时满足 `stateMatches`，否则任何本地进程可发 `error=access_denied` 伪造取消（上游 `#4106`）。
- 回调服务器只绑 `127.0.0.1`（下游强制禁 `localhost`，见 AGENTS.md），端口 fallback 记录实际端口进 redirectUri。
- `signOut` 失败必须仍删凭证，但要把 `signOutError` 回传 UI，避免“以为已撤销实际仍有效”的错觉。
- 超时是**失败**不是取消，自动重试/回退语义要与 device code 的 `timeout` 区分。

---

## 2. P1 reasoning 梯度对象发现（`a6334dcd1a` + `9dc076d233`/`43661e8d92`/`ef44626792`）

### 2.1 上游实现要点

`config/model-discovery.ts` `extractAdvertisedReasoning`：
```ts
const reasoning = metadata?.reasoning ?? item.reasoning;
if (reasoning === false) return { kind: "none" };
const reasoningObject = isRecord(reasoning) ? reasoning : undefined;
const raw =
  metadata?.supported_reasoning_levels ?? item.supported_reasoning_levels
  ?? reasoningObject?.supported_efforts;                 // ← 新对象形态（OpenRouter）
const efforts = extractReasoningLevels(raw);
if (efforts === undefined) {
  return reasoning === true ? { kind: "native" } : undefined;
}
const rawDefault =
  metadata?.default_reasoning_level ?? item.default_reasoning_level
  ?? reasoningObject?.default_effort;                    // ← 新
const effortMap = extractReasoningEffortMap(metadata?.reasoning_effort_map ?? item.reasoning_effort_map);
const requiresEffort = metadata?.reasoning_required ?? item.reasoning_required;
```
优先级：**flat 方言（supported_reasoning_levels）> 对象形态（reasoning.supported_efforts）**；`reasoning:true`=native，`reasoning:false`=none；items 可为 `string[]` 或 `[{effort}]`（`extractReasoningLevels` 兼容）。`reasoning_required` 映射 `requiresEffort`（mandatory），使 mandatory-only 的模型仍能选择有效 effort。

### 2.2 下游精确落点

- `src/main/utils/aiHelper/ai/provider/discoveredModelMetadataCore.ts`
  - `parseSupportsReasoning(record)` 目前只做 boolean 探测；需新增**梯度解析**并扩展 `DiscoveredModelMetadata`。
- `src/main/utils/aiHelper/ai/provider/listModelsParse.ts` 已调用 `parseDiscoveredModelMetadata(model)`，无需改动即自动获得新字段。
- `src/main/utils/aiHelper/ai/provider/omp/discovery.ts` 透传 `ModelListItem.metadata`，无改动。
- 消费端（如需把梯度变成 thinking 选项）：`aiRuntime/ide/chat/thinkingProviderOptionsCore.ts` 与 `omp/thinkingProbe.ts`；本轮设计只要求**发现层解析并保存**，thinking 落参作为后续接线（避免与 thinking 预算逻辑耦合）。

### 2.3 接口/类型草案（无 any）

```ts
// discoveredModelMetadataCore.ts 追加
export interface DiscoveredReasoningLadder {
  /** 可选 effort 梯度（已归一化小写字符串，去重保序） */
  efforts: string[];
  /** 默认 effort */
  defaultEffort?: string;
  /** 强制必须携带 effort（mandatory） */
  requiresEffort?: boolean;
  /** true=仅声明原生 reasoning、无梯度 */
  native: boolean;
}

export interface DiscoveredModelMetadata {
  // ...既有
  /** reasoning 是否支持（保留旧字段，向后兼容） */
  supportsReasoning?: boolean;
  /** 新：梯度对象；无梯度/未声明不出现 */
  reasoningLadder?: DiscoveredReasoningLadder;
}
```

```ts
// 解析规则（纯函数，导出便于单测）
interface ExtractLadderInput {
  reasoning?: unknown;                       // item.reasoning / metadata.reasoning
  supportedLevels?: unknown;                 // supported_reasoning_levels
  defaultLevel?: unknown;                    // default_reasoning_level
  requiresEffort?: unknown;                  // reasoning_required
}
export function extractDiscoveredReasoningLadder(
  input: ExtractLadderInput,
): DiscoveredReasoningLadder | undefined;
```

### 2.4 规则与步骤

1. `reasoning === false` → `{ native:false }`？否：直接**不产梯度**且 `supportsReasoning=false`。
2. 若 `supportedLevels` 存在（flat 方言）→ 从它取 efforts，`defaultLevel` 取默认（优先生效）。
3. 否则若 `reasoning` 是对象 → `efforts = reasoning.supported_efforts`，`defaultEffort = reasoning.default_effort`。
4. items 归一化：`string` 直接采纳；`{ effort: string }` 取 `effort`；其余忽略。
5. `reasoning === true` 且无梯度 → `{ native:true }`（等价上游 native）。
6. `requiresEffort = reasoning_required === true`。
7. `supportsReasoning` 置 true 当且仅当有梯度或 native/boolean true。

### 2.5 TDD 用例（对象形态 reasoning）

- `reasoning:{supported_efforts:['max','low','high'],default_effort:'high'}` → efforts 归一化（保序或按需稳定排序）、defaultEffort='high'、supportsReasoning=true。
- 嵌套 `metadata.reasoning:{supported_efforts:[{effort:'low'},{effort:'medium'}],default_effort:'medium'}` → 解析。
- 同时有 flat + 对象 → **flat 胜出**（efforts 来自 flat）。
- `reasoning:true` → native、无 efforts；`reasoning:false` → supportsReasoning=false、无梯度。
- `reasoning_required:true` → requiresEffort=true。
- 空/非法对象（`supported_efforts:123`）→ undefined 梯度，不抛错。
- `normalizeDiscoveredModelMetadata` 往返：持久化 `reasoningLadder` 后读回结构一致；旧快照（无字段）不报错。

### 2.6 风险

- 归一化顺序影响 UI 选项顺序；若上游按 `['max','low','high']` 原序暴露，下游需决定是否按标准等级排序（建议保持声明序，避免改变 provider 语义）。
- `supportsReasoning` 与 `reasoningLadder` 双字段需保持一致性，避免消费端只看 boolean 而丢梯度。
- 与 `thinkingProbe.ts` 的运行时探测可能出现“目录声明 vs 实测不一致”，梯度只作为**声明层**，不覆盖探测结论。

---

## 3. P1 登录后默认模型采纳（`412e55c17f`）

### 3.1 上游实现要点

- `agent-session.ts` `refreshAfterLogin(providerId)`：`getOAuthCredentialProvider` 别名解析 → `modelRegistry.refreshProvider(provider,"online")`（**provider 作用域 + online，非 online-if-uncached**，避免登录前的新鲜缓存行满足刷新导致新凭证模型未发现 #5780）→ `refreshScopedModels()` → `#models.adoptDefaultModel(provider)`。
- `model-controls.ts` `adoptDefaultModel(preferredProvider?)`：
  ```
  if (this.#model) return undefined;                    // 已有模型不覆盖
  const candidates = this.getAvailableModels();
  const role = resolveModelRoleValue(settings.getModelRole("default"), candidates, {...});
  const preferred = preferredProvider ? candidates.filter(c => c.provider === preferredProvider) : [];
  const pool = preferred.length > 0 ? preferred : candidates;
  const pick = role.model ?? pickDefaultAvailableModel(
    pool.filter(c => registry.hasConfiguredAuth(c)),
    provider => registry.hasConcreteAuth(provider),
  );
  if (!pick) return undefined;
  setModel(pick, "default");                            // 会话级，不持久化
  // role 显式 thinking 时同步
  ```
  优先级：**provider 首选项 > default role > 首个有凭证的可用模型**；`pickDefaultAvailableModel` 用 `hasConfiguredAuth` + `hasConcreteAuth` 过滤 stray 环境凭证（#9967）。

### 3.2 下游精确落点

- `nodeServer/server/ai/ompProvider.ts` `handleLogin`：登录成功后调用新的 `adoptOmpDefaultModel()`。
- 模型选择/可用模型来源：下游在 `aiRuntime/core/modelFactory.ts`、`modelContextWindowCore.ts`、`modelResolveCore.ts`（需只读确认可用模型枚举与默认角色解析入口，落点以 `modelFactory` 的模型解析为准）。
- 定义层已有 `defaultModelId`（`omp/definitions.ts`，如 `devin: swe-1-6`、`kiro: auto`、`modal: ...`），可作为 `preferredProvider` 下的首选候选。
- 持久化：下游若在 `settings`/`models` 有 `models.default` 角色，需复用其解析；无则新建 `ompDefaultModelCore.ts`。

### 3.3 接口/类型草案

```ts
// omp/defaultModelCore.ts（纯函数，便于 TDD）
export interface OmpModelCandidate {
  provider: string;
  id: string;
  hasConfiguredAuth: boolean;
  hasConcreteAuth: boolean;
  isProviderDefault?: boolean;   // 对应 definition.defaultModelId
}
export interface OmpAdoptDefaultInput {
  preferredProvider?: string;    // 刚登录的 provider
  currentModelId?: string;       // 已有模型则跳过
  candidates: readonly OmpModelCandidate[];
  configuredDefault?: { provider: string; id: string };  // default 角色解析结果
}
export interface OmpAdoptDefaultResult {
  adopted: { provider: string; id: string } | null;
  reason: 'already-has-model' | 'adopted' | 'no-candidate';
}
export function adoptOmpDefaultModel(input: OmpAdoptDefaultInput): OmpAdoptDefaultResult;
```

选中顺序（纯函数实现）：
1. `currentModelId` 存在 → `already-has-model`（不覆盖）。
2. `configuredDefault` 命中候选 → 采纳。
3. `preferredProvider` 的候选（有 concrete auth）中：优先 `isProviderDefault`，否则首个。
4. 其余有 concrete auth 的候选首个。
5. 都没有 → `no-candidate`。

### 3.4 时序

```
handleLogin 成功 → adoptOmpDefaultModel({preferredProvider, currentModelId, candidates, configuredDefault})
  ├ 已有模型 → 不动作
  ├ 命中 preferred-provider 默认/首个 → 设置为会话模型（不持久化）
  └ 无候选 → 保持 no-model 并在响应里带 reason
```

### 3.5 TDD 用例（默认模型优先级）

- 无模型 + 登录 `google`，同时存在 ambient `amazon-bedrock`/`google-vertex` 环境凭证 → 采纳 **google** 模型而非 ambient。
- 已有模型 → 不覆盖（`already-has-model`）。
- 配置了 default 角色且命中候选 → **default 角色优先**于 provider 首个。
- preferred provider 无可用但有其他 concrete → 回退到其他。
- 所有候选仅 stray 环境凭证（无 concrete）→ `no-candidate`，不误选。
- definition 有 `defaultModelId` → 在 preferred 池内优先它。

### 3.6 风险

- 上游 `refreshProvider(online)` 会在下游触发网络发现；登录后立即联网可能拖慢登录反馈，需 async/loading 且失败不阻断登录成功态。
- “不持久化”是上游语义（会话级）；下游若习惯持久化默认模型，需明确区分**会话采纳**与**持久默认**，避免污染用户配置。
- ambient 凭证判定依赖 `hasConcreteAuth`，下游需明确“concrete”定义（显式 API Key/OAuth vs 纯环境变量），否则 stray 凭证问题复现。

---

## 4. P1 `summaryMaxTokens` / `handoffTimeoutSeconds` 设置（`e2c57a3455` / `74d0c63d35`，与 D05 协同）

### 4.1 上游实现要点

- `session/context-settings.ts`：
  - `cfgCompactionSummaryMaxTokens`：`id:"compaction.summaryMaxTokens"`，`type:"number"`，`default:undefined`（**unset 保持 `min(0.8×reserve, 16384)`**，避免大窗口摘要膨胀）；`combine` 进 `cfgCompaction`。
  - `cfgCompactionHandoffTimeoutSeconds`：`id:"compaction.handoffTimeoutSeconds"`，`default:0`（**0=off**），带 UI options `0/300/600/1800`；超时**失败**（非取消），自动压缩尝试下一方法，`/handoff` 报超时。
- 语义：summaryMaxTokens 取代常规历史摘要预算，**clamp 到 summarizer 模型 maxTokens**；turn-prefix / provider-native 摘要保持原预算。

### 4.2 下游精确落点（与 D05 协同）

- `src/main/utils/aiRuntime/prompt/compactionSettings.ts`：
  - `CompactionSettings` 增 `summaryMaxTokens?: number`（unset 语义）与 `handoffTimeoutSeconds?: number`（0=off）。
  - 现有 `MAX_SUMMARY_TOKENS = DEFAULT_RESERVE_TOKENS(16384)` 保持为**默认上限**；新增函数 `resolveSummaryMaxTokens(reserve, configured, modelMaxTokens?)`。
- `src/main/utils/aiRuntime/ide/settings/defaultSettingsCatalogCore.ts`：新增（或并入 D05 新增的 compaction 配置段）两个设置项，`summaryMaxTokens` 默认无值、校验正数；`handoffTimeoutSeconds` 默认 0、非负整数。
- `src/main/utils/aiRuntime/ide/chat/handoffPipelineCore.ts` / `compactionGuardCore.ts`：handoff 生成处应用超时（`AbortSignal.timeout`）并把超时归类为 `failed` 触发回退；摘要调用处应用 summary 预算并 clamp。
- 与 D05 边界：D05 负责预算/阈值口径（如 690K 封顶、reserve 计算），D07 只负责**新增两个设置项 + 摘要预算/超时消费**，接口以 `CompactionSettings` 字段对齐，避免重复定义常量。

### 4.3 接口/类型草案

```ts
// compactionSettings.ts 追加
export interface CompactionSettings {
  // ...既有
  /** 常规历史摘要输出预算；undefined=沿用 min(0.8×reserve, MAX_SUMMARY_TOKENS) */
  summaryMaxTokens?: number;
  /** handoff 生成墙钟超时（秒）；0=关闭 */
  handoffTimeoutSeconds?: number;
}

/** 解析摘要预算：未配置 → min(0.8×reserve, MAX_SUMMARY_TOKENS)；配置 → clamp 到模型 maxTokens */
export function resolveSummaryMaxTokens(params: {
  reserveTokens: number;
  configured?: number;
  modelMaxTokens?: number;
  recoveryBand?: number;      // 默认 COMPACTION_RECOVERY_BAND=0.8
  hardCeiling?: number;       // 默认 MAX_SUMMARY_TOKENS=16384
}): number;

/** 解析 handoff 超时毫秒：0/undefined → 0（关闭） */
export function resolveHandoffTimeoutMs(configuredSeconds?: number): number;
```

### 4.4 TDD 用例

- `summaryMaxTokens` unset → 等于 `floor(min(0.8*reserve, 16384))`；reserve=16384 → 13107；reserve 很大 → 封顶 16384。
- `summaryMaxTokens=8000` 且模型 `maxTokens=4000` → clamp 到 4000。
- `summaryMaxTokens=8000` 模型无上限 → 8000。
- `handoffTimeoutSeconds=0/undefined` → `resolveHandoffTimeoutMs`=0（不设限）。
- `handoffTimeoutSeconds=300` → 300000ms；超时归类 `failed` 并触发下一方法（与取消区分）。
- 旧配置（无两字段）→ 行为与现状 bit 一致（默认回归测试）。

### 4.5 风险

- `summaryMaxTokens` 过大接近 reserve 会挤压工作上下文（上游默认 unset 正是为此），需 clamp 且文档说明。
- `handoffTimeoutSeconds=0` 关闭语义不能误判为“立即超时”。
- 超时是失败非取消，若下游把 AbortSignal 复用给用户取消会混淆——需独立计时器与错误码。

---

## 5. P2：tokenizer 新族 / devin / 限流粒度（简述）

- **tokenizer 新族**（`b086cbe7e3`）：上游 `crates/natives/data/families.json` 增 gemini4/gemma3/gemma4/llama4/minimax/qwen2(mimo)/muse，`packages/catalog/model-tokenizer.ts` 经行为规则按 wire id 路由。下游 `tokenCounterCore.ts` `TOKENIZER_FAMILY_ENCODINGS` 仅 10 族，未知降级 `o200k`。**结论：依赖 native addon 与二进制 rank 表，无法在本仓移植；只建议在映射表预留键并在无 addon 时显式降级为 `o200k` + `approximate`（bytes/4）**，不放二进制。
- **devin service tier**（`92290c8159`）：`ServiceTierFamily` 增 `devin`（`none`/`priority`），`Model.priorityLane` 让 Devin 快车道共享一个 `/fast` 开关，按 lane 的 wire id 计价；`tier.devin` 设置 + 传给子代理；`buildServiceTierByFamily` 由位置参数改为 `cfgTiers` 合并。下游落点：`core/serviceTierTypes.ts`（`ServiceTierFamily` 加 `devin`，`isServiceTierFamily` 从硬编码改数组）、`core/serviceTierCore.ts`（`buildServiceTierByFamily` 签名）、`core/serviceTierRequestCore.ts`（devin `priority` 只在快车道有效）、`ide/chat/serviceTierRuntimeSettings.ts`、`core/gatewayRoutingCore.ts`（`resolveServiceTierFamily` 对 `devin-agent` 返回 `devin`）。**属流程改动，需与 service tier 全链路（types/core/request/inherit/settings/catalog）同步，不应拆半落地。**
- **限流粒度**（`6f0910dd9a`/`e87ec8c608` 等）：上游区分 402 用量上限 / 429 速率 / context overflow code，并对 daily-cap 限额降级。下游 `ide/chat/providerRefusalCore.ts`、`core/llmErrorClassifyCore.ts` 已较完备，本轮仅列为**一致性核对**，不新增实现。

---

## 6. 接口/类型汇总（落地清单，均无 any）

### 6.1 OAuth
```ts
export type OmpCallbackResult =
  | { kind: 'ok'; code: string; state: string }
  | { kind: 'canceled'; reason: string }
  | { kind: 'failed'; message: string; code?: string };

export interface OmpCallbackServerOptions {
  redirectPath: string;
  hostname?: '127.0.0.1';
  preferredPort?: number;
  allowPortFallback?: boolean;
  timeoutMs?: number;                 // 默认 300_000
  signal?: AbortSignal;
  manualInput?: () => Promise<string>;
}

export interface OmpSignOutOptions { signal?: AbortSignal; }
export interface OmpSignOutResult { removed: boolean; signOutError?: string; }
export type OmpSignOutHook = (c: OmpOAuthCredential, o: OmpSignOutOptions) => Promise<void>;

export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean;
export function parseOmpCallbackInput(input: string): { code?: string; state?: string; error?: string };
```

### 6.2 reasoning
```ts
export interface DiscoveredReasoningLadder {
  efforts: string[];
  defaultEffort?: string;
  requiresEffort?: boolean;
  native: boolean;
}
export interface DiscoveredModelMetadata {
  supportsReasoning?: boolean;
  reasoningLadder?: DiscoveredReasoningLadder;
}
export function extractDiscoveredReasoningLadder(input: ExtractLadderInput): DiscoveredReasoningLadder | undefined;
```

### 6.3 默认模型
```ts
export function adoptOmpDefaultModel(input: OmpAdoptDefaultInput): OmpAdoptDefaultResult;
```

### 6.4 设置
```ts
export function resolveSummaryMaxTokens(params: SummaryMaxTokensParams): number;
export function resolveHandoffTimeoutMs(configuredSeconds?: number): number;
```

### 6.5 P2 service tier
```ts
export type ServiceTierFamily = 'openai' | 'anthropic' | 'google' | 'devin';
export function buildServiceTierByFamily(input: Partial<Record<ServiceTierFamily, unknown>>): ServiceTierByFamily;
```

---

## 7. TDD 用例总清单（Jest，约 22 条）

| # | 域 | 用例 |
|---|---|---|
| 1 | OAuth | state 不匹配 → 拒绝（CSRF） |
| 2 | OAuth | `error=access_denied` 且 state 匹配 → `canceled`（HTTP 200 语义，不计失败） |
| 3 | OAuth | `error=access_denied` 且 state 不匹配 → 忽略继续等待（防伪造） |
| 4 | OAuth | 自定义 `timeoutMs` → 超时 `failed{code:'timeout'}` |
| 5 | OAuth | `signOut` hook 抛错 → `removed:true` 且带 `signOutError` |
| 6 | OAuth | 无凭证 → `removed:false`，不调 hook |
| 7 | OAuth | `deviceBound:true` → 标记为不进入共享存储 |
| 8 | OAuth | 手动粘贴 denied（带本流程 state）→ 结束登录；他流程 state → 忽略 |
| 9 | OAuth | 恒定时间比较：等长/不等长/超长输入均正确且无异常 |
| 10 | reasoning | 对象 `supported_efforts/default_effort` 解析 |
| 11 | reasoning | 嵌套 `metadata.reasoning` 对象解析 |
| 12 | reasoning | flat + 对象并存 → flat 胜出 |
| 13 | reasoning | `reasoning:true`=native / `false`=none |
| 14 | reasoning | `reasoning_required:true` → requiresEffort |
| 15 | 默认模型 | 无模型 + ambient 凭证 → 采纳登录 provider 模型 |
| 16 | 默认模型 | 已有模型 → 不覆盖 |
| 17 | 默认模型 | default 角色命中 → 优先于 provider 首个 |
| 18 | 默认模型 | provider 无候选 → 回退其他 concrete；全 stray → no-candidate |
| 19 | 设置 | `summaryMaxTokens` unset → `min(0.8×reserve,16384)` |
| 20 | 设置 | `summaryMaxTokens` 设置 → clamp 到模型 maxTokens |
| 21 | 设置 | `handoffTimeoutSeconds` 0=off / 300=300000；超时归类 failed |
| 22 | P2 | tokenizer 未知族降级 o200k；devin family `priority` 仅快车道生效 |

---

## 8. 风险与不可 cherry-pick 汇总

1. **OAuth 整体不可搬运**：上游认证栈（`OAuthAccounts`/broker/hybrid-store/`getProviderDefinition`）下游不存在，只能移植安全语义并**重写**回调服务器与登录接线（当前 `handleLogin` 为 `oauth_not_configured` 存根）。这是本轮最大工程量与最大风险点。
2. **登录后联网发现**：`refreshAfterLogin(online)` 会触发网络；需 async + loading + 失败不阻断，避免登录体验回退。
3. **默认模型“会话级不持久化”**：下游若默认持久化，会污染用户配置；必须区分会话采纳 vs 持久默认。
4. **reasoning 梯度 vs 运行时探测**：梯度是声明层，不能覆盖 `thinkingProbe` 实测；两字段并存需一致性维护。
5. **设置语义**：`summaryMaxTokens` unset 与 `handoffTimeoutSeconds=0` 都必须保持“现状 bit 一致”，默认回归用例必须覆盖；与 D05 常量/口径不得重复定义。
6. **devin service tier 不可拆半**：牵动 types/core/request/inherit/settings/catalog/gateway 全链路，须同步落地，否则 `isServiceTierFamily` 硬编码会导致校验穿透。
7. **tokenizer 新族依赖 native 二进制**：本仓不引入 rank 表，只在映射层预留键并显式降级，避免声称“精确”实则高估/低估。
8. **安全边界**：所有本机服务强制 `127.0.0.1`；state 比较必须恒定时间；`access_denied` 必须同时校验 state；signOut 失败仍移除但回传错误。

---

## 附：证据提交索引

| 主题 | 提交 | 关键文件 |
|---|---|---|
| OAuth 安全/signOut/device-bound | `81472a22dc` | `auth/oauth.ts`、`auth/types.ts`、`registry/oauth/callback-server.ts`、`registry/oauth/oauth.html`、`registry/build.ts`、`registry/hooks/*`、`auth-broker/hybrid-store.ts`、`catalog/src/compat/{auth,types}.ts` |
| reasoning 梯度对象 | `a6334dcd1a`（+`9dc076d233`/`43661e8d92`/`ef44626792`） | `coding-agent/src/config/model-discovery.ts` |
| 登录后默认模型 | `412e55c17f` | `session/agent-session.ts`、`session/model-controls.ts` |
| 摘要预算设置 | `e2c57a3455` | `session/context-settings.ts`、`docs/compaction.md` |
| handoff 超时 | `74d0c63d35` | `session/context-settings.ts`、`docs/compaction.md` |
| tokenizer 新族 | `b086cbe7e3` | `crates/natives/data/*`、`catalog/model-tokenizer.ts` |
| devin service tier | `92290c8159` | `packages/ai/src/types.ts`、`catalog/src/build.ts` |
