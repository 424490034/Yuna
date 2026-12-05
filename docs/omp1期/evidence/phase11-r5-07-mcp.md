# Phase11 R5-07：MCP 协议/传输/工具命名/OAuth/状态变化差异

> 上游只读仓：`D:\code\oh-my-pi`；对比基线 `v19.2.1` → 目标 `v19.4.0`。
> 下游：`D:\code\me\yuan-platform`（分支 vite，worker 锁 19.2.1）。
> 本文只做证据记录，未改动任何业务代码。

---

## 1. 结论摘要

- **工具命名：区间内无变化，已在上游基线 19.2.1 就存在**。`createMCPToolName` / `canonicalMCPToolNameCandidates` / `resolveMCPToolAlias` / `deduplicateMCPToolsByName` 在 `v19.2.1` 与 `v19.4.0` 完全一致；区间内 `tool-bridge.ts` 唯一的提交是 `b6cb669996 fix(mcp): surfaced embedded resource blobs and audio`。下游 `mcpToolsCore.ts` 已完整实现该命名修正（单下划线、消毒、去冗余 server 前缀、64 上限+hash、`__` 别名解析、按 origin key 去重）。
- **传输层变化 3 处**（均在 host 传输实现）：
  1. legacy 握手探测的可回退 HTTP 状态由 `{400,404,405}` 扩展为 `{400,404,405,415,422}`（rmcp 0.2 返回 415，较新 rmcp 返回 422）。
  2. legacy 模式 GET SSE 监听：仅当响应 `Content-Type` 含 `text/event-stream` 才算建立；**监听流自行结束不再视为会话丢失**（只丢弃监听，会话丢失以上一次 POST 收到 404 为准）。
  3. stdio/sse/http 三处 JSON-RPC 响应结算与 server 请求应答抽成共享函数（`settleJsonRpcResponse` / `answerServerRequest`），行为等价，属重整。
- **运行时挂载（新能力）**：新增 `o2ctl mcp` + `MCPManager.mountServer/unmountServer/restartServer/listServers/describeServer`，挂载常驻内存、跨 `/mcp reload` 存活、配置同名时配置项胜出、凭证不落配置。
- **状态上报（新 API）**：新增 `MCPServerSummary`/`MCPServerDetail`（origin/transport/status/tools/error/resources/prompts/runtime/instructions）；既有连接状态事件 `McpConnectionStatusEvent` 与 host 侧 `McpUpstreamStatus` 无变化。
- **OAuth 变化 3 处**：
  1. 显式 `oauth.scope` 现在**优先于**受保护资源/challenge 广播的 scope（此前相反）。
  2. OAuth 发现/流程/刷新三处 `fetch` 默认包裹 `wrapFetchForExtraCa`（支持 `NODE_EXTRA_CA_CERTS`）。
  3. `acpOwned` 更名为 `sessionOwned` 并扩展到 `o2ctl mcp` 挂载；session-owned 定义永不写回配置文件。
- **MCP 工具结果媒体处理变化**：内嵌 resource blob/audio 落盘到会话 artifacts 目录；providers 可内联的图片保持内联，其余图片/SVG/TIFF 落盘并给文本说明。
- **配置/发现**：新增 `LoadMCPConfigsOptions.activate`（加载 inactive server）、`isMcpServerEnabled`/`mcpServerOverrideLists` 辅助；`config-writer` 增删合并为 `putMCPServer`；imported 外部工具配置收敛为**仅项目级**（不再读取其它工具的家目录配置）。

---

## 2. 证据与命令

### 2.1 变更文件清单

```powershell
cd D:\code\oh-my-pi
git diff --stat v19.2.1 v19.4.0 -- "packages/coding-agent/src/mcp/**" `
  "packages/coding-agent/src/capability/mcp.ts" "packages/coding-agent/src/discovery/mcp-json.ts" `
  "packages/coding-agent/src/daemon/modules/mcp.ts" "packages/coding-agent/src/extensibility/inventory/mcp-runtime.ts" `
  "docs/mcp-*.md"
```

输出（节选）：

```text
 docs/mcp-config.md                                 |  33 +-
 docs/mcp-protocol-transports.md                    |   4 +-
 docs/mcp-runtime-lifecycle.md                      |  10 +
 docs/mcp-server-tool-authoring.md                  |   2 +-
 packages/coding-agent/src/mcp/config-writer.ts     |  50 +-
 packages/coding-agent/src/mcp/config.ts            |  39 +-
 .../coding-agent/src/mcp/host/http-upstream.ts     |  47 +-
 .../coding-agent/src/mcp/host/peers.ts             |  35 +-
 packages/coding-agent/src/mcp/host/sse-upstream.ts |  35 +-
 .../coding-agent/src/mcp/host/stdio-upstream.ts    |  72 +-
 packages/coding-agent/src/mcp/loader.ts            |   2 +-
 packages/coding-agent/src/mcp/manager.ts           | 521 +++++++++++++++++++--
 packages/coding-agent/src/mcp/oauth-discovery.ts   |   5 +-
 packages/coding-agent/src/mcp/oauth-flow.ts        |   5 +-
 packages/coding-agent/src/mcp/oauth-reauth.ts      |  43 +-
 packages/coding-agent/src/mcp/tool-bridge.ts       |  99 +++-
 16 files changed, 767 insertions(+), 235 deletions(-)
```

> 注：`packages/coding-agent/src/o2ctl/mcp.ts` 为新增文件（`git diff --stat` 中显示为 401 行新增），是运行时挂载的 CLI 入口。

### 2.2 工具命名区间无变化的证明

```powershell
git log --oneline v19.2.1..v19.4.0 -- packages/coding-agent/src/mcp/tool-bridge.ts
# b6cb669996 fix(mcp): surfaced embedded resource blobs and audio from MCP tool results

git diff v19.2.1 v19.4.0 -- packages/coding-agent/src/mcp/tool-bridge.ts | Select-String "createMCPToolName|canonicalMCP|deduplicate|MAX_MCP|sanitize|capMCP"
# 无输出：命名相关函数未变
```

对比 `v19.2.1` 已存在 `canonicalMCPToolNameCandidates` / `createMCPToolName` / `deduplicateMCPToolsByName`（下文 4 节）。

---

## 3. 传输层变化

### 3.1 legacy 握手探测状态码扩展

`packages/coding-agent/src/mcp/host/peers.ts:944`（v19.4.0）：

```ts
/**
 * Statuses a handshake-era endpoint gives a POST it cannot read as one of its
 * own requests. rmcp 0.2 returns 415 when it cannot deserialize the method.
 * Newer handshake-era rmcp servers return 422 when the request is not initialize.
 * Auth challenges (401/403) are never among them.
 */
const LEGACY_HTTP_STATUS: Record<number, true> = { 400: true, 404: true, 405: true, 415: true, 422: true };
```

基线 `v19.2.1` 为 `{ 400, 404, 405 }`。`peers.ts:963`：

```ts
status === undefined ? error.failure === "json_rpc" : Object.hasOwn(LEGACY_HTTP_STATUS, status);
```

文档同步 `docs/mcp-protocol-transports.md`：`eligible HTTP status (400, 404, 405, 415, 422)`。

### 3.2 HTTP legacy GET SSE 监听语义调整

`packages/coding-agent/src/mcp/host/http-upstream.ts:264` 起 `startSSEListener`；`311`：

```ts
const contentType = response.headers.get("Content-Type") ?? "";
if (!response.ok || !response.body || !contentType.includes("text/event-stream")) {
	await response.body?.cancel();
	if (this.#sseConnection === connection) this.#sseConnection = null;
	return;
}
```

监听流结束处理（同文件 318-321），v19.4.0 只丢监听，不再 `onClose`：

```ts
this.#trackBackgroundDrain(
	this.#runSSEListener(response.body, this.#operationSignal(connection.signal)).finally(() => {
		if (this.#sseConnection === connection) this.#sseConnection = null;
	}),
);
```

基线 `v19.2.1` 中该 `.finally` 含 `const wasConnected = this.#connected; ... if (wasConnected) this.onClose?.();`（把“监听流结束”当作会话丢失）。文档 `docs/mcp-protocol-transports.md`：

> A GET answered with 405, another error status or a body that is not `text/event-stream` runs without a listener; a listener stream that ends without a resumable event id is dropped while the session stays open. Session loss is a 404 on a POST that carried the session id.

### 3.3 JSON-RPC 结算/应答共享化（行为等价）

`packages/coding-agent/src/mcp/host/stdio-upstream.ts:222` 新增 `settleJsonRpcResponse`，`:249` 新增 `answerServerRequest`；http-upstream `:767`、sse-upstream 均改为调用。`answerServerRequest` 行为（缺失 handler 应答 `-32601 Method not found`）：

```ts
export async function answerServerRequest(
	onRequest: ((method: string, params: unknown) => Promise<unknown>) | undefined,
	id: string | number,
	method: string,
	params: unknown,
): Promise<Record<string, unknown>> {
	try {
		if (!onRequest) throw Object.assign(new Error("Method not found"), { code: -32601 });
		return { jsonrpc: "2.0", id, result: (await onRequest(method, params)) ?? {} };
	} catch (error) {
		return { jsonrpc: "2.0", id, error: toJsonRpcError(error) };
	}
}
```

`http-upstream.ts:79` 另抽 `sseJsonRpcMessages(data)`，统一单条/批量消息解析。此组改动不改变外部可见语义，仅消除 stdio/sse/http 三份重复实现。

### 3.4 stdio/SSE/HTTP 支持面

三传输类型 `stdio | http | sse` 未变；modern/legacy 双 era 判定逻辑未变（除 3.1 状态码集合）。`request-id.ts`、`timeout.ts`、`types.ts`、`protocol.ts`、`host/contract.ts` 在区间内均无变更（`git diff --stat` 无输出）。

---

## 4. 工具命名/冲突处理

### 4.1 结论：区间内无差异

`v19.2.1` 与 `v19.4.0` 的 `tool-bridge.ts` 命名函数完全一致。当前实现要点（两版本相同）：

- 前缀常量 `MCP_TOOL_NAME_PREFIX = "mcp__"`（`src/tools/details/mcp.ts`）。
- `sanitizeMCPToolNamePart`（`tool-bridge.ts`）：`toLowerCase`，保留 `[a-z0-9_]`，去除首尾 `_`，空结果用 `server`/`tool` 兜底。
- `nameParts`：剥离 tool 名前缀里冗余的 `${server}_`，避免 `mcp__puppeteer_puppeteer_screenshot`。
- `capMCPToolNameLength`：超 64 字符时保留可读前缀 + 基于全名的 base36 hash（8 位）。
- `canonicalMCPToolNameCandidates`（`tool-bridge.ts:736`）：为模型可能误发的 `mcp__<server>__<tool>` 双下划线拼写生成候选，逐个 `__` 边界重铸，再补一个整段消毒候选。
- `resolveMCPToolAlias`：要求**唯一命中**，多个候选均可解析时返回 `undefined`（避免误执行）。
- `deduplicateMCPToolsByName`（`tool-bridge.ts:820`）：同 minted 名冲突时按稳定 origin key（server + 原始 tool）选胜者，不依赖数组顺序。

### 4.2 下游已同步

下游 `src/main/utils/aiRuntime/core/tools/mcp/mcpToolsCore.ts` 注释与实现对应上述规则（64 上限、base36 hash、去冗余前缀、`__` 别名、`createLegacyMcpToolName`）；`host/toolNaming.ts` 用其产出模型可见名。**命名部分无需再同步**。

---

## 5. OAuth 与凭证

### 5.1 `oauth.scope` 优先级反转

`packages/coding-agent/src/mcp/oauth-reauth.ts:836`（v19.4.0）：

```ts
// An explicit `oauth.scope` is the user's exact request; discovered scopes
// only fill in when none is configured.
const baseScopes = runtimeBaseConfig.oauth?.scope?.trim() || oauth.scopes || "";
```

基线 `v19.2.1`：`const baseScopes = oauth.scopes || runtimeBaseConfig.oauth?.scope || "";` —— 即发现/challenge 的 scope 优先。文档 `docs/mcp-config.md` 明确新语义：

> A configured `oauth.scope` is the exact scope set OMP requests on the initial authorization and on `/mcp reauth`; it takes precedence over scopes advertised by the protected resource or its authentication challenge. Without it, OMP requests the advertised scopes. An `insufficient_scope` step-up challenge still adds the scopes it names to the ones already granted.

step-up 仍为并集（`oauth-reauth.ts` 中 `stepUpScopes` 拼接 `existingCredential?.scope` + `baseScopes`）。

### 5.2 OAuth fetch 支持额外 CA

- `oauth-discovery.ts:422`、`:493`：`opts?.fetch ?? wrapFetchForExtraCa(fetch)`。
- `oauth-flow.ts:399`：`this.#fetch = config.fetch ?? ctrl.fetch ?? wrapFetchForExtraCa(fetch);`
- `oauth-flow.ts:850`（`refreshMCPOAuthToken`）：`optsFromTrailing?.fetch ?? wrapFetchForExtraCa(fetch)`。

`wrapFetchForExtraCa` 是既有工具（`v19.2.1` 已存在于 `@oh-my-pi/pi-utils`），19.4.0 才接入 MCP OAuth 链路。

### 5.3 回调服务器/端口/state（无变化）

- 默认端口 `3000`、路径 `/callback`（`oauth-flow.ts` 的 `DEFAULT_PORT = 3000` / `CALLBACK_PATH = "/callback"`），loopback `redirectUri` 自带端口时以其为准，HTTPS loopback 需独立 `callbackPort`。
- `state` 校验、token 存储与 url-keyed 凭证行（`mcpOAuthCredentialId(serverUrl, profile)`）在区间内无改动；`oauth-credentials.ts` 无 diff。
- 凭证落盘位置：由 `reauthorizeMcpServer` 写入 `authStorage` 的 url-keyed 行；`sessionOwned` 定义不写回配置（见 5.4）。

### 5.4 `acpOwned` → `sessionOwned`

`oauth-reauth.ts:182`：字段更名；`:212` 新增“挂载配置”分支，`:902` 判定改为 `found.sessionOwned !== true`。语义：

- session-owned = ACP 客户端 `session/new` 声明，或 `o2ctl mcp` 挂载；均只存在于本进程。
- 写回配置时排除 session-owned，仅保留 authStorage 的 url-keyed 凭证作为绑定。

---

## 6. 状态与错误上报

### 6.1 既有事件/状态结构无变化

- `McpConnectionStatusEvent`（`src/mcp/startup-events.ts`）：`connecting|reconnecting|connected|failed`，`failed` 带 `serverName/error/sourcePath`；区间内无 diff。
- host 侧 `McpUpstreamStatus`（`host/contract.ts`）：区间内无 diff。

### 6.2 新增 manager 级状态 API（面向 `o2ctl mcp`/`/mcp list`）

`packages/coding-agent/src/mcp/manager.ts:353`：

```ts
export interface MCPServerSummary {
	name: string;
	origin: MCPServerOrigin;                 // "config" | "mounted"
	transport: "stdio" | "http" | "sse";
	status: "connected" | "connecting" | "disconnected";
	/** Registry names of the server's tools (`mcp__…`), sorted. */
	tools: string[];
	/** Newest connect failure, while not connected. */
	error?: string;
}
```

`:365` 扩展：

```ts
export interface MCPServerDetail extends MCPServerSummary {
	resources: number;
	resourceTemplates: number;
	prompts: number;
	runtime?: McpUpstreamStatus;
	instructions?: string;
}
```

API 声明（`:344`/`:346`）`listServers()` / `describeServer(name)`；实现 `:1745`/`:1752`。

### 6.3 运行时挂载与启动期归属

- `mountServer/unmountServer/restartServer`（`:1785` 起），`MCPMountOptions`（`:376`）：`replace?`、`signal?`。
- 挂载常驻内存，跨 `disconnectAll`/`/mcp reload` 存活；同名配置出现时配置项胜出（`#withMounts`）。
- 挂载连接在 `mcp.startupTimeoutMs` 窗口外直接 await，无后台重试；失败/中止不留挂载与 lease。
- `isStartupMount(toolName)`（`:1516`）+ `MCPToolGrant`（`:137`）：会话启动连接期间某 server 初挂的工具不触发“变更通知”，并支持会话视图（scope）在关闭/恢复时按 entry id 精确回收/授予工具。

---

## 7. 下游同步点

下游路径前缀：`src/main/utils/aiRuntime/mcp/`。

| # | 同步点 | 上游证据 | 下游现状 | 建议 |
|---|---|---|---|---|
| 1 | legacy 探测状态码加 `415/422` | `host/peers.ts:944` | `host/peers.ts:661` 仍为 `{400,404,405}` | 建议同步（低风险，提升 rmcp 兼容） |
| 2 | HTTP legacy GET SSE 监听：`Content-Type` 守卫 + 监听流结束≠会话丢失 | `host/http-upstream.ts:311`、318-321 | `host/remoteHttp.ts:313-326` 仍以监听流结束置 `connected=false` 并 settleExit | 建议同步，避免服务端正常滚动/重连时误判断线 |
| 3 | OAuth fetch 走额外 CA | `oauth-discovery.ts:422/493`、`oauth-flow.ts:399/850` | `mcpExtraCaCore` 仅接入 `mcpRemoteFetchCore`；oauth 链路未包裹 | 建议同步（企业私有 CA 场景授权会失败） |
| 4 | `oauth.scope` 优先 | `oauth-reauth.ts:836` | `oauth/provider.ts` 以 step-up 并集为主，未见 config scope 优先逻辑 | 待确认下游预期；若需对齐需改授权 scope 组装 |
| 5 | 工具结果媒体落盘（resource blob/audio → artifacts；非内联图片落盘） | `tool-bridge.ts:233/260/277` | `McpToolAdapter` 的 `toModelOutput` 走 `mcpResultToTextSummary` 文本占位，不落盘 | 待确认；下游“文本摘要”路线与上游“落盘+可读路径”路线不同 |
| 6 | 运行时挂载 + list/describe 状态 API | `manager.ts:344/353/365/376/1785`、`o2ctl/mcp.ts` | 无 `mountServer/listServers/describeServer/MCPServerSummary` | 下游为 Electron 应用、无 `o2ctl`；按产品需要决定是否引入挂载能力 |
| 7 | 配置 `activate`（加载 inactive server） | `config.ts:32/54/66` | 下游 `mcpSourceDiscovery.ts` 已有等价 `isMcpServerEnabled`，但无 `activate` 忽略抑制的加载入口 | 仅当引入挂载时同步 |
| 8 | imported 外部工具配置收敛为项目级 | `docs/mcp-config.md` | 下游 `mcpSourceDiscovery`/`workspaceDiscovery` 仍含多来源 | 属发现范围，建议由发现/配置类任务统一评估，勿在 MCP 传输任务单独改 |
| 9 | `config-writer` 合并 `putMCPServer`、`projectPath` 可选 | `config-writer.ts:127/277` | 下游配置文件写入路径不同 | 仅接口层对齐参考，非必需 |

> 命名（第 4 节）与 OAuth 回调/state/凭证存储（5.3）**无需同步**。

---

## 8. 风险与待决

- **[待决] 同步 #2 的行为影响面**：下游若改为“监听流结束不置断线”，需确保 lost-session 检测改由 POST 404 承担；下游 `remoteHttp` 的 exit/重启链路需配套核对，避免出现“已死会话不重连”。
- **[待决] 同步 #3**：确认下游 OAuth 授权是否应复用 `mcpExtraCaCore` 的 CA 解析（当前 `mcpRemoteFetchCore` 已用），以及 `NODE_EXTRA_CA_CERTS` 在 Electron 主进程的生效路径。
- **[待决] 同步 #4**：`oauth.scope` 优先级反转会改变已授权用户重授权时的实际请求 scope，可能影响拿到 token 的权限集合，需产品/安全确认对齐与否。
- **[待决] 同步 #5**：媒体“落盘”依赖会话 artifacts 目录语义；下游若采用文本摘要路线则无需改动，属设计分叉而非缺陷。
- **[待决] #6/#7**：运行时挂载是上游面向 `o2ctl`/嵌入式 shell 的新能力，下游是否提供等价用户入口尚未确认，不宜盲目移植 manager 大改。
- **[未确认]** 上游 `docs/mcp-config.md` 中外部工具配置“仅项目级”的裁剪（不再读家目录 `~/.claude.json` 等）是否为同一批次产品决策；本文仅记录文档事实，未深入 discovery 代码差异（超出本任务传输/命名/OAuth/状态范围）。

---

## 9. 结论

- R5-07 范围内的**实质行为变化**集中在：legacy HTTP 探测状态码、legacy GET SSE 监听语义、OAuth（scope 优先级 + 额外 CA）、工具结果媒体落盘，以及新增的运行时挂载/状态 API；JSON-RPC 结算是无行为差异的重整。
- **工具命名修正在区间内无变化**，`v19.2.1` 已包含完整规则，下游 `mcpToolsCore.ts` 已对齐，无需再同步。
- 下游可直接采纳的低风险同步项为 **#1（415/422）** 与 **#2（SSE 监听语义）**；#3、#4、#5 需先确认产品/安全预期；#6/#7 取决于是否引入运行时挂载能力。
