# 19 面板入口与互跳

> 覆盖 solution.md：10.4 入口齐平、10.5 双向互跳、10.6 surface 范式、10.7 改动清单
> 依据：Yuna 现有窗口 surface 体系

## 1. 采用什么设计

**两个独立应用图标（Dock 中并列），两个独立窗口，通过现有 IPC 通道双向跳转。**

```
桌面 Dock
  ├─ [Yuna IDE]     → surface=agent 窗口
  └─ [Yuna Harness] → surface=harness 窗口
                          ↕ 互跳（复用 IdeWindowOpenParams）
```

## 2. 采用什么方案

### 2.1 入口齐平：Dock 项并列

IDE 入口现状：

```ts
// yuna:src/renderer/src/features/wallpaper/themes/macos/consts/dock.ts
export enum DockInitMenuNames {
  IdeApp = 'IDE-APP',
}
export const DockInitMenuNameDict = {
  [DockInitMenuNames.IdeApp]: 'Yuna IDE',
}
export const DockInitMenuLogo = {
  [DockInitMenuNames.IdeApp]: 'win/yuna-code',
}
export const DockInitMenuOptions = [
  { id: DockInitMenuNames.IdeApp, name: ..., icon: ..., type: SystemDockType.YuanApp },
]
```

Harness 对齐方式：在上述四处各增一项 `HarnessApp`，位置紧随 IdeApp。

出处：`yuna:src/renderer/src/features/wallpaper/themes/macos/consts/dock.ts#L33-L197`。

点击动作：

```ts
// useSystemStart.ts 现状
const openIdeApp = useCallback(() => {
  void window.electron?.ide.openWindow()
}, [])

// 新增
const openHarnessApp = useCallback(() => {
  void window.electron?.harness.openWindow()
}, [])
```

出处：`yuna:src/renderer/src/features/wallpaper/themes/macos/hooks/useSystemStart.ts#L34-L50`。

### 2.2 窗口 surface 扩展

```ts
// yuna:src/main/utils/routerWin/ide/yunaAppWindow.ts#L57
export type YunaWindowSurface = 'agent' | 'editor' | 'browser';   // 现状
export type YunaWindowSurface = 'agent' | 'editor' | 'browser' | 'harness';  // 新增

// L60-L65
export type YunaWindowKind =
  | 'host' | 'layout' | 'browser' | 'terminal' | 'edgeBrowser';
// 新增 'harness'（自身即页面宿主，对齐 edgeBrowser）
```

配套改动：

| 位置 | 改动 |
|---|---|
| `resolveWindowTitle`（L140） | 增加 `harness` 分支 → 'Yuna Harness' |
| `resolveChildKey`（L124） | 覆盖 harness 分支 |
| `parseLayoutSurface`（`asyncWindow/manage.ts#L45`） | 白名单加 `'harness'` |
| `createIdeBaseUrl` | 复用同一基址，仅换 html 文件名 |

**不改动**：`isEditorSurfaceWindow`（`workspaceRpcShared.ts#L208`）—— harness 走独立分支，避免污染 editor/agent 身份语义。

### 2.3 独立页面入口

```
yuna:src/renderer/packages/ide/
  ├── ide.html          ← 现有
  ├── ideEntry.tsx      ← 现有
  ├── harness.html      ← 新增（对齐 file-browser.html 的极简结构）
  └── harnessEntry.tsx  ← 新增（不加载 monaco/xterm/antd-x）
```

构建注册：

```ts
// yuna:vite.config.ts#L933-L944
input: {
  index: ...,
  ide: resolve(__dirname, 'src/renderer/packages/ide/ide.html'),
  harness: resolve(__dirname, 'src/renderer/packages/ide/harness.html'),  // 新增
}
```

**必须独立分包**：`codeSplitting.includeDependenciesRecursively: false`（L955），避免 harness 入口被 monaco 分组吞并。

### 2.4 双向互跳：复用现有通道

现成链路：

| 环节 | 现有实现 |
|---|---|
| 通道常量 | `IpcMainKey.IdeWindowOpenParams` = `'ide-window-open-params'`（`consts/index.ts#L55`） |
| 主进程推送 | `YUNA_IDE_OPEN_PARAMS_CHANNEL`（`yunaAppWindow.ts#L819`） |
| 已开窗口推送 | `focusYunaWindowById(yunaWinId, opts)`（`#L825`） |
| 渲染层订阅 | `shell.subscribeIdeOpenParams(cb)`（`preload.ts#L287`） |
| 打开窗口 | `shell.openWindow(params)`（`preload.ts#L273`） |

**参数结构扩展（向后兼容）**：

```ts
/** 跨界面跳转意图（新增可选字段） */
interface SurfaceJumpIntent {
  /** 目标界面 */
  target: 'ide' | 'harness';
  /** 目标会话 id（两方向共用；Harness 侧用于反查所属工单） */
  threadId?: string;
  /** 目标工单 id（仅 IDE → Harness） */
  taskId?: string;
}

interface IdeOpenWindowParams {
  projectPath?: string;   // 原有
  filePath?: string;      // 原有
  jump?: SurfaceJumpIntent;  // 新增
}
```

### 2.5 跳转方向与定位粒度

| 方向 | 触发点 | 携带 | 落地 |
|---|---|---|---|
| IDE → Harness | 会话头「查看所属工单」 | `threadId` | 打开 Harness，选中该 Thread 所属工单 |
| IDE → Harness | 后台作业卡片「查看工单」 | `taskId` | 打开 Harness，选中该工单 |
| Harness → IDE | 工单详情「打开会话」 | `threadId` | 打开 IDE，切到该会话 |
| Harness → IDE | 时间线某条可归属动作 | `threadId` | 打开 IDE，切到该会话 |

**定位粒度：会话级**（不携带 `entryId`）。理由：消息 id 在时间线与会话 entry 两视图间的稳定映射成本高于收益，人的实际需求是「回到那段上下文」。

### 2.6 三个必须处理的边界

| 边界 | 处理 |
|---|---|
| **目标窗口未就绪** | 主进程暂存跳转意图，待渲染层 ready 后补推（复用现有打开参数补推机制） |
| **对面找不到对应对象** | 打开目标界面但不定位，给一条轻提示，不报错 |
| **单跳不递归** | 目标界面不再自动回跳，避免两窗口互相抢焦点 |

## 3. 为什么这样设计

### 3.1 为什么入口要齐平

在用户桌面认知里，Harness 就是和 IDE 平级的另一个应用图标。这样：

- 用户不需要理解底层架构差异
- 两个应用可以独立启动、独立关闭
- 为后续「Harness 独立常驻」留出空间

如果 Harness 藏在 IDE 菜单里，用户会认为它是 IDE 的一个功能，而它的定位是独立应用。

### 3.2 为什么复用 surface 范式而非新建窗口体系

现有 surface 体系已解决：

- 窗口单例复用
- 子窗口与宿主关联
- URL 参数传递
- 媒体权限策略

新建一套会重复这些工作，且容易与现有窗口管理冲突。

### 3.3 为什么 Harness → IDE 只带 threadId

见 solution.md 10.5 的关键约束：

> 界面**不得直连 Worker**。所有交互必须经过 Main Session。

Executor Session 若不对应人类可读的会话，就不提供跳转入口。这延续了「界面不暴露 worker 内部 id」的原则。

### 3.4 为什么单跳不递归

如果 A 跳 B 时 B 又自动跳回 A，两个窗口会互相抢焦点，用户无法操作。跳转必须是「用户发起的一次性动作」。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 认知平级 | 用户视 Harness 为独立应用 |
| 零新机制 | 复用 surface + IPC 通道 |
| 上下文不丢 | 跳转带对象身份，落地定位 |
| 边界清晰 | 界面不碰 Executor Session |
| 无焦点争夺 | 单跳不递归 |

## 5. Yuna 落点

| 原型/设计机制 | Yuna 落点 | 动作 |
|---|---|---|
| `YunaWindowSurface` 扩展 | `src/main/utils/routerWin/ide/yunaAppWindow.ts#L57` | **改造**：加 `'harness'` |
| `YunaWindowKind` 扩展 | 同上 `#L60-L65` | **改造**：加 `'harness'` |
| 窗口标题 | `resolveWindowTitle`（`#L140`） | **改造**：加分支 |
| 子窗口键 | `resolveChildKey`（`#L124`） | **改造**：覆盖 harness |
| surface 白名单 | `asyncWindow/manage.ts#L45` | **改造**：加 `'harness'` |
| 页面入口 | 对齐 `file-browser.html` | **新增** `harness.html` + `harnessEntry.tsx` |
| 构建入口 | `vite.config.ts#L933-L944` | **改造**：加 harness |
| Dock 项 | `dock.ts#L33-L197` 四处 | **改造**：加 `HarnessApp` |
| 点击动作 | `useSystemStart.ts#L34-L50` | **改造**：加 `openHarnessApp` |
| 互跳通道 | `IdeWindowOpenParams`（`consts/index.ts#L55`） | **复用**，仅扩展参数 |
| 窗口推送 | `YUNA_IDE_OPEN_PARAMS_CHANNEL`（`yunaAppWindow.ts#L819`） | **复用** |
| 已开窗口推送 | `focusYunaWindowById`（`#L825`） | **改造**：支持跳转意图 |
| 渲染层订阅 | `shell.subscribeIdeOpenParams`（`preload.ts#L287`） | **复用** |

**不需要改动的**：`isEditorSurfaceWindow`（`workspaceRpcShared.ts#L208`）—— harness 走独立分支，避免污染 editor/agent 身份语义。

## 6. 改动清单（精确到文件）

| 文件 | 改动 |
|---|---|
| `yuna:src/main/utils/routerWin/ide/yunaAppWindow.ts` | surface/kind 加 `'harness'`；`resolveWindowTitle`、`resolveChildKey` 加分支；`focusYunaWindowById` 支持跳转意图 |
| `yuna:src/main/utils/nodeServer/server/asyncWindow/manage.ts` | `parseLayoutSurface` 白名单加 `'harness'` |
| `yuna:src/main/preload.ts` | `openWindow` 参数类型加 `jump`；新增 `harness.openWindow` 桥接 |
| `yuna:src/renderer/src/features/wallpaper/themes/macos/consts/dock.ts` | 四处各加 `HarnessApp` |
| `yuna:src/renderer/src/features/wallpaper/themes/macos/hooks/useSystemStart.ts` | 加 Harness 分支 |
| `yuna:src/renderer/packages/ide/harness.html` | 新增 |
| `yuna:src/renderer/packages/ide/harnessEntry.tsx` | 新增 |
| `yuna:src/renderer/packages/ide/src/features/harness/**` | 新增目录 |
| `yuna:vite.config.ts` | `input` 加 harness 入口 |
| 主进程 harness 窗口入口 | 新增，对齐 `ide.openWindow` 单例语义 |

## 7. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 入口位置 | Dock 并列 | IDE 菜单内 | 认知平级、可独立常驻 |
| 窗口机制 | 复用 surface | 新建体系 | 现有已解决单例/关联/传参 |
| 互跳通道 | 复用 `IdeWindowOpenParams` | 新通道 | 零新常量 |
| 定位粒度 | 会话级 | 消息级 | 映射成本高于收益 |
| 跳转递归 | 禁止 | 允许 | 避免抢焦点 |
