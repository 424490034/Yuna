# 域 F：底部面板通用化 + 辅助侧栏通用化 + 拖出窗口

> 目标：底部面板（panel）从 terminal/debug 双面板扩展为 VS Code 通用面板体系（Problems/Output/Debug Console）；辅助侧栏（auxiliary bar）通用化支持视图容器停靠（扩展可贡献视图）；tab 拖出窗口开新窗。
> VS Code 基准：`src/vs/workbench/browser/parts/panel/panelPart.ts`、`contrib/output/*`、`browser/parts/auxiliarybar/auxiliaryBarPart.ts`、`contrib/webviewView/*`、`editorActions.ts`（moveEditorToNewWindow 链路）、`maybeCreateAuxiliaryEditorPartAt`。

## F0. 搬运映射表（官方 → yuna）

| # | 官方源（vscode-main，1.138.0） | 官方职责 | yuna 落点 | 策略 |
|---|---|---|---|---|
| 1 | `browser/parts/panel/panelPart.ts` + panelCompositeBar | 面板容器/多 tab/最大化 | `PanelHost.tsx` 通用容器（注册表 + 活动面板持久化） | 参考重写 |
| 2 | `contrib/output/browser/outputServices.ts` + outputView | Output 通道服务 | `getOutputServiceOverride` 挂载（官方复用）+ `outputChannelRegistry.ts` 聚合 IDE 内置通道 | 官方复用+桥接 |
| 3 | `extHostOutput.ts`（monaco-vscode 内置） | 扩展 createOutputChannel | **官方复用**：挂载后自动落到 Output 面板 | 官方复用 |
| 4 | `contrib/markers/browser/*` Problems 视图 | Problems 面板 | `ProblemsPanel.tsx`（复用 markers 同源聚合，侧栏双入口语义） | 参考重写 |
| 5 | `browser/parts/auxiliarybar/auxiliaryBarPart.ts` | auxbar 容器/把手/宽度 | `AuxBarHost.tsx` + `useAuxBarContainers.ts` | 参考重写 |
| 6 | `contrib/webviewView/*` webviewView 服务 | 扩展视图容器 | `getWorkbenchServiceOverride` 可达性验证；不可达则占位（不报错） | 桥接+降级 |
| 7 | `editorTabsControl.ts:522-550` maybeCreateAuxiliaryEditorPartAt（光标位置开窗/防误触） | 拖出窗口 | `utils/dragOutWindow.ts` + IPC `window:createEditorWindow` | 移植 |
| 8 | `editorActions.ts:2604-2671` Move/Copy EditorGroup/Editor to New Window | 新窗命令族 | tab/组右键菜单接线 + move/copy 语义 | 移植 |

## F1. 现状对照

| VS Code 能力 | yuna 现状 | 差距 |
|---|---|---|
| 底部面板多 tab（Problems/Output/Debug Console/Ports） | ❌ 仅 terminal + 固定 Debug | 本域补 |
| 面板最大化 toggle（Ctrl+Shift+P 语义） | ❌ | 本域补 |
| 面板右键菜单（移动到辅助侧栏等） | ❌ | 本域补 |
| Output 通道（扩展 createOutputChannel 输出可见） | ❌ 仅 consoleForward | 本域补 |
| 辅助侧栏（auxiliary bar）视图容器停靠 | ❌ AgentRightSidebar 为 Agent 专属 | 本域补 |
| 扩展 webviewView 停靠 | ❌ | 本域补 |
| tab 拖出窗口开新窗 | ❌ | 本域补 |

## F2. 交付项

### F2.1 通用底部面板体系（G15）

锚点 `panelPart.ts`、`panelCompositeBar`：
- 面板 tab 化：`Problems / Output / 终端 / Debug Console`（+Ports 视数据源，可选）。
- **Problems 面板**：复用 `EditorProblemsSidebarSection` 数据源（markers 同源聚合），面板化呈现（分组树 + 严重度过滤 + 行跳转）；侧栏 Problems 分节保留（VS Code 双入口语义）。
- **Output 面板**：通道列表（下拉切换）+ 内容视图（虚拟滚动）。
  - 通道数据源：官方 output service override（`getOutputServiceOverride` 需新增挂载）——扩展 `window.createOutputChannel` 的输出经 `extHostOutput` → 官方通道落此面板；IDE 内部通道（git/tsserver 日志等）注册为内置通道。
  - `extNodeProcessHost.ts` 既有 consoleForward 改为「默认转发 IDE 控制台 + 注册 Output 通道」双写。
- **面板交互全集**：
  - 最大化/还原 toggle（`workbench.action.toggleMaximizedPanel`，Ctrl+Shift+P 语义键盘位）。
  - 高度拖拽（已有）+ 双击分隔条最大化。
  - tab 右键菜单：移动到辅助侧栏（Output/Problems 支持）、关闭面板。
  - `panel position`（bottom/left/right？）——本期仅 bottom（对齐默认），菜单项占位。
- `EditorBottomPanel.tsx` 重构为通用容器 `PanelHost.tsx`：面板注册表（id → {icon,title,component}）+ 活动面板持久化；terminal/debug 作为两个内置面板迁入。

### F2.2 辅助侧栏通用化（G16）

锚点 `auxiliaryBarPart.ts`：
- `AgentRightSidebar` 保留（Agent 视图作为 auxbar 的**第一个内置视图容器**迁入），新增通用视图容器注册表：
  ```ts
  /** 辅助侧栏视图容器描述 */
  export interface AuxViewContainerDescriptor {
    /** 容器 id（扩展容器为 extension.<extId>.<containerId>） */
    id: string;
    /** 标题 */
    title: string;
    /** 图标（codicon 名或扩展贡献图标） */
    icon: string;
    /** 渲染组件 */
    render: React.FC<AuxViewProps>;
  }
  ```
- IDE 内置容器先行：Agent（迁入）、AI Changes、Browser、Jobs（按现有枚举迁入，保持既有交互不变）。
- **扩展视图容器停靠**：官方 `getWorkbenchServiceOverride`（webviewView 支持需验证 37.3.3 是否可用；不可用则 `contributes.viewsContainers.auxiliarybar` 声明的容器仅显示占位「该视图需要 webview 支持」，功能不降级为报错）。
- auxbar 顶部 tab 列表（图标+标题）、拖拽与活动栏联动（活动栏图标可 Move To 辅助侧栏，E2.2 菜单项接线）、显隐 toggle（右侧边缘把手）、宽度拖拽持久化。

### F2.3 拖出窗口开新窗（G9）

锚点 `editorTabsControl.ts:522-550` `maybeCreateAuxiliaryEditorPartAt`、`editorActions.ts:2604-2671`：
- 触发：tab/组拖拽释放点**在当前窗口视口之外**（光标已在窗口内则不开窗，防误触）。- 语义对齐官方命令族：
  - `Move into New Window`（tab 右键，C2.7 已占位）：编辑器迁入新窗。
  - `Copy into New Window`：复制打开。
  - 组整体：Move/Copy Editor Group into New Window。
- 落地方式：Electron `BrowserWindow` 新建渲染窗口（复用既有 ide 布局加载链路），新窗以「单组 + 指定文档」的轻量布局启动；旧窗编辑器按 move/copy 语义关闭或保留。
- 通道：渲染层 → nodeServer 或 IPC（窗口创建含 BrowserWindow 句柄操作，走 IPC `window:createEditorWindow` 合规）→ 新窗 query 携带文档列表与 move/copy 标记 → 新窗挂载编辑器区。
- **跨窗口文档模型约束**：沿用既有 `workspaceWindowRoots` 口径——文档模型不跨窗共享，新窗按 move 语义转移模型所有权（viewState 序列化随迁），copy 语义在新窗重开模型。
- 数据安全：拖出释放点判定纯函数 `isDragOutToNewWindow(point, viewport)`（TDD）。

## F3. 文件清单

| 文件 | 动作 |
|---|---|
| `components/editor/debugPanel/EditorBottomPanel.tsx` | 重构：通用 PanelHost |
| `components/panel/` | 新增：ProblemsPanel/OutputPanel 组件 + 注册表 |
| `components/panel/outputChannelRegistry.ts` | 新增：Output 通道聚合（TDD：通道切换/内容缓冲上限） |
| `extHostEntry.ts` | 修改：挂载 `getOutputServiceOverride`（+webview 相关验证结论记录） |
| `extensions/extNodeProcessHost.ts` | 修改：consoleForward 双写 Output |
| `components/sidebar/AgentRightSidebar.tsx` | 修改：迁入 auxbar 容器注册表（保持旧交互） |
| `components/auxbar/` | 新增：AuxBarHost/容器注册表/把手组件 |
| `hooks/useAuxBarContainers.ts` | 新增：容器状态/持久化 |
| `utils/dragOutWindow.ts` | 新增（TDD）：释放点判定 |
| `src/main/`（IPC `window:createEditorWindow`） | 新增：窗口创建 handler |
| `components/editor/groups/EditorTabContextMenu.tsx` | 修改：New Window 菜单接线（承接 C2.7 占位） |

## F4. 验收清单（全部要求附行为对照记录，见 00 §4.2）

- [ ] **行为对照**：官方 VS Code 同操作序列（面板切换/最大化/Output 通道输出/auxbar 停靠/拖出窗口 move 与 copy），与 yuna 逐条比对一致。
- [ ] 底部面板四 tab（Problems/Output/终端/Debug Console）切换正常；最大化 toggle 与双击分隔条最大化生效。
- [ ] Problems 面板与侧栏 Problems 数据一致；点击行跳转正确。
- [ ] 扩展 demo `createOutputChannel` 输出实时出现在 Output 面板通道下拉中；IDE 内置通道（git/tsserver）可见。
- [ ] 辅助侧栏显示 Agent 等内置容器；显隐把手/宽度拖拽/持久化正常；活动栏图标右键 Move To 辅助侧栏生效。
- [ ] 扩展声明 auxiliarybar 视图容器：webview 可用则渲染，不可用显示占位（无报错）。
- [ ] tab 拖出窗口外释放 → 新窗打开该文档（move 语义旧窗关闭、copy 语义旧窗保留）；窗口内释放不开窗（官方防误触语义）；`Move/Copy into New Window` 菜单生效。
- [ ] 新窗编辑可保存、脏状态与面包屑/tab 交互完整；关闭新窗主窗无残留状态。
- [ ] 明暗双主题核对；typecheck/lint/jest 全绿；行为对照记录归档到 `feat-ide-ext-panel-auxbar-parity-behavior-report.md`。
