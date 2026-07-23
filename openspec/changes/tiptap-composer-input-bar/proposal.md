## Why

当前 AI 对话输入栏基于 `@ant-design/x` 的 `Sender` + `Suggestion` + `Attachments` 组件构建，存在以下局限：文件附件以独立列表展示而非内联嵌入文本；缺少可配置的发送快捷键；无撤销/重做能力；粘贴处理依赖浏览器默认行为（长文本不自动转文件、图片不自动保存）；缺少内联建议面板（@模型 / #知识库 / /命令）。

Cherry-studio 已有成熟的 tiptap Composer 实现（轻量扩展集 + ComposerTokenNode + 序列化 + 粘贴/拖拽处理 + QuickPanel 建议面板），可作为完整参考。yuan-platform 已安装 tiptap 核心依赖（core/pm/react/starter-kit 等 12 个包），仅需补充 `@tiptap/suggestion`。

## What Changes

- **替换输入引擎**：将 `Inputbar.tsx` 从 antdx `Sender` + `Attachments` 替换为 tiptap `EditorContent`，使用轻量 Composer 扩展集（ComposerDocument/Paragraph/Text/HardBreak/UndoRedo + Placeholder + ComposerTokenNode）
- **新增 ComposerTokenNode**：自定义 tiptap inline atom 节点，在文本中内联渲染文件附件、模型引用、知识库引用等不可编辑 token
- **新增序列化/反序列化层**：`serializeComposerDocument` 将编辑器内容转为 `{ text, tokens[] }` 结构；`createComposerDocumentContent` 从快照恢复编辑器内容
- **新增粘贴处理**：长文本自动转文件附件、图片自动保存到存储目录、文件粘贴归一化
- **新增拖拽处理**：文件拖拽到输入框自动添加为附件
- **新增建议面板（QuickPanel）**：基于 `@tiptap/suggestion` 实现 `/` 命令面板、`@` 模型提及、`#` 知识库选择
- **保留现有模型选择功能**：模型选择器从 Sender footer 迁移到 tiptap 编辑器外部工具栏，保持 provider 图标、菜单项等现有交互
- **保留现有功能**：联网搜索开关、推理/思考开关、MCP 连接状态徽章、知识库选择器、OCR 预处理、FileSupportTags 智能操作标签（适配 token 模式）
- **新增后端文件存储端点**：在 nodeServer 中添加文件选择、图片保存、临时文件创建、文件元数据获取等端点
- **新增依赖**：`@tiptap/suggestion`

## Capabilities

### New Capabilities

- `tiptap-composer`: tiptap 输入栏核心能力 - 编辑器内核、token 节点、序列化、快捷键、撤销重做
- `composer-quick-panel`: 建议面板能力 - @模型 / #知识库 / /命令 的触发与选择
- `composer-paste-drag`: 粘贴与拖拽处理能力 - 长文本转文件、图片保存、文件归一化、拖拽上传
- `composer-file-storage`: 后端文件存储服务能力 - 文件选择、图片保存、临时文件、元数据查询

### Modified Capabilities

（无现有 spec 需要修改 - 输入栏此前无独立 spec）

## Impact

- **前端组件**：`src/renderer/src/components/ai/shared/Messages/Inputbar/` 完全重写，新增 composer 子模块（schema/preset/tokenNode/draft/paste/quickPanel）
- **前端类型**：`types.ts` 中 `SendMessagePayload` 扩展以支持 `tokens` 字段；新增 `ComposerDraftToken`、`ComposerSerializedDraft` 等类型
- **后端服务**：`src/main/utils/nodeServer/server/` 新增文件存储相关路由和 handler
- **依赖**：新增 `@tiptap/suggestion`（其余 tiptap 包已安装）
- **消息渲染**：消息列表的用户消息需支持从 `ComposerMessageSnapshot` 恢复 token 显示
- **现有功能兼容**：模型选择、联网搜索、推理开关、MCP 徽章、知识库选择器、OCR 预处理、FileSupportTags 均需适配新架构
