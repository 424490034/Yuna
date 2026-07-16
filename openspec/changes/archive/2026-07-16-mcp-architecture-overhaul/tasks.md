# Tasks: MCP Architecture Overhaul

## P0 - 工具级管理

- [x] 1. 扩展 McpServerConfig 类型：新增 `disabledTools`、`disabledAutoApproveTools` 字段
- [x] 2. 扩展 McpServerRuntimeInfo 类型：新增 `version`、`tools`（含 inputSchema）
- [x] 3. 后端 McpClientRuntime.callTool 增加 `disabledTools` 检查，拒绝调用被禁用工具
- [x] 4. 后端工具目录查询返回完整工具列表（含 inputSchema JSON）
- [x] 5. 前端新建 McpToolTable 组件：DataTable + Switch 启用/禁用 + Switch 自动批准 + 展开行查看 inputSchema
- [x] 6. McpServerDetailDrawer 新增"工具管理"Tab，嵌入 McpToolTable
- [x] 7. 后端保存 `disabledTools` / `disabledAutoApproveTools` 到 SQLite

## P0 - Server 信任机制

- [x] 8. 扩展 McpServerConfig 类型：新增 `isTrusted` 字段
- [x] 9. 后端 McpClientRuntime 连接 stdio Server 前检查 `isTrusted`，未信任时返回 pending-trust 状态
- [x] 10. 前端 TrustConfirmModal 组件：展示 Server 名称/命令/参数，用户确认信任
- [x] 11. 信任确认后 `isTrusted=true` 持久化，自动重连

## P1 - 页面架构重构

- [x] 12. McpManager 主页面引入 antd Tabs："用户 Server" / "内置 Server" 分区
- [x] 13. 新建 CollapsibleSearchBar 组件：支持按名称/描述搜索
- [x] 14. 新建 FilterBar 组件：传输类型/启用状态/来源过滤
- [x] 15. McpServerCard 适配排序权重（sortOrder 字段）

## P1 - 后端架构改进（待后续变更）

- [~] 16. McpClientRuntime 新增 `pendingClients` Map，防止并发初始化同一 Server
- [~] 17. McpClientRuntime.getOrCreateClient 连接前 ping 验证（1s 超时）
- [~] 18. ServerLogBuffer 日志输出增加 `redactSensitive()` 脱敏
- [~] 19. 新增 IPC 事件 `mcp:server:log` 实时推送日志
- [~] 20. 前端日志 Tab 改为 IPC 事件订阅 + 首次拉取历史 + 去重

## P2 - 扩展功能（待后续变更）

- [~] 21. 拖拽排序：引入 @dnd-kit/sortable，支持 McpServerCard 拖拽
- [~] 22. 排序持久化：拖拽完成后更新 `sortOrder` 并保存
- [~] 23. Server 版本信息：连接后调用 `mcp.server.get_version` 获取并展示
- [~] 24. NPM/PIP 镜像源配置：stdio Server 命令为 npx/uvx 时展示镜像源选择器
- [~] 25. 工具调用链路追踪：记录 callTool 的 serverId/toolName/耗时/结果

## 验证

- [x] 26. pnpm lint:fix 通过
- [x] 27. pnpm typecheck 通过
