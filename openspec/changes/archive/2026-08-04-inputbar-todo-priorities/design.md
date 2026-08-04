---
archived-with: 2026-08-04-inputbar-todo-priorities
pulse_change: inputbar-todo-priorities
role: technical-design
canonical_spec: openspec
---

## 高层架构决策

### 架构总览

Inputbar TODO 实现遵循 **适配层隔离模式**：所有后端依赖通过 `composer/adapter/` 目录下的适配器 hooks 注入，工具定义层不直接依赖后端实现。

```
工具定义层 (tools/definitions/*.tsx)
    ↓ 依赖
适配层 (composer/adapter/use*.ts)
    ↓ 调用
后端 API (aiRuntime/ 路由 + Express 接口)
```

### 并发执行策略

TODO 任务按功能域具有天然的独立性，适合并行执行。按以下依赖图组织并行 Wave：

```
Wave 1 (P0, 无依赖): 
  ┌─ MCP 状态工具 ─┐
  ├─ 权限模式工具   ├── 可并行
  └─ 网络搜索能力   ┘

Wave 2 (P1, 依赖适配层就绪):
  ┌─ 图片生成 Toggle ─┐
  ├─ 工具栏持久化     ├── 可并行
  ├─ @ 提及 + 引用上下文 ├── 可并行
  └─ 引用 IPC 通道    ┘

Wave 3 (P2, 依赖基础 API):
  ┌─ 快捷短语 ─┐
  ├─ 斜杠命令 ├── 可并行
  └─ 知识库类型 ┘

Wave 4 (P3, 低优先级):
  ┌─ Toast ─┐
  ├─ Provider ─┼── 可并行
  └─ 历史文本 ┘
```

### 关键设计决策

| 决策 | 选择 | 理由 |
|------|------|------|
| 适配层持久化方案 | 后端 API 驱动 | 保证跨会话一致性，避免内存 Map 丢失 |
| 类型复用 | 共享类型导入 | 减少本地接口定义，降低维护成本 |
| QuickPanel vs Modal | QuickPanel 优先 | 保持一致的用户体验，但保留 Modal 作为 fallback |
| IPC 通信 | 确认使用 electron IPC 或 nodeServer | 待确认 yuan-platform 的 IPC 策略 |

## 方案选型

### 1. MCP 状态工具

**后端**：新增 `aiRuntime/routes/mcp.ts` 路由，提供：
- `GET /api/mcp/servers` — 获取 MCP 服务器列表
- `GET /api/mcp/status` — 获取 MCP 运行时状态
- `POST /api/mcp/config` — 更新 MCP 绑定配置

**前端适配层**：新增 `useMcpServers.ts`、`useMcpRuntimeStatusMap.ts` hooks

### 2. 权限模式工具

**后端**：Agent 配置 API 增加 `permission_mode` 字段
**前端适配层**：新增 `useAgent.ts`、`useUpdateAgent.ts` hooks
**数据**：`permissionModeCards` 数据从 `@/utils/agent/permissionMode` 导入

### 3. 网络搜索能力

**后端**：模型能力 API 增加 `supportsWebSearch` 字段；搜索引擎配置 API
**前端适配层**：扩展 `AdapterModel` 类型；新增 `useWebSearchProviders.ts` hook

### 4. 图片生成 Toggle

**前端适配层**：升级 `usePreference` 持久化能力；升级 `useAssistant.updateAssistantSettings` 实现
**数据流**：`usePreference('feature.paintings.default_model_id')` → 绘画模型 ID → `assistant.settings.enableGenerateImage` 开关

### 5. 工具栏持久化

**后端**：新增 `GET/PUT /api/preferences` 路由
**前端适配层**：升级 `usePreference` 从内存 Map 到后端 API 调用

### 6. @ 提及 + 引用上下文

**后端**：话题/会话搜索 API + 消息历史 API
**前端**：接入 Tiptap Editor API 进行 Token 插入

### 7. 引用 IPC 通道

**IPC 确认**：确认 `window.electron.ipcRenderer.on` 或 nodeServer 事件监听
**通道名**：`App_QuoteToMain`

### 8. 快捷短语

**后端**：CRUD API (`/api/prompts`)
**前端适配层**：新增 `usePrompts.ts` hook

### 9. 斜杠命令

**前端**：扩展 `ToolContext['session']` 增加 `slashCommands` 字段

## 数据流转

### MCP 状态数据流
```
useMcpServers() → mcpServers: McpServer[]
useMcpRuntimeStatusMap(mcpServers) → mcpStatuses: Record<string, McpRuntimeStatus>
  ↓
McpStatusToolRuntime 组件
  ↓
launcher.registerLaunchers() → QuickPanel 列表
  ↓
用户点击 "配置 MCP 服务器" → EventEmitter → 导航到 MCP 设置页
```

### 权限模式数据流
```
useAgent(agentId) → agent.configuration.permission_mode
  ↓
PermissionModeToolRuntime 组件
  ↓
用户选择新模式 → useUpdateAgent({ permission_mode: nextMode })
  ↓
重新渲染 → 更新子菜单 active 状态
```

## 潜在技术难点

1. **usePreference 持久化升级**：当前为内存 Map，升级为后端 API 需考虑缓存策略（先读缓存，后台刷新）
2. **IPC 通道确认**：yuan-platform 是否使用 Electron IPC 或 nodeServer 需确认
3. **Tiptap Editor 集成**：@ 提及的 Token 插入需接入编辑器实例，当前 `editor: unknown` 类型需确认
4. **MCP 模式判定**：`auto`/`manual`/`disabled` 模式逻辑需与后端配置对齐