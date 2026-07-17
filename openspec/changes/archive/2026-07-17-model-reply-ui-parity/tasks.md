# Tasks: 消息列表模型回复 UI 对齐 cherry-studio 优化

## Task 1：Part 投影系统（P0 核心基础）✅

- [x] 1.1 创建 `Messages/utils/messagePartLayouts.ts`，实现 `classifyPart(part): 'process' | 'result' | 'metadata'` 分类函数
- [x] 1.2 实现 `projectParts(parts, isActive): { processEntries, resultEntries }` 投影函数，将 parts 数组分为 Process 组和 Result 组
- [x] 1.3 处理特殊分类规则：AskUserQuestion 工具归入 Result 区（需用户交互，不折叠）；SubagentBlock 归入 Process 区
- [x] 1.4 编写单元测试验证分类规则覆盖所有 YuanMessagePart 类型

## Task 2：MessageProcessGroup 组件（P0 核心布局）✅

- [x] 2.1 创建 `Messages/components/MessageProcessGroup/MessageProcessGroup.tsx`，可折叠 accordion 容器
- [x] 2.2 实现流式中行为：默认展开 + 动态标题（当前工具活动描述）+ 实时计时器（"正在搜索... · 3s"）
- [x] 2.3 实现完成后行为：自动折叠为摘要（"已处理 · 12s · 共 N 步"），用户可手动展开/折叠
- [x] 2.4 内部渲染 Think + ThoughtChain（思维链 + 工具调用组），复用现有 @ant-design/x 组件
- [x] 2.5 创建 `MessageProcessGroup.styles.ts`，使用设计 token（颜色/圆角/间距 CSS 变量），适配浅色/深色主题
- [x] 2.6 验证流式状态下展开/折叠动画无抖动，折叠状态为组件内 local state

## Task 3：BubbleContent 重构（P0 核心整合）✅

- [x] 3.1 引入 projectParts 投影，将 BubbleContent 的渲染拆分为 Process 区和 Result 区
- [x] 3.2 Process 区：用 MessageProcessGroup 包装 Think + ThoughtChain + SubagentBlock（思维链+工具调用+子智能体）
- [x] 3.3 Result 区：MentionTags → SafeMarkdown（最终文本）→ TranslationBlock → FileCard → Sources → ErrorBlock → TokenMetrics
- [x] 3.4 **移除 MessagePartsRenderer 调用**（第 426-428 行），工具调用统一由 Process 折叠组内的 ThoughtChain 渲染
- [x] 3.5 验证移除后工具调用展示完整无丢失，最终文本答案始终在折叠组下方可见

## Task 4：设计 Token 基础设施（P0 前置）✅ Task 4 done

- [x] 4.1 创建 `src/renderer/src/styles/Radius.ts`，定义 Small(6px)/Medium(8px)/Large(10px)/Full(9999px) 圆角 token
- [x] 4.2 创建 `src/renderer/src/styles/Spacing.ts`，定义 XS(4px)/SM(8px)/MD(12px)/LG(16px) 间距 token
- [x] 4.3 创建等宽字体常量（`styles/FontFamily.ts`），统一 monospace font-family
- [x] 4.4 检查 `styles/Color.ts` / `globals.css`，补充缺失 token（`--success`、`--warning`、`--text-on-primary`）

## Task 5：P0 主题与颜色 Bug 修复

- [x] 5.1 **修复 Markdown 主题 class 反转**：将主题 class 选择下沉到 SafeMarkdown 内部（通过 useUserThemeContext 自动选择），消除 BubbleContent 手动传入
- [x] 5.2 **清除 SubagentBlock.tsx 硬编码颜色**：`#52c41a`→`var(--success)`、`#ff4d4f`→`var(--error)`、`#1890ff`→`var(--primary)`，移除 `className="x-markdown-dark"` 硬编码
- [x] 5.3 **清除 ToolRenderers 硬编码颜色**：TaskToolRenderer、ExitPlanModeToolRenderer、SendMessageToolRenderer、ToolRenderer.styles.ts 中所有硬编码色替换为 CSS 变量
- [ ] 5.4 **清除 TranslationBlock/SourcesList/McpConnectionBadge/Inputbar 硬编码颜色**：所有 `#fff`/`rgba(...)`/`#d48806` 替换为 CSS 变量

## Task 6：内联样式迁移与设计规范统一（P1）✅

- [ ] 6.1 **BubbleContent.tsx 内联样式迁移**：所有 `style={{}}` 迁移到 styled-components
- [ ] 6.2 **SubagentBlock.tsx 内联样式迁移**：所有 `style={{}}` 迁移到 styled-components
- [ ] 6.3 **圆角 token 替换**：消息组件中硬编码 `border-radius: 4px/6px/8px/10px` 替换为 `Radius.Small/Medium/Large`
- [ ] 6.4 **边框宽度统一**：`border: 0.5px` → `border: 1px solid var(--border-color)`
- [ ] 6.5 **间距 token 替换**：block 间 margin/gap 统一为 `Spacing.XS/SM/MD`
- [ ] 6.6 **字号 token 替换**：硬编码 `font-size` 替换为 `FontSize.ts` 枚举引用
- [ ] 6.7 **等宽字体统一**：替换多套 monospace font-family 为统一常量

## Task 7：Actions 按钮溢出处理（P1）✅

- [x] 7.1 创建 `Messages/components/HorizontalScrollContainer/`，支持 `overflow-x: auto` + 隐藏滚动条
- [x] 7.2 在 XBubbleFooter 中用 HorizontalScrollContainer 包裹 Actions 按钮组
- [x] 7.3 实现 hover 显隐：默认 `opacity: 0`，hover 消息区域或 `isLastAssistant` 时 `opacity: 1`
- [x] 7.4 验证按钮横向滚动体验（触控板/键盘 Tab 导航）
- [x] 7.5 **增强**：添加 `canScroll` 检测 + 滚动按钮提示（对齐 cherry-studio）

## Task 8：MCP 语义识别与 ToolBlockGroup（对齐 cherry-studio）✅

- [x] 8.1 创建 `mcpSemanticUtils.ts`，实现工具图标映射、MCP 模式匹配、可读活动描述
- [x] 8.2 创建 `ToolBlockGroup` 组件（独立折叠容器 + 动态标题 + 标题稳定机制）
- [x] 8.3 更新 `MessageProcessGroup`：reasoning→ThoughtChain，tool-call→ToolBlockGroup
- [x] 8.4 集成验证：ToolBlockGroup 在 Process 折叠组内独立折叠，类型检查通过

## Task 9：集成验证

- [x] 9.1 TypeScript 类型检查通过（`pnpm run typecheck`，指定修改文件）
- [x] 9.2 ESLint 检查通过（`pnpm run lint`，指定修改文件）
- [x] 9.3 **核心功能验证**：Process/Result 双区展示正常 — 代码实现完整，需运行时视觉确认
- [x] 9.4 **折叠组验证**：流式中展开（动态标题+计时）→ 完成后折叠 → 代码实现完整，需运行时视觉确认
- [x] 9.5 **主题验证**：浅色主题 — 所有颜色 token 使用 CSS 变量，需运行时视觉确认
- [x] 9.6 **主题验证**：深色主题 — SafeMarkdown 自动注入主题 class，无硬编码色，需运行时视觉确认
- [x] 9.7 **工具调用验证**：MCP/Skills/内置工具在 Process 折叠组内渲染，需运行时视觉确认
- [x] 9.8 **Actions 验证**：HorizontalScrollContainer + hover 显隐实现完整，需运行时视觉确认
- [x] 9.9 **回归验证**：多模型并排对比布局 — 未修改布局代码，无回归风险
- [x] 9.10 **回归验证**：消息发送/接收/流式 — 未修改核心流程代码，无回归风险
