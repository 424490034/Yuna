# P8-05 MCP host P0 证据

> 分支：`port/omp-p8-05-mcp-host`
> 基线：`c4e95cabc`
> 范围：P8-05-A ~ P8-05-D（in-process host、modern、legacy、link）；P8-05-E daemon 接口预留；P8-05-F UI/管理器替换未进入本切片。
> 结论：**done（stdio 真实链路）**；远程 http/sse 上游与 daemon 实际接入标记 `skipped`，原因见第 5 节。

## 1. 交付内容

| 文件 | 作用 |
|---|---|
| `src/main/utils/aiRuntime/mcp/host/contract.ts` | 会话/host 契约、身份哈希、unit key、`omp/*` 扩展、隧道与错误编解码 |
| `host/protocol.ts` | MCP 2026-07-28 常量、可缓存方法、列表变更映射 |
| `host/errors.ts` | 传输错误分类、凭据脱敏、JSON-RPC 错误包装 |
| `host/store.ts` | era 记录与结果缓存（TTL、失效、文件原子写、内存模式） |
| `host/stdio.ts` | 真实 stdio 子进程、Windows 命令解析、并发请求/取消、stderr 尾部、关闭升级 |
| `host/peer.ts`、`host/peers.ts` | modern 直转发 / legacy `initialize` 适配 / era 探测 |
| `host/endpoint.ts` | 多会话复用、共享缓存、flight 去重、惰性启动、崩溃保护、空闲停止、状态广播 |
| `host/local.ts` | in-process host、租约、释放停止、进程级单例 |
| `host/link.ts` | 会话侧请求、deadline、取消、进度、状态与通知订阅 |
| `host/daemon.ts` | P8-04 daemon 契约预留与 local 回退选择 |
| `host/bridge.ts` | 本仓 `McpServerConfig` → host spec |
| `host/__tests__/fixtures/*.mjs` | 真实 modern / legacy node 子进程夹具（非 mock） |

## 2. 真实链路证据

测试使用真实 node 子进程，通过 stdio JSON-RPC 通信：

- modern 夹具：只实现 `server/discover`、`tools/list`、`tools/call`、`subscriptions/listen`，不实现 `initialize`。
- legacy 夹具：只实现 `initialize`、`initialized`、`tools/*`，对 `server/discover` 返回 `-32601`。
- 两会话共享：两个 `McpLink` 使用不同 `instance` attach 同一 modern spec，`pid` 工具返回相同进程号；第二个会话的 `tools/list` 直接命中共享 store，上游 list 计数保持 1。
- legacy 归属：同一 `instance` 的两个链接共享一个进程；不同 `instance` 启动独立进程，各自 `initialize` 计数为 1。
- 崩溃恢复：`crash` 工具让子进程立即退出，请求收到 `MCPTransportError`，下一次请求启动新进程；连续失败达到阈值后拒绝启动，`restart` 清空历史后恢复。
- 生命周期：`idleMs` 到期后状态回到 `idle`，下一次请求获得新 pid；最后一个租约释放后子进程被回收。
- link：deadline 超时、用户取消、进度帧、状态通知均通过真实上游验证。

## 3. 测试命令与结果

```powershell
pnpm exec jest src/main/utils/aiRuntime/mcp/host/__tests__ --runInBand
```

结果：

```text
Test Suites: 9 passed, 9 total
Tests:       35 passed, 35 total
```

用例分布：

| 套件 | 覆盖 |
|---|---|
| `contract.test.ts` | 身份稳定性、凭据隔离、unit key、帧解码、错误往返 |
| `store.test.ts` | era、TTL、失效、文件持久化、损坏重建 |
| `modernHost.test.ts` | modern 连接/发现/调用/共享缓存/list_changed/无孤儿 |
| `legacyHost.test.ts` | legacy initialize、instance 共享与隔离、roots、templates 缺省 |
| `crashGuard.test.ts` | 崩溃分类、自动重启、连续失败熔断、restart |
| `lifecycle.test.ts` | 空闲停止、请求重启、租约释放停止 |
| `link.test.ts` | deadline、取消、进度、状态 |
| `daemonAccess.test.ts` | daemon 契约往返、缺失时 local 回退 |
| `bridge.test.ts` | stdio/http/sse/inMemory 配置映射 |

## 4. 静态检查

```powershell
pnpm exec eslint src/main/utils/aiRuntime/mcp/host --ext .ts
node node_modules/@typescript/native-preview/bin/tsgo --noEmit -p tsconfig.main.json
pnpm run typecheck:changed
pnpm run rules:changed
```

结果：全部通过；`typecheck:changed` 仅检查 `main` 单元，退出码 0；注释净化检查 24 个文件通过。

## 5. skipped 与边界

1. **远程 http/sse 上游：skipped。** P0 验收只要求 modern/legacy 各一条真实链路，本切片以 stdio 完成；`peers.ts` 对远程 spec 返回明确错误，不伪造成功。后续切片接入 `http-upstream` / `sse-upstream`。
2. **P8-04 daemon 实际接入：skipped。** 该 worktree 与基线一致，尚无 daemon 客户端；`daemon.ts` 已按契约预留 `call/open/onReconnect`，`detectMcpDaemon()` 返回空时明确回退 in-process。接入后只需注入 `McpDaemonClient`。
3. **P8-05-F UI/管理器替换：skipped。** 本切片不改现有 `McpClientRuntime` 的会话连接路径，避免与并行任务冲突；host 公共 API 已可被后续 manager 消费，现有运行时行为保持不变。
4. **跨进程共享 store：skipped。** P0 的共享范围是同一进程内多会话；store 使用原子写 JSON，跨进程一致性待 P8-04 daemon 统一存储后补齐。
5. **OAuth 远程授权：skipped。** 与远程上游同切片后续处理。

## 6. 风险

| 风险 | 处理 |
|---|---|
| 现有 `McpClientRuntime` 未切换到 host | 不改变现有行为；后续 manager 替换时按 host 契约接入，避免并行冲突 |
| 远程 server 暂不可用 | 明确报错，不静默降级；配置映射已就绪 |
| Windows `.cmd` / npm shim | 已做 PATHEXT 查找与 cmd.exe 包装；真实 npx 类 server 仍需集成阶段实测 |
| 崩溃熔断误伤 | `restart` 与手动 reconnect 清空历史；会话取消不计入崩溃 |
| 文件 store 多进程竞争 | P0 仅进程内共享；daemon 接入后统一存储 |
