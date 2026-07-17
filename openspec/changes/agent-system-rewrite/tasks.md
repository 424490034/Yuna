## 任务清单（7 阶段 / 对齐 cherry-studio）

### 阶段一：数据层重构（P0）

- [ ] 1.1 重构 `AgentConfig` 类型（23 字段对齐）
  - 文件：`src/main/utils/aiRuntime/agents/subagents/types.ts`
  - 新增：`avatar`、`description`、`planModelRef`、`smallModelRef`、`permissionMode`、`heartbeatEnabled`、`heartbeatInterval`、`disabledTools`、`mcps`、`envVars`、`maxTurns`、`callableAsSubagent`、`apiCallable`
  - 移除：`allowedCallers`、`tools`、`mcpServers`、`mcpMode`
  - 更新 `CreateCustomAgentParams`、`UpdateCustomAgentParams`

- [ ] 1.2 更新持久化层 + 字段迁移
  - 文件：`src/main/utils/aiRuntime/agents/subagents/subagentPersistence.ts`
  - 读取旧数据时迁移：`allowedCallers` → `callableAsSubagent`、`tools` → `disabledTools`（反转）、`mcpServers+mcpMode` → `mcps`
  - 默认值补齐：`avatar='🤖'`、`callableAsSubagent=true`、`apiCallable=false`

- [ ] 1.3 新增内置 Agent 编辑覆盖层
  - 新文件：`src/main/utils/aiRuntime/agents/subagents/builtinOverride.ts`
  - 存储：`userData/builtinAgentOverrides.json`
  - API：`getOverride(id)`、`setOverride(id, patch)`、`clearOverride(id)`、`getMergedConfig(id)`

### 阶段二：调度链路修复（P0）

- [ ] 2.1 修复 SubagentRegistry 竞态 + 过滤逻辑
  - 文件：`src/main/utils/aiRuntime/agents/subagents/SubagentRegistry.ts`
  - `resolveCallableSubagents()` 按 `callableAsSubagent=true` 过滤（替代 allowedCallers）
  - 新增 `preload()` 方法，应用启动时调用

- [ ] 2.2 注入 SystemAiAgent 调度能力
  - 文件：`src/main/utils/aiRuntime/agents/SystemAiAgent.ts`
  - 注入 `spawn_subagent` 工具 + 调度提示词

- [ ] 2.3 注入 WallpaperAiAgent / DesktopAiAgent 调度能力
  - 文件：`WallpaperAiAgent.ts`、`DesktopAiAgent.ts`

- [ ] 2.4 更新 SpawnSubagentTool 调用逻辑
  - 文件：`src/main/ai/tools/builtins/SpawnSubagentTool.ts`
  - 权限校验：`config.callableAsSubagent === true`
  - 工具继承：按 `disabledTools` 黑名单裁剪（替代白名单）

### 阶段三：流式执行改造（P0）

- [ ] 3.1 新增 SSE 流式事件端点
  - 新文件：`src/main/utils/nodeServer/server/ai/subagent/streamEvents.ts`
  - 端点：`POST /ai/subagent/stream-events`
  - 接收 partId，订阅 streamEvent 流

- [ ] 3.2 改造 subagentRunner 为流式输出
  - 文件：`src/main/utils/aiRuntime/agents/subagents/subagentRunner.ts`
  - fullStream 循环实时推送：text-delta、tool-call-streaming、tool-result、finish
  - 保留完成后聚合返回（兼容 tool-result 解析）

- [ ] 3.3 注册 SSE 路由
  - 文件：`router/ai/subagent.ts`、`consts/router.ts`
  - 新增 `SubagentStreamEvents` URL 枚举

### 阶段四：AgentManager UI 重构（P0）

- [ ] 4.1 重构主页面为 Tabs 布局
  - 文件：`AgentManager/index.tsx`
  - 参考 McpManager：用户 Agent Tab + 内置 Agent Tab
  - 搜索框 + 过滤栏

- [ ] 4.2 新增 4-Tab 配置界面组件
  - 新文件：`AgentManager/components/AgentEditDialog/` 目录
  - `BasicTab.tsx`：avatar/name/description/模型配置/能力标志/权限模式/心跳
  - `PromptTab.tsx`：systemPrompt/whenToCall/记忆配置
  - `ToolsTab.tsx`：工具黑名单（分类网格）+ MCP 服务网格
  - `AdvancedTab.tsx`：envVars/maxTurns
  - `AgentEditDialog.tsx`：Tab 容器

- [ ] 4.3 更新 AgentCard 组件
  - 文件：`BuiltinAgentCard.tsx`、`CustomAgentCard.tsx`
  - 显示 avatar、能力标签（callableAsSubagent/apiCallable）
  - BuiltinAgentCard 移除禁用开关，增加编辑按钮

- [ ] 4.4 更新模型选择器
  - 接入实际模型列表 API（需确认现有模型列表接口）
  - 支持主模型/规划模型/小模型三选

- [ ] 4.5 更新 nodeServer handler 字段
  - 目录：`src/main/utils/nodeServer/server/ai/subagent/`
  - create/update 接收 23 字段
  - 新增 `updateBuiltin` handler

- [ ] 4.6 更新前端 API hook
  - 文件：`src/renderer/src/apis/aiRuntime/subagent.ts`
  - 类型对齐 + 新增 `useSubagentUpdateBuiltin`、`useSubagentStreamEvents`

### 阶段五：核心工具渲染器（P1）

- [ ] 5.1 新增 AgentExecutionTimeline 顶层组件
  - 新目录：`components/ai/shared/Messages/components/AgentExecutionTimeline/`
  - 聚合同轮所有子 Agent 调用
  - 订阅 SSE 流实时更新
  - 顶部状态汇总（X/Y 已完成）

- [ ] 5.2 新增 AgentTaskCard 子组件
  - 单个子 Agent 卡片：状态指示器 + 任务描述 + 展开详情
  - 实时 token 渲染（流式输出）

- [ ] 5.3 新增辅助组件
  - `AgentToolCallCard.tsx`：通用工具调用外壳
  - `AgentToolDisclosure.tsx`：折叠展开容器
  - `AgentFileDiffView.tsx`：文件 diff 渲染（支持 split/unified 模式）
  - `TerminalOutput.tsx`：终端色化输出

- [ ] 5.4 实现核心工具渲染器
  - `AgentToolRenderer.tsx`：子 Agent 标题 + 描述 + 展开流程
  - `TaskToolRenderer.tsx`：任务状态（pending/in_progress/completed）
  - `ReportArtifactsRenderer.tsx`：产出物文件卡片列表
  - `BashToolRenderer.tsx`：命令 + 终端输出（更新现有）
  - `ReadToolRenderer.tsx`：文件路径 + 内容预览
  - `WriteToolRenderer.tsx`：文件路径 + diff 视图
  - `EditToolRenderer.tsx`：文件路径 + old/new diff

- [ ] 5.5 重写 SubagentBlock 为 AgentExecutionTimeline 适配器
  - 文件：`SubagentBlock.tsx`
  - 保留 `parseSubagentPart` 导出（向后兼容）
  - 渲染层切换为 AgentExecutionTimeline

### 阶段六：搜索类 + 高级工具渲染器（P1-P2）

- [ ] 6.1 实现搜索类工具渲染器
  - `GlobToolRenderer.tsx`、`GrepToolRenderer.tsx`
  - `WebSearchToolRenderer.tsx`、`WebFetchToolRenderer.tsx`
  - `SearchToolRenderer.tsx`（更新现有）

- [ ] 6.2 实现高级工具渲染器
  - `MultiEditToolRenderer.tsx`、`NotebookEditToolRenderer.tsx`
  - `ExitPlanModeToolRenderer.tsx`、`SkillToolRenderer.tsx`（更新现有）

- [ ] 6.3 新增 Status 面板组件
  - `AgentStatusPanel.tsx`：任务列表 + 产出物 + 上下文用量
  - 嵌入对话界面（非独立右侧）

### 阶段七：测试与验收

- [ ] 7.1 更新 AgentEditDialog 测试
  - 覆盖 23 字段、4-Tab 切换、内置/用户差异

- [ ] 7.2 新增 AgentExecutionTimeline 测试
  - SSE 流模拟、多任务并行、状态更新

- [ ] 7.3 手动验收清单
  - AgentManager Tabs 切换正常
  - 内置 Agent 可编辑、不可删除
  - 4-Tab 配置完整（Basic/Prompt/Tools/Advanced）
  - 能力标志（callableAsSubagent/apiCallable）正确
  - 主聊天能触发子智能体（SystemAiAgent 链路）
  - 子智能体执行实时流式输出
  - 多子智能体并行调用时间线展示
  - 工具渲染器正确展示（Bash/File/Diff/Search）
  - 产出物文件卡片展示
  - Status 面板显示任务进度
