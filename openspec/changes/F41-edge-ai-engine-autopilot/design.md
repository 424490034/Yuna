# F41-Edge AI引擎替换为AutoPilot — 架构设计文档

## 文档信息

| 属性 | 值 |
|------|-----|
| 文档版本 | v2.0（基于 AutoPilot v2 实际源码重写，修正 v1.0 的 6 处架构偏差） |
| 创建日期 | 2026-06-20 |
| 最后更新 | 2026-07-06 |
| 状态 | 草案（修订版） |
| 关联文档 | 产品需求文档 / 接口设计文档 / F39-架构设计文档 |

## 一、v1.0 架构偏差修正说明

> ⚠️ **v1.0 设计与 AutoPilot v2 实际源码存在 6 处重大偏差，本版逐一修正。**

| # | v1.0 假设（错误） | AutoPilot v2 实际源码 | v2.0 修正方案 |
|---|---|---|---|
| 1 | IIFE 全局对象名为 `window.__AUTOPILOT__` | 实际为 `window.__autopilot`（小写），且仅暴露调试函数 | 新增 RPC 暴露层 `window.__ap_rpc__`，与调试接口分离 |
| 2 | 存在 `window.__AUTOPILOT__.executeTool(name, args)` 公开 RPC 方法 | 不存在。工具执行是 WebAgent 内部闭环（`registry.dispatch()`） | 在 IIFE 构建时新增 `createAutoPilotRpc()` 模块暴露 RPC |
| 3 | 用 AutoPilot 的 `createAIClient()` 替代 yuan-platform 的 AI Client | AutoPilot 的 AIClient 是 fetch-based 简单封装，无 provider compat / reasoningEffort | **保留** yuan-platform 的 Vercel AI SDK + provider compat 体系 |
| 4 | 主进程运行 `executeAgentLoop`，通过 `snapshotFn` 跨进程取快照 | `generateSnapshot()` 需要 `document.body` + `RefStore`（浏览器对象），主进程无法直接调用 | 主进程通过 `executeJavaScript` 调用浏览器侧 RPC 生成快照 |
| 5 | `executeAgentLoop` 在主进程运行，工具通过桥接层 RPC 执行 | AutoPilot 工具直接操作 DOM，设计为浏览器内运行 | **保留** yuan-platform 的 `edgePageAgent.ts` 循环，仅替换 DOM 操作层 |
| 6 | "放弃多 Tab 并行" 指完全单 Tab | 用户澄清：AI 抽屉单例，模型操作当前选中 Tab；observeAll 多 Tab 感知保留为只读 | 保留 observeAll 只读感知，操作限定当前选中 Tab |

**核心结论**：AutoPilot v2 是「浏览器内自闭环 Agent」（`WebAgent` 类全权运行在浏览器内），并非 v1.0 假设的「主进程库 + 浏览器 RPC」。因此 v2.0 采用**保留现有循环 + 移植 AutoPilot DOM 操作层**的混合方案，而非整体替换。

## 二、架构总览

### 2.1 替换前后对比

```
替换前（当前状态 — 页面操作不可用）：
  edgePageAgent.ts (~1636行, 自研 observe→think→act 循环, Vercel AI SDK)
    → PageControllerBridge.ts (~480行, IIFE 桥接)
      → resources/page-controller-iife.js (page-agent IIFE — 未构建/不可用)
        → PageController (click/input/scroll/select/hover/press)
    → 14个 pageActionTools 文件 (Zod schema 工具定义)
    → renderer/pageOperatorScripts/ (渲染层注入脚本)

替换后（v2.0 混合方案）：
  edgePageAgent.ts (~1636行, 保留自研循环, Vercel AI SDK 不变)
    → AutoPilotBridge.ts (~250行, 新桥接层)
      → resources/autopilot-v2-web-rpc.js (AutoPilot v2 web 层 + RPC 暴露)
        → DOM Tools (dom-tool 16种动作, Playwright 级事件链)
        → Snapshot Engine (generateSnapshot + RefStore + hashID)
        → Helpers (event-dispatch / actionability / keyboard / fill / dropdown)
    → 新增: computeSnapshotFingerprint / computeSnapshotDiff (core 纯函数, 主进程直接 import)
    → 新增(可选): evaluateAssertions (断言系统, 独立 AI 请求)
    → 保留: 技能系统 / 工具审批(F36) / provider compat / 多 Tab 只读感知
```

### 2.2 整体架构（v2.0 修正版）

```
┌─────────────────────────────────────────────────────────────────┐
│ Main Process (Node.js/Electron)                                │
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │ EdgeAiAgent (createFeatureAgent) — 不变                  │   │
│  │  ┌──────────────────────────────────────────────────┐   │   │
│  │  │ FeatureAgent (会话/提示词/技能, 保留基建)         │   │   │
│  │  │  chat() → runEdgePageAgent() ← 保留自研循环       │   │   │
│  │  │   ├─ OBSERVE: observeAll() 多 Tab 只读感知        │   │   │
│  │  │   ├─ THINK: streamText (Vercel AI SDK) ← 不变     │   │   │
│  │  │   └─ ACT: TOOL_DISPATCH → AutoPilotBridge         │   │   │
│  │  └──────────────────────────────────────────────────┘   │   │
│  │                                                           │   │
│  │  ┌──────────────────────────────────────────────────┐    │   │
│  │  │ edgePageAgent.ts (~1636行, 保留)                  │    │   │
│  │  │  变更点:                                           │    │   │
│  │  │   ├─ PageControllerBridge.* → AutoPilotBridge.*  │    │   │
│  │  │   ├─ observeAll() 简化为当前 Tab 只读 + 后台摘要  │    │   │
│  │  │   ├─ 新增 fingerprint/diff 快照变化检测           │    │   │
│  │  │   └─ 新增(可选) assert 工具接入断言系统            │    │   │
│  │  └──────────────────────────────────────────────────┘    │   │
│  │                                                           │   │
│  │  ┌──────────────────────────────────────────────────┐    │   │
│  │  │ AutoPilotBridge (~250行, 新桥接层)               │    │   │
│  │  │  ├─ injectIIFE(wc)        → 注入 RPC IIFE        │    │   │
│  │  │  ├─ generateSnapshot(wc)  → 调用浏览器侧快照 RPC  │    │   │
│  │  │  ├─ executeTool(wc,name,args) → 调用 DOM 工具 RPC │    │   │
│  │  │  ├─ refreshAgent(wc)      → Tab 切换后重注入      │    │   │
│  │  │  ├─ highlightElement(wc)  → 元素高亮(~20行)      │    │   │
│  │  │  └─ requestApproval()     → F36 工具审批集成      │    │   │
│  │  └──────────────────────────────────────────────────┘    │   │
│  │                                                           │   │
│  │  ┌──────────────────────────────────────────────────┐    │   │
│  │  │ agentpage npm (src-v2/core 层纯函数, 直接 import) │    │   │
│  │  │  ├─ computeSnapshotFingerprint(snapshot) → string│    │   │
│  │  │  ├─ computeSnapshotDiff(a, b) → string[]         │    │   │
│  │  │  └─ evaluateAssertions(config) → AssertionResult │    │   │
│  │  │     (可选: 断言系统, 独立 AI 请求判断任务完成)     │    │   │
│  │  └──────────────────────────────────────────────────┘    │   │
│  └─────────────────────────────────────────────────────────┘   │
│                                                                 │
│                           │ executeJavaScript                    │
│                           ▼                                      │
├─────────────────────────────────────────────────────────────────┤
│ WebView (Chromium)                                              │
│                                                                 │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │ AutoPilot v2 Web RPC IIFE (window.__ap_rpc__)            │   │
│  │  src-v2/web/ + rpc/index.ts 构建产物                      │   │
│  │                                                         │   │
│  │  ┌──────────────────────────────────────────────────┐   │   │
│  │  │ RPC 暴露层 (window.__ap_rpc__, 新增 ~120行)       │   │   │
│  │  │  ├─ generateSnapshot(options) → { snapshot, size }│   │   │
│  │  │  ├─ executeDomAction(action, params) → result    │   │   │
│  │  │  ├─ executeNavigate(action, url?) → result       │   │   │
│  │  │  ├─ getPageInfo(field) → string                  │   │   │
│  │  │  ├─ resetRefStore(url) → void                    │   │   │
│  │  │  ├─ getRefStoreInfo() → { size, url }            │   │   │
│  │  │  └─ waitForSelector(selector, state, timeout)    │   │   │
│  │  └──────────────────────────────────────────────────┘   │   │
│  │                                                         │   │
│  │  ┌──────────────────────────────────────────────────┐   │   │
│  │  │ Snapshot Engine (src-v2/core/shared/snapshot/)    │   │   │
│  │  │  ├─ generateSnapshot(document.body, opts, store)  │   │   │
│  │  │  │    → DOM 结构化文本 + hashID 标注              │   │   │
│  │  │  └─ 运行态属性 (val/checked/disabled/readonly)    │   │   │
│  │  └──────────────────────────────────────────────────┘   │   │
│  │                                                         │   │
│  │  ┌──────────────────────────────────────────────────┐   │   │
│  │  │ Event Listener Tracker (幂等安装)                  │   │   │
│  │  │  └─ EventTarget.prototype 补丁 → 运行时事件追踪    │   │   │
│  │  └──────────────────────────────────────────────────┘   │   │
│  │                                                         │   │
│  │  ┌──────────────────────────────────────────────────┐   │   │
│  │  │ RefStore + ActiveStore                           │   │   │
│  │  │  ├─ hashID → Element (WeakRef)                    │   │   │
│  │  │  └─ URL-based 确定性 hash 生成                    │   │   │
│  │  └──────────────────────────────────────────────────┘   │   │
│  │                                                         │   │
│  │  ┌─────────────────────────────────────────────────────┐│   │
│  │  │ DOM Tools (src-v2/web/tools/ — 被 RPC 层调用)        ││   │
│  │  │  ├─ createDomTool() 内部 execute 逻辑               ││   │
│  │  │  │   → 16 种 action (click/fill/select/type/...)    ││   │
│  │  │  ├─ createNavigateTool() → 5 种 action              ││   │
│  │  │  ├─ createPageInfoTool() → url/title/snapshot       ││   │
│  │  │  └─ createWaitTool() → wait_for_selector/...        ││   │
│  │  └─────────────────────────────────────────────────────┘│   │
│  │                                                         │   │
│  │  ┌─────────────────────────────────────────────────────┐│   │
│  │  │ Helpers (src-v2/web/helpers/ — 被 Tools 调用)        ││   │
│  │  │  ├─ base/ → event-dispatch / keyboard /             ││   │
│  │  │  │           actionability / visibility /            ││   │
│  │  │  │           element-checks / form-item /            ││   │
│  │  │  │           resolve-selector / active-store /       ││   │
│  │  │  │           hover-force / interactive-overlay       ││   │
│  │  │  └─ actions/ → retarget / fill-helpers /            ││   │
│  │  │                  dropdown-helpers / wait-helpers     ││   │
│  │  └─────────────────────────────────────────────────────┘│   │
│  └─────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
```

### 2.3 关键设计决策

| 决策 | 理由 |
|------|------|
| **保留 edgePageAgent.ts 循环** | 保留 Vercel AI SDK / provider compat / reasoningEffort / per-model patch / 多 Tab 感知 / F36 审批 / 技能系统 |
| **不使用 executeAgentLoop** | AutoPilot 的 engine 需要 AIClient 接口（fetch-based），与 yuan-platform 的 Vercel AI SDK 不兼容；整体替换会丢失 provider 适配 |
| **新增 RPC 暴露层** | AutoPilot v2 无公开 RPC 入口，需在 IIFE 构建时新增 `rpc/index.ts` 模块，将内部能力暴露为主进程可调用的函数 |
| **core 纯函数直接 import** | `computeSnapshotFingerprint` / `computeSnapshotDiff` / `evaluateAssertions` 是纯函数，可从 npm 包直接 import 到主进程 |
| **保留 observeAll 多 Tab 只读** | 用户澄清：多 Tab 指模型感知多个 Tab 的页面信息（只读），操作限定当前选中 Tab |

## 三、AutoPilotBridge 设计

### 3.1 类定义

```typescript
// src/main/utils/aiRuntime/agents/edge/autoPilotBridge.ts

interface AutoPilotBridgeOptions {
  /** IIFE bundle 文件路径（autopilot-v2-web-rpc.js） */
  iifePath: string;
  /** 工具操作默认超时 (ms)，默认 30000 */
  defaultTimeout?: number;
  /** 注入后就绪等待时间 (ms)，默认 1000 */
  readinessWait?: number;
}

class AutoPilotBridge {
  constructor(options: AutoPilotBridgeOptions);

  /**
   * 将 AutoPilot v2 Web RPC IIFE 注入到 WebView
   * - 读取 resources/autopilot-v2-web-rpc.js
   * - 通过 webContents.executeJavaScript() 注入
   * - 等待 window.__ap_rpc__ 就绪
   * - 每个 webContents 仅注入一次（导航后自动检测并重注入）
   */
  async injectIIFE(wc: WebContents): Promise<void>;

  /**
   * 生成当前页面快照
   * - 调用 window.__ap_rpc__.generateSnapshot(options)
   * - 返回快照文本（含 hashID 标注）
   */
  async generateSnapshot(
    wc: WebContents,
    options?: SnapshotOptions
  ): Promise<{ snapshot: string; refStoreSize: number }>;

  /**
   * 在 WebView 中执行 AutoPilot DOM 工具
   * - 调用 window.__ap_rpc__.executeDomAction(action, params)
   * - action 枚举: click/fill/select_option/type/hover/scroll/press/...
   * - 超时控制 + 高亮注入
   */
  async executeTool(
    wc: WebContents,
    action: string,
    params: Record<string, unknown>,
    timeout?: number
  ): Promise<BridgeToolResult>;

  /**
   * 执行导航操作
   * - action: goto/back/forward/reload
   * - goto 映射为 webContents.loadURL()（主进程直接执行，不走 RPC）
   */
  async executeNavigate(
    wc: WebContents,
    action: 'goto' | 'back' | 'forward' | 'reload',
    url?: string
  ): Promise<BridgeToolResult>;

  /**
   * Tab 切换后刷新
   * - 检查新 Tab 是否已注入
   * - 如未注入：注入 IIFE
   * - 如已注入：resetRefStore(newUrl)
   */
  async refreshAgent(wc: WebContents): Promise<void>;

  /**
   * 元素高亮（操作前注入样式）
   * - 通过 RefStore hashID 获取元素
   * - 绿色边框（普通操作）/ 红色边框（危险操作）
   */
  async highlightElement(
    wc: WebContents,
    hashId: string,
    dangerous: boolean
  ): Promise<void>;

  /** 清除所有高亮 */
  async clearHighlights(wc: WebContents): Promise<void>;

  /** 销毁桥接实例 */
  destroy(): void;
}
```

### 3.2 工具映射（edgePageAgent → AutoPilotBridge）

| edgePageAgent 动作 | AutoPilotBridge 方法 | AutoPilot action | 说明 |
|---|---|---|---|
| `click` | `executeTool(wc, 'click', {selector})` | dom.click | Playwright 级完整事件链 |
| `type` | `executeTool(wc, 'type', {selector, text})` | dom.type | 逐字符输入，触发 input 事件 |
| `fill`（新增） | `executeTool(wc, 'fill', {selector, text})` | dom.fill | 清空+填入，表单专用 |
| `scroll` | `executeTool(wc, 'scroll', {selector, direction, amount})` | dom.scroll | 元素级滚动 |
| `select` | `executeTool(wc, 'select_option', {selector, value?/label?})` | dom.select_option | 原生+自定义下拉 |
| `hover` | `executeTool(wc, 'hover', {selector})` | dom.hover | 完整 pointer/mouse 事件链 |
| `press` | `executeTool(wc, 'press', {selector, key})` | dom.press | 支持修饰键组合 |
| `clear`（新增） | `executeTool(wc, 'clear', {selector})` | dom.clear | 清空输入框 |
| `check`（新增） | `executeTool(wc, 'check', {selector})` | dom.check | 复选框勾选 |
| `uncheck`（新增） | `executeTool(wc, 'uncheck', {selector})` | dom.uncheck | 复选框取消 |
| `screenshot` | `wc.capturePage()`（不变） | — | 主进程直接截图 |
| `get_element_detail` | `executeTool(wc, 'get_text', {selector})` + JS | dom.get_text/get_attr | 组合获取 |
| `read_content` | `generateSnapshot()`（增强） | page_info.snapshot | 用 AutoPilot 快照替代 |

> **注意**：AutoPilot 的 selector 优先使用 `#hashID`（来自快照），CSS 选择器仅作兼容回退。

### 3.3 会话状态管理

```typescript
interface AutoPilotSessionState {
  /** 当前选中 Tab 的 webContents */
  activeWebContents: WebContents | null;
  /** 已注入的 webContents id 集合 */
  injectedWebContents: Set<number>;
  /** 会话级配置 */
  config: {
    permissionMode: 'explore' | 'ask' | 'auto';
  };
}
```

### 3.4 Tab 感知策略（v2.0 修正）

```
用户切换 Tab
  → edgePageAgent 检测到 tabChange
  → AutoPilotBridge.refreshAgent(newWebContents)
    → 检查新 Tab 是否已注入 RPC IIFE
    → 如果未注入：注入 IIFE
    → 如果已注入：调用 resetRefStore(newUrl) 重建 RefStore
  → observeAll() 重新感知（只读摘要所有 Tab，操作限定当前 Tab）
  → Agent 循环继续
```

**observeAll() 行为（v2.0）**：
- **当前选中 Tab**：调用 `generateSnapshot()` 获取完整快照（含 hashID、可交互元素标注）
- **后台 Tab**：调用轻量 `getPageInfo('url'/'title')` 获取 URL + 标题摘要（只读）
- **操作目标**：始终为当前选中 Tab

## 四、RPC 暴露层设计（AutoPilot 源码新增）

### 4.1 新增文件

在 AutoPilot 项目 `d:\code\AutoPilot-master` 新增：

```
src-v2/web/rpc/
├── index.ts          ← RPC 暴露层入口（~120行）
└── action-dispatch.ts ← action → helpers 调用映射（~80行）
```

### 4.2 RPC 接口定义

```typescript
// src-v2/web/rpc/index.ts

/** RPC 暴露层 — 挂载到 window.__ap_rpc__ */
export function createAutoPilotRpc(): void {
  if (typeof window === 'undefined') return;
  if ((window as any).__ap_rpc__) return; // 幂等

  const refStore = new RefStore(globalThis.location?.href);
  setActiveRefStore(refStore);
  installEventListenerTracking();

  (window as any).__ap_rpc__ = {
    /**
     * 生成页面快照
     * @returns { snapshot: string, refStoreSize: number }
     */
    generateSnapshot(options?: SnapshotOptions): {
      snapshot: string;
      refStoreSize: number;
    } {
      const snapshot = generateSnapshot(document.body, {
        maxDepth: 12,
        viewportOnly: false,
        maxNodes: 500,
        maxChildren: 30,
        ...options,
        refStore,
      });
      return { snapshot, refStoreSize: refStore.size };
    },

    /**
     * 执行 DOM 动作
     * @param action - click/fill/select_option/type/hover/scroll/press/clear/check/uncheck/...
     * @param params - { selector: string, text?: string, ... }
     */
    async executeDomAction(
      action: string,
      params: Record<string, unknown>,
    ): Promise<{ success: boolean; content: string; error?: string }> {
      try {
        // 复用 dom-tool 的 action 分发逻辑
        const result = await dispatchDomAction(action, params, refStore);
        return { success: true, content: result };
      } catch (err) {
        return {
          success: false,
          content: '',
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },

    /**
     * 获取页面信息
     * @param field - 'url' | 'title' | 'url_title'
     */
    getPageInfo(field: string): string {
      switch (field) {
        case 'url': return globalThis.location?.href ?? '';
        case 'title': return document.title ?? '';
        case 'url_title': return `${document.title ?? ''} | ${globalThis.location?.href ?? ''}`;
        default: return '';
      }
    },

    /** 重置 RefStore（Tab 切换/导航后） */
    resetRefStore(url?: string): void {
      if (url) {
        refStore.reset(url);
      } else {
        refStore.clear();
      }
    },

    /** 获取 RefStore 信息 */
    getRefStoreInfo(): { size: number; url: string } {
      return { size: refStore.size, url: refStore.url };
    },

    /**
     * 等待选择器匹配
     * @param selector - CSS 选择器或 #hashID
     * @param state - 'attached' | 'visible' | 'hidden' | 'detached'
     * @param timeout - 超时 ms
     */
    async waitForSelector(
      selector: string,
      state: string,
      timeout: number,
    ): Promise<{ success: boolean; error?: string }> {
      // 复用 wait-helpers 逻辑
      ...
    },

    /** 销毁 */
    destroy(): void {
      refStore.clear();
      setActiveRefStore(undefined);
      delete (window as any).__ap_rpc__;
    },
  };
}
```

### 4.3 action-dispatch 实现

```typescript
// src-v2/web/rpc/action-dispatch.ts

/**
 * DOM action 分发 — 复用 dom-tool 内部逻辑
 *
 * 不重新实现 DOM 操作，而是直接调用 helpers/base + helpers/actions
 * 中已有的函数（与 dom-tool.ts 共享同一套底层能力）
 */
export async function dispatchDomAction(
  action: string,
  params: Record<string, unknown>,
  refStore: RefStore,
): Promise<string> {
  const selector = params.selector as string;
  // ... 根据 action 类型调用对应 helpers
  // click → dispatchClickEvents + retarget + actionability
  // fill → executeFillOnResolvedTarget
  // select_option → 原生 select + findVisibleOptionByText
  // type → dispatchInputEvents (逐字符)
  // hover → dispatchHoverEvents + forceHoverStyles
  // scroll → 元素 scrollBy
  // press → executePress (keyboard)
  // ...
}
```

### 4.4 IIFE 构建配置

```typescript
// tsdown.config.ts 新增构建目标
{
  entry: "src-v2/web/rpc-iife-entry.ts",  // 新增入口
  format: "iife",
  name: "AutoPilotRpc",
  clean: false,
  outDir: "dist-iife",
  external: [],  // 所有依赖内联
  // 产物: dist-iife/autopilot-v2-web-rpc.js
}
```

**rpc-iife-entry.ts**:
```typescript
// 自动调用 createAutoPilotRpc()
import { createAutoPilotRpc } from "./rpc/index.js";
createAutoPilotRpc();
```

## 五、关键流程

### 5.1 edgePageAgent.chat() 一次完整循环（v2.0）

```
用户输入 → runEdgePageAgent(params)
  ├─ 1. AutoPilotBridge.injectIIFE(wc)              ← 确保注入
  ├─ 2. OBSERVE: observeAll()
  │    ├─ 当前 Tab: AutoPilotBridge.generateSnapshot(wc)  ← RPC 快照
  │    └─ 后台 Tab: getPageInfo('url_title')              ← 只读摘要
  ├─ 3. THINK: streamText (Vercel AI SDK)           ← 不变
  │    └─ 模型输出 AgentOutput action
  ├─ 4. ACT: TOOL_DISPATCH[action.name]
  │    └─ AutoPilotBridge.executeTool(wc, action, params)
  │         ├─ highlightElement(wc, hashId)         ← 高亮
  │         ├─ requestApproval() (危险操作)          ← F36 审批
  │         ├─ wc.executeJavaScript('window.__ap_rpc__.executeDomAction(...)')
  │         └─ clearHighlights(wc)                  ← 清除高亮
  ├─ 5. 快照变化检测（新增）
  │    ├─ fingerprint = computeSnapshotFingerprint(snapshot)
  │    └─ 与上轮 fingerprint 比较 → 无效点击检测
  └─ 6. 循环直到 done/maxSteps/user abort
```

### 5.2 快照变化检测（新增增强）

```typescript
// 主进程直接 import agentpage npm 纯函数
import { computeSnapshotFingerprint, computeSnapshotDiff } from 'agentpage';

// 在 edgePageAgent 的循环中
const currentFingerprint = computeSnapshotFingerprint(currentSnapshot);
if (currentFingerprint === lastFingerprint && action.name === 'click') {
  // 无效点击检测：快照未变但执行了点击
  observations.push('⚠️ 点击未产生页面变化，元素可能无效');
}
lastFingerprint = currentFingerprint;
```

### 5.3 断言系统接入（可选增强）

```typescript
// 主进程直接 import agentpage npm 断言函数
import { evaluateAssertions } from 'agentpage';

// 在 edgePageAgent 中新增 assert 工具
if (action.name === 'assert') {
  const assertionResult = await evaluateAssertions({
    client: createAIClient(autopilotConfig),  // 独立 AI 请求
    snapshot: currentSnapshot,
    taskAssertions: [{ task: params.message, description: '用户任务' }],
    operations: stepHistory.map(s => s.actionName),
  });
  if (assertionResult.allPassed) {
    yield { type: 'text-delta', content: '✅ 任务断言通过' };
    completed = true;
  }
}
```

> **注意**：断言系统使用独立的 `createAIClient`（AutoPilot 自带），与主循环的 Vercel AI SDK 隔离。这需要额外配置一个 AI Provider（可复用 yuan-platform 的 runtime config）。

### 5.4 工具审批集成

```typescript
// 在 AutoPilotBridge.executeTool 中拦截危险操作
async executeTool(wc, action, params) {
  // 1. 高亮元素
  if (params.selector) {
    await this.highlightElement(wc, params.selector, this.isDangerous(action));
  }

  // 2. 审批检查
  if (this.isDangerous(action) && this.permissionMode === 'ask') {
    const approved = await this.requestApproval(action, params);
    if (!approved) {
      await this.clearHighlights(wc);
      return { success: false, error: { code: 'TOOL_REJECTED', message: '用户拒绝该操作' } };
    }
  }

  // 3. 执行 RPC 调用
  const result = await wc.executeJavaScript(`
    window.__ap_rpc__.executeDomAction(
      ${JSON.stringify(action)},
      ${JSON.stringify(params)}
    )
  `);

  // 4. 清除高亮（非危险操作）
  if (!this.isDangerous(action)) {
    // 高亮在 RPC 层 setTimeout 300ms 自动清除
  }

  return result;
}
```

## 六、元素高亮功能

### 6.1 实现方案（不变，与 v1.0 一致）

```typescript
// AutoPilotBridge.highlightElement()
private async highlightElement(wc: WebContents, hashId: string, dangerous: boolean): Promise<void> {
  const color = dangerous ? '#ff4d4f' : '#52c41a';
  await wc.executeJavaScript(`
    (() => {
      const refStore = window.__ap_rpc__?.getRefStoreInfo?.();
      if (!refStore) return;
      // 通过 RefStore 获取元素（hashId → Element）
      const el = document.querySelector('[data-ap-id="${hashId}"]')
        || window.__ap_rpc__._refStore?.get?.('${hashId}');
      if (!el) return;
      el.style.outline = '3px solid ${color}';
      el.style.outlineOffset = '2px';
      el.style.transition = 'outline 0.15s ease, box-shadow 0.15s ease';
      if (${dangerous}) {
        el.style.boxShadow = '0 0 8px rgba(255, 77, 79, 0.6)';
      }
      if (!${dangerous}) {
        setTimeout(() => {
          el.style.outline = '';
          el.style.outlineOffset = '';
          el.style.boxShadow = '';
        }, 300);
      }
    })();
  `);
}
```

> **实现说明**：高亮通过 `executeJavaScript` 直接操作 DOM style，约 20 行代码。危险操作的高亮持续到审批结果返回后手动清除。

## 七、代码移除与新增清单

### 7.1 移除清单

| 文件 | 行数 | 说明 |
|------|:---:|------|
| `PageControllerBridge.ts` | ~480 | 替换为 `AutoPilotBridge.ts` |
| `pageActionTools/pageClickTool.ts` | ~40 | AutoPilotBridge 自动注册 |
| `pageActionTools/pageTypeTool.ts` | ~40 | 同上 |
| `pageActionTools/pageScrollTool.ts` | ~40 | 同上 |
| `pageActionTools/pageSelectTool.ts` | ~40 | 同上 |
| `pageActionTools/pageHoverTool.ts` | ~40 | 同上 |
| `pageActionTools/pagePressTool.ts` | ~40 | 同上 |
| `pageActionTools/pageScreenshotTool.ts` | ~40 | 保留（wc.capturePage 不变） |
| `pageActionTools/pageGetElementDetailTool.ts` | ~40 | 改为 AutoPilot get_text/get_attr |
| `pageActionTools/pageReadContentTool.ts` | ~40 | 改为 generateSnapshot |
| `pageActionTools/pageWaitTool.ts` | ~40 | 改为 waitForSelector RPC |
| `pageActionTools/pageTabTools.ts` | ~80 | 保留（Tab 管理不变） |
| `pageActionTools/agentStepTool.ts` | ~60 | 保留（AgentOutput schema） |
| `pageActionTools/sessionContext.ts` | ~40 | 保留 |
| `pageActionTools/pageActionSchemas.ts` | ~100 | 保留（Zod schema 复用） |
| `pageActionTools/pageActionErrors.ts` | ~40 | 保留 |
| `elementContextFormatter.ts` | ~100 | AutoPilot 快照自带元素标注 |
| `renderer/pageOperatorScripts/*.ts` | ~500 | 全部移除（不再需要渲染层注入） |
| `resources/page-controller-iife.js` | ~3000 | 替换为 `autopilot-v2-web-rpc.js` |

### 7.2 新增清单

| 文件 | 路径 | 行数 | 说明 |
|------|------|:---:|------|
| `autoPilotBridge.ts` | `src/main/utils/aiRuntime/agents/edge/` | ~250 | AutoPilot RPC IIFE 桥接层 |
| `autopilotHelpers.ts` | `src/main/utils/aiRuntime/agents/edge/` | ~80 | fingerprint/diff/assert 辅助函数封装 |
| `rpc/index.ts` | AutoPilot: `src-v2/web/rpc/` | ~120 | RPC 暴露层 |
| `rpc/action-dispatch.ts` | AutoPilot: `src-v2/web/rpc/` | ~80 | action → helpers 映射 |
| `rpc-iife-entry.ts` | AutoPilot: `src-v2/web/` | ~5 | IIFE 构建入口 |
| `autopilot-v2-web-rpc.js` | `resources/` | 构建产物 | RPC IIFE bundle |

### 7.3 修改清单

| 文件 | 修改内容 |
|------|----------|
| `edgePageAgent.ts` | `PageControllerBridge.*` → `AutoPilotBridge.*`；observeAll 简化；新增 fingerprint 检测 |
| `edgeTools.ts` | 工具注册改为调用 AutoPilotBridge |
| `edgePrompt.ts` | 系统提示词更新工具描述（对齐 AutoPilot action 名） |
| `edgeIpcBridge.ts` | 高亮相关方法委托给 AutoPilotBridge |
| `EdgeAiAgent.ts` | 无需修改（chat() 包装层不变） |
| `AiSidebar/types/edgeIpc.ts` | 操作事件类型对齐新 action 名 |

### 7.4 保留清单

| 文件/模块 | 说明 |
|-----------|------|
| `edgePageAgent.ts` 循环架构 | observe→think→act 不变 |
| Vercel AI SDK 集成 | `streamText` / `tool` / `LanguageModel` 不变 |
| `createProviderCompatContext` | provider 兼容不变 |
| `resolveRuntimeConfigForAccount` | 运行时配置不变 |
| 技能系统 | OpenClaw Skills 不变 |
| F36 工具审批 | 审批流程不变 |
| F38 子智能体 | spawn_subagent 不变 |
| `EdgeAiAgent.ts` | FeatureAgent 包装不变 |
| StreamManager | 流式广播不变 |

## 八、技术选型与约束

### 8.1 构建方案

| 项目 | 方案 |
|------|------|
| AutoPilot 源码目录 | `d:\code\AutoPilot-master`（需 fork，新增 rpc/ 目录） |
| RPC IIFE 构建 | `tsdown src-v2/web/rpc-iife-entry.ts --format iife --name AutoPilotRpc --outDir dist-iife` |
| 产物 | `dist-iife/autopilot-v2-web-rpc.js` → 复制到 yuan-platform `resources/` |
| 依赖内联 | 所有依赖（含 typebox）不 external |
| npm 包引用 | `agentpage` 包从 npm 安装，主进程直接 import core 纯函数 |

### 8.2 agentpage npm 包使用范围

```typescript
// 主进程仅 import 纯函数（不 import engine/web 层）
import {
  computeSnapshotFingerprint,
  computeSnapshotDiff,
  evaluateAssertions,
} from 'agentpage';

// 不 import 的部分（与 yuan-platform 架构不兼容）：
// ❌ executeAgentLoop  — 需要 AIClient 接口，与 Vercel AI SDK 冲突
// ❌ createAIClient    — 无 provider compat，使用 yuan-platform 的替代
// ❌ WebAgent          — 浏览器内运行，主进程不可用
// ❌ ToolRegistry      — 与 yuan-platform 的 toolAdapter 体系不同
```

## 九、风险与缓解

| 风险 | 影响 | 缓解措施 |
|------|------|----------|
| AutoPilot RPC 层需自行维护 | 中 | rpc/ 目录仅 ~200 行，逻辑稳定，AutoPilot 升级时 conflict 极小 |
| RefStore hashID 跨快照一致性 | 中 | resetRefStore(url) 确保 URL 不变时 hash 确定性 |
| Tab 切换后 RefStore 失效 | 中 | `refreshAgent()` 重建 RefStore + 重新生成快照 |
| 断言系统的独立 AI 请求配置 | 低 | 断言为可选增强，首期不接入，后续按需启用 |
| page-agent IIFE 移除影响 F9 | 低 | F9 走 WebSocket CDP，与 page-agent IIFE 无关 |
| AutoPilot 版本升级 | 低 | rpc/ 是独立模块，core 升级不影响 rpc 接口 |

## 十、分支策略

### 10.1 开发分支

| 分支 | 命名 | 基分支 | 说明 |
|------|------|--------|------|
| 迭代分支 | `iteration/ai-runtime-refactor` | `main` | 迭代主分支 |
| 功能分支 | `iteration/ai-runtime-refactor/feat/F41-EdgeAI替换为AutoPilot` | `iteration/ai-runtime-refactor` | 本子任务专用分支 |

### 10.2 工作目录规划

| 目录 | 说明 | Git 仓库 |
|------|------|----------|
| `d:\code\me\yuan-platform` | 主项目 | 项目主仓库 |
| `d:\code\AutoPilot-master` | AutoPilot 源码（新增 rpc/ 目录） | Fork（需 push 到独立远端） |

AutoPilot 的 RPC IIFE 构建产物 `dist-iife/autopilot-v2-web-rpc.js` 复制到 yuan-platform 仓库的 `resources/` 目录下，随仓库版本管理。

## 十一、与 F39 的关系

F39（WebView 调试与外部浏览器控制）依赖 `edgePageAgent.ts` 的 `TOOL_DISPATCH` 架构。由于 v2.0 **保留** edgePageAgent.ts 循环，F39 的设计方案**无需修改**即可适配：

- F39 的 `registerExtraEdgeTool()` + `_serverId` 注入机制不受影响
- F39 的 `initDispatch()` 检测 `_serverId` 逻辑不受影响
- F39 开发顺序：F41 先行（替换 DOM 操作层），F39 后续（新增 DevTools 调试层）
