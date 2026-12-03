# 第十一期第三轮 R3-03：MCP 传输 / MRTR / mount / 授权 / 插件依赖 上游测试参照

> 状态：**只读分析，未修改业务代码，未运行 pnpm / build / test**。
> 上游：`D:\code\oh-my-pi` @ `2c974c4c29`（19.4.1）。
> 下游：`D:\code\me\yuan-platform`。
> 前置证据：`phase11-deep-06-mcp-design.md`、`phase11-03-ext-mcp-skills.md`。
> 本文件职责：提取上游真实测试与夹具，合并 deep-06 的 38 条用例去重，产出下游 Jest TDD 清单。

---

## 1. 背景

deep-06 给出的 38 条用例是**设计草案**；本轮任务是补齐其**上游测试参照**，让下游 TDD 的断言有据可依，并指出 deep-06 未覆盖的上游边界。

上游测试全部为 `bun:test`，下游强制 Jest，因此只吸收**测试意图、夹具形态、断言口径**，不照搬 `Bun.serve` / `bun:sqlite` / `Bun.spawnSync`。

关键上游测试文件（已逐一定位）：

| 领域 | 上游文件 | 用例数（本文件相关） |
|---|---|---|
| 传输 / 415 / 422 / GET 监听 | `test/mcp-host/upstream-http.test.ts` | 6（era probe）+ 2（GET listener）+ 1（resume）+ 1（session 顺序） |
| stdio 探测 | `test/mcp-host/upstream-probe.test.ts` | 6 |
| MRTR 客户端闭环 | `test/mcp-host/link-client.test.ts` | 7 |
| MRTR 缓存隔离 | `test/mcp-host/endpoint-requests.test.ts` | 3 |
| elicitation 表单 UI | `test/mcp/elicitation.test.ts` | 11 |
| 运行时 mount | `test/mcp-dynamic-mount.test.ts` | 8 |
| mount CLI 与 OAuth | `test/o2ctl-mcp.test.ts` | 7 + 1 namespace |
| 会话工具授权 | `test/mcp-session-tool-views.test.ts` | 7 + parked subagent 1（it.each 2 次） |
| 媒体 / resource_link | `test/mcp/tool-bridge-structured-content.test.ts` | 2 |
| OAuth scope / 所有权 | `test/mcp-insufficient-scope.test.ts`、`test/mcp/oauth-reauth-client-auth.test.ts`、`test/mcp-command-reauth-acp.test.ts` | 2 + 3 + 1 |
| 插件依赖 | `test/marketplace/cache.test.ts`、`test/marketplace/manager.test.ts` | 6 + 4（依赖相关） |

---

## 2. 传输测试

### 2.1 关键文件与夹具构造

- `test/mcp-host/upstream-http.test.ts`
  - `serve(respond)`：`Bun.serve` 起真实 HTTP，记录每个请求 `Seen{method, headers, body}`，由 `respond` 决定响应；`idleTimeout: 0` 避免服务端空闲终止干扰客户端等待。
  - `serveLegacy` / `legacyPeer` / `legacyUpstream`：强制走 handshake-era 通道的包装。
  - `SSE = { headers: { "Content-Type": "text/event-stream" } }`，`listen()` 用裸 TCP 产生非标准响应。
  - `httpSpec(url)` / `realDeps()` 来自 `test/mcp-host/upstream-support.ts`。
- `test/mcp-host/upstream-probe.test.ts`：`stdioSpec(script,args)` + `FIXTURES` 目录，检查 `deps.pids` 存活与 `isAlive`。
- 夹具：`fixtures/modern-mcp.ts`、`instructions-mcp.ts`、`strict-mcp.ts`、`notifications-mcp.ts`、`progress-mcp.ts`、`resources-no-templates-mcp.ts`、`cancellable-mcp.ts`、`upstream-legacy-server.ts`、`upstream-rogue-server.ts`。

### 2.2 415 / 422 回退（era probe，精确断言）

| 上游测试名 | 假服务器行为 | 断言 |
|---|---|---|
| `falls back to initialize on a plain 415 and reports a legacy server` | 对 `server/discover` 返回 `415 text/plain`（rmcp 0.2.1 无法反序列化未知 method） | `result.era === "legacy"`；POST 序列严格为 `["server/discover","initialize","notifications/initialized"]` |
| `connects to a legacy server that answers discovery with a plain 422` | 返回 `422 "Unexpected message, expect initialize request"` | `era === "legacy"`；同样 POST 序列 |
| `keeps a recognized modern protocol error on 422 in the modern era` | 返回 `422` + `-32022` 且 `supported:[2026-07-28]` | 返回 `{era:"modern"}`；只发一次 `server/discover`，不 initialize |
| `falls back to initialize on a plain 400` | `400 "Bad Request: session required"` | `era === "legacy"`；initialize 带 `MCP-Protocol-Version: null`；最后 `DELETE` 结束一次性会话 |
| `passes an auth challenge through instead of guessing an era` | `401` + `WWW-Authenticate: Bearer` | 抛错 `{code:401, message:"HTTP 401: denied [WWW-Authenticate: Bearer]"}`；`seen` 仅 1 条，不回退 |
| `falls back to the handshake when discover lists only a handshake-era revision` | discover 只 advertise 旧版本，后续请求 400 | 回落 legacy，initialize 用旧协议版本 |

> 关键契约：**415/422 是状态码回退；401/403 是鉴权透传；带可识别 `-32022` 的 422 仍留 modern**。这与 deep-06 §2 判定一致，且上游用「POST 方法序列」而非仅 era 字段来锁死行为。

### 2.3 GET SSE 关闭后 POST 仍可用（P0 核心）

`describe("handshake-era Streamable HTTP GET listener")` 用 `it.each` 两例：

| 用例 | 监听器行为 | 断言 |
|---|---|---|
| `keeps the session when the server answers 200 with a JSON body` | GET 返回 `200 application/json`（非 SSE） | `upstream.connected === true`；连续两次 `tools/list` 成功；`onClose` 调用次数 `0` |
| `keeps the session when the server closes its stream without an event id` | GET 返回单帧 SSE 后自然结束 | 同上：`connected === true`、两次 POST 成功、`closes === 0` |

补充（`handshake-era Streamable HTTP session` / `resumption`）：

- `opens the session in the order servers require: initialize, initialized, then the GET stream` → 顺序断言 `["initialize","notifications/initialized","GET"]`。
- `resumes the GET stream of a polling server with Last-Event-ID instead of reporting the session lost` → 第一帧带 `id: poll-1` 后断流，第二请求 `Last-Event-ID: poll-1`；`onClose` 不得触发。
- `retires the peer when the server no longer knows its session...`（`404 Session not found`）→ 会话丢失只由下一次 POST 暴露，符合 deep-06「GET 结束只丢监听器」。

### 2.4 stdio 探测（参照，不是下游改动主线）

`upstream-probe.test.ts` 6 例：modern 判定并杀进程、legacy 由 initialize 构造 discover、strict 先 initialize 才不退出、method-not-found 视为 legacy、退出码+stderr 透传、静默服务器超时并杀进程。下游 stdio 已有覆盖，本轮不新增。

---

## 3. MRTR 测试

### 3.1 客户端闭环（`test/mcp-host/link-client.test.ts`）

夹具：`FakeHost` / `FakeTunnel`（`test/mcp-host/link-fake-host.ts`）；`inputRound()` 助手——先推 `input_required`，再推 `complete`，返回两轮请求。

| 上游测试名 | 断言要点 |
|---|---|
| `answers a roots/list input request and retries with the server's state` | 第一轮无 `inputResponses/requestState`；重试 `inputResponses:{"ask-1":{roots:ROOTS}}` + `requestState:"opaque-state"`，重试 id 不同 |
| `retries without state when the server sent none, answering whatever key the server gave the request` | 服务端无 `requestState` → 重试不含该字段；key 为 `__proto__` 时用自有属性写回（防原型污染），`Object.getOwnPropertyDescriptor(...).value === {roots:ROOTS}` |
| `refuses input requests other than roots/list` | 无 elicit handler 时 capabilities 仅 `{roots:{}}`；收到 `elicitation/create` 抛 `unsupported input "elicitation/create"`，且只发一次 `tools/call` |
| `declares form elicitation on a call that can ask the user and retries with their answer` | 首轮与重试的 `clientCapabilities` 均为 `{roots:{},elicitation:{form:{}}}`；`inputResponses:{"confirm":{action:"accept",content:{approve:true}}}` | 
| `refuses an ask form mode does not allow before anything reaches the user` | 5 种非法 schema（`mode:"url"`、`items:{}`、`minimum` 非数字、oneOf 重复 choice、required 引用未定义字段）→ 抛 `malformed elicitation on tools/call:` 且 `asked===false`（未触达 UI） |
| `names the capability a -32021 refusal requires` | 抛错文案含 `needs the client capability "elicitation"` |
| `stops a server that never stops asking for input` | 8 轮后抛 `after 8 round trips`；共 8 次 `tools/call` |
| `rejects a list the server answered by asking for input, and memoizes nothing from it` | `tools/list` 返回 `input_required` → `{failure:"malformed_response",retryable:false}`；`connection.tools === undefined` |

### 3.2 缓存与 in-flight 隔离（`test/mcp-host/endpoint-requests.test.ts`）

- `keeps reads that may ask the user apart: own store entry, never a shared fetch`
  - 断言：headless 读与 eliciting 读**不共享** fetch；两次 eliciting 读也各自打上游（`count("resources/read")===3`）。
  - 声明 elicitation 的读命中的完整结果只对**同样声明 elicitation**的下一次读生效（后续 eliciting 读命中缓存、headless 读仍打上游）。
- `never stores an input_required result`：`input_required` 结果不写 store。
- `passes a server's JSON-RPC error through untouched`：`-32021` 的 `data.requiredCapabilities` 原样透传。

> 与 deep-06 §3.6 完全对齐：capabilities 进 cache key，声明 elicitation 的请求不共享 in-flight、不缓存。

### 3.3 表单 UI（`test/mcp/elicitation.test.ts`，11 例）

`elicitHandler` 纯函数 + `declinableFormDialog` 假宿主，`filled()` 按 schema 默认值 + answers 填表。

| 断言类别 | 核心测试 |
|---|---|
| 类型/枚举/oneOf/数组按 schema 转换 | `types each answer as the schema declares and offers choices only as the schema's values`（integer→3、number→0.5、boolean→true、oneOf→prod、array→["us","ap"]）；必选 choice 首项为空 `""`，不替用户选 |
| legacy enumNames 成对作 label；不对齐时不作标签 | `labels a legacy enum's choices with the enumNames paired with its values` |
| enumNames 在解码时保留 | `keeps a legacy enum's enumNames on the ask as decoded from a server` |
| Markdown 渲染（emphasis/code/转义） | `draws the server's Markdown message as the form's emphasis, not its symbols`、`draws an address and an entity the way the transcript does` |
| 非法值重开并保留草稿；默认值不复活 | `reopens on $name, stating the problem and keeping the draft`（缺必选、非法日期、无时区 date-time、数字填文本、数组太少） |
| decline / cancel / 无 declinable / 超时 | 前两者分别 `decline`/`cancel`；后两者均 `cancel` |
| 必选数组允许空选择 | `accepts an empty selection for a required list that allows one` |
| 用户发消息 = cancel（不取消工具）；abort 才 reject | `closes the form as cancel when the user sends a message, and rejects when the call is aborted` |
| 无 form 能力 → 不声明 elicitation | `gives no handler to a context that cannot show a form, so the request declares no elicitation` |

---

## 4. mount + 授权测试

### 4.1 运行时 mount（`test/mcp-dynamic-mount.test.ts`，8 例）

夹具：`FakeHost`/`FakeTunnel`，`answers` 表按 method 回包（`server/discover`、`tools/list`、`subscriptions/listen`）；`loading(configs)` 假 loader；`useMcpConfigFixture()` 隔离目录。

| 上游测试名 | 断言 |
|---|---|
| `resolves only after its tools are published and the owner's tools-changed handler saw them` | summary `{origin:"mounted",status:"connected"}`；`summary.tools === mcp.getTools()`；`listServers()` 可见 |
| `refuses a name a configured server holds, without touching it` | 同名 config → 抛 `"srv" is a configured MCP server`；未 replace 的同名 mount → `"srv" is already connected`；`unmount` config → `not a mount`；`tunnel.released===false` |
| `swaps a mount only when asked to replace it` | 未 replace 抛 `already mounted`；replace 后旧 tunnel `released===true`，`getServerConfig` 为新值 |
| `activates a configured server with enabled:false by name, without writing config` | 成功连接、工具可见；**配置文件文本前后完全一致**；不存在名字 → `not a configured MCP server` |
| `keeps a mount through project-config toggles, and activates no project server while opted out` | opt-out 时不能 activate project server；`reconcileProjectConfig(false)` 后 mount 仍 connected、config server disconnected |
| `connects mounts again after disconnectAll and rediscovery, until the config defines the name` | 重启后 mount 仍在；config 后来定义同名 → `origin:"config"` 且 mount 被丢弃 |
| `leaves no server known and no unit leased when the mount is aborted mid-connect` | abort 后 `describeServer===undefined`、`listServers()===[]`、`tunnel.released===true` |
| `leaves nothing mounted when the connect fails` | `tools/list` 报错 → 抛 `catalog unavailable`；无残留；修复后可再次 mount |

### 4.2 mount CLI / OAuth（`test/o2ctl-mcp.test.ts`）

- `mounts a stdio server with literal env, resolving --cwd against the shell's directory`
- `mounts a remote server with a bearer token, origin-locked headers, and a defaulted scheme`
- `forces the literal policies on a stdin JSON config and resolves its relative cwd`
- `passes no config when only a name is given` → `mounts=[{name,config:undefined,options:{replace:false,...}}]`
- `rejects malformed invocations with usage and exit 2, mounting nothing`
- `authorizes a server that refuses for want of OAuth in the browser, then mounts it` → 断言 `reauth` 收到 `{config: mount.config, sessionOwned: true}`，**不回写配置**。
  > 下游应以 nodeServer `mcp.mount` 等价实现，`sessionOwned` 对应「mount 定义不写用户配置」。

### 4.3 OAuth scope 与所有权

- `test/mcp-insufficient-scope.test.ts`：`requests the granted, advertised and challenged scopes together` → 授权 URL `scope` 参数严格等于 `"cabinet:read offline_access cabinet:write"`（granted ∪ advertised ∪ challenged）。
  > deep-06 增加「显式 `oauth.scope` 优先」，上游此测试**未覆盖显式 scope 短路**，需下游补一条：显式 scope 存在时直接使用、不再并集发现值。
- `test/mcp/oauth-reauth-client-auth.test.ts`
  - `strips every Authorization header spelling and the auth block without mutating the input`（大小写两种 Authorization、保留其他 header、不改原对象）
  - `awaits the superseded reconnect, then starts a fresh manual attempt with the auth surface cleared`（顺序 `update → pending-settled → reconnect`）
  - `refuses a manager entry that is not the reauthorized definition`（URL A vs B 不串改）
  - `treats an env-expanded URL as the same server`
- `test/mcp-command-reauth-acp.test.ts` + `test/acp-mcp-isolation.test.ts`：ACP 声明的 server reauth 不写用户配置（对应 `sessionOwned`）。

### 4.4 会话工具授权（`test/mcp-session-tool-views.test.ts`）

夹具：`MCPManager` + 真实 stdio `fixtureServer`，`followMCPTools({scope,onClose,grants})` 绑定 follower，`InThreadManagerLink`/`RemoteMCPManager` 模拟 worker。

| 上游测试名 | 断言 |
|---|---|
| `shows tools a session's call loads to that session alone until another session calls the server` | `[sees("loader"),sees("sibling"),sees(),ownerSawLoaded]===[true,false,false,false]`；sibling 自己调用后才可见 |
| `keeps a reopened view's tools and starts a new view from its spawner's` | 同 id 重开保留自己的 grant；子会话以 spawner 为种子 |
| `a disposed session's view leaves the manager, and its revive sees exactly its own tools` | `closeToolScope` 返回 `[{server,tool}]` 快照；revive 只恢复自己的工具；调用中途关闭不授权 `[]` |
| `a call of a view that closes and reopens while it runs grants the reopened view nothing` | 重开视图看不到旧调用授予的 grant |
| `a revived view takes back no grant for a tool its server dropped and another session's call added again` | drop 后同名工具重加（新 entry）→ 旧 grant 不恢复 |
| `a manager takes back no grant another manager issued, though it names an entry of the same number` | `own.issuer !== foreign.issuer`，跨 manager 不同 issuer 的 grant 被忽略 |
| `a tools change queued at dispose fetches no tools for the closed view` | dispose 后队列 rebind 不抓取已关闭 view 的工具 |
| `a parked subagent's MCP tool view`（it.each 主线程 / worker） | park 时 `history.mcpToolGrants` 含 `{server:"alpha",tool:LOADED_TOOL}`；revive 提供的工具含 alpha 的、不含 owner 期间加载的 beta 的 |

### 4.5 媒体与 resource_link（`test/mcp/tool-bridge-structured-content.test.ts`）

| 上游测试名 | 断言 |
|---|---|
| `gives the model a link's type, title and description, not only its URI` | 文本含 `[Resource: ...setup.md (text/markdown)]\nSetup guide\nHow to install...`；仅 name 的 link 输出 `[Resource: ...api.md]\napi.md` |
| `keeps an embedded image inline and saves other blobs and audio as files the agent can open` | `image/png` 保持 inline；audio/ogg 与 audio/wav 落盘为 `.ogg`/`.wav`；文本含 `[Resource: waplugin://media/42.ogg (audio/ogg, 22 bytes) saved to ...]`；落盘内容一致 |

> 上游夹具 `TempDir.createSync("@mcp-media-")` + `ctx.sessionManager.getArtifactsDir()`；下游映射为独立 `.yuna/mcp-artifacts/<sessionId>`，不混用 `.yuna/shell-output`。

---

## 5. 插件测试

### 5.1 缓存层（`test/marketplace/cache.test.ts`，6 例）

- `isValidVersionForCache`：≤128 字符、无路径分隔/穿越。
- `getCachedPluginPath`：非法 marketplace/plugin/version 抛错。
- `caches (mixed-case marketplace), reports, and removes an entry`：目录名 `HexRaysSA___p___1.0.0`。
- `re-caching the same version drops stale files and deletes the old copy only after the new one is in place`：spy `fs.rm` 断言替换期间读到的仍是新内容，旧文件被清。
- `cleanOrphanedCache removes entries not in installedPaths`。

### 5.2 依赖安装与 doctor（`test/marketplace/manager.test.ts`，4 例）

夹具：`writePluginWithLocalDependency()` 使用 **`file:./vendor/local-dep`** 本地依赖（无网络）；`importCachedDependency()` 用 `Bun.spawnSync` 在缓存目录 import `local-dep` 并读 `value`。

| 上游测试名 | 断言 |
|---|---|
| `installs declared dependencies on install and upgrade, and keeps the old copy when one fails` | 安装后 import 得 `42`；升级后得 `43`；把依赖改成 `file:./vendor/missing` → 抛 `/install dependencies/`，且旧副本仍 import 出 `43`（**失败保留旧副本**） |
| `doctor reports a marketplace plugin whose cached dependencies are missing, and repairs them with fix` | 删 `node_modules` → check `marketplace:widget@deps-market:dependencies` `status:"error"`、`message:"Missing dependencies: local-dep"`；`doctor({fix:true})` → `status:"ok"`、`message:"Installed missing dependencies: local-dep"`、`fixed:true`，import 恢复 `42` |
| `doctor reports a cached plugin whose package.json cannot be read instead of failing` | 写坏 `package.json` → 该 check `status:"error"`、`message` 匹配 `/^Cannot read package\.json:/`，不拖垮整体 |
| `doctor checks a project-scope marketplace plugin's declared dependencies too` | project scope 同样 error/fix 流程 |

上游安装契约（`src/extensibility/plugins/marketplace/cache.ts:63/77/95`）：

- `DEPENDENCY_INSTALL_ARGS = ["install","--production","--ignore-scripts"]`。
- `installDeclaredDependencies(dir, pluginName)`：无 `package.json`/无 `dependencies` 直接返回；失败抛 `Failed to install dependencies for <name>: <stderr>`。
- `cachePlugin`：`fs.cp → installDeclaredDependencies(staging) → rename 替换`；失败清理 staging 并还原 `previous`。

---

## 6. 下游 TDD 清单（合并去重后）

> 下游强制 Jest，目录沿用 `__tests__/*.test.ts`。编号前带 `[D]` 表示 deep-06 原有、`[U]` 表示上游测试新增/补强；合并后共 **46 条**（deep-06 38 条 → 去重 4 条、按上游拆分补强 12 条）。

### 6.1 传输（9 条）· `src/main/utils/aiRuntime/mcp/host/__tests__/remoteHttpSseKeepalive.test.ts`（新）、`remoteHost.test.ts`（扩展）

| # | 来源 | 用例名 | 断言 |
|---|---|---|---|
| T1 | [U] | GET 返回 `200 application/json` 时会话保活 | `connected===true`；两次 `tools/list` 成功；`onClose` 0 次 |
| T2 | [U] | GET SSE 无 event id 主动结束时会话保活 | 同上 |
| T3 | [D][U] | GET SSE 结束后连续两次 POST 仍成功 | POST 成功；`connected===true` |
| T4 | [D][U] | `server/discover` plain 422 → 回落 legacy | POST 序列 `["server/discover","initialize","notifications/initialized"]` |
| T5 | [D][U] | `server/discover` plain 415 → 回落 legacy | 同 T4 序列 |
| T6 | [D][U] | 422 + `-32022` 支持现代版本 → 留 modern | `era==="modern"`；仅 1 次 discover |
| T7 | [D][U] | 401/403 → 鉴权透传，不回退 | 抛错 code/message 含 `WWW-Authenticate`；不 initialize |
| T8 | [U] | handshake 顺序 initialize→initialized→GET | 请求方法序列严格匹配 |
| T9 | [U] | GET 断流带 Last-Event-ID 续传，不报会话丢失 | 第二请求带 `Last-Event-ID`；`onClose` 不触发 |

### 6.2 MRTR / 缓存（13 条）· `src/main/utils/aiRuntime/mcp/dataPlane/__tests__/mcpMrtr.test.ts`（新）、`host/__tests__/endpointMrtrCache.test.ts`（新）、`mcpElicitation.test.ts`（新）

| # | 来源 | 用例名 | 断言 |
|---|---|---|---|
| M1 | [D][U] | roots/list → 补 `{roots}` 后带 requestState 重试 | 首轮无 inputResponses/requestState；重试含两者 |
| M2 | [U] | 无 requestState → 重试不带；`__proto__` key 安全写回 | 自有属性描述符值正确 |
| M3 | [D][U] | 无 elicit handler 时 capabilities 仅 `{roots}`；服务端仍 elicitation → unsupported | 抛 `unsupported input "elicitation/create"`；只发 1 次 call |
| M4 | [D][U] | 有 elicit → capabilities `{roots,elicitation.form}`，accept 后重试 | 两轮 capabilities 均含 elicitation；重试 inputResponses=accept 内容 |
| M5 | [U] | 非法 elicitation schema 在触达 UI 前拒绝 | `mode:"url"`/坏 items/非数字 minimum/重复 choice/未定义 required 全部抛 `malformed elicitation`，`asked===false` |
| M6 | [D][U] | `-32021` → 可读提示含 requiredCapabilities | 文案含 `needs the client capability "elicitation"` |
| M7 | [U] | 无限 input_required → 8 轮后停止 | 抛 `after 8 round trips`；8 次 call |
| M8 | [U] | `tools/list` 被 input_required 应答 → malformed，不 memoize | `{failure:"malformed_response",retryable:false}`；tools 未定义 |
| M9 | [D][U] | 表单类型/枚举/oneOf/数组按 schema 转换 | integer/number/boolean/oneOf/array 值正确；必选 choice 首项空 |
| M10 | [D][U] | 非法值重开、保留草稿、默认值不复活 | 第二次表单含 `Please fix:`；清空的默认字段不回来 |
| M11 | [D][U] | decline / cancel / 无 declinable / 超时 | 前两对应 action；后两均 `cancel` |
| M12 | [D][U] | 用户消息=cancel（不取消工具）；abort=reject；无 UI 不声明能力 | `{action:"cancel"}` vs reject；`elicitHandler(...)===undefined` |
| M13 | [D][U] | 缓存隔离：eliciting 读不共享 fetch；`input_required` 不入缓存 | eliciting 与 headless 各自打上游；`store.get(...)===undefined` |

### 6.3 mount + OAuth（11 条）· `src/main/utils/aiRuntime/mcp/__tests__/mcpMountService.test.ts`（新）、`mcpOAuthOwnership.test.ts`（新）

| # | 来源 | 用例名 | 断言 |
|---|---|---|---|
| A1 | [D][U] | mount 新 server → 工具发布、list 可见 `origin=mounted` | summary 与 getTools 一致 |
| A2 | [D][U] | 同名 config 存在 → 拒绝且不触碰 | 抛 `is a configured MCP server`；连接未释放 |
| A3 | [D][U] | 未 replace 的同名 mount → 拒绝；replace → 替换 | 旧连接 `released`；config 更新 |
| A4 | [D][U] | 激活 `enabled:false` 配置 → 成功且配置文件不变 | 文件文本前后一致；不存在名报 `not a configured MCP server` |
| A5 | [D][U] | project-config toggle 期间 mount 保留；opt-out 不激活 project server | mount 始终 connected |
| A6 | [D][U] | disconnectAll + rediscovery 后 mount 重连；config 后定义同名 → config 胜出 | origin 从 mounted 变 config |
| A7 | [D][U] | abort mid-connect → 无残留 | describe 空、list 空、tunnel released |
| A8 | [D][U] | connect 失败 → 无残留，可重试 | 抛出错误后无残；修复后成功 |
| A9 | [D][U] | unmount 非 mount（config/ephemeral）→ 拒绝 | 抛 `not a mount` / `not mounted` |
| A10 | [D][U] | mount 定义 OAuth → `sessionOwned:true`，不写用户配置 | reauth 收到 `{config, sessionOwned:true}`；配置文件不变 |
| A11 | [D][U] | 显式 `oauth.scope` 优先于 advertised；授权 URL scope | 显式值短路；无显式时 = granted ∪ advertised ∪ challenged |

> 上游 `mcp-insufficient-scope` 只测并集；A11 的「显式优先」是 deep-06 新增，需下游自建断言。

### 6.4 媒体 + 会话授权（8 条）· `src/main/utils/aiRuntime/mcp/__tests__/mcpMediaBlob.test.ts`（新）、`mcpSessionToolGrants.test.ts`（新/扩展）

| # | 来源 | 用例名 | 断言 |
|---|---|---|---|
| G1 | [D][U] | inline `image/png` 保持 inline | content 中 image 原样 |
| G2 | [D][U] | 非白名单 image / blob → 落盘，文本含路径 | 文件扩展名与内容正确 |
| G3 | [D][U] | audio → 落盘，文本含字节数 | `[Resource: ... (audio/ogg, N bytes) saved to ...]` |
| G4 | [D][U] | `resource_link` 带 title/description/mime | 文本含 MIME/标题/描述；仅 name 时退化为 name |
| G5 | [D][U] | artifacts 目录不可写 → 只 warn，工具成功 | 返回成功、无路径 |
| G6 | [D][U] | A 调用加载工具只 A 可见；B 不可见 | `sees(A)=true, sees(B)=false` |
| G7 | [D][U] | `closeToolScope` 返回 grants；`grantToolScope` 只恢复自身 entry | 快照匹配；跨 issuer 忽略；drop/re-add 不恢复 |
| G8 | [D][U] | 关闭/重开中途 / dispose 时队列 rebind 不抓取已关闭 view | 授予 `[]`；fetch 次数不增；parked subagent 记录 `mcpToolGrants` 并按 grant 恢复 |

### 6.5 插件依赖（5 条）· `src/main/utils/aiRuntime/ide/plugins/__tests__/pluginDependencyInstall.test.ts`（新）+ `pluginInstallSources.test.ts`/`pluginIntegrityInstall.test.ts`（扩展）

| # | 来源 | 用例名 | 断言 |
|---|---|---|---|
| P1 | [D][U] | staging 有 `dependencies` → 安装成功，目标含 node_modules 且可解析 | 模拟 import 依赖成功 |
| P2 | [D][U] | 无 `package.json`/无 `dependencies` → 跳过，不启动进程 | 子进程调用 0 次 |
| P3 | [D][U] | 依赖安装失败 → 抛错，旧安装保留 | 旧副本仍可解析 |
| P4 | [D][U] | doctor：缺依赖报 error；`--fix` 恢复 ok；坏 manifest 只失败该检查 | 检查名/消息/`fixed` 匹配 |
| P5 | [D][U] | 参数固定 `--prod --ignore-scripts`，execFile 数组传参、无 shell 字符串；超时可取消 | 断言参数数组；abort 后回滚 |

---

## 7. 差异（下游特有 / 需决策）

### 7.1 ACP elicitation 与 MCP 表单合并

- 上游表单宿主是 `ExtensionUIContext.declinableFormDialog`（区分 decline/cancel）与 `formDialog`（关闭/超时一律 cancel）；`elicitHandler` 是纯函数，`steeringSignal` 触发用户发消息 → cancel（**不取消工具调用**），请求 `signal` abort 才 reject。
- 下游已有 ACP 表单链路（`codeCliAcp/service.ts`、`nodeServer/server/ai/codeCliAcp.ts`），语义独立。
- 差异与要求：
  1. 必须合并为**同一主进程表单队列**（deep-06 §3.5 的 `mcpElicitationBroker`），同一 `sessionId` 同时只允许一个活动表单；新请求排队而非叠加弹窗。
  2. 渲染层只认一个扁平 `McpElicitFormRequest`（`fields[]` + `required[]`），ACP 侧适配为同形状，避免两套超时/取消/必填语义。
  3. 关闭会话时一次性 cancel 该会话所有在队 MCP + ACP 表单。
  4. 上游「用户发消息=cancel 但不取消工具」的语义需在合并队列中保留，不能退化为 reject。

### 7.2 pnpm vs bun 依赖安装

| 维度 | 上游（Bun） | 下游（pnpm） |
|---|---|---|
| 命令 | `runBunCli(["install","--production","--ignore-scripts"], dir)` | `execFile` 数组 `["install","--prod","--ignore-scripts"]`，禁用 shell 拼接 |
| 运行时 | Bun 内建 | Electron 打包后无 Bun，必须走 node/pnpm |
| 锁定/registry | 缓存目录 `package.json` 自解析 | 固定 `.npmrc`/设置的 registry，禁止 marketplace 自带 registry 覆盖 |
| 完整性 | `cachePlugin` 先装依赖再 rename | 必须先定方案：staging 安装 + `computePluginDigestSync`/`verifyPluginPackageIntegrity` **排除 node_modules**（deep-06 方案 A），否则签名与 digest 不一致 |
| 失败回滚 | `previous` 目录还原 | staging `cleanup()`，旧安装不变 |
| 副作用 | `--ignore-scripts` 禁生命周期脚本 | 同左，仍需审计日志 + 安装确认 UI |
| 测试夹具 | `file:./vendor/local-dep`（无网络） | 同样用本地 `file:` 依赖，避免 CI 联网 |

### 7.3 其他不跟随

- 上游 mount 走 `o2ctl` CLI；下游统一走 nodeServer POST 路由（`mcp.mount/unmount/mountList/describe`），渲染层 `useRequest` + loading。
- 上游存储用 `bun:sqlite`；下游用自己的 store，缓存键需纳入 capabilities 维度（旧行自然过期）。
- 上游会话工具视图跨 worker 通过 link 镜像；下游单主进程但仍有 parked subagent，需保存/恢复 `McpToolGrant[]`。

---

## 8. 风险

1. **传输 P0 语义**：GET 监听器流结束必须只丢监听器、改 `connected`；但 `peer.ts` 的 `upstream.onClose`（真正关闭=会话丢失）不可混改，否则重连逻辑误触发。
2. **415/422 与 401/403 的边界**：只扩 `LEGACY_HTTP_STATUS` 到 `{400,404,405,415,422}`；带 `-32022` 的 422 必须在状态码判断前被 era 判定为 modern，否则会错误回退。
3. **MRTR 无 resolver 的旧路径**：deep-06 只在 host 栈闭环，legacy（SDK）栈是否暴露 `input_required` 未验证；需在文档标注，避免误以为全栈闭环。
4. **表单队列合并**：ACP 与 MCP 双通道若不合一，同一会话会弹两个窗、取消语义不一致；合并需先获准改 ACP 侧接入 broker。
5. **capabilities 缓存键迁移**：旧缓存不命中，重连后首个列表请求实际打服务端；需接受一次冷启动，勿 bump `SCHEMA_VERSION` 造成大面积失效。
6. **授权 API 行为变化**：`closeSession: void → McpToolGrant[]`，`ideChatService` 必须消费；若 parked 会话不跨进程恢复，可先只返回不持久化以降风险。
7. **插件 digest vs node_modules**：若在 staging 装依赖后 `computePluginDigestSync` 遍历全目录，会把 node_modules 计入 digest 导致签名失败；必须排除（方案 A），需 Sir 确认。
8. **供应链**：`--ignore-scripts` 降低但不消除风险；需固定 registry、超时/取消、日志脱敏、安装确认 UI 与审计日志。
9. **上游测试依赖 Bun 运行时**（`Bun.serve`/`Bun.listen`/`Bun.spawnSync`/`bun:sqlite`），下游 Jest 需用 `node:http`/`undici`/`child_process` 等价重建假服务器与依赖导入验证，不能逐行搬运。
10. **未运行验证**：以上全部为只读测试参照，落地需在独立 worktree 启动 dev 实例实机核对（AGENTS worktree 隔离规则），并逐条先红后绿。
