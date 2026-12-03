# 第十一期 P1-03 MCP 生产接线证据（MRTR / 媒体 / mount / OAuth scope / scoped grant / 插件依赖）

> 工作区：`D:\code\me\yuan-platform-wt11\fix-03`
> 分支：`p14/fix-03-mcp`
> 基线：`f4edbe7df`
> 约束：按任务要求未运行任何代码检查/构建/安装/测试命令（pnpm/npm/node/npx/bun/jest/tsc/eslint 全禁），测试仅编写未执行。

---

## 1. 提交

- 实现提交：`965b656a01c7d3e6560dd7d3a082584283559ec1`
- 提交信息：`fix(omp): 接通 MCP MRTR/媒体/挂载与授权`
- 仅提交本分支，未 push。

---

## 2. 改动文件

### 2.1 MRTR / 媒体注入

| 文件 | 变更 |
|---|---|
| `src/main/utils/aiRuntime/mcp/dataPlane/mcpMrtrCore.ts` | `roots/list` 无 roots 解析器时抛 `McpUnsupportedInputError`，不再静默返回空 roots |
| `src/main/utils/aiRuntime/mcp/dataPlane/types.ts` | `McpElicitInput` 增加可选 `sessionId`（统一表单队列按会话串行） |
| `src/main/utils/aiRuntime/mcp/mcpElicitationBrokerCore.ts`（新增） | 统一 elicitation 表单队列：同会话串行、超时/中止/会话关闭统一 cancel、事件订阅 |
| `src/main/utils/aiRuntime/mcp/mcpToolSessionRuntime.ts`（新增） | 解析会话运行时：请求上下文 `conversationId/workspaceRoot/cwd` → roots、媒体目录 `.yuna/mcp-artifacts/<session>`、elicit 队列；支持宿主注入 provider |
| `src/main/utils/aiRuntime/mcp/McpToolAdapter.ts` | `execute` 注入 `resolveInput`（roots + 统一 elicitation 队列）与 `mediaSink`（会话产物目录），无提供者时保持缺省 |

### 2.2 运行时 mount / unmount / mountList / describe

| 文件 | 变更 |
|---|---|
| `src/main/utils/aiRuntime/mcp/McpClientRuntime.ts` | 接入 `createMcpMountStore`；新增 `mountServer/unmountServer/getMountedConfig/listMountedServers/reconcileMountedServers`；统一 `resolveServerConfig`（挂载 > IDE 临时 > 持久配置）；`getServerOrigin`；显式 OAuth scope 存储与来源判定 |
| `src/main/utils/aiRuntime/mcp/McpService.ts` | 新增 `mountMcpServer/unmountMcpServer/listMountedMcpServers/describeMcpServer`；挂载失败回滚（注销工具/断开/移出登记表/清 runtime）；init 时按配置 id reconcile 丢弃同名挂载 |
| `src/main/utils/aiRuntime/mcp/types.ts` | 新增 `McpServerSummaryOrigin` / `McpServerSummary` |
| `src/main/utils/nodeServer/consts/router.ts` | 新增 `McpMount/McpUnmount/McpMountList/McpDescribe` POST 路由常量 |
| `src/main/utils/nodeServer/server/ai/mcp.ts` | 新增 mount/unmount/mountList/describe handler；reauthorize 接收显式 `scope` |
| `src/main/utils/nodeServer/router/ai/mcp.ts` | 注册四条新 POST 路由 |

### 2.3 OAuth scope

| 文件 | 变更 |
|---|---|
| `src/main/utils/aiRuntime/mcp/McpService.ts` | `reauthorizeMcpServer(serverId, { scope })` 用 `resolveInitialOAuthScope` 取显式优先；`shouldPersistOAuthToConfig` 决定是否写回配置 |
| `src/main/utils/aiRuntime/mcp/McpClientRuntime.ts` | 初始授权与 step-up 均优先显式 scope；step-up 不再对显式 scope 做并集；会话拥有来源（mounted/ephemeral）不把 scope 写入 URL 授权线索 |

### 2.4 scoped grant（MCP 侧适配）

| 文件 | 变更 |
|---|---|
| `src/main/utils/aiRuntime/mcp/mcpSessionGrantParkingCore.ts`（新增） | `parkMcpSessionGrants` 保存 `closeSession` 返回的 grants；`openAndRestoreMcpSessionGrants` 在 `openSession` 后 `grantSession` 重放；跨 issuer 自动拒绝 |

> 未修改 `ideChatService.ts`。精确接线点见第 5 节。

### 2.5 插件依赖安装

| 文件 | 变更 |
|---|---|
| `src/main/utils/aiRuntime/ide/plugins/pluginDependencyInstall.ts` | 安装参数修正为 `install --production --ignore-scripts` |
| `src/main/utils/aiRuntime/ide/plugins/pluginInstall.ts` | 暂存目录内执行 `installDeclaredDependencies`（失败只丢弃暂存，旧安装保留）；本地源也复制到临时目录，依赖安装/摘要不污染市场源 |
| `src/main/utils/aiRuntime/ide/plugins/pluginIntegrityCore.ts` | 摘要与指纹递归跳过 `node_modules` |

---

## 3. 测试清单（仅编写，未运行）

| 测试文件 | 覆盖 |
|---|---|
| `src/main/utils/aiRuntime/mcp/__tests__/McpToolAdapter.sessionRuntime.test.ts`（新增） | 真实 adapter 注入 roots / elicit / mediaSink；注入结果透传到数据面；提供者缺少 roots/elicit 时不注入 `resolveInput` |
| `src/main/utils/aiRuntime/mcp/__tests__/mcpMountRuntime.test.ts`（新增） | mount 登记可见、连接走挂载配置、配置同名拒绝、replace 覆盖、unmount 清理 scope/runtime、reload reconcile |
| `src/main/utils/aiRuntime/mcp/__tests__/mcpSessionGrantParking.test.ts`（新增） | closeSession grants 停放与恢复重放；不同 issuer 拒绝 |
| `src/main/utils/aiRuntime/mcp/dataPlane/__tests__/mcpMrtrCore.test.ts`（补充） | 无 roots 解析器时 `roots/list` 显式 unsupported，不静默空 roots |
| `src/main/utils/aiRuntime/ide/plugins/__tests__/pluginDependencyInstall.test.ts`（更新） | 参数断言改为 `--production --ignore-scripts` |
| `src/main/utils/aiRuntime/ide/plugins/__tests__/pluginDependencyInstallExec.test.ts`（新增） | execFile 参数数组、无依赖跳过、安装失败上抛 |
| `src/main/utils/aiRuntime/ide/plugins/__tests__/pluginInstallDependencyRollback.test.ts`（新增） | 依赖安装失败保留旧安装（失败回滚） |

---

## 4. 未完成 / 风险

1. **未执行任何门禁**：按任务约束未运行 jest/tsc/eslint/pnpm，需统一门禁阶段验证。
2. **统一表单队列 UI 未接线**：MCP elicitation 队列已就绪（`mcpElicitationBroker`），渲染层尚未订阅/提交；在 UI 接线前，模拟 server 的 elicitation 会等待到 5 分钟超时后 cancel。
3. **默认工作区来源**：adapter 运行时优先读请求上下文 `workspaceRoot/cwd`，缺失时回落 IDE 工作区快照；无工作区时仅注入 elicitation，不注入 roots（roots/list 将显式 unsupported）。
4. **grant 持久化未落盘**：停放表为进程内内存；跨进程恢复仍需上层在 parked 会话持久化 grants 后再重放（接线点已给出）。
5. **OAuth 显式 scope 的配置写回**：当前配置模型没有 oauth.scope 字段，写回配置通过 URL 授权线索（`saveAuthResourceHint`）承载，并由 `shouldPersistOAuthToConfig` 门控；mounted/ephemeral 只保留内存 scope。
6. **legacy 栈 MRTR**：仍只覆盖 host 栈闭环，legacy SDK 是否暴露 `input_required` 未验证。
7. **插件安装选 pnpm**：沿用现有 `pnpm install` 默认命令，未额外探测 `packageManager`/lock 文件。

---

## 5. `ideChatService.ts` 精确接线点（本 PR 未修改）

| 接线点 | 位置 | 改动 |
|---|---|---|
| 关闭会话视图 | `src/main/utils/aiRuntime/ide/chat/ideChatService.ts:8530`、`:8533` | 把 `mcpSessionToolViewStore.closeSession(key)` 替换为 `parkMcpSessionGrants(mcpSessionToolViewStore, key)`，保存返回的 `McpToolGrant[]` |
| 恢复会话视图 | `src/main/utils/aiRuntime/ide/chat/ideChatService.ts:17171-17176` | `openSession` 之后调用 `restoreMcpSessionGrants(mcpSessionToolViewStore, viewScope.viewKey)`（或直接改用 `openAndRestoreMcpSessionGrants`） |
| 显式 OAuth scope | `src/main/utils/aiRuntime/mcp/McpService.ts` reauthorize | 调用 `reauthorizeMcpServer(serverId, { scope })` 即可，无需改 chat 层 |
