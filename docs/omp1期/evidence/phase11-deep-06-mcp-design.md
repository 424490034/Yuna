# 第十一期第二轮深挖 D06：MCP / 扩展 P0-P1 实施设计

> 状态：**只读分析 + 可实施设计，未修改业务代码，未运行 pnpm / build / test**。
> 上游：`D:\code\oh-my-pi` @ `2c974c4c29`（19.4.1）。
> 下游：`D:\code\me\yuan-platform`。
> 前置证据：`docs/omp1期/evidence/phase11-03-ext-mcp-skills.md`。
> 本文件只负责「落点 + 接口草案 + 状态机 + TDD 用例 + 风险」，不产出实现代码。

---

## 1. 背景

上游 19.2.1 → 19.4.1 区间内，MCP 侧有五组可独立落地的兼容性/能力增强：

| 项 | 上游提交 | 下游现状 |
|---|---|---|
| P0-06 legacy GET SSE 保活 + 415/422 回退 | `ac58547d93`、`d3d6cae623` | `host/remoteHttp.ts:311-326` 流结束即判会话死亡；`host/peers.ts:661` 缺 415/422 |
| P1 MRTR / elicitation 闭环 | `1be4162aaf`、`0a3b5500e7`、`1c317b30c4` | `dataPlane/hostDataPlane.ts:189` 抛 `McpInputRequiredError` 后无补答；无 elicitation 能力声明 |
| P1 运行时 mount/unmount + OAuth 会话所有权 | `25b111ba0d`（含 `sessionOwned` 重命名） | 有 `registerEphemeralServer`，无按名 mount/activate/list 语义；reauth 不回写已天然成立但无显式 scope 优先 |
| P1 媒体 blob/resource_link + scoped 授权 entry/issuer | `b6cb669996`、`4ca57534ff`、`09fbcf5bdb` | `hostDataPlane.mapContent` 丢 audio/resource_link；`mcpSessionToolView*` 无 entry/issuer，`closeSession` 不返回可重放授权 |
| P1 市场插件依赖安装 | `def3aa4258` | `ide/plugins/pluginInstall.ts` 无依赖安装 |

设计原则：**只吸收行为与边界契约，不照搬上游 TUI / o2ctl / Bun 专属实现**。下游是 Electron 主进程 + nodeServer，所有对外入口统一走 nodeServer POST 路由。

---

## 2. 传输 P0（GET SSE 保活 + 415/422 回退）

### 2.1 上游真实行为

- `http-upstream.ts`：GET 监听建立时，若 `!response.ok || !response.body || !contentType.includes("text/event-stream")` 则仅丢弃监听器；流自然结束也只清 `#sseConnection`，**不再调用 `onClose`**。会话丢失由下一次 POST 的 404 暴露。
- `peers.ts`：`LEGACY_HTTP_STATUS` 从 `{400,404,405,415}` 扩为 `{400,404,405,415,422}`；401/403 不触发回退；422 携带可识别的现代协议错误（`-32022` 且 supported 含现代版本）仍留在 modern。
- 测试：`upstream-http.test.ts` 新增「GET 返回 JSON 200 / 无 event id 主动关流」两例均保持会话；「plain 422 → legacy」与「422 + -32022 现代 → modern」两例。

### 2.2 下游精确落点

1. `src/main/utils/aiRuntime/mcp/host/remoteHttp.ts`
   - `#readListener`（312-326 行）：在 `if (!response.ok || !response.body)` 之外增加 `content-type` 判定：
     - 非 `text/event-stream` → `response.body?.cancel()`、清 `#sseConnection`、返回，**不 `#settleExit()`**。
   - 删除流自然结束分支（320-323 行）中的 `#connected = false; #settleExit();`，仅保留监听器清理。
   - `startSSEListener` 无需改动：`#readListener` 已统一处理。
2. `src/main/utils/aiRuntime/mcp/host/peers.ts`
   - 661 行 `LEGACY_HTTP_STATUS` 增加 `415: true, 422: true`（当前下游缺 415，一并补齐）。
   - 690 行 `probeHttp` 的判定无需改动：`eraOfDiscoverError(error)` 先返回 `modern` 时不会走到状态码回退，天然满足「可识别现代错误仍留 modern」。
3. `host/remoteSse.ts`（2024-11-05 独立 SSE 传输）**不动**：它是真正的 SSE 主通道，流结束即断是正确语义。

### 2.3 状态机

```
startSSEListener
  ├─ 非 legacy/未连接/已有监听/已中止 → no-op
  ├─ GET 失败 → 清监听器，会话保持 connected
  ├─ 响应非 text/event-stream → 清监听器，会话保持 connected
  └─ 正常 SSE → 后台读取
        ├─ 流自然结束 → 清监听器，会话保持 connected（关键改动）
        └─ 收到消息 → dispatch
POST 请求 404 → 会话丢失，走既有重连（不变）
```

### 2.4 与下游既有契约的冲突

下游 `#readListener` 当前注释「结束视为会话消失」需同步改写为「结束只丢弃监听器」；`peer.ts` 中 `upstream.onClose` 的语义仍是「upstream 关闭 = 会话丢失」，与 GET 监听器解耦，二者不冲突。

---

## 3. MRTR / elicitation 闭环

### 3.1 上游真实行为

- `protocol.ts`：`MCP_ELICITING_CLIENT_CAPABILITIES = { roots: {}, elicitation: { form: {} } }`；`requestMeta(capabilities?)`、`withRequestMeta(params, capabilities?)` 参数化；新增 `MCPElicitRequest` / `MCPElicitResult` 与字段 schema（string/number/integer/boolean/array，enum/enumOneOf，format 校验）。
- `client.ts`：`requestWithInput` 对每个 ask 逐个应答；`roots/list` 直接答项目根；`elicitation/create` 仅在 `options.elicit` 存在时答，否则抛错；`callTool/readResource/getPrompt` 接受 `MCPInputRequestOptions`。
- `elicitation.ts`：schema → HTML 表单 → 校验 → accept/decline/cancel；关闭表单询问 decline/cancel/back；用户发消息视为 cancel（不取消工具调用），请求 abort 才 reject。
- `host/store.ts`/`endpoint.ts`：缓存 key 纳入 capabilities；声明 elicitation 的请求不共享 in-flight。

### 3.2 下游精确落点与现状类型

- `host/protocol.ts:56` 固定 `MCP_CLIENT_CAPABILITIES = { roots: {} }`；`requestMeta`（74-80）与 `withRequestMeta`（83-86）无参数。**插入：新增 `MCP_ELICITING_CLIENT_CAPABILITIES`，两个函数增加可选 `capabilities` 参数（默认保持旧行为）。**
- `host/store.ts:69` `cacheParamsKey` 显式剥离 `_meta`（71 行），capabilities 不参与 key；`endpoint.ts:292` 用 `cacheParamsKey(params)`。**插入：`cacheParamsKey(params, capabilitiesKey?)`；endpoint 在 `params._meta` 中读取 capabilities 摘要并传入；`#sharedFetch` key 同步。**
- `dataPlane/types.ts`：`McpDataPlaneCallOptions`（21-27）增加 `resolveInput?`；`McpInputRequiredError`（37-48）保留作为「无 resolver 时的显式上抛」。
- `dataPlane/hostDataPlane.ts:176-197` `hostCallTool`：改为带 resolver 的重试循环；`hostDataPlaneResources.ts:34-59` `hostReadResource`、`hostGetPrompt` 同样闭环（上游三类方法均声明 elicitation）。
- `host/link.ts`：`callTool/readResource/getPrompt` 增加 `options.capabilities` 透传（若 link 已用 `withRequestMeta`，只需参数化）。
- `host/errors.ts`：`MissingRequiredClientCapability(-32021)` 输出可读指引（依赖 `data.requiredCapabilities`）。
- 新增主进程 `mcp/mcpElicitationBrokerCore.ts` + `mcp/mcpElicitationFormCore.ts`（纯函数：schema 校验/answers 规整），渲染层复用 antd Form 弹窗。

### 3.3 接口草案（无 any）

```ts
// dataPlane/types.ts 扩展
export type McpElicitValue = string | number | boolean | string[];

export interface McpElicitFieldSchema {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array';
  title?: string;
  description?: string;
  required?: boolean;
  enum?: string[];
  oneOf?: Array<{ const: string; title?: string }>;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  format?: 'email' | 'uri' | 'date' | 'date-time';
  minItems?: number;
  maxItems?: number;
  items?: { enum?: string[]; anyOf?: Array<{ const: string; title?: string }> };
  default?: McpElicitValue;
}

export interface McpElicitRequest {
  mode?: 'form';
  message: string;
  requestedSchema: {
    type: 'object';
    properties: Record<string, McpElicitFieldSchema>;
    required?: string[];
  };
}

export type McpElicitResult =
  | { action: 'accept'; content: Record<string, McpElicitValue> }
  | { action: 'decline' | 'cancel' };

export type McpElicitHandler = (
  input: { serverName: string; serverId: string; request: McpElicitRequest; signal?: AbortSignal },
) => Promise<McpElicitResult>;

export interface McpMcpInputResolver {
  elicit?: McpElicitHandler;
  roots?: () => Array<{ uri: string; name?: string }>;
}

export interface McpDataPlaneCallOptions {
  signal?: AbortSignal;
  toolCallId?: string;
  onProgress?: (progress: Record<string, unknown>) => void;
  resolveInput?: McpMcpInputResolver;   // 新增
}
```

主进程 broker：

```ts
export interface McpElicitFormRequest {
  requestId: string;
  sessionId: string;
  serverId: string;
  serverName: string;
  message: string;
  fields: McpElicitFieldSchema[];   // 已拍平，渲染层无需理解 JSON Schema
  required: string[];
}

export interface McpElicitFormReply {
  requestId: string;
  action: 'accept' | 'decline' | 'cancel';
  content?: Record<string, McpElicitValue>;
}

export interface McpElicitationBroker {
  /** 入队并等待；abort 时 reject，会话关闭时统一 cancel */
  ask(request: McpElicitFormRequest, signal?: AbortSignal): Promise<McpElicitResult>;
  /** 渲染层提交/关闭 */
  settle(reply: McpElicitFormReply): void;
  /** 会话销毁：所有在队请求转 cancel */
  closeSession(sessionId: string): void;
}
```

### 3.4 流程 / 状态机

```
tools/call|resources/read|prompts/get
  ├─ 请求声明 capabilities = {roots, elicitation.form}（仅当 resolveInput.elicit 存在）
  ├─ resultType=complete → 返回
  └─ resultType=input_required
        ├─ 无 inputRequests 且无 requestState → 抛 malformed
        ├─ 无 inputRequests → 带 requestState 重试
        ├─ 逐 ask：
        │    ├─ roots/list → 本地 project roots
        │    ├─ elicitation/create 且 elicit 存在 → broker.ask
        │    │     ├─ accept → 校验 schema → content
        │    │     ├─ decline/cancel → 对应 action（不重试补答）
        │    │     └─ signal abort → reject
        │    └─ 其他 ask → 抛 unsupported
        ├─ inputResponses[key] = answer；attempt.inputResponses = ...；重试
        └─ 超过 MCP_MAX_ROUND_TRIPS → 抛错
```

### 3.5 与 ACP elicitation 去重（关键）

下游已有 ACP 表单链路（`src/main/utils/codeCliAcp/service.ts`、`nodeServer/server/ai/codeCliAcp.ts`）。设计上**统一为一个主进程表单队列**：

- 新增 `src/main/utils/aiRuntime/mcp/mcpElicitationBroker.ts` 作为唯一队列；ACP 与 MCP 都注册自己的 `source`。
- 同一 `sessionId` 同时只允许一个活动表单；新请求排队而不是叠加弹窗。
- 渲染层只认一个 `McpElicitFormRequest` 形状；ACP 侧适配为同一形状，避免两套 UI 语义（超时/取消/必填）不一致。
- 关闭会话时 `closeSession` 一次性 cancel 该会话所有在队 MCP + ACP 表单。
- 去重边界：同一次工具调用内多个 ask 串行；不同调用/不同会话并行但 UI 串行展示。

### 3.6 缓存与 in-flight

- capabilities 进入 cache key：不能再用 `cacheParamsKey` 的「剥离 `_meta`」结果；新增 `clientCapabilitiesKeyOf(meta)`（`roots` / `roots+elicitation`）。
- 声明 elicitation 的请求**不得**共享 in-flight：在 `#onRequest` 判定 `hasElicitationCapability(meta)` 时走 `#requestUpstream` 而非 `#sharedFetch`，且不写缓存。
- 旧缓存行（无 capabilities 维度）自然过期，不迁移；`SCHEMA_VERSION` 不需要 bump，但 `cacheParamsKey` 结果串会变化，旧行不命中。

---

## 4. 运行时 mount/unmount + OAuth 会话所有权

### 4.1 上游真实行为

- `MCPManagerApi` 新增 `mountServer/unmountServer/restartServer/listServers/describeServer`；`MCPServerOrigin = "config" | "mounted"`；mount 仅内存、`/mcp reload` 保留、config 定义同名时 config 胜出并丢弃 mount；项目配置与 browser-filter reconcile 跳过 mount。
- `loadAllMCPConfigs` 新增 `activate?: string`：激活 `enabled:false` / denylist / 内置 drop，但不写配置。
- `oauth-reauth.ts`：`acpOwned → sessionOwned`；mount 与 ACP 都 `sessionOwned: true`，永不回写用户配置；显式 `oauth.scope` 优先于发现值。
- 测试：`mcp-dynamic-mount.test.ts` 8 例；`o2ctl-mcp.test.ts` 覆盖 CLI。

### 4.2 下游精确落点与现状

- `McpClientRuntime.ts:188` `ephemeralConfigs`；`registerEphemeralServer`（572）、`removeEphemeralServer`（580）、`hasEphemeralServer`（588）、`getEphemeralConfig`（593）。**这是 mount 的现成底座，但缺少「按名 mount、激活已禁用配置、list/describe」语义。**
- `McpService.ts` 是业务门面：新增 `mountMcpServer / unmountMcpServer / listMountedMcpServers / describeMcpServer`。
- `McpService.ts:290` `resolveServerConfig` 已「ephemeral 优先」，mount 复用即可。
- `reauthorizeMcpServer`（308-329）：下游 `runMcpReauthorize` 只清凭据+断开+重连，**本就不写配置**，所以「sessionOwned 不回写」天然成立；需要补的是「显式 `oauth.scope` 优先」与「mount 也被 reauth 解析到」。
- `mcpOAuthSessionCore.ts` / `oauth/stepUpChallengeCore.ts`：当前合并 granted/advertised/challenged；需引入显式 scope 短路。

### 4.3 接口草案（无 any）

```ts
export type McpServerOrigin = 'config' | 'ephemeral' | 'mounted';

export interface McpServerSummary {
  serverId: string;
  name: string;
  origin: McpServerOrigin;
  transport: McpTransportType;
  status: McpServerRuntimeState;
  tools: string[];
  error?: string;
}

export interface McpMountOptions {
  replace?: boolean;              // 仅替换 mount，不替换 config
  signal?: AbortSignal;
  oauthScope?: string;            // 显式 scope，优先于发现值
  headers?: Record<string, string>;
}

export interface MountMcpServerInput {
  serverId: string;               // 下游以 id 为主键
  name: string;
  config?: CreateMcpServerParams; // 省略 = 激活已配置但禁用的 server
  options?: McpMountOptions;
}

export interface McpMountService {
  mount(input: MountMcpServerInput): Promise<McpServerSummary>;
  unmount(serverId: string): Promise<void>;
  list(): McpServerSummary[];
  describe(serverId: string): McpServerSummary | undefined;
}
```

`McpServerConfig` 增补（下游 types.ts:10）：

```ts
export interface McpServerOAuthOptions {
  scope?: string;
  clientId?: string;
  clientSecret?: string;
}
export interface McpServerConfig {
  // ...既有字段
  oauth?: McpServerOAuthOptions;   // 新增
  origin?: McpServerOrigin;        // 新增，仅运行时回显，不持久化
}
```

### 4.4 存储与状态机

```
mount(input)
  ├─ input.config 存在
  │    ├─ 与 config 同名且未 replace → 拒绝（config 胜出）
  │    ├─ 与已 mount 同名且未 replace → 拒绝
  │    ├─ 写入 mcpMountStore（内存 Map<serverId, MountedServer>）
  │    ├─ McpClientRuntime.registerEphemeralServer(config)
  │    ├─ connect + registerTools
  │    └─ 失败 → 回滚 mountStore + removeEphemeralServer
  └─ input.config 省略
       ├─ 从 McpServerStore 读配置（允许 isActive=false）
       ├─ activate 语义：跳过 enabled/denylist，不改配置
       └─ 同上连接；unmount 后恢复原配置可见性
unmount(serverId)
  ├─ 非 mount → 拒绝（config/ephemeral 不可被此 API 卸载）
  └─ unregisterTools + disconnect + removeEphemeralServer + mountStore.delete
reload
  └─ 重新加载 config 后，mountStore 中 serverId 仍存在则保持；config 定义同名 → 丢弃 mount
OAuth
  ├─ mount/ephemeral 定义 → sessionOwned=true → 只写 url-keyed 凭据行
  ├─ 显式 oauth.scope 存在 → 直接使用，跳过发现/step-up 合并
  └─ 无显式 scope → 既有 granted/advertised/challenged 合并
```

### 4.5 nodeServer 入口

新增 POST 路由（`NodeIPCServerUrl` 枚举 + `server/` handler，遵循既有 LogicStrategyPattern）：

- `mcp.mount`：`{ serverId, name, config?, options? }`
- `mcp.unmount`：`{ serverId }`
- `mcp.mountList`：`{}`
- `mcp.describe`：`{ serverId }`

渲染侧统一走 `useRequest`，不引入 IPC。所有按钮/表单必须带 loading（AGENTS 强制）。

---

## 5. 媒体 blob / resource_link + scoped 授权 entry/issuer

### 5.1 上游真实行为

- `tool-bridge.ts` 新增 `saveMediaBlob`：inline `image/png|jpeg|gif|webp` 直传；其他 `image/*`、audio、embedded resource blob 写入会话 artifacts 目录，输出 `[Resource: uri (mime, N bytes) saved to path]`；`resource_link` 输出 uri（上游尚未扩展 title/description，但 evidence 记录需带 mime/title/description）。
- `manager.ts`：`MCPToolGrant { server, tool, entry, issuer }`；`ScopedToolEntry { id, scopes }`；`#toolScopes: Map<scope, openId>`、`#nextToolScopeOpen`、`#nextScopedToolEntry`；`openToolScope(scope, seed|null)`、`closeToolScope(): MCPToolGrant[]`、`grantToolScope(scope, grants)`；revive 只恢复「issuer 相同 + entry id 相同 + view 仍打开」的授权。
- 测试：`mcp-session-tool-views.test.ts` 新增 4 例（reopen、drop/re-add、别家 manager、dispose 时 queued rebind），加 `structured-content` 的 binary media 1 例。

### 5.2 下游精确落点与现状类型

媒体：

- `dataPlane/hostDataPlane.ts:146-174` `mapContent`：当前只映射 text/image/resource，**丢弃 `audio` 与 `resource_link`**。`types.ts:172-175` `McpContentPart` 只有三种。
- `mcpResultSummaryCore.ts:104-133`：resource blob 输出占位「delivered to user」，audio 落 JSON 丢失。
- `McpToolAdapter.ts:126-160`：`execute` 返回 `McpCallToolResponse`，`toModelOutput` 调 `mcpResultToTextSummary`。**落盘必须在 `execute` 内完成**（异步），不能放到同步 `toModelOutput`。
- 下游产物目录参考：`ide/chat/artifactFileResolver.ts:16` `ARTIFACT_REL_DIR = '.yuna/shell-output'`，但 MCP 媒体应独立到 `.yuna/mcp-artifacts`，避免与 shell-output 混用。

授权：

- `mcpSessionToolViewTypes.ts:97-112` `McpSessionToolViewStore`：`closeSession(sessionKey): void` 不返回授权；无 entry/issuer。
- `mcpSessionToolViewState.ts:33` `scoped: Map<string, Map<string, Set<string>>>`；`closeSessionState`（207-225）只释放。
- `mcpSessionToolViewCatalogCore.ts:144-201` `finishCall` 直接向 `Set<sessionId>` 授予；`seedSession`（30-53）按 seed 复制。
- 消费方：`ide/chat/ideChatService.ts:8121`（store 实例）、8187-8193（关闭）、16828-16845（开启/同步/读取）、16914-16960（begin/end call）。

### 5.3 接口草案（无 any）

媒体：

```ts
// types.ts 扩展
export type McpContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string }
  | { type: 'audio'; data: string; mimeType: string }
  | { type: 'resource'; resource: { uri: string; mimeType?: string; text?: string; blob?: string } }
  | {
      type: 'resource_link';
      uri: string;
      name?: string;
      title?: string;
      description?: string;
      mimeType?: string;
    };

export interface McpMediaSaveResult {
  savedPath?: string;
  bytes: number;
}

export interface McpMediaSink {
  /** 把 base64 媒体写入会话 artifacts；无目录或写失败返回 undefined（不失败工具调用） */
  saveMedia(input: { data: string; mimeType?: string; uri?: string }): Promise<McpMediaSaveResult>;
}
```

`McpDataPlaneCallOptions` 增加 `mediaSink?: McpMediaSink`（或由 `McpToolAdapter` 注入 `artifactsDir`）。新文件 `mcp/mcpMediaBlobCore.ts`：

```ts
export interface SaveMediaBlobInput {
  data: string;
  mimeType?: string;
  uri?: string;
  artifactsDir: string | undefined;
}
export function saveMediaBlob(input: SaveMediaBlobInput): Promise<McpMediaSaveResult>;
```

授权：

```ts
// mcpSessionToolViewTypes.ts 扩展
export interface McpToolGrant {
  serverName: string;
  toolName: string;
  entry: number;
  issuer: string;
}

export interface McpScopedToolEntry {
  readonly id: number;
  readonly scopes: Set<string>;
}

export interface McpSessionToolViewStore {
  // ...既有
  closeSession(sessionKey: string): McpToolGrant[];      // 由 void 改为返回授权
  grantSession(sessionKey: string, grants: readonly McpToolGrant[]): void; // 新增
}
```

`McpViewState` 增补：`scoped: Map<string, Map<string, McpScopedToolEntry>>`、`openTokens: Map<string, number>`、`nextOpenToken: number`、`nextEntryId: number`、`issuer: string`。

### 5.4 媒体流程

```
McpToolAdapter.execute
  ├─ mcpDataPlane.callTool(..., { mediaSink })
  │    └─ hostCallTool → mapContent
  │         ├─ text → text
  │         ├─ image/png|jpeg|gif|webp → image（直传）
  │         ├─ audio / 其他 image / resource.blob
  │         │     ├─ mediaSink.saveMedia → 路径
  │         │     └─ 生成 text: [Audio/Resource (mime, N bytes) saved to path]
  │         └─ resource_link → 保留 uri/name/title/description/mimeType
  └─ toModelOutput → mcpResultToTextSummary（同步，只读已落盘结果与路径）
```

写失败只 warn，不失败工具调用（与上游一致）。文件命名：`<mcp-artifacts>/<sessionId>/<hash><ext>`，`hash` 用 sha256 前 16 位，避免 Bun 依赖。

### 5.5 授权状态机

```
openToolScope(sessionId, seed?) 
  ├─ 已打开 → no-op
  ├─ 分配 openToken = nextOpenToken++
  └─ seed != null → 复制 seed 会话的 scopes（保留 entry id）

beginCall(sessionId, server, tools) → call 记录（含 sessionId + baseline）
endCall(sessionId, server, tools)
  ├─ 取最早匹配 call
  ├─ 新增工具 → entry = { id: nextEntryId++, scopes: new Set() }
  ├─ 授予条件：view 仍打开 且 openToken 未变 且 (baseline 含该工具 或 owner === call.id)
  └─ 记录 change

closeToolScope(sessionId)
  ├─ 从各 entry.scopes 删除 sessionId
  ├─ 对每个命中生成 grant { serverName, toolName, entry.id, issuer }
  ├─ openTokens.delete(sessionId)
  └─ 返回 grants（供 parked session 持久化）

grantToolScope(sessionId, grants)
  ├─ view 必须已打开
  ├─ grants.issuer !== this.issuer → 跳过
  ├─ entry 必须存在且 id 相同 → 否则跳过（drop/re-add 保护）
  └─ scopes.add(sessionId)
```

### 5.6 下游特有的设计点

- 下游无 `/tan` clone 私有 registry，但有 `openSession` 的 `seedSessionId`。**创建新会话时 seed 只复制「当前 scopes」而不复制 entry id 会破坏 issuer/entry 语义**：必须让 seed 复制保留 entry id，或干脆 seed 时为新 view 记录其来源 entry 快照。
- `ideChatService.ts:8187-8193` 关闭线程/子代理时需接收并保存 `McpToolGrant[]`；恢复会话时调用 `grantSession`。当前下游关闭即释放，不返回授权——这是行为变化点，需要产品确认「parked 会话是否跨进程恢复」。

---

## 6. 市场插件依赖安装

### 6.1 上游真实行为

- `marketplace/cache.ts`：`DEPENDENCY_INSTALL_ARGS = ["install","--production","--ignore-scripts"]`；`installDeclaredDependencies(dir)` 读 `package.json`，无 `dependencies` 跳过；在 staging 目录执行；失败抛错，旧缓存保留；`cachePlugin` 在 `fs.cp → install → rename` 之间安装。
- `manager.ts` doctor：遍历 user + active project registry 的安装路径，检查 `node_modules/<dep>`；`--fix` 执行安装；单个不可读 `package.json` 仅该检查失败。
- 测试：`marketplace/manager.test.ts` 107 行（含依赖安装成功/失败回滚/doctor fix）。

### 6.2 下游精确落点

- `ide/plugins/pluginInstall.ts:635-719` `installMarketplacePlugin`：
  - `staged = await materializePluginSourceToTemp(...)`（645）
  - `validateStaged` + `copyPathReplacingWithValidation`（687-693）
  - **插入点**：在 `reportStage('writing')` 之前、`validateStaged` 之后安装依赖。
- 下游使用 **pnpm**（AGENTS），不是 Bun。新增 `ide/plugins/pluginDependencyInstall.ts`：

```ts
export const DEPENDENCY_INSTALL_ARGS = ['install', '--prod', '--ignore-scripts'] as const;

export interface PluginDependencyInstallInput {
  dir: string;
  pluginName: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface PluginDependencyInstallResult {
  installed: boolean;
  skipped: boolean;
  stderr?: string;
}

export function readDeclaredDependencies(dir: string): string[];
export function installDeclaredDependencies(
  input: PluginDependencyInstallInput,
): Promise<PluginDependencyInstallResult>;
```

### 6.3 关键设计冲突：完整性校验顺序

下游 `installMarketplacePlugin` 先做完整性校验（672-693），再复制并写元数据（702-713），最终 `computePluginDigestSync(targetDir)` 作为安装基线。上游在缓存层先装依赖再替换。

若在 staging 目录**校验后**安装依赖：
- 优点：旧安装不受影响，失败可回滚。
- 风险：`computePluginDigestSync` 若遍历全目录，会把 `node_modules` 计入 digest，导致签名（覆盖源码）与 digest 不一致，或下次校验失败。

需与 Sir 确认的两种方案（AGENTS「设计先行」）：

1. **方案 A（推荐）**：依赖安装放在 staging，`computePluginDigestSync` 与 `verifyPluginPackageIntegrity` 显式排除 `node_modules`；安装后 digest 只覆盖插件源码。需要在 `pluginIntegrityCore` 增加 `exclude: ['node_modules']`。
2. **方案 B**：先复制到目标目录，再在目标目录安装依赖；失败时用 `copyPathReplacingWithValidation` 回滚。实现简单但存在短暂半完成目录，且需 `pluginDirSnapshot` 失效。

不采用上游「`--ignore-scripts` + 固定 Bun」的照搬，原因：下游包管理器是 pnpm，且 Electron 打包后 Bun 不可依赖。

### 6.4 供应链安全

- 固定 `--prod --ignore-scripts`，禁止生命周期脚本。
- 固定 registry（从 `.npmrc` / 设置读取，禁止用户 marketplace 自带 registry 覆盖），或显式 `--registry`。
- 进程执行使用 `execFile`（非 shell），参数数组传入，禁止字符串拼接。
- 超时（默认 120s）+ `AbortSignal` 取消；日志脱敏（不含 token）。
- 依赖安装失败 → 抛错，`staged.cleanup()` 清理，旧安装不变。
- doctor 只读检查 + 显式 `--fix` 才安装，不在启动路径自动装依赖。
- 供应链残留风险：`--ignore-scripts` 不消除恶意依赖的运行时行为；需在安装 UI 明示「安装第三方依赖」，并记录 registry/包名审计日志。

---

## 7. 接口总览（新增/变更）

| 文件 | 变更 |
|---|---|
| `host/protocol.ts` | `MCP_ELICITING_CLIENT_CAPABILITIES`；`requestMeta(capabilities?)`、`withRequestMeta(params, capabilities?)`；`MCPInputRequestOptions` |
| `host/store.ts` | `cacheParamsKey(params, capabilitiesKey?)`；capabilities 进入缓存 key |
| `host/endpoint.ts` | 声明 elicitation 的请求不共享 in-flight、不缓存；读取 capabilities 摘要 |
| `host/errors.ts` | `-32021` 可读指引 |
| `host/remoteHttp.ts` | GET 监听只丢监听器；Content-Type 判定 |
| `host/peers.ts` | `LEGACY_HTTP_STATUS` 增加 415/422 |
| `dataPlane/types.ts` | `resolveInput`、`McpElicitHandler`、`McpElicitRequest/Result/FieldSchema`、`McpMediaSink` |
| `dataPlane/hostDataPlane.ts` | MRTR 重试循环；`mapContent` 支持 audio/resource_link + 落盘 |
| `dataPlane/hostDataPlaneResources.ts` | `resources/read`、`prompts/get` 也走 MRTR |
| `mcp/mcpElicitationBrokerCore.ts`（新） | 统一表单队列（MCP + ACP） |
| `mcp/mcpMediaBlobCore.ts`（新） | base64 媒体落盘 |
| `mcpSessionToolViewTypes.ts` | `McpToolGrant{entry,issuer}`；`closeSession` 返回授权；`grantSession` |
| `mcpSessionToolViewState.ts` | `ScopedToolEntry`、openToken、entryId、issuer |
| `mcpSessionToolViewCatalogCore.ts` | 授权按 open token / entry id 隔离 |
| `mcpSessionToolViewCore.ts` | API 适配 |
| `McpService.ts` | mount/unmount/list/describe；显式 oauth.scope 优先 |
| `McpClientRuntime.ts` | 复用 ephemeral，补 mount 语义 |
| `types.ts` | `McpContentPart` audio/resource_link；`McpServerConfig.oauth/origin` |
| `ide/plugins/pluginInstall.ts` | 安装前依赖安装 |
| `ide/plugins/pluginDependencyInstall.ts`（新） | pnpm 依赖安装 + doctor |
| `nodeServer` 路由 | `mcp.mount/unmount/mountList/describe` |

---

## 8. TDD 用例（共 38 例）

> 下游强制 Jest。以下均为**新增**用例，先红后绿。

### 8.1 传输 P0（6 例，`mcp/host/__tests__/remoteHost.test.ts` + 新 `remoteHttpSseKeepalive.test.ts`）

1. 假 legacy server：GET 返回 `200 application/json` → 会话仍 connected，后续 POST `tools/list` 成功。
2. 假 legacy server：GET SSE 主动结束（无 event id）→ 会话仍 connected，`onClose` 不触发。
3. 假 legacy server：GET SSE 结束后再发两次 POST 仍成功。
4. 假 rmcp server：`server/discover` 返回 plain 422 → 探测回落 legacy（`initialize` + `notifications/initialized`）。
5. 假 server：`server/discover` 返回 422 + `-32022`（supported 含 `2026-07-28`）→ 保持 modern，不回退。
6. 假 server：`server/discover` 返回 401/403 → 不触发 legacy 回退（保持鉴权错误）。

### 8.2 MRTR / elicitation（8 例，新 `mcp/dataPlane/mcpMrtr.test.ts` + `mcpElicitationBroker.test.ts`）

1. `tools/call` 返回 `input_required` + `roots/list` → 自动补 `{roots: ...}` 后重试成功。
2. `input_required` 携带 `elicitation/create` → broker 收到表单，accept 后重试成功。
3. form 字段类型/必填/枚举校验：非法值重开并保留草稿。
4. 用户 decline → 服务端收到 `decline`，工具不挂死。
5. 用户 cancel / 会话关闭 → 服务端收到 `cancel`，工具不挂死。
6. 请求 `signal` abort → broker.ask reject，不泄漏等待中的 Promise。
7. 无 `elicit` handler 时请求不声明 elicitation；服务端仍返回 elicitation → 显式 unsupported 错误。
8. `-32021` 错误 → 输出包含 `requiredCapabilities` 的可读提示。

### 8.3 mount + OAuth（9 例，新 `mcp/__tests__/mcpMountService.test.ts`、`mcpOAuthOwnership.test.ts`）

1. mount 新 server → 工具注册、list 可见、`origin=mounted`。
2. mount 同名已存在且未 replace → 拒绝，不动已连接 server。
3. mount `isActive=false` 配置 → 成功激活，`McpServerStore` 未变化。
4. unmount → 工具注销、连接断开、list 消失。
5. unmount 非 mount（config/ephemeral）→ 拒绝。
6. reload 后 mount 仍存在；config 定义同名 → mount 被丢弃，config 胜出。
7. mount 连接失败 → mountStore/运行时无残留。
8. mount 被 abort → 无残留。
9. mount/ephemeral 定义 reauth → 不写用户配置；显式 `oauth.scope` 优先于 advertised。

### 8.4 媒体 + scoped 授权（9 例，新 `mcp/__tests__/mcpMediaBlob.test.ts`、`mcpSessionToolViewGrants.test.ts`）

1. inline `image/png` 保持 inline，不落盘。
2. `image/svg+xml` → 落盘为文件，文本含路径。
3. audio → 落盘，文本含路径与字节数。
4. embedded resource blob → 落盘，`resource_link` 带 title/description/mime。
5. artifacts 目录不可写 → 只 warn，工具调用仍成功（无路径）。
6. 双会话：A 调用期间新增工具只 A 可见；B 不可见。
7. A 关闭返回 grants；`grantSession(A, grants)` 只恢复 A 自己的 entry。
8. 服务器 drop 同名工具后再 add（新 entry）→ 旧 grant 不恢复。
9. 另一 issuer 的 grant → 忽略；会话 dispose 时 queued rebind 不抓取已关闭 view。

### 8.5 插件依赖（6 例，`ide/plugins/__tests__/pluginDependencyInstall.test.ts` + `pluginInstallSources.test.ts` 扩展）

1. 带 `dependencies` 的 staging 目录 → 执行依赖安装，目标目录含 `node_modules`。
2. 无 `package.json` / 无 `dependencies` → 跳过，不启动进程。
3. 依赖安装失败 → 抛错，旧安装保留（回滚）。
4. 依赖安装超时 → 取消并回滚。
5. 参数固定为 `--prod --ignore-scripts`，不传 shell 字符串。
6. doctor：缺失依赖报告 error；`--fix` 后 ok；单个坏 manifest 不影响其他插件。

> 合计 6 + 8 + 9 + 9 + 6 = **38 例**。落地时先做 P0 6 例，再做 3.1/3.2 的 14 例，最后媒体/授权 9 例与插件 6 例。

---

## 9. 风险与待确认

1. **表单双通道**：MCP elicitation 必须与 ACP elicitation 合并到同一主进程队列，否则同一会话两个弹窗、两套取消语义。需先改 ACP 侧接入 broker（只读设计已给出形状，落地前需 Sir 确认是否允许动 ACP）。
2. **缓存键迁移**：capabilities 进入 key 后旧缓存不命中；不需要 schema bump，但重连后首个列表请求会实际打服务端。需接受一次冷启动。
3. **授权 API 行为变化**：`closeSession` 由 `void` 改为返回 `McpToolGrant[]`，`ideChatService` 需消费。若 parked 会话不跨进程恢复，可先只返回不持久化，降低风险。
4. **插件完整性 vs 依赖安装顺序**：必须在 staging 安装且 digest 排除 `node_modules`（方案 A），否则签名校验会失败。需 Sir 决定方案 A/B。
5. **包管理器**：下游为 pnpm，不得照搬上游 Bun；需确认插件 `package.json` 是否含 `packageManager` 字段，以及是否允许 `pnpm-lock.yaml`。
6. **显式 oauth.scope 优先**：可能小于服务端 advertised，触发 `insufficient_scope` 重授权循环；需在 step-up 逻辑中保留「显式 scope 失败后回退 advertised」的兜底或明确报错。
7. **供应链**：`--ignore-scripts` 降低但不消除风险；需要固定 registry、审计日志、安装确认 UI。
8. **legacy 栈 MRTR**：`legacyDataPlane` 走 `McpClientRuntime`（SDK），SDK 是否暴露 `input_required` 未验证；本设计只在 host 栈闭环，legacy 栈保持现状，需在文档标注差异。
9. **未运行测试**：以上全部为只读设计与用例草案，落地前需在独立 worktree 启动 dev 实例实机验证（AGENTS worktree 隔离规则）。

---

## 10. 与上游的明确不跟随项

- 不引入 `o2ctl` CLI / 内嵌 shell 命令（下游用 nodeServer + UI）。
- 不照搬上游 Bun 专属 `Bun.write` / `Bun.hash` / `Bun.escapeHTML`，改用 Node 等价实现。
- 不照搬上游 `--production` 的 Bun 参数，改用 pnpm `--prod`。
- 不改变下游现有 discovery provider 策略（上游已裁剪，方向冲突）。
