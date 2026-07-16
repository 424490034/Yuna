## Why

当前 AI 消息列表中模型回复（assistant message）的**展示逻辑**和**视觉排列**都存在严重问题：

**展示逻辑问题（核心）**：
- 工具调用、MCP 调用、Skills 调用、思维链等"过程内容"与最终回复文本**平铺渲染**，没有分区归类。用户看到的界面是：思考过程 → 子智能体卡片 → Markdown 文本 → 翻译块 → 文件附件 → 工具调用分组（重复渲染）→ 引用来源 → 错误块 → Token 指标，所有内容混在一起，最终答案被过程内容淹没。
- 对比 cherry-studio 的设计：它将 reasoning + tool-call（含 MCP/Skills）归入一个可折叠的 **Process 组**（"已处理 · 12s · 共 3 步"），**最终回复文本始终紧贴在折叠组下方**，用户一眼就能看到模型的核心回答，过程内容按需展开。

**视觉排列问题**：
- BubbleContent.tsx 第 388 行 Markdown 主题 class 逻辑**完全反转**（`isDark ? 'x-markdown-light' : 'x-markdown-dark'`），深色主题下用浅色样式，浅色主题下用深色样式，导致内容不可读
- 颜色硬编码严重（SubagentBlock/ToolRenderers 等大量 `#52c41a`/`#ff4d4f`/`#1890ff` 在深色主题下可读性差）
- 间距不统一、圆角碎片化（4px/6px/8px/10px 四种并存）、`0.5px` 边框行为不可预测
- 操作按钮过多且无溢出处理（assistant 底部最多 10 个按钮挤在单行）
- ThoughtChain 渲染后 MessagePartsRenderer 又重复渲染工具 parts

本次变更以 cherry-studio 为参考标杆，**1:1 对比其消息回复框架的展示逻辑**，重构 yuan-platform 的模型回复分区架构（Process/Result 双区），并系统性修复浅色/深色主题下的视觉问题。

## What Changes

### Process/Result 双区展示架构（P0 核心 — 对齐 cherry-studio 框架逻辑）

- **引入 Part 投影系统**：参照 cherry-studio `messagePartLayouts.ts`，将消息 parts 分为两类：
  - **Process parts**（归入折叠组）：reasoning（思维链）、tool-call（工具调用/MCP/Skills）
  - **Result parts**（始终展示）：text（最终文本）、data-translation（翻译）、file（文件附件）、data-error（错误）、citation（引用）
- **创建 MessageProcessGroup 组件**：将连续的 Process parts 打包为可折叠 accordion
  - 流式中：默认展开，动态标题显示当前工具活动（如"正在搜索..."），实时计时
  - 完成后：自动折叠为摘要（如"已处理 · 12s · 共 3 步"），用户可手动展开
- **重构 BubbleContent 渲染流程**：先渲染 Process 折叠组（思考+工具），再渲染 Result 区（最终文本+附件+错误等），最终答案始终在折叠组下方可见
- **消除重复渲染**：ThoughtChain 和 MessagePartsRenderer 不再各自独立渲染工具 parts，统一由 Process 折叠组内的 ToolBlockGroup 渲染

### 主题与颜色修复（P0 关键）

- **修复 BubbleContent.tsx Markdown 主题 class 反转**：改为 `isDark ? 'x-markdown-dark' : 'x-markdown-light'`，并将主题 class 逻辑下沉到 SafeMarkdown 内部（自动选择，消除调用方出错可能）
- **消除硬编码颜色**：SubagentBlock、ToolRenderers、TranslationBlock、SourcesList、McpConnectionBadge 中所有 `#52c41a`/`#ff4d4f`/`#1890ff`/`#fff`/`rgba(...)` 替换为 CSS 变量 token
- **消除内联样式**：BubbleContent.tsx/SubagentBlock.tsx 中所有 `style={{}}` 迁移到 styled-components

### 设计规范统一

- **圆角规范**：引入 `Radius.ts`（sm=6px / md=8px / lg=10px），消除 `0.5px` 边框（改为 `1px` + 半透明色）
- **间距规范**：引入 `Spacing.ts`（xs=4px / sm=8px / md=12px），统一 block 间垂直间距
- **字体规范**：硬编码 `font-size` 替换为 `FontSize.ts` 枚举，等宽字体统一为单一常量

### Actions 按钮溢出处理

- **横向滚动容器**：参照 cherry-studio，按钮过多时横向滚动而非挤压
- **hover 显隐**：默认隐藏，hover 消息区域或最新 assistant 消息时显示

## Capabilities

### New Capabilities

无新增 capability，本次为已有消息展示层的重构。

### Modified Capabilities

- `ui-design`: 模型回复的分区架构（Process/Result 双区）、视觉规范（圆角、间距、字体、颜色 token）和主题适配（浅色/深色）要求变更
- `interface`: Actions 按钮溢出处理交互方式变更（横向滚动 + hover 显隐），Process 折叠组交互方式新增

## Impact

### 受影响代码

- `src/renderer/src/components/ai/shared/Messages/components/BubbleContent.tsx` — **核心重构**：Process/Result 双区分区、主题 class 修复、内联样式迁移、重复渲染消除
- **新增** `src/renderer/src/components/ai/shared/Messages/components/MessageProcessGroup/` — Process 折叠组组件
- **新增** `src/renderer/src/components/ai/shared/Messages/utils/messagePartLayouts.ts` — Part 投影系统（Process/Result 分类逻辑）
- **新增** `src/renderer/src/components/ai/shared/Messages/components/HorizontalScrollContainer/` — Actions 横向滚动容器
- `src/renderer/src/components/ai/shared/Messages/components/XBubble/` — footer Actions 溢出处理
- `src/renderer/src/components/ai/shared/Messages/components/SubagentBlock.tsx` — 硬编码颜色清除 + 归入 Process 区
- `src/renderer/src/components/ai/shared/Messages/components/ToolRenderers/` — 硬编码颜色清除（10+ 文件）
- `src/renderer/src/components/ai/shared/Messages/components/TranslationBlock/` — 硬编码颜色清除
- `src/renderer/src/components/ai/shared/Messages/Markdown/SafeMarkdown.tsx` — 主题 class 自动选择下沉
- `src/renderer/src/components/ai/shared/Messages/Markdown/SourcesList.tsx` — 硬编码颜色清除
- `src/renderer/src/styles/Color.ts` — 补充缺失 token（如 `textOnPrimary`）
- **新增** `src/renderer/src/styles/Radius.ts` — 圆角设计 token
- **新增** `src/renderer/src/styles/Spacing.ts` — 间距设计 token

### 不受影响

- 消息数据流/transport/hooks 层（useAiChat、SSEChatTransport 等）不变
- 虚拟滚动引擎（MessageVirtualList/chatVirtualizerRuntime）不变
- 持久化层不变
- Part 数据结构不变（YuanMessagePart 联合类型不变，仅改变渲染分区逻辑）

### 风险

- Process/Result 双区架构是渲染层重构，需仔细验证 parts 分类的边界情况（如 AskUserQuestion 工具不应归入 Process 组、错误 part 归入 Result 还是 Process）
- Process 折叠组的流式动画需验证无抖动
- Actions 横向滚动方案需确认触控板/触摸屏体验
- 圆角/间距 token 统一后面广，需逐一回归验证
