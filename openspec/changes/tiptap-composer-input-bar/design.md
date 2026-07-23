# Design: Tiptap Composer Input Bar

## 架构决策

### 1. 编辑器内核：轻量 Composer 扩展集

采用 cherry-studio 的轻量扩展策略，仅包含最小节点集：

- `ComposerDocument` (doc, topNode, content: block+)
- `ComposerParagraph` (paragraph, group: block, content: inline*)
- `ComposerText` (text, group: inline)
- `ComposerHardBreak` (hardBreak, inline, linebreakReplacement: true) - Enter 插入 `\n` 而非新段落，保持单段落模型
- `ComposerUndoRedo` - 基于 `@tiptap/pm/history`，100 步深度，500ms 分组延迟
- `Placeholder` - 自定义占位符扩展
- `ComposerTokenNode` - 自定义 inline atom 节点
- `ComposerSuggestionExtension` - 基于 `@tiptap/suggestion` 的建议面板

**单段落模型**：编辑器始终只有一个段落，内部通过 hardBreak 换行。这使得序列化/反序列化更简单，token 的 textOffset 定位更精确。

### 2. ComposerTokenNode：内联 Token 节点

- tiptap `Node.create({ name: 'composerToken', inline: true, group: 'inline', atom: true })`
- 通过 `ReactNodeViewRenderer` 渲染为 `<span contentEditable={false}>`
- 属性：`id`、`kind`、`label`、`icon`、`description`、`promptText`、`payload`
- `renderText()` 返回 `promptText`，序列化时输出实际文本
- 支持 Backspace/Delete 删除
- Token 类型：`file`、`model`、`knowledge`、`command`、`reference`

### 3. 序列化/反序列化

**序列化** `serializeComposerDocument(editor)`:
- 遍历 JSONContent 树，文本 + hardBreak 拼接为纯文本字符串
- 记录每个 token 的 `textOffset`（在文本中的位置）和 `index`
- 输出 `{ text: string, tokens: ComposerSerializedToken[] }`

**反序列化** `createComposerDocumentContent(text, snapshot?)`:
- 从 `ComposerMessageSnapshot` 恢复编辑器内容
- 按 textOffset 排序 tokens，在文本中插入 token 节点
- 仅恢复非 promptVariable 的 token 类型

### 4. 模型选择保留策略

模型选择器从 antdx Sender 的 footer 迁移到 tiptap 编辑器外部工具栏：

- 保持现有的 `menuItems`（预构建菜单项，带 provider 图标）和 `models`（动态构建）双模式
- 保持 `getModelIconPath` provider 图标获取逻辑
- 保持暗色主题 `invert(1)` 适配
- 位置：编辑器下方工具栏，与联网搜索、推理开关、MCP 徽章、知识库选择器同行

### 5. 建议面板（QuickPanel）

基于 `@tiptap/suggestion` 实现：

- `/` 触发命令面板（快捷操作）
- `@` 触发模型提及（模型切换）
- `#` 触发知识库选择
- 面板通过 `Suggestion` 插件 + `PluginKey` 管理
- 浮动面板使用 antd `Popover` 或自定义浮动层

### 6. 粘贴处理

- 短文本 -> 走默认 tiptap 粘贴行为
- 长文本（> 阈值）-> 创建临时文件，添加为 file token
- 图片文件 -> 通过 nodeServer 保存到存储目录，插入 file token
- 其他文件 -> 检查扩展名，获取元数据，添加为 file token

### 7. 拖拽处理

- 文件拖拽 -> 获取文件列表，过滤支持的类型，添加为 file token
- 文本拖拽 -> 检测是否为文件路径，是则添加为附件，否则插入文本

### 8. 后端文件存储（nodeServer）

在 nodeServer 中新增文件存储路由：

| 端点 | 功能 |
|------|------|
| `POST /file/select` | 打开系统文件选择对话框 |
| `POST /file/save-pasted-image` | 保存粘贴的图片到存储目录 |
| `POST /file/create-temp` | 创建临时文件路径 |
| `POST /file/get` | 获取文件元数据 |
| `POST /file/upload` | 上传文件到存储目录（含去重） |

遵循 nodeServer 的 `NodeIPCServerUrl` 枚举 + `LogicStrategyPattern` 注册模式。

### 9. 数据流

```
用户输入 (tiptap editor)
  ↓ serializeComposerDocument
{ text, tokens[] }
  ↓ 组装为 SendMessagePayload
onSubmit(payload)
  ↓ ChatTransport
后端 AI 服务
```

### 10. 主题适配（AI Shared Theme）

tiptap Composer 的所有视觉元素必须适配 AI Shared 主题系统，使用 CSS 变量获取颜色：

**主题机制**：
- `AiSharedThemeProvider` 维护局部主题状态（`Theme.Dark` / `Theme.White`）
- `UnifiedAiChatPanel` 通过 inline style 在 `PanelWrapper` 上注入 CSS 变量（完整 `hsl()` 格式）
- 子组件通过 `var(--xxx)` 消费，**不使用** `hsl(var(--xxx))` 双重包裹

**可用 CSS 变量**：

| 分类 | 变量名 | 用途 |
|------|--------|------|
| 基础色 | `--background`, `--foreground`, `--card`, `--white` | 编辑器背景/前景/卡片 |
| 文本色 | `--text-primary`, `--text-desc`, `--text-secondary`, `--text-gray` | 编辑器文本/token 标签 |
| 主色系 | `--primary`, `--primary-light`, `--primary-alpha`, `--text-on-primary` | 选中态/按钮/链接 |
| 边框色 | `--border-color`, `--border-color-two` | 编辑器边框/token 边框 |
| 背景层级 | `--background-secondary`, `--layout-background` | 工具栏背景 |
| 状态色 | `--error` | 错误提示 |
| 透明色阶 | `--edge-white-alpha-*` | 悬浮/半透明效果 |

**适配要点**：
- 编辑器内容区背景使用 `var(--card)`，文本使用 `var(--text-primary)`
- Placeholder 文字使用 `var(--text-secondary)`
- Token 节点背景使用 `var(--primary-alpha)`，边框使用 `var(--border-color)`，标签文本使用 `var(--text-primary)`
- QuickPanel 浮动面板背景使用 `var(--card)`，边框使用 `var(--border-color)`，悬停项使用 `var(--background-secondary)`
- 工具栏背景使用 `var(--card)`，按钮图标使用 `var(--text-secondary)`，激活态使用 `var(--primary)`
- JS 层面的主题感知（如 provider 图标 invert）继续使用 `useAiSharedThemeContext()` + `isDark` 判断
- 所有 styled-components 中使用 `var(--xxx)`，禁止硬编码颜色值

### 11. 分阶段实施策略

**Phase 1 - 核心替换**：
- tiptap 编辑器内核 + ComposerTokenNode
- 序列化/反序列化
- 模型选择器迁移
- 现有功能适配（联网搜索、推理开关、MCP 徽章、知识库选择器、OCR、FileSupportTags）

**Phase 2 - 高级特性**：
- 建议面板（@模型 / #知识库 / /命令）
- 粘贴处理（长文本转文件、图片保存、文件归一化）
- 拖拽处理
- 后端文件存储服务

## 方案选型

| 决策点 | 选择 | 理由 |
|--------|------|------|
| 编辑器框架 | tiptap 3.x | 已安装核心依赖，cherry-studio 有成熟参考 |
| 扩展策略 | 轻量 Composer 扩展集 | 输入栏不需要完整富文本（表格、代码块等） |
| 段落模型 | 单段落 + hardBreak | 序列化简单，token 定位精确 |
| Token 渲染 | ReactNodeViewRenderer | 支持 React 组件渲染，灵活定制 |
| 建议面板 | @tiptap/suggestion | tiptap 官方方案，与编辑器深度集成 |
| 文件存储 | nodeServer (Express API) | 遵循项目 nodeServer 架构规范 |
| 模型选择位置 | 编辑器外部工具栏 | 保留现有交互，不嵌入编辑器内部 |
