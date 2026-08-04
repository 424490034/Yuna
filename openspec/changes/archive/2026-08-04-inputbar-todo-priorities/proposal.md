## Why

Inputbar 组件目录下存在 49 处 TODO 注释，分布在 14 个功能域中，涵盖 MCP 状态展示、权限模式管理、网络搜索、图片生成、工具栏持久化、实体引用 @ 提及、引用 IPC 通道、快捷短语、斜杠命令等核心功能。这些 TODO 均为占位实现（硬编码返回值、空函数、空列表），导致相关功能不可用或行为不符合预期。当前需要系统地按优先级实现这些 TODO，使 Inputbar 的 Composer 工具系统达到可交付状态。

## What Changes

### P0 — 关键基础设施（直接影响功能可用性）

1. **MCP 状态工具接入真实数据**：替换 `mcpServers` 空数组、`mcpStatuses` 空对象、`mode` 硬编码，接入后端 MCP 服务器列表/状态 API，实现 MCP 配置页面导航
2. **权限模式工具接入真实配置**：替换 `currentMode` 硬编码、`handleSelectMode` 空函数，接入 Agent 权限模式读取/更新 API
3. **网络搜索能力检查**：替换 `canUseWebSearch`/`hasSearchBackend` 硬编码 true，实现模型兼容性检查和搜索后端可用性验证

### P1 — 用户可见功能增强

4. **图片生成 Toggle 实现**：接入 `usePreference`/`useAssistant` 读取绘画模型配置和 `enableGenerateImage` 设置，实现 toggle 逻辑
5. **工具栏固定工具持久化**：替换内存 Map 存储为后端偏好设置 API，实现跨会话持久化
6. **实体引用 @ 提及接入真实 API**：替换 `fetchReferenceHits` 空实现，接入话题/会话搜索 API，实现 Token 插入逻辑
7. **实体引用上下文消息获取**：替换 `fetchEntityReferencePromptText` 占位文本，接入话题/会话消息查询 API
8. **引用 IPC 通道接入**：替换 IPC 监听/取消注册为空函数，接入真实 IPC 通道

### P2 — 体验提升

9. **快捷短语从后端获取**：替换 `phrases` 空列表，接入快捷短语 CRUD API
10. **斜杠命令动态获取**：替换硬编码命令列表，支持从 Agent 运行时动态获取
11. **知识库类型导入**：替换本地接口定义为共享类型导入

### P3 — 低优先级清理

12. **Toast 错误提示接入**：实现 `showModelRequiredToast` 函数
13. **后端 Provider 系统集成预留**：待后端系统就绪后替换 `useProvider` 简化版
14. **消息历史文本提取实现**：实现 `getComposerHistoryText` 函数

## Capabilities

### New Capabilities

- `mcp-status-connection`: MCP 服务器状态展示与配置入口功能
- `permission-mode-config`: Agent 权限模式读取与切换功能
- `web-search-capability`: 模型网络搜索能力检查与搜索引擎后端验证
- `image-generation-toggle`: 绘画模型配置读取与图片生成开关切换
- `toolbar-pinned-tools-persistence`: 工具栏固定工具偏好设置的持久化存储
- `entity-reference-mention`: @ 提及实体搜索与引用 Token 插入
- `entity-reference-context`: 引用实体的消息历史获取与上下文构建
- `quote-ipc-channel`: 主进程选中文本引用 IPC 通道
- `quick-phrases-backend`: 快捷短语后端 CRUD 集成
- `slash-commands-dynamic`: Agent 斜杠命令动态获取

### Modified Capabilities

<!-- 无现有 spec 需要修改 -->

## Impact

- **前端**：`src/renderer/src/components/ai/shared/Messages/Inputbar/composer/` 下的工具定义文件、运行时组件、适配层 hooks
- **后端**：`src/main/utils/aiRuntime/` 下的 MCP 管理、Agent 配置、偏好设置、快捷短语、话题/会话等 API 路由
- **类型系统**：`composer/adapter/types.ts` 需扩展 `AdapterModel` 增加 `supportsWebSearch` 等字段
- **数据流**：适配层 `usePreference` 需从内存 Map 升级为后端 API 持久化；`useAssistant` 的 `updateAssistantSettings` 需实现真实持久化