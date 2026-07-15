# 03 Notepad 编辑器（MD/TXT）— 产品需求提案

## 文档信息

| 属性 | 值 |
|------|-----|
| 文档版本 | v1.0 |
| 创建日期 | 2026-07-09 |
| 状态 | 草案 |
| 关联文档 | 上级: 01-产品需求文档 |

## 一、需求背景

### 1.1 现状问题

Notepad 应用目前存在以下空白：

1. **TxtPage** 和 **MarkdownPage** 均为占位组件，仅显示「编辑器（待实现）」提示文字，无法编辑内容
2. **保存功能全部不可用** — 文件菜单中的保存/另存为/全部保存三项均显示「编辑器尚未开发，保存功能暂不可用」
3. **打开文件后无内容加载** — `useDocumentTabs` 的 `openFileTab` 和 `openFileSmart` 仅创建标签页并记录 `filePath`，但未读取文件内容填充到 `content` 字段
4. **缺少文件读写 IPC** — 主进程没有提供 `readFileContent` / `writeFile` 等文件读写的 IPC 通道
5. **Tab 标题不准确** — 打开已有文件后，标题未使用文件名，且未根据文件路径推断文档类型

### 1.2 目标

为 Notepad 应用实现完整的 MD 和 TXT 文件编辑能力，支持：

- **文件读取**：打开文件时读取内容到编辑器
- **文本编辑**：纯文本（TXT）和 Markdown 的编辑界面
- **文件保存**：保存、另存为、全部保存
- **文件管理**：对导入文件的修改和保存，以及基本的增删改查

### 1.3 技术约束

- 本项目为 Electron + React + TypeScript 应用
- 渲染进程与主进程通信优先采用 nodeServer(api) 方式
- IPC 通信已存在 `IpcMainKey` 枚举和 `ipcRendererInvoke` 基础设施
- 标签页管理已通过 `useDocumentTabs` hook 实现，包含 `updateTabContent` / `markTabSaved` 等方法

## 二、用户故事

### US-1: 打开并编辑 TXT 文件

> 作为 Notepad 用户
> 我想要在 Notepad 中打开 *.txt 文件并编辑内容
> 以便查看和修改纯文本文档

#### 验收标准（AC）

- [ ] **场景：打开 TXT 文件**
  - 前提：在文件菜单中选择「打开」，选择一个 .txt 文件
  - 当：文件选择对话框确认后
  - 那么：标签页标题显示文件名，内容区域显示文件文本内容
- [ ] **场景：编辑 TXT 内容**
  - 前提：已打开一个 TXT 标签页
  - 当：在编辑器区域输入/修改文本
  - 那么：标签页标记为「未保存」状态（显示脏标记）

### US-2: 打开并编辑 Markdown 文件

> 作为 Notepad 用户
> 我想要在 Notepad 中打开 *.md 文件并编辑内容
> 以便查看和修改 Markdown 文档

#### 验收标准（AC）

- [ ] **场景：打开 Markdown 文件**
  - 前提：在文件菜单中选择「打开」，选择一个 .md 文件
  - 当：文件选择对话框确认后
  - 那么：标签页标题显示文件名，内容区域显示文件 Markdown 文本内容
- [ ] **场景：编辑 Markdown 内容**
  - 前提：已打开一个 Markdown 标签页
  - 当：在编辑器区域输入/修改文本
  - 那么：标签页标记为「未保存」状态（显示脏标记）

### US-3: 保存文件

> 作为 Notepad 用户
> 我想要保存当前编辑的文件
> 以便持久化修改内容

#### 验收标准（AC）

- [ ] **场景：保存已有路径文件**
  - 前提：当前标签页有关联的 `filePath`（从打开操作获得）
  - 当：点击「保存」菜单项或快捷键 Ctrl+S
  - 那么：内容写入原文件路径，脏标记清除
- [ ] **场景：保存新文件**
  - 前提：当前标签页无关联 `filePath`（新建的文件）
  - 当：点击「保存」菜单项
  - 那么：弹出保存对话框让用户选择路径和文件名，保存后脏标记清除，标签页标题更新

### US-4: 另存为

> 作为 Notepad 用户
> 我想要将当前文件另存到其他位置
> 以便创建文件的副本

#### 验收标准（AC）

- [ ] **场景：另存为**
  - 前提：当前标签页有内容
  - 当：点击「另存为」菜单项
  - 那么：弹出保存对话框，保存后脏标记清除，标签页关联到新文件路径

### US-5: 全部保存

> 作为 Notepad 用户
> 我想要一键保存所有已修改的文件
> 以便快速批量保存

#### 验收标准（AC）

- [ ] **场景：全部保存**
  - 前提：存在多个脏标签页（有未保存修改）
  - 当：点击「全部保存」菜单项
  - 那么：每个有文件路径的脏标签页自动保存，无文件路径的标签页弹出保存对话框

### US-6: 新建 TXT / Markdown 文件

> 作为 Notepad 用户
> 我想要新建一个空白文本文档或 Markdown 文档
> 以便从零开始创作

#### 验收标准（AC）

- [ ] **场景：新建 TXT**
  - 前提：Notepad 窗口已打开
  - 当：点击「文件 → 新建 → 文本文件」
  - 那么：新建一个标题为「无标题」的 TXT 空白标签页
- [ ] **场景：新建 Markdown**
  - 前提：Notepad 窗口已打开
  - 当：点击「文件 → 新建 → Markdown」
  - 那么：新建一个标题为「未命名.md」的 Markdown 空白标签页

## 三、需求追问

### 3.1 输入边界

- 用户可能的异常输入有哪些？→ 用户可能打开超大文件（>10MB），编辑器需要做截断或分片处理；用户可能打开二进制文件（.exe/.png等），应根据文件扩展名限制或显示警告
- 空数据/超大数据如何处理？→ 空文件正常显示空白编辑器；超大文件建议限制 10MB，超出时提示用户

### 3.2 输出格式

- 成功输出的数据结构是什么？→ `readFile` IPC 返回 `{ success: true, content: string, encoding: string }`；`writeFile` 返回 `{ success: true }`
- 失败时的错误码和提示是什么？→ 文件不存在返回 `{ success: false, error: 'FILE_NOT_FOUND' }`，无权限返回 `{ success: false, error: 'PERMISSION_DENIED' }`

### 3.3 并发与竞态

- 多用户/多窗口同时操作会冲突吗？→ 单用户单窗口操作，无需考虑多用户并发；但 Electron 可能同时打开多个 Notepad 窗口修改同一文件，保存时可能出现竞态。本期不处理，由操作系统文件锁机制兜底
- 是否需要防重/幂等？→ 保存操作天然幂等，无需额外处理

### 3.4 依赖与影响

- 依赖哪些外部接口/模块？它们稳定吗？→ 依赖主进程 `fs.readFile` / `fs.writeFile`（Electron 内置，稳定），依赖 `dialog.showSaveDialog`（Electron API，稳定）
- 会影响哪些现有功能？→ 不影响现有功能，仅替换占位组件；标签页管理 hook 的 `openFileTab` 需扩展以支持读文件

### 3.5 降级方案

- 外部依赖不可用时如何降级？→ 文件读写依赖操作系统文件系统，如不可用则 Electron 应用整体无法运行，不考虑降级
- 是否需要 feature flag 灰度？→ 不需要，Notepad 编辑器为新开发功能，直接替换占位组件

## 四、技术分析

### 4.1 当前代码状态

| 模块 | 状态 | 说明 |
|------|------|------|
| `TxtPage` | 占位组件 | 仅显示「TXT 编辑器（待实现）」 |
| `MarkdownPage` | 占位组件 | 仅显示「MARKDOWN 编辑器（待实现）」 |
| `useDocumentTabs` | 已实现 | 含 create/switch/close/updateTabContent/markTabSaved/openFileTab/openFileSmart |
| `NotepadTab` 类型 | 已定义 | 含 id/title/type/content/filePath/isDirty 字段 |
| 文件菜单 | 已实现 | save/save-as/save-all 调用 stub（显示 info 消息） |
| 主进程 IPC | `OpenFile` 存在但仅调用 `shell.openPath` 打开系统默认应用 | 缺少文件内容读取/写入 IPC |
| `openSeleteFile` | 已实现 | 选择文件对话框，返回路径 |
| `openFile` IPC | 存在但语义不符 | 不是"读取文件内容"，而是"用系统默认应用打开" |

### 4.2 需要新增的 IPC 通道

需要在主进程 `src/main/ipcRenderer/index.tsx` 中新增：

1. **`read-file`** — 读取文件内容，返回 `{ success: true, content: string }` 或 `{ success: false, error: string }`
2. **`write-file`** — 写入文件内容，接收 `{ filePath: string, content: string }`，返回 `{ success: true }` 或 `{ success: false, error: string }`
3. **`show-save-dialog`** — 显示保存对话框（或复用已有 `OpenFileDialog` 但改为保存模式）

### 4.3 保存逻辑

- **保存（Save）**：如果 `tab.filePath` 存在 → 调用 `write-file` IPC 覆写；如果不存在 → 调用 `show-save-dialog` → 获取路径 → 写文件 → 调用 `markTabSaved(tabId, filePath)`
- **另存为（Save As）**：始终调用 `show-save-dialog` → 获取路径 → 写文件 → 调用 `markTabSaved(tabId, filePath)`
- **全部保存（Save All）**：遍历所有 `isDirty === true` 的标签页，对每个标签页执行保存逻辑

### 4.4 编辑器实现

- **TxtPage**：使用 `<textarea>` 实现纯文本编辑，支持基本快捷键（Ctrl+S 等）
- **MarkdownPage**：使用 `<textarea>` 实现 Markdown 编辑，后续可扩展预览功能（本期先做纯文本编辑，保证基本可用）
- 编辑器内容变化时调用 `updateTabContent(tabId, content)` 更新 hook 状态

### 4.5 文件打开流程调整

当前 `openFileTab` 和 `openFileSmart` 仅创建标签页不读取内容。需要调整为：

1. 选择文件后获取 `filePath`
2. 调用 `read-file` IPC 读取文件内容
3. 创建标签页时传入 `content` 字段
4. 或先创建标签页，再异步填充 content

## 五、功能范围

### 5.1 本期实现

| 功能 | 描述 | 优先级 |
|------|------|--------|
| IPC: read-file | 主进程新增文件内容读取通道 | P0 |
| IPC: write-file | 主进程新增文件写入通道 | P0 |
| TxtPage 编辑器 | textarea 实现纯文本编辑，内容同步到 tab.content | P0 |
| MarkdownPage 编辑器 | textarea 实现 Markdown 编辑，内容同步到 tab.content | P0 |
| 保存功能 | 保存/另存为/全部保存菜单功能实现 | P0 |
| 打开文件读内容 | 打开文件时读取内容到编辑器 | P0 |
| 内容修改标记 | 编辑器内容变化自动标记 isDirty | P1 |
| Ctrl+S 快捷键 | 保存快捷键绑定 | P1 |

### 5.2 本期不实现

| 功能 | 原因 |
|------|------|
| Markdown 实时预览 | 先做编辑核心功能，预览后续迭代 |
| Markdown 语法高亮 | 后续迭代 |
| 语法高亮/代码编辑 | 超出 TXT/MD 范围 |
| 文件树/侧边栏 | 后续迭代 |
| 自动保存 | 后续迭代 |
| 编码选择（UTF-8/GBK 等） | 默认 UTF-8，后续可扩展 |
| 二进制文件打开拦截 | 本期不处理，由用户自行选择 |

## 六、非功能需求

| 维度 | 要求 |
|------|------|
| 性能 | 打开文件 ≤ 500ms（10MB 以内）；编辑器输入无卡顿 |
| 安全 | 写文件使用系统对话框确认路径，防路径遍历 |
| 兼容性 | 不影响现有 Notepad 菜单、标签页、Chrome 标题栏 |
| 可维护性 | TxtPage/MarkdownPage 共享编辑器基类或通用 hook |

## 七、需求评审记录

- **评审日期**：待定
- **参与人员**：待定
- **评审结果**：待定
- **遗留问题**：待定
