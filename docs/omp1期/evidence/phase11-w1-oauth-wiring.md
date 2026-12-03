# 第十一期 W1 · OAuth 接线（Browser PKCE）交付证据

> 工作区：`D:\code\me\yuan-platform-wt11\wiring-oauth`；分支 `p14/wiring-oauth`；基线 `7c71ba176`。
> 目标：把 04-provider 已实现的 OAuth 纯函数接入真实登录/登出链路，采用 Browser PKCE + `127.0.0.1` 本地回调。
> 约束：本轨未运行 pnpm / node / jest / tsc / eslint / build / install，统一由主控门禁执行；未推送。

---

## 1. 实现概览

### 1.1 登录（oauth_browser）

- `handleLogin` 对具备 `oauthBrowser` 配置的 `oauth_browser` Provider 执行真实流程：
  1. `createOmpOAuthState()` 生成随机 state，`generateOmpPkce()` 生成 verifier + S256 challenge；
  2. `node:http` 启动本地回调服务，**只绑 `127.0.0.1`**，缺省端口 `0`（随机端口）；
  3. `buildOmpOAuthAuthorizeUrl` 生成授权 URL，经 `shell.openExternal` 打开系统浏览器；
  4. 等待回调，校验 state；`exchangeOmpOAuthCode` 换取令牌；
  5. safeStorage 加密后写入本地存储；保存失败直接失败，不回退明文。
- 本地回调服务语义：
  - 单次有效：真实回调落定后再次请求返回 410；
  - 伪造回调（`ignored` / `state_mismatch` / 无授权码）返回 400 并**继续等待**，不结束真实登录；
  - 超时（缺省 300000ms）、调用方取消、`access_denied`（state 匹配）均可正确落定；
  - 登录结束在 `finally` 中关闭监听器，并关闭空闲 keep-alive 连接避免挂起。
- 回调 `access_denied` 且 state 匹配 → 取消；state 不匹配的错误回调只忽略、不取消真实流程。

### 1.2 登出（logout）

- 新增 `logout` action：读取本地凭据 → `runOmpSignOut` → 无条件移除本地凭据。
- 上游 hook 失败时仍移除本地凭据，并在结果中返回 `signOutError`；无凭据时 `removed=false` 且不调用 hook。

### 1.3 凭据存储

- 新增 `credentialStore.ts`：
  - 强制 `safeStorage.encryptString` 加密后以 `safe:` 前缀 + base64 落盘；
  - `safeStorage` 不可用或加密失败时保存返回错误，**不写明文**；
  - 读取仅接受 `safe:` 密文，解密失败视为无凭据；
  - 不打印令牌，日志/返回值均不含明文。
- 新增存储键 `StoreStorageKey.OmpOAuthCredentialsStore`。

### 1.4 凭据消费

- `list` / `discover` / `login` 的凭据门控现在会读取已存 OAuth 凭据（`source.oauth`），登录后状态可被列表与发现感知。

---

## 2. OAuth 端点来源（真实配置，无编造）

来源：`D:\code\oh-my-pi\packages\catalog\src\compat\rules\auth\devin.kdl`（只读参考）。

| 项 | 值 |
|---|---|
| authorize URL | `https://app.devin.ai/auth/cli/continue` |
| token URL | `https://api.devin.ai/auth/cli/token` |
| PKCE | `true`（S256） |
| state | uuid |
| 授权额外参数 | `prompt=select_account` |
| 回调 | path `/callback`，host `127.0.0.1`，上游端口 59653 |
| clientId | 无（服务端不要求） |
| scope | 无（服务端不要求） |
| token body | JSON；`standard=false`，仅 `code` + `code_verifier` |
| token headers | `Accept: application/json` |
| credential.access | 响应字段 `token` |
| 过期 | JWT `exp`，兜底 31536000000ms |

已写入 `DEVIN_DEFINITION.oauthBrowser`。`exchangeOmpOAuthCode` 原生兼容响应字段 `token` / `access_token`。

---

## 3. 改动文件

### 生产代码

- `src/main/utils/aiHelper/ai/provider/omp/types.ts`
  - 新增 `OmpOAuthBrowserConfig`，`OmpProviderDefinition.oauthBrowser`。
- `src/main/utils/aiHelper/ai/provider/omp/definitions.ts`
  - Devin 写入真实浏览器 OAuth 配置。
- `src/main/utils/aiHelper/ai/provider/omp/oauthFlow.ts`
  - 令牌交换新增 `includeStandardParams`（Devin 仅发 code/verifier）、`expiresFallbackMs` 与 JWT `exp` 解析。
- `src/main/utils/aiHelper/ai/provider/omp/oauthCallbackServer.ts`（新增）
  - 127.0.0.1 本地回调服务、随机端口、单次有效、伪造继续等待、超时/取消。
- `src/main/utils/aiHelper/ai/provider/omp/oauthBrowserLogin.ts`（新增）
  - 登录编排：state/PKCE、回调、换码、加密保存。
- `src/main/utils/aiHelper/ai/provider/omp/credentialStore.ts`（新增）
  - safeStorage 加密凭据存储（load/save/remove）。
- `src/main/utils/aiHelper/ai/provider/omp/uiView.ts`
  - 视图支持注入已存 OAuth 凭据；补充登录原因文案。
- `src/main/utils/aiHelper/ai/provider/omp/index.ts`
  - 导出新模块与类型。
- `src/main/utils/nodeServer/server/ai/ompProviderOAuth.ts`（新增）
  - 登录/登出动作编排与依赖注入（浏览器、fetch、存储、signOut hook、超时、取消）。
- `src/main/utils/nodeServer/server/ai/ompProvider.ts`
  - 接入 `login` / 新增 `logout`；`list` / `discover` 读取已存 OAuth 凭据。
- `src/main/consts/index.ts`
  - 新增 `OmpOAuthCredentialsStore`。

### 渲染层（复核补充）

- `src/renderer/src/features/openclaw/apis/modelAccount.ts`
  - `useModelAccountLogin` 请求超时设为 `330000ms`，覆盖浏览器回调最长 5 分钟；
  - `ModelAccountParams.action` 增加 `logout`；新增 `ModelAccountLogoutResponse` 与 `useModelAccountLogout`。
- `src/renderer/src/features/openclaw/components/settings/modelAccount/ModelAccountPanel.tsx`
  - 登录成功后触发列表刷新；新增登出动作并刷新列表；
  - 执行态区分 `login` / `discover` / `logout`，互斥防重复。
- `src/renderer/src/features/openclaw/components/settings/modelAccount/ModelAccountPanelView.tsx`
  - 纯展示容器；透传登出入口与操作类型。
- `src/renderer/src/features/openclaw/components/settings/modelAccount/ModelAccountProviderCard.tsx`（新增）
  - 单卡片组件化；OAuth 已就绪时展示图标登出按钮（`title` + `aria-label` + loading + disabled）。
- `src/renderer/src/features/openclaw/components/settings/modelAccount/modelAccountMessages.ts`
  - 补充登出中英文文案。
- `src/renderer/src/features/openclaw/components/settings/modelAccount/__tests__/ModelAccountPanelView.test.tsx`
  - 新增登出入口与执行中禁用的视图测试。

### 测试（仅编写，未运行）

- `src/main/utils/nodeServer/server/ai/__tests__/oauthWiring.test.ts`（新增）
- `src/main/utils/aiHelper/ai/provider/omp/__tests__/credentialStore.test.ts`（新增）
- `src/main/utils/nodeServer/server/ai/__tests__/ompProvider.test.ts`（调整设备码登录 blocker 断言，补 basicsModel mock）
- `src/renderer/src/features/openclaw/components/settings/modelAccount/__tests__/ModelAccountPanelView.test.tsx`（追加登出按钮用例）

---

## 4. 测试清单（仅编写）

| 文件 | 覆盖 |
|---|---|
| `oauthWiring.test.ts` | PKCE 成功保存、伪造 state 继续等待、access_denied 取消、超时、安全存储不可用拒绝保存、登出失败仍移除、无凭据登出 |
| `credentialStore.test.ts` | safeStorage 加密往返、落盘无明文、不可用拒绝保存、移除清理 |
| `ompProvider.test.ts` | 设备码 OAuth 未接线 blocker、API Key 已配置、API Key 专用 Provider、未知 Provider |
| `ModelAccountPanelView.test.tsx` | OAuth 已就绪登出按钮、执行中 disabled/loading |

后端用例均使用本地真实回调服务 + 注入 `fetch` / `openExternal` / 内存凭据存储，不访问外部网络。

---

## 5. 真实阻塞 / 未完成项

### 5.1 运行时消费 OAuth 凭据：BLOCKER（本轮不改 modelFactory）

只读确认结论：当前仓库没有可承载 Devin OAuth token 的运行时链路，**不能在不编造协议的前提下把 token 注入请求**。

1. **运行时协议不支持 `devin-agent`**
   - `src/main/utils/aiRuntime/core/types.ts:151-155`：`AIAssistantRuntimeConfig.apiProtocol` 仅含 `openai-completions` / `openai-responses` / `anthropic-messages` / `google-gemini`。
   - `src/main/utils/aiRuntime/core/modelFactory.ts:213`：`createLanguageModel` 的 switch 没有 `devin-agent` 分支，无法构造 Devin 原生流式模型。
2. **OMP Provider 没有账户/定义**
   - `src/main/utils/aiRuntime/core/resolveAIAssistantRuntimeConfig.ts:184/261/366` 只从 OpenClaw Provider 账户解析；
   - `src/main/utils/openclaw/shared/providers/registry.ts` 未注册 `devin` / `kiro` / `modal` / `bifrost`；
   - 登录流程也未创建 OpenClaw 账户，`findProviderAccount('devin')` 返回 null，无法得到 `AIAssistantRuntimeConfig`。
3. **modelFactory 门控只有 `apiKey`**
   - `src/main/utils/aiRuntime/core/modelFactory.ts:198-203`：OMP 凭据门控仅传 `{ apiKey }`；把 OAuth token 塞进 `apiKey` 会让 Devin 被当成 OpenAI/Anthropic 协议发送，属于协议错配。
4. **精确接线点（后续实现顺序）**
   - `src/main/utils/openclaw/shared/providers/registry.ts`：登记 OMP Provider 定义，或在 `resolveAIAssistantRuntimeConfig` 增加 OMP 虚拟账户分支；
   - `src/main/utils/aiRuntime/core/types.ts`：扩展 `apiProtocol` 与专用 OAuth token 字段（不要把 token 复用为 `apiKey`）；
   - `src/main/utils/aiRuntime/core/modelFactory.ts`：新增 `devin-agent` 模型适配分支（原生 Devin 流式协议），并使用独立 token 字段；
   - `src/main/utils/aiRuntime/core/resolveAIAssistantRuntimeConfig.ts`（或新 OMP 解析器）：调用 `ompOAuthCredentialStore.load(providerId)` 注入专用 OAuth 凭据；
   - 账户创建/模型目录：让 `devin` 账户与 `devin` 模型进入 `modelRef` 可解析范围。

> 本轮未改 `modelFactory`，避免产生“门控通过但请求无 token / 协议错配”的假可用状态。

### 5.2 其他

- **随机端口与上游固定端口差异**：上游 Devin CLI 固定回调端口 `59653`；按任务要求本轨缺省使用随机端口。若授权服务严格校验 `redirect_uri` 端口，真实登录可能被拒；`OmpOAuthBrowserConfig.callbackPort` 已预留，可改为 `59653`。需真实账号联调确认。
- **上游无撤销端点**：Devin 配置 `refresh=none`，没有 sign-out/revoke 端点；`signOutError` 仅在注入上游 hook 失败时出现，默认登出只移除本地凭据。
- **设备码 OAuth 未接**：Kiro `oauth_device` 仍返回明确 `oauth_not_configured` blocker，不 mock。
- **登录 RPC 为长等待**：renderer 已把登录请求超时设为 `330000ms`；后续若改走 IPC/异步任务需同步调整。
- **未运行任何检查**：typecheck / lint / jest / rules:check 由主控统一执行。

---

## 6. 主控需知

- 重点门禁：`typecheck`、`lint`、`rules:check`、相关 Jest 套件（`oauthWiring`、`credentialStore`、`ompProvider`、`oauthFlow`、`oauthCallbackSecurity`、`ModelAccountPanelView`）。
- 本轨未改 lock、未触碰 66/67/69 计划文档、未推送、未 force。
- 若真实联调发现 Devin 校验固定回调端口，仅需在 `DEVIN_DEFINITION.oauthBrowser` 增加 `callbackPort: 59653`，无需改回调服务实现。
- 运行时消费 OAuth 凭据仍为 BLOCKER（见 §5.1），需先补 `devin-agent` 运行时协议与 OMP 账户/解析链路。

---

## 7. 提交

- 首个提交：`ff9bbda280b2f4fa5dbea206ca0ff23e1268dc3f`（登录/登出 + 凭据存储）。
- 复核补充提交：`feat(renderer): 补齐登录超时、列表刷新与登出入口`（sha 以 `git log` 为准）。
