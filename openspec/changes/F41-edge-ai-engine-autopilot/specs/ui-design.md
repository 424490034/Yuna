# F41-Edge AI引擎替换为AutoPilot — 页面与动效设计文档

## 一、交互流程

### 1.1 用户发起页面操作

```
用户输入自然语言指令（如"帮我看看评价"）
  → AI 内部调用 read_content 工具（对应 RPC generateSnapshot）感知页面（自动触发，用户无感知）
  → AI 决策调用 click / fill 等操作工具
  → AutoPilotBridge.executeTool 执行 executeJavaScript 到 WebView
  → AutoPilot RPC IIFE 在页面内执行 DOM 动作
  → 操作结果通过 AsyncGenerator + IPC 回传
  → 前端侧边栏显示操作结果摘要
  → AI 继续下一轮，或调用 done 工具收敛完成
```

**关键变化**：
- 不再依赖渲染层注入脚本（`pageOperatorScripts/` 全部移除）
- 所有 DOM 操作统一通过 `executeJavaScript` 在 WebView 内执行
- 前端 UI 表现**与替换前完全一致**（侧边栏不受影响）

### 1.2 元素高亮与反馈

AutoPilot 内置 `RefStore` + hashID 机制，但**不依赖**当前渲染层的 `highlightScript.ts`。替换后通过桥接层 `executeJavaScript` 注入高亮样式：

| 能力 | 替换前 | 替换后 |
|------|--------|--------|
| 元素索引标注 | IIFE 注入标注 | AutoPilot 快照自带 hashID |
| 元素高亮 | `highlightScript.ts` 注入 | `AutoPilotBridge.executeTool()` 内部 ~20 行注入 |
| 操作后反馈 | 操作结果区域显示摘要 | 操作结果区域显示摘要（不变） |
| 危险元素红色标注 | 前端判定 + 红色边框 | 桥接层判定 + executeJavaScript 注入红色边框 |

### 1.3 高亮动效设计

替换后元素高亮通过桥接层 `highlightElement()` 实现，动效细节如下：

| 状态 | 样式 | CSS | 动画 | 清除时机 |
|------|------|-----|------|----------|
| 普通操作 | 绿色边框 | `3px solid #52c41a` + `outlineOffset: 2px` | `transition: 0.15s ease` | 300ms 后自动清除 |
| 危险操作 | 红色边框+阴影 | `3px solid #ff4d4f` + `boxShadow: 0 0 8px rgba(255,77,79,0.6)` | `transition: 0.15s ease` | 用户审批后清除 |
| 操作完成 | 清除所有样式 | `outline: ''; boxShadow: ''` | — | 立即 |

> **实现方式**：通过 `webContents.executeJavaScript()` 直接操作 DOM 元素 style 属性，不依赖页面内脚本。
> **代码量**：约 20 行，集成在 `AutoPilotBridge.executeTool()` 内部。

### 1.4 工具审批交互

复用 F36 ToolApproval 组件，审批流程不变：

```
AI 决策执行危险操作（如 navigate_goto、dom.click 提交按钮）
  → AutoPilotBridge 检测 isDangerous
  → 触发 F36 ToolApproval 审批弹窗
  ┌────────────────────────────┐
  │ AI 想要执行以下操作：      │
  │ 点击「提交」按钮           │
  │ [拒绝] [确认] [始终同意]   │
  └────────────────────────────┘
  → 用户选择后执行或取消
  → 结果返回给 Agent 循环
```

## 二、前端 UI 变更

### 2.1 变更点

| 区域 | 替换前 | 替换后 |
|------|--------|--------|
| 侧边栏操作结果 | 显示 AI 操作步骤 | **不变** |
| 操作结果区域 | 显示工具名 + 参数 | **不变** |
| 元素高亮 | 渲染层 highlightScript.ts 注入 | 桥接层 executeTool 内部实现（绿色普通/红色危险，详见 1.3） |
| 停止按钮 | 中断 Agent 循环（abortSignal） | **不变** |
| 审批弹窗 | F36 组件 | **不变** |

### 2.2 移除的渲染层代码

```
src/renderer/src/pages/EdgeAiPanel/pageOperatorScripts/
├── helpers.ts          ← 移除（由 AutoPilot helpers 替代）
├── clickHoverActions.ts  ← 移除
├── typePressActions.ts   ← 移除
├── scrollSelectActions.ts ← 移除
└── highlightScript.ts    ← 移除（后续可考虑替代实现）
```

## 三、动效设计

### 3.1 AutoPilot 内置动效

| 动效 | 说明 | 是否启用 |
|------|------|----------|
| 操作遮罩（SimulatorMask） | 操作期间显示半透明遮罩阻止用户交互 | ✅ 桥接层控制 |
| 元素高亮边框 | 被操作元素闪烁边框 | ✅ 桥接层 executeTool 内部实现 |
| FAB 浮动按钮 | AutoPilot 内置的浮动控制按钮 | ❌ 不使用（使用现有侧边栏） |

### 3.2 桥接层动效控制

```
AutoPilotBridge.executeTool()
  ├─ 1. 注入遮罩样式（阻止用户交互）
  ├─ 2. 执行工具
  ├─ 3. 等待结果
  └─ 4. 移除遮罩
```

遮罩样式通过 `webContents.insertCSS()` 注入，不依赖页面内 JS：

```css
.__ap_mask__ {
  position: fixed;
  top: 0; left: 0; right: 0; bottom: 0;
  z-index: 2147483647;
  background: transparent;
  cursor: wait;
}
```

## 四、前端状态展示

### 4.1 Agent 循环状态

侧边栏展示 Agent 循环的实时状态：

| 状态 | 显示 |
|------|------|
| 🔄 分析中 | "AI 正在分析页面..." |
| 🔧 执行中 | "正在执行：点击「评价」标签 (dom.click)" |
| ✅ 已完成 | "任务已完成（共执行 5 步）" |
| ⚠️ 受阻 | "操作被用户拒绝" |
| ❌ 异常 | "页面操作失败：元素未找到" |

### 4.2 循环结束原因展示

> v2.0 保留 edgePageAgent 自研循环，**无 REMAINING 协议与 AutoPilot stopReason 体系**。循环结束原因如下：

Agent 循环结束后，侧边栏展示结束原因：

| 结束原因 | 触发条件 | 前端展示 |
|----------|----------|----------|
| 任务完成 | AI 调用 `done` 工具 | "任务已完成（共执行 N 步）" |
| 达到最大步数 | `stepHistory.length >= MAX_STEPS` | "已到达最大执行轮次" |
| 用户停止 | `abortSignal.aborted`（用户点击停止按钮） | "用户已停止" |
| 执行异常 | 工具执行 / LLM 调用抛出错误 | "执行异常：<错误信息>" |

> **反滞止提示（运行中注入，非停止）**：连续滚动无新内容、连续相同动作、接近 MAX_STEPS 等场景，循环会在该轮末尾注入提示文本引导 AI 收尾或换策略，**不直接停止循环**。
