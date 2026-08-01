# Tasks: Tiptap Composer Input Bar

## Phase 1 - 核心替换

- [x] T1: 安装 `@tiptap/suggestion` 依赖
- [x] T2: 创建 Composer schema 节点定义（ComposerDocument/Paragraph/Text/HardBreak/UndoRedo）
- [x] T3: 创建 Composer preset 扩展集组装函数
- [x] T4: 创建 ComposerTokenNode 自定义节点（inline atom + ReactNodeViewRenderer）
- [x] T5: 创建 token 类型定义（ComposerSerializedToken/ComposerTokenAttrs/ComposerSerializedDraft）
- [x] T6: 创建序列化/反序列化层（serializeComposerDocument / createComposerDocumentContent）
- [x] T7: 创建 tiptap 编辑器内核 hook（useComposerEditor，封装 useEditor）
- [x] T8: 重写 Inputbar.tsx - 替换 antdx Sender 为 tiptap EditorContent
- [x] T9: 迁移模型选择器到编辑器外部工具栏（保留 menuItems/models 双模式 + provider 图标）
- [x] T10: 适配联网搜索开关、推理/思考开关到新工具栏
- [x] T11: 适配 MCP 连接状态徽章到新工具栏
- [x] T12: 适配知识库选择器到新工具栏
- [x] T13: 适配 FileSupportTags 到 token 模式
- [x] T14: 适配 OCR 预处理到 token 模式
- [x] T15: 扩展 SendMessagePayload 类型以支持 tokens 字段
- [x] T16: 适配消息列表用户消息渲染（tokens 数据通过 V2ChatContent 提取 knowledgeBaseIds/references，消息列表展示纯文本）
- [x] T17: 键盘快捷键实现（Enter 发送 / Shift+Enter 换行 / 撤销重做）
- [x] T18: 主题适配 - 所有 tiptap 组件使用 CSS 变量（var(--card)/var(--text-primary) 等），禁止硬编码颜色

## Phase 2 - 高级特性

- [x] T19: 创建建议面板 suggestion extension（@tiptap/suggestion + PluginKey）
- [x] T20: 实现命令面板（/ 触发 - 快捷操作列表）
- [x] T21: 实现实体引用面板（@ 触发 - 对话引用列表，替代原模型列表选择设计）
- [x] T22: 实现知识库选择面板（# 触发 - 知识库列表选择）
- [x] T23: 创建粘贴处理（长文本转文件 token）
- [x] T24: 创建粘贴处理（图片自动保存 + 插入 file token）
- [x] T25: 创建粘贴处理（文件粘贴归一化）
- [x] T26: 创建拖拽处理（文件拖拽上传）
- [x] T27: 创建拖拽处理（文本拖拽文件路径检测）
- [x] T28: 后端 - nodeServer 文件选择端点（POST /file/select）
- [x] T29: 后端 - nodeServer 图片保存端点（POST /file/save-pasted-image）
- [x] T30: 后端 - nodeServer 临时文件创建端点（POST /file/create-temp）
- [x] T31: 后端 - nodeServer 文件元数据获取端点（POST /file/get）
- [x] T32: 后端 - nodeServer 文件上传端点（POST /file/upload）
- [x] T33: 集成测试 - 端到端输入栏功能验证（ComposerInputbar.test.tsx）