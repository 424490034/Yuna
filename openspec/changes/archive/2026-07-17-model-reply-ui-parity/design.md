# Design: 消息列表模型回复 UI 对齐 cherry-studio 优化

## 1. 核心架构：Process/Result 双区展示

### 1.1 问题根因

当前 BubbleContent.tsx 将所有内容类型**平铺渲染**：

```
当前排列（杂乱）：
┌─────────────────────────────────┐
│ Think + ThoughtChain（思考过程） │ ← Process 内容
│ SubagentBlock（子智能体）        │ ← Process 内容
│ @MentionTags                    │ ← 元数据
│ SafeMarkdown（最终文本）         │ ← Result 内容（被推到中间）
│ TranslationBlock（翻译）         │ ← Result 内容
│ FileCard（文件附件）             │ ← Result 内容
│ MessagePartsRenderer（工具分组） │ ← Process 内容（重复渲染！）
│ Sources（引用来源）              │ ← Result 内容
│ ErrorBlock（错误）               │ ← Result 内容
│ TokenMetrics（Token 指标）       │ ← 元数据
└─────────────────────────────────┘
```

问题：Process 内容（思考+工具）和 Result 内容（最终答案）交错排列，最终答案被淹没在中间。工具 parts 还被 ThoughtChain 和 MessagePartsRenderer 渲染了两次。

### 1.2 cherry-studio 的解法：双投影系统

cherry-studio 通过 `messagePartLayouts.ts` 将 parts 分为两个区域：

```
cherry-studio 排列（清晰）：
┌─────────────────────────────────┐
│ ▶ 已处理 · 12s · 共 3 步        │ ← Process 折叠组（默认折叠）
│   ┌─ 展开时 ─────────────────┐  │
│   │ ThinkingBlock（思维链）   │  │
│   │ ToolBlockGroup（工具组）  │  │
│   └──────────────────────────┘  │
├─────────────────────────────────┤
│ MainTextBlock（最终文本答案）   │ ← Result 区（始终展示）
│ TranslationBlock（翻译）         │
│ FileCard（文件附件）             │
│ ErrorBlock（错误）               │
│ Sources（引用来源）              │
└─────────────────────────────────┘
```

**核心规则**：
- **Process parts**（reasoning + tool-call）→ 归入折叠组，完成后默认折叠
- **Result parts**（text + translation + file + error + citation）→ 始终展示在折叠组下方
- 折叠后用户只看到一行摘要 + 最终答案，信息层次清晰

### 1.3 yuan-platform 采用的方案

**决策**：引入 Process/Result 双区架构，参照 cherry-studio 的 `messagePartLayouts.ts` 投影逻辑。

#### Part 分类规则

| Part 类型 | 归属区域 | 理由 |
|-----------|---------|------|
| `reasoning` | Process | 思维链是过程，不是最终答案 |
| `tool-call`（含 MCP/Skills） | Process | 工具调用是过程 |
| `subagent` | Process | 子智能体是过程的一部分 |
| `text` | Result | 最终文本答案 |
| `data-translation` | Result | 翻译是最终答案的补充 |
| `file` | Result | 文件附件是最终产出 |
| `error` | Result | 错误需要用户直接看到 |
| `citation` | Result | 引用来源是最终答案的参考 |

**特殊处理**：
- `AskUserQuestion` 工具：虽然技术上是 tool-call，但它需要用户交互，归入 **Result 区**（始终展示），不折叠
- `TokenMetrics`：作为元数据，放在 Result 区末尾
- `@MentionTags`：作为元数据，放在 Result 区文本之前

#### 新增文件：messagePartLayouts.ts

```
Messages/utils/messagePartLayouts.ts
```

参照 cherry-studio `messagePartLayouts.ts`，实现：
- `classifyPart(part): 'process' | 'result' | 'metadata'` — Part 分类函数
- `projectParts(parts, isActive): { processEntries, resultEntries }` — 投影函数，将 parts 数组分为两组

#### 新增组件：MessageProcessGroup

```
Messages/components/MessageProcessGroup/
├── MessageProcessGroup.tsx   — 折叠组容器
├── MessageProcessGroup.styles.ts
└── index.ts
```

**行为**：
- **流式中（active）**：默认展开，标题动态显示当前工具活动描述 + 实时计时器（"正在搜索... · 3s"）
- **完成后（completed）**：自动折叠为摘要（"已处理 · 12s · 共 3 步"），用户可手动展开
- **展开内容**：ThinkBlock（思维链）+ ToolBlockGroup（工具调用组），以 ThoughtChain 形式渲染
- **折叠状态**：组件内 local state（`useState`），不持久化

#### BubbleContent 重构后渲染流程

```tsx
// 重构后 BubbleContent 渲染逻辑（伪代码）
const { processEntries, resultEntries } = projectParts(parts, isActive);

return (
  <>
    {/* Process 区 — 折叠组 */}
    {processEntries.length > 0 && (
      <MessageProcessGroup entries={processEntries} isActive={isActive}>
        {ThinkBlock + ThoughtChain（思维链 + 工具调用组）}
      </MessageProcessGroup>
    )}

    {/* Result 区 — 始终展示 */}
    {mentionedModels && <MentionTags />}
    {textContent && <SafeMarkdown>{textContent}</SafeMarkdown>}
    {translationParts.map(...)}
    {fileParts.map(...)}
    {citationParts && <Sources />}
    {errorParts.map(...)}
    {tokenUsage && <TokenMetrics />}
  </>
);
```

**关键变化**：
1. Think + ThoughtChain 不再独立渲染，而是作为 MessageProcessGroup 的子内容
2. MessagePartsRenderer **完全移除**（工具调用统一由 Process 折叠组内的 ThoughtChain 渲染）
3. SubagentBlock 归入 Process 区（作为过程的一部分）
4. 最终文本（SafeMarkdown）始终在折叠组下方，用户一眼可见

### 1.4 保持 @ant-design/x 基础

**决策**：继续使用 `@ant-design/x` 的 `Think`/`ThoughtChain` 组件渲染 Process 折叠组内部，不照搬 cherry-studio 的自研 ThinkingBlock + ToolBlockGroup。

**理由**：
- yuan-platform 技术栈是 styled-components + antd + @ant-design/x，不是 Tailwind + Shadcn UI
- @ant-design/x 的 Think + ThoughtChain 能力足够，问题在于外层没有折叠组包装
- 新增的 MessageProcessGroup 作为 Think 的外层包装器，内部继续用 ThoughtChain 渲染步骤

## 2. 主题与颜色修复

### 2.1 Markdown 主题 class 修复

**根因**：BubbleContent.tsx 第 388 行逻辑反转。

**修复方案**：将主题 class 选择**下沉到 SafeMarkdown 内部**，不再由调用方传入：

```tsx
// SafeMarkdown.tsx 内部
import { useUserThemeContext } from '...';

function SafeMarkdown({ children, ...props }) {
  const { theme } = useUserThemeContext();
  const markdownClass = theme === Theme.Dark ? 'x-markdown-dark' : 'x-markdown-light';
  return <XMarkdown className={markdownClass} {...props}>{children}</XMarkdown>;
}
```

消除 BubbleContent 中的 `isDark` 判断和手动 class 传入。

### 2.2 硬编码颜色清除

统一映射规则：

| 硬编码值 | 替换为 | 语义 |
|---------|--------|------|
| `#52c41a` / `#52c41a` | `var(--success)` | 成功状态 |
| `#ff4d4f` | `var(--error)` | 错误状态 |
| `#1890ff` | `var(--primary)` | 主色/运行中状态 |
| `#fff` / `#ffffff` | `var(--text-on-primary)` | primary 背景上的文字 |
| `#bfbfbf` | `var(--text-desc)` | 次要描述文字 |
| `rgba(250,173,20,*)` / `#d48806` | `var(--warning)` | 警告状态 |
| `rgba(255,255,255,0.85)` | `var(--text-on-primary)` | primary 背景上的文字 |

需要在 `Color.ts` / `globals.css` 中补充 `--success`、`--warning`、`--text-on-primary` token（如缺失）。

### 2.3 内联样式迁移

BubbleContent.tsx 和 SubagentBlock.tsx 中所有 `style={{}}` 迁移到 styled-components，使用设计 token。

## 3. 设计 Token 补齐

### 3.1 Radius.ts

```
Radius = {
  Small: '6px',    // 按钮小组件
  Medium: '8px',   // 工具渲染器、代码块
  Large: '10px',   // 消息卡片、ThinkBlock、ErrorBlock
  Full: '9999px'   // 胶囊型
}
```

### 3.2 Spacing.ts

```
Spacing = {
  XS: '4px',    // 按钮内部、紧凑元素
  SM: '8px',    // block 间默认间距
  MD: '12px',   // 主要分区间距
  LG: '16px'    // 消息组间距
}
```

### 3.3 边框统一

所有 `border: 0.5px` → `border: 1px solid var(--border-color)`。

### 3.4 等宽字体统一

```
FontFamily = {
  Mono: "'Cascadia Code', 'Fira Code', 'Consolas', 'Monaco', 'Courier New', monospace"
}
```

## 4. Actions 按钮溢出处理

### 4.1 横向滚动容器

新增 `HorizontalScrollContainer` 组件：
- `overflow-x: auto` + `scrollbar-width: none`（隐藏滚动条）
- `display: flex` + `gap: 4px`
- 支持键盘 Tab 导航

### 4.2 Hover 显隐

- 默认 `opacity: 0`，`transition: opacity 0.2s`
- hover 消息区域（`&:hover`）或 `isLastAssistant` 时 `opacity: 1`

## 5. 数据流

不变。本次不改动消息数据流（transport → useAiChat → YuanUIMessage[] → XMessageList），仅改动渲染层。

Process 折叠组的折叠/展开状态为组件内 local state（`useState`），不持久化到消息数据中。

## 6. 非目标

- **不迁移技术栈**：不从 styled-components 迁移到 Tailwind，不从 @ant-design/x 迁移到自研组件
- **不重构数据流**：不改动 transport/hooks/persistence 层
- **不改动虚拟滚动引擎**
- **不新增消息类型或操作按钮功能**
- **不改动用户消息渲染**：本次聚焦模型回复（assistant），用户消息仅做 token 替换
- **不实现 cherry-studio 的全部双投影复杂度**：如 `findOpenTextTailIndex`、`isProcessFillerText` 等边界处理逻辑，仅实现核心 Process/Result 分类 + 折叠组，后续按需补充
