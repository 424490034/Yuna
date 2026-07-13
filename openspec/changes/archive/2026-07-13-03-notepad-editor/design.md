# 03 Notepad 编辑器（MD/TXT）— 架构设计

## 文档信息

| 属性     | 值         |
| -------- | ---------- |
| 文档版本 | v1.0       |
| 创建日期 | 2026-07-10 |
| 状态     | 草案       |

## 一、架构决策

### AD-1: 编辑器核心选型 — 使用 Monaco Editor

**决策**：选用 **Monaco Editor**（`monaco-editor`）作为 TXT 和 Markdown 的编辑器内核。

**理由**：

- 项目已安装 **`monaco-editor@0.52.2`** + **`react-monaco-editor@0.59.0`**（React wrapper），无需新增任何依赖
- 项目已有 Monaco Worker 加载体系（`src/.../openclaw/lib/monaco/loader.ts`），支持 TypeScript、JSON、CSS、HTML、**Markdown** 等语言的语法高亮
- 项目已有 `MonacoViewer` 组件实践（只读模式），可直接参考其配置模式扩展为可编辑模式
- Monaco Editor 是 VS Code 的编辑器内核，由微软维护，npm 周下载量超过 **200 万**（数据来源：npmjs.com），是业界最成熟、使用量最大的 Web 编辑器
- 原生支持语法高亮（Markdown、TXT、300+ 语言）、主题切换（亮/暗）、自动补全、折叠、搜索/替换等开箱即用
- 对比方案：
  - `<textarea>` — 功能过于原始，无法支持语法高亮、行号等基本编辑体验，后期若想升级会导致全面重写
  - `react-simple-code-editor` — 周下载量约 **20 万**，轻量但缺乏语法高亮（需手动对接 Prism），无法支持 Markdown 预览
  - `CodeMirror 6` — 周下载量约 **40 万+**，优秀但需要额外安装 `@codemirror/view`、`@codimirror/lang-markdown` 等多个分包，且与现有依赖无重叠，需新增 5+ 依赖包
  - `@uiw/react-codemirror` — 周下载量约 **30 万**，对 CodeMirror 6 的 React 封装，仍需安装语言包
  - `react-markdown` — 已安装但仅为渲染库，不能用于编辑

**约束**：

- Monaco Editor 包体积较大，但因已存在于项目中且 Worker 加载体系已配置，无额外开销
- 使用 `react-monaco-editor` 的 `MonacoEditor` 组件（非 `@monaco-editor/react`），与项目现有实践保持一致
- 仅用于 Notepad 页面，不影响全局

### AD-2: 文件 I/O 通信方式 — nodeServer API

**决策**：在 `NodeIPCServerUrl` 枚举新增 3 个路由路径，通过 nodeServer（Express API）实现文件读写和保存对话框。`ShowSaveDialog` 因为涉及 Electron 原生对话框（需要 `BrowserWindow` 句柄），回退到 IPC。

**理由**：

- 项目规范要求渲染进程与主进程通信优先采用 nodeServer 方式，仅 nodeServer 不适用时才使用 IPC（参见 AGENTS.md「进程通信」章节）
- nodeServer 已有成熟的路由注册体系（`NodeIPCServerUrl` 枚举 + `LogicStrategyPattern` + `useRequest` hook），新增 3 个路由只需添加路由路径和 handler 函数
- `ShowSaveDialog` 使用 Electron `dialog.showSaveDialog()` 需要 `BrowserWindow` 句柄，且不走 HTTP 请求体传输，适合保留为 IPC

### AD-3: 编辑器内容流 — 单向数据流

**决策**：编辑器内容变更 → `useDocumentTabs.updateTabContent` → hook 状态更新 → 页面重渲染。保存时从 `tab.content` 读取最新内容，通过 nodeServer API 写入文件。

**理由**：

- 与现有 `useDocumentTabs` 架构完全兼容，不需引入额外状态管理
- `updateTabContent` 已内置 `isDirty: true` 标记，脏标记自动同步
- 避免编辑器内部 state 与 hook state 的双向绑定复杂度

### AD-4: Markdown 预览 — Typora 式块级实时预览

**决策**：MarkdownPage 采用 **块级编辑模式**——内容按段落/标题拆分为渲染块，每个块独立在「编辑态」和「预览态」之间切换。当前编辑块显示 Monaco Editor（源码），其他块显示 ReactMarkdown 渲染结果。用户换行或移动焦点后，上一块自动切换为预览，新行进入编辑态。

**理由**：

- 参考 Typora 的「所见即所得」编辑体验——编辑时看源码，换行后看效果
- `react-markdown@10.1.0` + `remark-gfm@4.0.1` 已安装，直接复用无需新增依赖
- 项目已有现成的 Markdown 渲染组件（`Markdown.tsx` 和 `MarkdownPreview.tsx`）可直接参考
- 单页连续滚动，无分栏限制，适合长文档编辑

**约束**：

- 使用 `react-markdown` 的标准渲染模式，不扩展自定义 Markdown 语法
- 预览块使用与编辑器主题一致的颜色体系
- 每个编辑块仅一个 Monaco Editor 实例（切换块时重新挂载），避免多实例性能问题

**实现方式**：

```
MarkdownPage
├── 块 #1 [预览态]: ReactMarkdown 渲染内容
├── 块 #2 [编辑态]: Monaco Editor（language: markdown）← 当前光标
├── 块 #3 [预览态]: ReactMarkdown 渲染内容
└── 块 #4 [预览态]: ReactMarkdown 渲染内容
```

**交互流程**：

```
用户输入 `## 标题` → 按 Enter
  → 当前块提交，切换为预览态（ReactMarkdown 渲染 <h2>标题</h2>）
  → 下方新建空白块，进入编辑态
  → 新块获得焦点，Monaco Editor 重新挂载

用户点击预览块 → 切换为编辑态
  → 原编辑块（如有）先提交为预览态
  → 被点击块进入编辑态，Monaco Editor 加载该块内容
```

数据流：Monaco Editor onChange → `updateTabContent(tabId, fullContent)` → 整篇内容更新 → 各块按状态分别渲染

### AD-5: 文件编码 — 默认 UTF-8

**决策**：文件读写统一使用 UTF-8 编码。不提供编码选择 UI。

**理由**：

- 简化实现，避免编码检测复杂度
- UTF-8 是 Web 和现代编辑器的通用标准
- 编码选择可在后续迭代按需添加（如检测 BOM 头）

## 二、组件架构

```
NotepadPage
├── NotepadChrome (标题栏 + TabBar)
├── NotepadMenu (菜单栏)
└── EditorArea (活动标签页内容)
    ├── TxtPage              ← 使用 Monaco Editor（纯文本模式）[无变化]
    └── MarkdownPage         ← 块级编辑模式
        ├── 块 #N [预览态]: ReactMarkdown 渲染
        ├── 块 #M [编辑态]: Monaco Editor（language: markdown）
        └── 块 #K [预览态]: ReactMarkdown 渲染
```

- `TxtPage` 改为使用 Monaco Editor（纯文本模式），全篇幅连续编辑
- `MarkdownPage` 采用块级编辑模式：内容拆分为渲染块，每块独立在编辑/预览态切换
- 编辑态块使用 Monaco Editor，预览态块使用 ReactMarkdown
- 标签页通过 `useDocumentTabs` 获取 `activeTab.content` 作为整篇内容的数据源

## 三、API 接口设计

### 3.1 NodeIPCServerUrl 新增

| 枚举值             | URL 路径                | 请求方法 | 作用         |
| ------------------ | ----------------------- | -------- | ------------ |
| `NotepadReadFile`  | `'/notepad/read-file'`  | POST     | 读取文件内容 |
| `NotepadWriteFile` | `'/notepad/write-file'` | POST     | 写入文件内容 |

`ShowSaveDialog` 保留为 IPC（`IpcMainKey.ShowSaveDialog`），因为涉及 Electron 原生 `dialog.showSaveDialog()`，需要 `BrowserWindow` 句柄且不走 HTTP 请求体传输。

### 3.2 接口契约

#### notepad/read-file（nodeServer POST）

```typescript
// Request body: { filePath: string }
// Response body:
interface ReadFileResponse {
  success: true;
  content: string;
  // OR
  success: false;
  error: string;
}
```

#### notepad/write-file（nodeServer POST）

```typescript
// Request body: { filePath: string; content: string }
// Response body:
interface WriteFileResponse {
  success: true;
  // OR
  success: false;
  error: string;
}
```

#### show-save-dialog（IpcMainKey handle/invoke）

```typescript
// Request: { defaultPath?: string; filters?: FileFilter[] }
// Response:
interface ShowSaveDialogResult {
  success: true;
  filePath: string;
  // OR (用户取消)
  success: false;
  canceled: true;
}
```

## 四、保存逻辑

```
保存 (Save)
├── tab.filePath 存在 → write-file nodeServer API → markTabSaved(tabId)
└── tab.filePath 不存在（新建文件）→ show-save-dialog IPC → write-file nodeServer API → markTabSaved(tabId, filePath)

另存为 (Save As)
└── show-save-dialog（始终弹出）→ write-file nodeServer API → markTabSaved(tabId, filePath)

全部保存 (Save All)
└── 遍历 tabs 中 isDirty === true 的标签页 → 对每个执行保存逻辑
```

## 五、文件打开流程

```
用户选择文件 → 获取 filePath
  → nodeServer read-file API 读取内容
  → openFileTab/openFileSmart 创建标签页（携带 content）
  → 激活标签页 → DocTypePageMap 渲染对应 Page 组件
  → Page 组件读取 tab.content 初始化 Monaco Editor
```

## 六、依赖评估

| 依赖                            | 当前状态        | 操作                            |
| ------------------------------- | --------------- | ------------------------------- |
| `monaco-editor`                 | 已安装 `0.52.2` | 直接使用，Worker 加载体系已就绪 |
| `react-monaco-editor`           | 已安装 `0.59.0` | 直接使用（React wrapper）       |
| `react-markdown` + `remark-gfm` | 已安装          | 本期不新增使用，为后续预览预留  |
| `fs`（主进程）                  | Electron 内置   | 直接使用                        |
| `dialog`（主进程）              | Electron 内置   | 直接使用                        |

## 七、风险与缓解

| 风险                                   | 影响         | 缓解措施                                       |
| -------------------------------------- | ------------ | ---------------------------------------------- |
| Monaco Editor 包体积大                 | 首次加载慢   | 使用 CDN 模式（`@monaco-editor/react` loader） |
| Monaco Editor 在 Electron 中未正确配置 | 编辑器不可用 | 配置 `monaco.editor.create` 的 `language` 参数 |
| 大文件（>10MB）打开                    | 界面卡顿     | 本期设置 10MB 限制，超出提示用户               |
| 并发保存同一文件（多窗口）             | 数据覆盖     | 本期不处理，由 OS 文件锁兜底                   |
