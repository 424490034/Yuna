# ide yuna 编辑器区域 VS Code 1:1 对齐 — 总体设计

> 目标：编辑器区域全套 UI 与交互 1:1 对齐 VS Code（1.138.0，基准源码 `d:\code\vscode-main`），做到 VS Code 用户零学习成本切换。
> 范围包含两大主线：①扩展宿主↔编辑器完整同步链路（`vscode.window` 编辑器 API 全家可用）；②编辑器全套 UI（分组交互、tab 全集、面包屑、活动栏/侧栏视图体系、扩展视图 UI、底部面板、辅助侧栏）。
> 允许的唯一差异是主题色适配（`--void-*` 令牌）；尺寸/间距/文案/交互/视觉一律取 VS Code 原值。

---

## 一、范围总览

### 1.1 六大工作域

| 域 | 内容 | 规范文档 |
|---|---|---|
| A | 编辑器实例桥 + 文档同步契约（扩展感知编辑器） | [01-editor-bridge-and-sync.md](./01-editor-bridge-and-sync.md) |
| B | 编辑器分组模型与交互全集 | [02-editor-groups.md](./02-editor-groups.md) |
| C | Tab 交互全集（多选/拖拽/sticky/badge/滚轮） | [03-editor-tabs.md](./03-editor-tabs.md) |
| D | 面包屑 | [04-breadcrumbs.md](./04-breadcrumbs.md) |
| E | 活动栏 + 侧栏视图体系 + 扩展视图 UI | [05-activitybar-sidebar-extensions-view.md](./05-activitybar-sidebar-extensions-view.md) |
| F | 底部面板通用化 + 辅助侧栏通用化 + 拖出窗口 | [06-panel-auxbar-dragout.md](./06-panel-auxbar-dragout.md) |

### 1.2 设计原则（全篇统一）

1. **基准锚点**：所有 VS Code 行为规范引用 `d:\code\vscode-main`（1.138.0）源码路径 + 行号，实现时按锚点 grep 精确语义与 NLS 文案原文。
2. **monaco-vscode 复用优先**：项目已整体切到 `@codingame/monaco-vscode-*` 37.3.3 单实例，官方服务（mainThreadDocuments/mainThreadEditors/diagnostics/TextMate）能通的一律走官方链路，不自造第二来源。
3. **模型同源**：IDE 编辑器与扩展宿主共享同一套 standalone 服务集合，模型/诊断/language provider 已同源；本计划补齐的是「编辑器实例层」与「文档生命周期契约」。
4. **纯函数 TDD**：可提纯的逻辑（模型/投影/差分/命中算法）一律纯函数 + jest 同域 `__tests__/` 先测后码；UI 组件层配 smoke 测试。
5. **yuna 主题一致性**：新增样式一律 `--void-*` 令牌 + 既有共享类范式（`ref-editor-*`），禁止硬编码视觉值；明暗双主题实机核对。
6. **每文件 ≤250 行**、中文注释（代码前一行）、useCallback/useMemo 强制、无 any。

### 1.3 交互一致与搬运一致（核心原则）

> 本计划的核心验收标准：功能完成后，与 VS Code 的**交互行为**和**实现搬运**两边基本一致——不是「形似」，而是「神似」。用户操作序列相同、结果相同、时序相同。

**交互一致（行为层五要素）**：

1. **事件顺序一致**：官方的推送时序必须复现。典型锚点：内容变更先于 selection/options 推送的乱序保护（`mainThreadEditor.ts:283-297` isCaughtUpWithContentChanges）；delta 先推 ext host 后挂本地监听（`mainThreadDocumentsAndEditors.ts:364-374`）。桥接层不得改变这些顺序。
2. **焦点与激活语义一致**：active editor 全局唯一、关闭后焦点落点（MRU 优先）、组激活栈行为与官方一致。
3. **边界行为一致**：拖拽防误触（光标未出窗口不开新窗）、applyEdit 版本乐观锁失败静默拒绝、sticky 边界拖拽自动增减索引、空组行为等全部按官方语义，不得自造宽容逻辑。
4. **参数值一致**：节流/超时/阈值一律取官方原值——滚轮切换 150ms 节流、拖拽悬停切换 1500ms（DRAG_OVER_OPEN_TAB_THRESHOLD）、onWillSave 参与 1500ms 熔断、tab sizing 120/80/38px、面包屑常驻 22px 等。
5. **输入语义一致**：修饰键行为（Win/Linux：Ctrl 拖=复制、Alt 按住反转 split/关闭钮变 Close Others）、中键/双击/滚轮/键盘导航对齐官方默认配置。

**搬运一致（实现层四策略）**：

| 策略 | 适用 | 要求 |
|---|---|---|
| **官方复用** | monaco-vscode 服务集合已覆盖的同步逻辑（mainThreadDocuments/Editors/BulkEdits/Diagnostics） | 直接复用官方实现，桥接层只做「IDE 实例/事件 → 官方服务输入」投影；**禁止重写官方同步逻辑、禁止第二来源** |
| **移植** | 可提纯的纯逻辑（模型规则/状态机/命中算法/差分/投影/序列化） | 从 vscode-main 对应文件移植核心逻辑，保持相同的数据结构语义与算法参数；形态可由官方 TS 类+事件流改为 yuna 纯函数+hook，但语义/参数/边界必须逐一对应 |
| **参考重写** | 视图层（DOM 结构/菜单/样式） | React 重写，DOM 结构、尺寸、间距、文案取官方原值（文案用官方 NLS 原文/中文包语义）；菜单项分组与 when 条件语义对齐 |
| **桥接** | IDE 既有自研链路与官方服务的接缝 | 只写投影/适配代码（如 activeEditorProjection、resolveIdeCodeEditor），投影函数纯函数化 + TDD，保证可断言「与官方语义一致」 |

**验收方式**：每域验收清单中行为项须与 VS Code 实机行为**逐条对照**（同操作序列→同结果），对照结论以「行为对照记录」随分支验收说明归档；对不齐的行为项按缺陷处理，不得以「自研风格」豁免。

---

## 二、现状结论（调研已确认）

### 2.1 已打通（不动，作为地基）

- monaco-vscode 单实例 + `initialize()` 服务 override 挂载（`extHostEntry.ts:426-452`），模型与官方 IModelService 同源。
- 扩展宿主：Node 子进程（`extNodeProcessHost.ts` + 主进程 `extHostNodeProcess.ts`）+ Worker 双宿主，桌面语义分派。
- 诊断 markers、TextMate 引擎、主题桥、语言 provider 命中、激活链（onLanguage/onCommand/*）、注册表免重载同步（`extHostRegistrySync.ts`）。

### 2.2 核心缺口（本计划全部补齐）

| 编号 | 缺口 | 域 |
|---|---|---|
| K1 | `getEditorServiceOverride(() => Promise.resolve(undefined))`（extHostEntry.ts:439）→ `vscode.window` 编辑器 API 全家不可用 | A |
| K2 | 文档生命周期契约缺失：save/didSave/onWillSave 不发官方事件；模型常驻（keepCurrentModel）导致文档集合 ≠ 用户感知的打开编辑器 | A |
| K3 | applyEdit/WorkspaceEdit 未打开文件无法落盘 | A |
| K4 | 拖拽四方向 overlay、插入竖线、双击 pin、脏点替代关闭钮、滚轮切 tab、Ctrl+Tab 预览 overlay、sticky tab、tab badge、多选 | B/C |
| K5 | 面包屑缺文件图标段/浮层图标/reveal 跟随 | D |
| K6 | 活动栏无 badge（SCM/问题/扩展角标）、扩展视图列表项缺图标/安装量/评分/蓝勾/齿轮菜单 | E |
| K7 | 底部面板仅 terminal/debug，无 Problems/Output 通用面板；辅助侧栏为 Agent 专属，扩展视图容器无处停靠；拖出窗口未实现 | F |

---

## 三、总体架构决策（已与用户确认）

| 决策点 | 结论 |
|---|---|
| 文档形态 | 专项目录 `docs/ide-yuna-editor-vscode-parity/` 多文档（本文 + 6 域规范 + 分支计划） |
| 三大重型能力（拖出窗口/通用面板/辅助侧栏通用化） | **全部纳入本期** |
| 扩展视图市场数据（安装量/评分/蓝勾） | **UI 全对齐 + 数据尽力**：市场 API 有则显示，无则降级隐藏该字段，UI 结构 1:1 |
| 分支顺序 | **五域全并行**（见分支计划），A 域为其余域的软依赖（不阻塞 UI 开发，但验收依赖） |

---

## 四、分支计划

> 命名延续 `feat/ide-*` 范式；全部基于 `vite` 拉出；全并行推进，合并冲突控制手段见 §4.3。

| 分支 | 域 | 核心交付 |
|---|---|---|
| `feat/ide-ext-editor-bridge` | A | 编辑器实例注册表 + editorService 桥 + 文档生命周期契约 + applyEdit 落盘 |
| `feat/ide-ext-editor-groups-parity` | B | overlay/插入竖线/sticky/多选/持久化扩展字段 |
| `feat/ide-ext-editor-tabs-parity` | C | 双击 pin/脏点/滚轮切换/Ctrl+Tab overlay/tab badge/Alt 悬停关闭等 |
| `feat/ide-ext-editor-display-parity` | D+E | 面包屑全集 + 活动栏角标 + 扩展视图 UI 1:1 |
| `feat/ide-ext-panel-auxbar-parity` | F | 通用底部面板 + 辅助侧栏通用化 + 拖出窗口 |

### 4.1 分支依赖关系

- B/C/D/E/F 相互独立，可全并行。
- A 是唯一涉及扩展宿主的域：`getEditorServiceOverride` 桥完成后，C 域 tab badge（来自 markers）、D 域符号面包屑（来自 outline provider）才有扩展侧数据源增强的可能；但 B/C/D/E 的纯 UI 交互不依赖 A。
- F 域的「辅助侧栏通用化」需要 E 域的「视图容器」概念先定型，建议 F 的 auxbar 部分后启动或与 E 协调数据结构。

### 4.2 验收基线（全分支统一）

- `pnpm run typecheck` 全绿；改动文件定向 `pnpm run lint`；`pnpm run rules:check` 通过。
- 同域 jest 全绿（TDD 产出的纯函数测试 + 组件 smoke）。
- 明暗双主题实机核对（`pnpm run start:debug:ide`，SOP 见 `docs/agent-debug.md`）。
- VS Code 行为对照：按各域规范文档的「验收清单」逐项实机验证。
- **行为对照记录（强制）**：每域交付时附「行为对照记录」（随分支验收说明归档到本目录 `<分支名>-behavior-report.md`），逐条记录：官方行为锚点（vscode-main 文件+行号）、yuna 实测操作序列与结果、是否一致、不一致项的处理（修复或经用户确认的豁免）。交互一致五要素（00 §1.3）逐要素确认。

### 4.3 并行冲突控制

- 分支 B/C 都会触碰 `EditorTabItem.tsx`、`useEditorGroups.ts`：约定 **B 域改「组模型与 overlay/竖线」，C 域改「tab 单元交互」**，先合 vite 者为基准，后者 rebase。
- `editorLayoutStorage.ts` 的 `SavedEditorLayout` 扩字段（B 域）与 C 域的 tab 设置项走同一版本迁移函数（v1→v2），合并时以 B 的迁移函数为准。
- E 域改 `EditorLeftSidebar.tsx` 结构、F 域 auxbar 若涉及 `AgentRightSidebar` 则只新增不改旧，冲突时以「新增文件优先」原则协调。

---

## 五、术语表

| 术语 | 定义 |
|---|---|
| 实例桥 | 把 IDE 的 IStandaloneCodeEditor 实例接入官方 ICodeEditorService / editorService，使扩展能拿到编辑器实例的链路 |
| 文档契约 | 文档 open/close/save/dirty 状态在 IDE、Monaco 模型、扩展宿主三方一致的规则集 |
| preview tab | 斜体非持久 tab，被下一个打开动作原位替换（VS Code `workbench.editor.enablePreview`） |
| sticky tab | 钉住区（pinned 区）随横向滚动固定可见的 tab（`workbench.editor.pinnedTabSizing`） |
| overlay | 拖拽落到编辑器组时显示的四方向半透明高亮指示（editorDropTarget） |
| 插入竖线 | tab 拖拽时目标位置左右相邻 tab 间的竖线指示 |
| 视图容器 | 活动栏图标对应的侧栏页（explorer/search/scm/extensions…），VS Code `IViewContainer` |
| 辅助侧栏 | auxiliary bar，编辑器右侧第二侧栏，可停靠视图容器 |
| 落盘 | applyEdit/WorkspaceEdit 对未打开文件通过工作区写通道持久化 |
