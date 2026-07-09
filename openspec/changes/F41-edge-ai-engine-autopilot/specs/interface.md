# F41-Edge AI引擎替换为AutoPilot — 接口设计文档

## 文档信息

| 属性 | 值 |
|------|-----|
| 文档版本 | v2.0（基于架构设计文档 v2.0 与 AutoPilot v2 实际源码重写） |
| 创建日期 | 2026-06-20 |
| 最后更新 | 2026-07-06 |
| 状态 | 草案（修订版） |
| 关联文档 | 架构设计文档 / 产品需求文档 / F39-接口设计文档 |

## v1.0 偏差修正摘要

> ⚠️ 本版修正 v1.0 接口设计中与 AutoPilot v2 实际源码不匹配的接口定义。详见架构设计文档第一章「v1.0 架构偏差修正说明」。

| # | v1.0 接口（错误） | v2.0 接口（修正） |
|---|---|---|
| 1 | `window.__AUTOPILOT__.executeTool(name, args)` | `window.__ap_rpc__.executeDomAction(action, params)` |
| 2 | `window.__AUTOPILOT__.generateSnapshot()` | `window.__ap_rpc__.generateSnapshot(options)` |
| 3 | `AutoPilotBridge.registerTools(registry, wc)` | 移除（保留 Vercel AI SDK `tool()` 体系） |
| 4 | `import { createAIClient } from 'agentpage'` | 移除（保留 yuan-platform provider compat） |
| 5 | `import { executeAgentLoop } from 'agentpage'` | 移除（保留 edgePageAgent 自循环） |
| 6 | `autoPilotStreamAdapter.ts` | 移除（不再需要 callback → AsyncIterable） |
| 7 | `BridgeToolDef.schema: TSchema`（typebox） | 移除（改用 Zod schema，保留现有体系） |

## 一、AutoPilotBridge 主进程接口

### 1.1 类定义

```typescript
// src/main/utils/aiRuntime/agents/edge/autoPilotBridge.ts

import type { WebContents } from 'electron';

/** 桥接层配置 */
interface AutoPilotBridgeOptions {
  /** IIFE bundle 文件绝对路径（指向 autopilot-v2-web-rpc.js） */
  iifePath: string;
  /** 工具操作默认超时（ms），默认 30000 */
  defaultTimeout?: number;
  /** 注入后就绪等待时间（ms），默认 1000 */
  readinessWait?: number;
}

/** 工具调用结果（与 v1.0 保持兼容） */
interface BridgeToolResult {
  /** 是否成功 */
  success: boolean;
  /** 返回数据（如元素文本、属性值等） */
  data?: unknown;
  /** 错误信息 */
  error?: {
    /** 错误码 */
    code: string;
    /** 错误描述 */
    message: string;
    /** 是否可重试 */
    retryable?: boolean;
  };
}

/** 快照生成选项 */
interface BridgeSnapshotOptions {
  /** 最大 DOM 深度，默认 12 */
  maxDepth?: number;
  /** 最大节点数，默认 500 */
  maxNodes?: number;
  /** 最大子节点数，默认 30 */
  maxChildren?: number;
  /** 是否仅视口内节点，默认 false */
  viewportOnly?: boolean;
  /** 是否剪枝布局容器，默认 true */
  pruneLayout?: boolean;
}

/** 快照生成结果 */
interface BridgeSnapshotResult {
  /** 快照文本（含 hashID 标注的结构化 DOM） */
  snapshot: string;
  /** RefStore 当前大小（已注册的元素数量） */
  refStoreSize: number;
}

class AutoPilotBridge {
  /** 构造桥接实例 */
  constructor(options: AutoPilotBridgeOptions);

  /**
   * 注入 AutoPilot v2 Web RPC IIFE 到 WebView
   * - 读取 resources/autopilot-v2-web-rpc.js
   * - 通过 webContents.executeJavaScript() 注入
   * - 等待 window.__ap_rpc__ 就绪
   * - 每个 webContents 仅注入一次（导航后自动检测并重注入）
   */
  async injectIIFE(wc: WebContents): Promise<void>;

  /**
   * 生成当前页面快照
   * - 调用 window.__ap_rpc__.generateSnapshot(options)
   * - 返回快照文本（含 hashID 标注）与 RefStore 大小
   */
  async generateSnapshot(
    wc: WebContents,
    options?: BridgeSnapshotOptions,
  ): Promise<BridgeSnapshotResult>;

  /**
   * 在 WebView 中执行 AutoPilot DOM 工具
   * - 调用 window.__ap_rpc__.executeDomAction(action, params)
   * - action 枚举见 1.3 节
   * - 内部含超时控制 + 高亮注入 + 审批拦截
   */
  async executeTool(
    wc: WebContents,
    action: string,
    params: Record<string, unknown>,
    timeout?: number,
  ): Promise<BridgeToolResult>;

  /**
   * 执行导航操作
   * - goto：主进程直接调用 webContents.loadURL()，不走 RPC
   * - back/forward/reload：调用 webContents.navigationHistory.goBack/forward() 或 reload()
   */
  async executeNavigate(
    wc: WebContents,
    action: 'goto' | 'back' | 'forward' | 'reload',
    url?: string,
  ): Promise<BridgeToolResult>;

  /**
   * Tab 切换后刷新
   * - 检查新 Tab 是否已注入 RPC IIFE
   * - 如未注入：注入 IIFE
   * - 如已注入：调用 resetRefStore(newUrl) 重建 RefStore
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
    dangerous: boolean,
  ): Promise<void>;

  /** 清除所有高亮样式 */
  async clearHighlights(wc: WebContents): Promise<void>;

  /** 销毁桥接实例，释放资源 */
  destroy(): void;
}
```

### 1.2 BridgeSessionState 会话状态

```typescript
/** 单个 Edge AI 会话的桥接状态 */
interface BridgeSessionState {
  /** 当前选中 Tab 的 webContents（操作目标） */
  activeWebContents: WebContents | null;
  /** 已注入 RPC IIFE 的 webContents id 集合 */
  injectedWebContents: Set<number>;
  /** 会话级权限模式 */
  permissionMode: 'explore' | 'ask' | 'auto';
  /** 上一轮快照指纹（用于变化检测） */
  lastFingerprint: string | null;
}
```

### 1.3 executeTool action 枚举

> 与架构设计文档 3.2 节工具映射表一致。导航类动作走 `executeNavigate()`，不走 `executeTool()`。

| action | 对应 AutoPilot 工具 | isDangerous | isDomMutation | 说明 |
|---|---|:---:|:---:|---|
| `click` | `dom.click` | ✅ | ✅ | Playwright 级完整事件链 |
| `hover` | `dom.hover` | ❌ | ❌ | 完整 pointer/mouse 事件链 |
| `type` | `dom.type` | ❌ | ✅ | 逐字符输入，触发 input 事件 |
| `fill` | `dom.fill` | ❌ | ✅ | 清空+填入，表单专用 |
| `select_option` | `dom.select_option` | ❌ | ✅ | 原生+自定义下拉 |
| `press` | `dom.press` | ✅ | ✅ | 支持修饰键组合 |
| `scroll` | `dom.scroll` | ❌ | ❌ | 元素级滚动 |
| `clear` | `dom.clear` | ❌ | ✅ | 清空输入框 |
| `check` | `dom.check` | ❌ | ✅ | 复选框勾选 |
| `uncheck` | `dom.uncheck` | ❌ | ✅ | 复选框取消 |
| `set_viewport_size` | `dom.set_viewport_size` | ❌ | ✅ | 视口尺寸调整 |
| `upload_file` | `dom.upload_file` | ✅ | ✅ | 文件上传 |
| `get_text` | `dom.get_text` | ❌ | ❌ | 获取元素文本 |
| `get_attr` | `dom.get_attr` | ❌ | ❌ | 获取元素属性 |

### 1.4 危险操作判定

```typescript
/** 危险操作集合（需触发 F36 审批） */
const DANGEROUS_ACTIONS = new Set([
  'click',
  'press',
  'upload_file',
]);

/** 是否为危险操作 */
function isDangerousAction(action: string): boolean {
  return DANGEROUS_ACTIONS.has(action);
}

/** 是否会导致 DOM 结构变化（需刷新快照） */
const DOM_MUTATION_ACTIONS = new Set([
  'click', 'type', 'fill', 'select_option', 'press',
  'clear', 'check', 'uncheck', 'set_viewport_size', 'upload_file',
]);

/** 是否为 DOM 变化操作 */
function isDomMutationAction(action: string): boolean {
  return DOM_MUTATION_ACTIONS.has(action);
}
```

## 二、WebView RPC 接口（window.__ap_rpc__）

### 2.1 RPC 暴露层总览

AutoPilot v2 Web RPC IIFE 注入后，在 `window.__ap_rpc__` 上暴露以下接口：

```typescript
/** AutoPilot RPC 暴露层接口定义 */
interface AutoPilotRpc {
  /** 生成页面快照 */
  generateSnapshot(options?: BridgeSnapshotOptions): BridgeSnapshotResult;

  /** 执行 DOM 动作 */
  executeDomAction(
    action: string,
    params: Record<string, unknown>,
  ): Promise<{ success: boolean; content: string; error?: string }>;

  /** 获取页面信息（url/title/url_title） */
  getPageInfo(field: 'url' | 'title' | 'url_title'): string;

  /** 重置 RefStore（Tab 切换/导航后） */
  resetRefStore(url?: string): void;

  /** 获取 RefStore 信息 */
  getRefStoreInfo(): { size: number; url: string };

  /** 通过 hashId 获取元素信息（用于高亮） */
  getElementByRef(hashId: string): { found: boolean; tagName: string } | null;

  /** 等待选择器匹配 */
  waitForSelector(
    selector: string,
    state: 'attached' | 'visible' | 'hidden' | 'detached',
    timeout: number,
  ): Promise<{ success: boolean; error?: string }>;

  /** 销毁 RPC 实例 */
  destroy(): void;
}
```

### 2.2 generateSnapshot 快照生成

```typescript
/**
 * 生成页面快照
 * - 基于 generateSnapshot(document.body, opts, refStore)
 * - 返回含 hashID 标注的结构化 DOM 文本
 *
 * @param options - 快照生成选项
 * @returns 快照文本 + RefStore 大小
 */
function generateSnapshot(options?: {
  maxDepth?: number;      // 默认 12
  maxNodes?: number;      // 默认 500
  maxChildren?: number;   // 默认 30
  viewportOnly?: boolean; // 默认 false
  pruneLayout?: boolean;  // 默认 true
}): {
  snapshot: string;
  refStoreSize: number;
};
```

### 2.3 executeDomAction DOM 动作执行

```typescript
/**
 * 执行 DOM 动作
 * - 复用 dom-tool 的 action 分发逻辑（dispatchDomAction）
 * - 内部调用 helpers/base + helpers/actions 已有函数
 *
 * @param action - 动作名（见 1.3 枚举）
 * @param params - 动作参数（selector 必填，其余按 action 类型不同）
 * @returns 执行结果
 */
async function executeDomAction(
  action: string,
  params: {
    /** 元素选择器（优先 #hashID，兼容 CSS） */
    selector: string;
    /** type/fill 动作的输入文本 */
    text?: string;
    /** select_option 动作的值 */
    value?: string;
    /** select_option 动作的标签文本 */
    label?: string;
    /** press 动作的按键 */
    key?: string;
    /** scroll 动作的方向 */
    direction?: 'up' | 'down' | 'left' | 'right';
    /** scroll 动作的量 */
    amount?: number;
    /** 通用扩展参数 */
    [key: string]: unknown;
  },
): Promise<{
  /** 是否成功 */
  success: boolean;
  /** 结果内容（如 get_text 返回的文本） */
  content: string;
  /** 错误信息（失败时） */
  error?: string;
}>;
```

### 2.4 getPageInfo 页面信息获取

```typescript
/**
 * 获取页面信息（轻量，用于后台 Tab 只读感知）
 * @param field - 'url' | 'title' | 'url_title'
 * @returns 对应信息字符串
 */
function getPageInfo(field: 'url' | 'title' | 'url_title'): string;
```

### 2.5 resetRefStore RefStore 重置

```typescript
/**
 * 重置 RefStore
 * - Tab 切换或导航完成后调用
 * - 传入 url 时按 URL 重建确定性 hash；不传时清空
 * @param url - 新的页面 URL（可选）
 */
function resetRefStore(url?: string): void;
```

### 2.6 getRefStoreInfo RefStore 信息

```typescript
/**
 * 获取 RefStore 当前状态
 * @returns 大小与关联 URL
 */
function getRefStoreInfo(): {
  /** 已注册元素数量 */
  size: number;
  /** 关联的页面 URL */
  url: string;
};
```

### 2.7 getElementByRef 元素查询

```typescript
/**
 * 通过 hashId 查询元素是否存在（用于高亮前的校验）
 * - 不直接返回 DOM 元素（无法跨进程传递）
 * - 返回元素基本信息供主进程判断
 *
 * @param hashId - 快照中的 hashID
 * @returns 元素信息或 null
 */
function getElementByRef(hashId: string): {
  found: boolean;
  tagName: string;
} | null;
```

### 2.8 waitForSelector 选择器等待

```typescript
/**
 * 等待选择器匹配指定状态
 * - 复用 wait-helpers 逻辑
 *
 * @param selector - CSS 选择器或 #hashID
 * @param state - 期望状态
 * @param timeout - 超时（ms）
 */
async function waitForSelector(
  selector: string,
  state: 'attached' | 'visible' | 'hidden' | 'detached',
  timeout: number,
): Promise<{ success: boolean; error?: string }>;
```

## 三、AI 工具接口（Agent 可见）

> AI 可见的工具定义保留在 `edgePageAgent.ts` 的 `TOOL_DISPATCH` 中，使用 Vercel AI SDK 的 `tool()` + Zod schema。以下为工具参数定义，与 RPC 层 action 对齐。

### 3.1 click 点击元素

```typescript
{
  name: 'click',
  description: '点击页面中的某个元素',
  parameters: {
    /** 元素的 hashID（来自快照）或 CSS 选择器 */
    selector: { type: 'string', description: '元素选择器（hashID 或 CSS）' },
    /** 点击次数，默认 1 */
    clickCount: { type: 'number', optional: true, description: '点击次数' },
  },
}
```

### 3.2 fill 填充输入

```typescript
{
  name: 'fill',
  description: '在输入框中填入文本（清空原有内容后输入）',
  parameters: {
    selector: { type: 'string', description: '输入框选择器' },
    text: { type: 'string', description: '要填入的文本' },
  },
}
```

### 3.3 type 逐字符输入

```typescript
{
  name: 'type',
  description: '逐字符输入文本（触发 input/change 事件，模拟真实键盘）',
  parameters: {
    selector: { type: 'string', description: '输入框选择器' },
    text: { type: 'string', description: '要输入的文本' },
    /** 每个字符间隔（ms），默认 50 */
    delay: { type: 'number', optional: true, description: '字符间隔' },
  },
}
```

### 3.4 select_option 选择下拉选项

```typescript
{
  name: 'select_option',
  description: '选择下拉选项（支持 value/label 两种策略）',
  parameters: {
    selector: { type: 'string', description: 'select 元素选择器' },
    /** 按 value 选择 */
    value: { type: 'string', optional: true, description: '按 value 选择' },
    /** 按 label 文本选择 */
    label: { type: 'string', optional: true, description: '按 label 选择' },
  },
}
```

### 3.5 scroll 滚动

```typescript
{
  name: 'scroll',
  description: '滚动元素或页面',
  parameters: {
    selector: { type: 'string', optional: true, description: '目标元素（不填则滚动页面）' },
    direction: {
      type: 'string',
      enum: ['up', 'down', 'left', 'right'],
      description: '滚动方向',
    },
    amount: { type: 'number', optional: true, description: '滚动量（px）' },
  },
}
```

### 3.6 press 按键

```typescript
{
  name: 'press',
  description: '在元素上按下按键（支持修饰键组合，如 Control+Enter）',
  parameters: {
    selector: { type: 'string', description: '目标元素选择器' },
    key: { type: 'string', description: '按键名（如 Enter/Tab/Escape）' },
  },
}
```

### 3.7 hover 悬停

```typescript
{
  name: 'hover',
  description: '鼠标悬停在元素上（触发 mouseover/mouseenter 事件）',
  parameters: {
    selector: { type: 'string', description: '目标元素选择器' },
  },
}
```

### 3.8 navigate 导航

```typescript
{
  name: 'navigate',
  description: '页面导航（goto/back/forward/reload）',
  parameters: {
    action: {
      type: 'string',
      enum: ['goto', 'back', 'forward', 'reload'],
      description: '导航动作',
    },
    /** goto 动作的 URL */
    url: { type: 'string', optional: true, description: '目标 URL（仅 goto）' },
  },
}
```

### 3.9 get_text 获取文本

```typescript
{
  name: 'get_text',
  description: '获取元素的文本内容',
  parameters: {
    selector: { type: 'string', description: '目标元素选择器' },
  },
}
```

### 3.10 read_content 读取页面内容（增强）

```typescript
{
  name: 'read_content',
  description: '生成当前页面快照（含 hashID 标注的结构化 DOM）',
  parameters: {
    /** 快照选项 */
    maxDepth: { type: 'number', optional: true, description: '最大 DOM 深度' },
    viewportOnly: { type: 'boolean', optional: true, description: '仅视口内节点' },
  },
}
```

## 四、agentpage npm 包接口（主进程直接 import）

> 仅 import core 层纯函数，不 import engine/web 层（与 yuan-platform 架构不兼容）。

### 4.1 可 import 的纯函数

```typescript
// 主进程直接 import
import {
  /** 计算快照指纹（用于变化检测） */
  computeSnapshotFingerprint,
  /** 计算快照差异（返回变化的 hashID 列表） */
  computeSnapshotDiff,
} from 'agentpage';

/**
 * 计算快照指纹
 * @param snapshot - 快照文本
 * @returns 确定性指纹字符串（MD5 hash）
 */
function computeSnapshotFingerprint(snapshot: string): string;

/**
 * 计算两个快照的差异
 * @param before - 变化前快照
 * @param after - 变化后快照
 * @returns 差异描述列表（hashID 级别）
 */
function computeSnapshotDiff(
  before: string,
  after: string,
): string[];
```

### 4.2 断言系统接口（可选增强）

> 断言系统为**可选增强**，首期不接入。接口定义保留供后续扩展参考。

```typescript
// 可选 import（首期不启用）
import {
  /** 评估任务断言（独立 AI 请求判断任务完成） */
  evaluateAssertions,
} from 'agentpage';

/** 断言评估配置 */
interface AssertionConfig {
  /** AI Client（fetch-based，需独立配置） */
  client: AIClient;
  /** 当前页面快照 */
  snapshot: string;
  /** 任务断言列表 */
  taskAssertions: Array<{
    /** 任务描述 */
    task: string;
    /** 详细说明 */
    description: string;
  }>;
  /** 历史操作列表 */
  operations: string[];
}

/** 断言评估结果 */
interface AssertionResult {
  /** 是否全部通过 */
  allPassed: boolean;
  /** 各断言结果 */
  results: Array<{
    /** 任务描述 */
    task: string;
    /** 是否通过 */
    passed: boolean;
    /** AI 判断理由 */
    reason: string;
  }>;
}

/**
 * 评估任务断言
 * - 使用独立 AI 请求判断任务是否完成
 * - 与主循环的 Vercel AI SDK 隔离
 */
async function evaluateAssertions(
  config: AssertionConfig,
): Promise<AssertionResult>;
```

> ⚠️ **断言系统使用注意**：
> - 断言的 `createAIClient` 是 AutoPilot 自带的 fetch-based 封装，无 provider compat
> - 需要额外配置一个 AI Provider（可复用 yuan-platform 的 runtime config）
> - 首期不接入，后续按需启用

### 4.3 禁止 import 的接口

```typescript
// ❌ 禁止 import（与 yuan-platform 架构不兼容）
import { executeAgentLoop } from 'agentpage';  // 需要 AIClient，与 Vercel AI SDK 冲突
import { createAIClient } from 'agentpage';    // 无 provider compat
import { WebAgent } from 'agentpage';          // 浏览器内运行，主进程不可用
import { ToolRegistry } from 'agentpage';      // 与 toolAdapter 体系不同
```

## 五、IPC 通信接口

> 保留多 Tab 只读感知，IPC 通信用于主进程与渲染进程的协调。

### 5.1 main → renderer（操作请求）

```typescript
/** 执行 DOM 工具请求 */
interface AutoPilotExecutePayload {
  /** 请求 ID（用于结果匹配） */
  requestId: string;
  /** DOM 动作名（见 1.3 枚举） */
  action: string;
  /** 动作参数 */
  params: Record<string, unknown>;
}

/** 生成快照请求 */
interface AutoPilotSnapshotPayload {
  /** 请求 ID */
  requestId: string;
  /** 快照选项 */
  options?: BridgeSnapshotOptions;
}
```

### 5.2 renderer → main（操作结果）

```typescript
/** 工具执行结果 */
interface AutoPilotToolResultPayload {
  /** 请求 ID（与 5.1 匹配） */
  requestId: string;
  /** 执行结果 */
  result: BridgeToolResult;
}
```

### 5.3 renderer → main（Tab 事件）

```typescript
/** Tab 事件通知 */
interface AutoPilotTabEventPayload {
  /** 事件类型 */
  type: 'tab-switched' | 'tab-closed' | 'navigation-completed';
  /** 关联的 Tab ID */
  tabId: string;
  /** 新 URL（navigation-completed 时携带） */
  url?: string;
}
```

## 六、元素高亮接口

### 6.1 高亮注入

高亮功能在 `AutoPilotBridge.executeTool()` 内部实现，不暴露独立方法。**仅对参数中包含 `selector`（hashID）的 DOM 工具执行高亮**，导航类/页面信息类工具不触发高亮。

```typescript
// AutoPilotBridge.highlightElement() 内部实现
async highlightElement(wc: WebContents, hashId: string, dangerous: boolean): Promise<void> {
  const color = dangerous ? '#ff4d4f' : '#52c41a';
  await wc.executeJavaScript(`
    (() => {
      // 通过 RPC 层查询元素
      const info = window.__ap_rpc__?.getElementByRef(${JSON.stringify(hashId)});
      if (!info || !info.found) return;

      // 通过 data 属性定位元素（RefStore 注册时标注）
      const el = document.querySelector('[data-ap-id="${hashId}"]');
      if (!el) return;

      el.style.outline = '3px solid ${color}';
      el.style.outlineOffset = '2px';
      el.style.transition = 'outline 0.15s ease, box-shadow 0.15s ease';

      if (${dangerous}) {
        el.style.boxShadow = '0 0 8px rgba(255, 77, 79, 0.6)';
      } else {
        // 普通操作 300ms 后自动清除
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

### 6.2 高亮清除

```typescript
/** 清除所有高亮样式（危险操作审批后调用） */
async clearHighlights(wc: WebContents): Promise<void> {
  await wc.executeJavaScript(`
    document.querySelectorAll('[style*="outline"]').forEach(el => {
      el.style.outline = '';
      el.style.outlineOffset = '';
      el.style.boxShadow = '';
    });
  `);
}
```

## 七、快照变化检测接口（新增）

### 7.1 指纹计算与差异检测

```typescript
// src/main/utils/aiRuntime/agents/edge/autopilotHelpers.ts

import {
  computeSnapshotFingerprint,
  computeSnapshotDiff,
} from 'agentpage';

/**
 * 检测快照是否发生变化
 * @param currentSnapshot - 当前快照
 * @param lastFingerprint - 上一轮指纹
 * @returns 是否变化 + 新指纹
 */
function detectSnapshotChange(
  currentSnapshot: string,
  lastFingerprint: string | null,
): {
  /** 快照是否发生变化 */
  changed: boolean;
  /** 当前指纹（供下一轮使用） */
  fingerprint: string;
  /** 差异描述（变化时携带） */
  diff?: string[];
};

/**
 * 无效点击检测
 * - 执行了 click 但快照未变化 → 元素可能无效
 * @param action - 执行的动作
 * @param changed - 快照是否变化
 * @returns 是否为无效点击
 */
function isIneffectiveClick(
  action: string,
  changed: boolean,
): boolean;
```

### 7.2 在 edgePageAgent 循环中的集成

```typescript
// edgePageAgent.ts 循环中的使用示例
const currentSnapshot = await bridge.generateSnapshot(wc);
const { changed, fingerprint, diff } = detectSnapshotChange(
  currentSnapshot.snapshot,
  sessionState.lastFingerprint,
);

if (!changed && action.name === 'click') {
  // 无效点击检测
  observations.push('⚠️ 点击未产生页面变化，元素可能无效');
}

if (diff && diff.length > 0) {
  observations.push(`📋 页面变化: ${diff.join(', ')}`);
}

sessionState.lastFingerprint = fingerprint;
```

## 八、工具审批集成接口（F36）

### 8.1 审批拦截点

```typescript
// AutoPilotBridge.executeTool() 内部逻辑
async executeTool(wc, action, params, timeout) {
  // 1. 高亮元素
  if (params.selector) {
    await this.highlightElement(wc, params.selector, isDangerousAction(action));
  }

  // 2. 审批检查（危险操作 + ask 模式）
  if (isDangerousAction(action) && this.permissionMode === 'ask') {
    const approved = await this.requestApproval(action, params);
    if (!approved) {
      await this.clearHighlights(wc);
      return {
        success: false,
        error: {
          code: 'TOOL_REJECTED',
          message: '用户拒绝该操作',
          retryable: false,
        },
      };
    }
  }

  // 3. 执行 RPC 调用
  const result = await wc.executeJavaScript(`
    window.__ap_rpc__.executeDomAction(
      ${JSON.stringify(action)},
      ${JSON.stringify(params)}
    )
  `);

  // 4. 危险操作完成后清除高亮
  if (isDangerousAction(action)) {
    await this.clearHighlights(wc);
  }

  return result;
}
```

### 8.2 审批请求接口

```typescript
/** 审批请求（委托给 F36 工具审批系统） */
interface ApprovalRequest {
  /** 动作名 */
  action: string;
  /** 动作参数 */
  params: Record<string, unknown>;
  /** 元素描述（用于 UI 展示） */
  elementDescription?: string;
  /** 请求 ID */
  requestId: string;
}

/** 审批结果 */
interface ApprovalResult {
  /** 是否批准 */
  approved: boolean;
  /** 用户选择的权限模式变更（如"本次允许"/"始终允许"） */
  permissionUpdate?: 'once' | 'always' | 'never';
}

/**
 * 请求用户审批
 * - 委托给 F36 ToolApproval 组件
 * - 返回用户决策
 */
async function requestApproval(
  request: ApprovalRequest,
): Promise<ApprovalResult>;
```

## 九、错误码定义

### 9.1 RPC 层错误码

| 错误码 | 含义 | 可重试 |
|--------|------|:---:|
| `RPC_NOT_READY` | RPC IIFE 未注入或未就绪 | ✅ |
| `ELEMENT_NOT_FOUND` | 元素未找到（hashID 失效） | ❌ |
| `ELEMENT_NOT_VISIBLE` | 元素不可见 | ❌ |
| `ELEMENT_NOT_INTERACTABLE` | 元素不可交互（disabled/readonly） | ❌ |
| `ACTION_TIMEOUT` | 动作执行超时 | ✅ |
| `NAVIGATION_TIMEOUT` | 导航超时 | ✅ |
| `SELECTOR_INVALID` | 选择器格式错误 | ❌ |
| `ACTION_NOT_SUPPORTED` | 不支持的 action 类型 | ❌ |

### 9.2 桥接层错误码

| 错误码 | 含义 | 可重试 |
|--------|------|:---:|
| `INJECT_FAILED` | IIFE 注入失败 | ✅ |
| `WEBCONTENTS_DESTROYED` | webContents 已销毁 | ❌ |
| `TOOL_REJECTED` | 用户拒绝审批 | ❌ |
| `SNAPSHOT_EMPTY` | 快照为空（页面未加载） | ✅ |
| `REFSTORE_EXPIRED` | RefStore 过期（需 refreshAgent） | ✅ |

## 十、接口版本兼容性

### 10.1 与 v1.0 的兼容策略

| 接口 | v1.0 | v2.0 | 兼容性 |
|------|------|------|--------|
| `BridgeToolResult` | 保留 | 不变 | ✅ 完全兼容 |
| `BridgeSnapshotOptions` | 保留 | 不变 | ✅ 完全兼容 |
| `AutoPilotBridge.injectIIFE()` | 保留 | 参数名变化 | ⚠️ 配置项兼容 |
| `AutoPilotBridge.generateSnapshot()` | 返回 string | 返回 `{snapshot, refStoreSize}` | ❌ 破坏性变更 |
| `AutoPilotBridge.executeTool()` | `(wc, name, args)` | `(wc, action, params)` | ❌ 破坏性变更 |
| `window.__AUTOPILOT__` | 全局对象 | 不存在 | ❌ 移除 |
| `createAIClient` | Provider 配置 | 移除 | ❌ 移除 |
| `executeAgentLoop` | 循环配置 | 移除 | ❌ 移除 |

### 10.2 迁移注意事项

1. **`generateSnapshot()` 返回值变更**：所有调用方需从 `string` 改为解构 `{ snapshot, refStoreSize }`
2. **`executeTool()` 参数变更**：`toolName` → `action`，`args` → `params`，语义对齐
3. **移除 `registerTools()`**：工具注册回归 `edgePageAgent.ts` 的 `TOOL_DISPATCH`
4. **移除流式适配**：不再需要 `autoPilotStreamAdapter.ts`，保留 edgePageAgent 的 AsyncGenerator
