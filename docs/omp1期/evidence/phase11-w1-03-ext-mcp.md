# 第十一期 W1 03-ext-mcp 实现证据（PR-08 扩展 / MCP 传输与授权核心）

> 工作区：`D:\code\me\yuan-platform-wt11\03-ext-mcp`；分支 `p14/03-ext-mcp`；基线 `c4b832697`。
> 范围：仅本工作区，未触碰主仓与其他 worktree；未运行任何构建/测试/安装命令，主控统一门禁。
> 口径：只做 MCP 类型 / 纯核心 / 协议层与必要传输修复；`ideChatService.ts` 接线由主控 PR-14 完成。

---

## 1. 提交

- 实现提交 sha：`ce75abfcddf47abbd799f1e3d2061a34180f55aa`（`p14/03-ext-mcp`，未 push）。
- 提交信息：`feat(omp): 补齐 03-ext-mcp 传输与授权核心`

---

## 2. 改动文件

### 2.1 传输 P0（任务 1）

| 文件 | 变更 |
|---|---|
| `src/main/utils/aiRuntime/mcp/host/peers.ts` | `LEGACY_HTTP_STATUS` 由 `{400,404,405}` 扩为 `{400,404,405,415,422}`；导出纯函数 `isLegacyFallbackHttpStatus` 供探测判定与测试 |
| `src/main/utils/aiRuntime/mcp/host/remoteHttp.ts` | 导出 `resolveSseListenerOutcome`；`#readListener` 增加 `Content-Type: text/event-stream` 守卫，监听建立失败或流自然结束只丢弃监听器，不再置 `connected=false` / `settleExit`；移除因此失效的 `#closing` 字段 |

### 2.2 MRTR / elicitation 闭环（任务 2）

| 文件 | 变更 |
|---|---|
| `src/main/utils/aiRuntime/mcp/host/protocol.ts` | 新增 `MCP_ELICITING_CLIENT_CAPABILITIES`；`requestMeta/withRequestMeta` 增加可选 capabilities 参数（默认保持旧行为）；新增 `hasElicitationCapability` / `clientCapabilitiesKeyOf` |
| `src/main/utils/aiRuntime/mcp/host/store.ts` | `cacheParamsKey(params, capabilitiesKey?)`：能力维度进入缓存键，默认能力保持旧键 |
| `src/main/utils/aiRuntime/mcp/host/endpoint.ts` | 声明 elicitation 的请求绕过共享 in-flight 与缓存；缓存/共享键携带能力摘要 |
| `src/main/utils/aiRuntime/mcp/dataPlane/types.ts` | 新增 elicitation 表单 schema / 请求 / 应答 / handler、`McpInputResolver`、`McpMediaSink`；`McpDataPlaneCallOptions` 增加 `resolveInput` / `mediaSink` |
| `src/main/utils/aiRuntime/mcp/dataPlane/mcpMrtrCore.ts`（新） | 解析 `input_required`（对象/数组两种形状）、roots 自动回答、elicitation 交 handler、逐轮补答重试、轮次上限与不支持/格式错误分类 |
| `src/main/utils/aiRuntime/mcp/mcpElicitationFormCore.ts`（新） | 表单 schema 拍平为 UI 字段；提交值类型/必填/枚举/区间/格式/数组项校验 |
| `src/main/utils/aiRuntime/mcp/dataPlane/hostDataPlane.ts` | `tools/call` 走 MRTR 闭环 |
| `src/main/utils/aiRuntime/mcp/dataPlane/hostDataPlaneResources.ts` | `resources/read`、`prompts/get` 走 MRTR 闭环 |
| `src/main/utils/aiRuntime/mcp/dataPlane/index.ts` | MRTR 相关错误不再回退 legacy 重放 |

### 2.3 运行时挂载 / OAuth（任务 3）

| 文件 | 变更 |
|---|---|
| `src/main/utils/aiRuntime/mcp/mcpMountStoreCore.ts`（新） | 内存挂载登记表：mount/replace/config 冲突/already-mounted、unmount 仅挂载来源、reload 后与配置同名即丢弃（配置胜出） |
| `src/main/utils/aiRuntime/mcp/mcpOAuthScopeCore.ts`（新） | 显式 `oauth.scope` 优先于广播 scope；`mounted`/`ephemeral` 会话所有权判定，不写回用户配置 |

### 2.4 媒体 / resource_link / scoped 授权（任务 4，仅 mcp 层）

| 文件 | 变更 |
|---|---|
| `src/main/utils/aiRuntime/mcp/types.ts` | `McpContentPart` 追加 `audio` 与 `resource_link` 成员（未改既有成员语义） |
| `src/main/utils/aiRuntime/mcp/mcpMediaBlobCore.ts`（新） | base64 媒体落盘：mime→扩展名、字节估算、稳定文件名、无目录/失败仅返回字节数 |
| `src/main/utils/aiRuntime/mcp/dataPlane/hostDataPlane.ts` | `mapContent` 映射 `audio` / `resource_link`；非内联图片、audio、二进制 resource blob 经 `mediaSink` 落盘 |
| `src/main/utils/aiRuntime/mcp/mcpResultSummaryCore.ts` | 文本摘要渲染 `audio` 与 `resource_link`（title/name/mime/description/uri） |
| `src/main/utils/aiRuntime/core/tools/mcp/utils.ts` | `hasMultimodalContent` 纳入 audio |
| `src/main/utils/aiRuntime/mcp/mcpSessionToolViewTypes.ts` | 新增 `McpToolGrant{serverName,toolName,entry,issuer}`；`closeSession` 返回授权；新增 `grantSession` / `getIssuer`；options 增 `issuer` |
| `src/main/utils/aiRuntime/mcp/mcpSessionToolViewState.ts` | 新增 `entryIds` / `nextEntryId` / `issuer`；关闭时生成授权、恢复时按 issuer+entry 精确重放；工具移除/提升全局时失效 entry |
| `src/main/utils/aiRuntime/mcp/mcpSessionToolViewCatalogCore.ts` | 工具进入作用域时分配 entry，移除时删除 |
| `src/main/utils/aiRuntime/mcp/mcpSessionToolViewCore.ts` | 接线 `closeSession` 返回与 `grantSession` |

### 2.5 市场插件依赖安装（任务 5）

| 文件 | 变更 |
|---|---|
| `src/main/utils/aiRuntime/ide/plugins/pluginDependencyInstall.ts`（新） | `DEPENDENCY_INSTALL_ARGS = install --prod --ignore-scripts`；`readDeclaredDependencies`；`buildDependencyInstallCommand`（execFile 参数数组）；`installDeclaredDependencies`（120s 超时/可取消）；`resolvePluginInstallScope` 安装 scope 消歧 |

> 说明：参数/纯函数与测试已就绪；本次未执行真实安装（按任务要求）。

---

## 3. 测试清单（先写后实现，本次未运行）

| 测试文件 | 用例数 | 覆盖 |
|---|---|---|
| `mcp/host/__tests__/remoteLegacyFallback.test.ts` | 4 | 415/422 回退、401/403 不回退、SSE 监听建立判定 |
| `mcp/dataPlane/__tests__/mcpMrtrCore.test.ts` | 11 | 输入请求解析、roots 自动回答、elicit accept、能力声明、无 handler/格式/轮次错误、重试参数 |
| `mcp/__tests__/mcpElicitationFormCore.test.ts` | 6 | 字段拍平、必填/长度/枚举/数值区间/格式/数组项校验 |
| `mcp/__tests__/mcpMediaBlobCore.test.ts` | 7 | 媒体落盘/稳定文件名/无目录回退/mime 扩展名/字节估算/resource_link/audio 摘要 |
| `mcp/__tests__/mcpSessionToolViewGrants.test.ts` | 4 | 关闭返回授权、恢复重放、删减后旧授权失效、跨 issuer 忽略、未开启会话拒绝 |
| `mcp/__tests__/mcpMountStoreCore.test.ts` | 6 | 挂载/重复拒绝/config 冲突/replace/unmount 限制/reload 配置胜出 |
| `mcp/__tests__/mcpOAuthScopeCore.test.ts` | 6 | 显式 scope 优先、广播合并去重、空回退、会话所有权与持久化判定 |
| `ide/plugins/__tests__/pluginDependencyInstall.test.ts` | 10 | 固定参数、execFile 数组、依赖声明读取、非法 manifest、scope 消歧 5 例 |

合计新增/扩展 **54** 个用例，均为 Jest（`@jest-environment node`），未执行。

---

## 4. 覆盖任务对照

| 任务 | 状态 | 说明 |
|---|---|---|
| 1. legacy GET SSE 保活 + 415/422 回退 | 完成 | 传输层行为与纯判定函数已改 |
| 2. MRTR / elicitation 闭环 | 核心完成 | 协议能力、roots 自动回答、form 校验与补答重试已就绪；UI 表单队列/弹窗待主控接线 |
| 3. 运行时 mount/unmount + OAuth 所有权/显式 scope | 核心完成 | 挂载登记表与 scope 决策纯核心就绪；`McpService`/`McpClientRuntime`/nodeServer 路由待主控接线 |
| 4. 媒体 blob/resource_link + scoped 授权 entry/issuer | 完成（mcp 层） | 类型/映射/落盘核心/摘要/授权往返完成；`ideChatService` 未改 |
| 5. 市场插件依赖安装 + scope 消歧 | 纯函数完成 | 参数、依赖读取、scope 消歧与测试就绪；真实安装未执行 |

---

## 5. 未完成 / 风险

1. **未运行任何门禁**：按要求未执行 jest/tsc/eslint/pnpm；类型与用例正确性需主控统一门禁验证。
2. **form elicitation 的 UI 队列未落地**：`McpInputResolver.elicit` 与 `mcpElicitationFormCore` 已就绪，但主进程统一表单队列、渲染弹窗与 ACP 去重未实现，需主控接线；在此之前 MCP 侧仅 roots 自动闭环生效。
3. **mount / OAuth 服务接线未完成**：`mcpMountStoreCore` / `mcpOAuthScopeCore` 未被 `McpService`、`McpClientRuntime`、`oauth/provider.ts` 调用；需主控把 mount 配置注入运行时并让显式 scope 短路现有 step-up 并集。
4. **媒体 sink 未注入**：`mediaSink` 未在 `McpToolAdapter.execute` 注入会话产物目录，当前仅当调用方显式传入时落盘；在此之前 audio/resource_link 以结构化 content 原样返回。
5. **缓存键版本**：能力维度进入 key 后旧缓存行不命中，属预期冷启动，未 bump `SCHEMA_VERSION`。
6. **legacy 栈 MRTR**：`legacyDataPlane` 仍走 SDK，未验证 `input_required`；本次只在 host 栈闭环。
7. **授权跨进程恢复未持久化**：`closeSession` 已返回授权，但 parked 会话是否跨进程恢复需产品确认；当前未写盘。

---

## 6. PR-14 接线点

| 接线点 | 目标 |
|---|---|
| `ideChatService.ts:8188/8191` | `closeSession` 返回值保存为 `McpToolGrant[]`；恢复会话时调用 `grantSession` |
| `ideChatService.ts` 工具装配/调用 | 构造 `McpDataPlaneCallOptions.resolveInput`（roots 取工作区根，elicit 走统一表单队列）与 `mediaSink`（会话 `.yuna/mcp-artifacts`） |
| 主进程表单队列（新） | 复用 `mcpElicitationFormCore.flattenElicitSchema/validateElicitContent`，与 ACP elicitation 合并同一队列 |
| `McpService.ts` / `McpClientRuntime.ts` | 用 `mcpMountStoreCore` 落地 mount/unmount/list/describe，注册工具并连接 |
| nodeServer 路由 | 新增 `mcp.mount/unmount/mountList/describe` POST 入口 |
| `oauth/provider.ts` / `oauth-reauth` | 用 `mcpOAuthScopeCore.resolveInitialOAuthScope` 实现显式 scope 优先；`shouldPersistOAuthToConfig` 控制写回 |
| `McpToolAdapter.execute` | 注入 `mediaSink`（`mcpMediaBlobCore.saveMediaBlob`）与会话产物目录 |

---

## 7. 边界确认

- 未改 `ideChatService.ts`、`defaultSettingsCatalogCore.ts`、`discoveredModelMetadataCore.ts`、`agentChatSegments.ts`、`usageJournalCore.ts`。
- `types.ts` 仅追加 `McpContentPart` 联合成员与既有字段可选扩展，未改语义。
- 未改 lock、未改 66/67/69、未 push、未 force、未运行代码检查。
