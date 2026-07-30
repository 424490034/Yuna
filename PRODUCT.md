# Product: Tiptap Composer Input Bar

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- 主要用户：AI 聊天面板的日常使用者，每天多次进行 AI 对话
- 使用场景：在 AI Chat Panel 中输入消息、插入文件/模型/知识库引用、提交问题
- 用户状态：专注工作状态，期望快速、流畅地完成输入和提交

## Product Purpose

将 AI 输入栏从 `@ant-design/x` Sender 替换为 tiptap 编辑器内核，实现：
- 内联 Token 节点（文件、模型、知识库、命令引用）
- 建议面板（@模型 / #知识库 / /命令）
- 序列化/反序列化编辑器内容为 `{ text, tokens[] }` 结构
- 智能粘贴/拖拽处理
- 后端文件存储端点

## Positioning

与 Cherry Studio 的 Composer 输入栏功能完整同步，但具有独立的视觉语言和交互体验。核心差异：
- 动态活力的视觉风格（区别于 Cherry Studio 的实用主义风格）
- 整体流畅的输入体验（从焦点进入到提交的完整动效流）
- 内联 Token 的视觉化展示（Token 在文本中可见、可交互）

## Operating Context

- 输入栏是 AI Chat Panel (`UnifiedAiChatPanel`) 的一部分
- 渲染在 Electron 窗口的 AI 对话面板底部
- 支持浅色/深色主题切换
- 键盘为主要输入方式（Enter 提交、Shift+Enter 换行、快捷键操作）
- 支持鼠标/触摸操作（文件拖拽、按钮点击、建议面板选择）

## Capabilities and Constraints

- 输入引擎：tiptap 3.x（轻量 Composer 扩展集，单段落 + hardBreak 模型）
- Token 类型：file, model, knowledge, command, reference, promptVariable
- 建议面板：基于 @tiptap/suggestion，支持 / @ # 触发
- 后端通信：nodeServer (Express API) 优先，IPC 兜底
- 样式方案：styled-components，使用 AI Shared 主题 CSS 变量
- 现有功能需适配：模型选择器、联网搜索、推理开关、MCP 徽章、知识库选择器、OCR、FileSupportTags
- 文件处理：粘贴/拖拽上传、图片保存、临时文件创建
- 提交负载：`{ text, tokens[], files, webSearch, thinking, knowledgeBaseIds, permissionMode }`

## Brand Commitments

- 输入栏是 AI Chat Panel 的组成部分，使用 AI Shared 主题系统 CSS 变量
- 功能完整同步 Cherry Studio Composer 输入栏能力
- 后端通过 nodeServer 文件端点提供支撑

## Evidence on Hand

- Cherry Studio 完整 Composer 实现参考（composerSchema、ComposerTokenNode、quickPanel、composerDraft）
- 现有 Inputbar.tsx 使用 @ant-design/x Sender + Suggestion + Attachments
- 现有后端文件端点：FileSaveAs / FileWrite
- 现有设计令牌：Color.ts（ThemeColor 使用 CSS 变量）、FontSize.ts、FontWeight.ts、Spacing.ts、Radius.ts、FontFamily.ts

## Product Principles

1. **体验即功能**：输入过程的流畅感和愉悦感与功能本身同等重要，微动效和交互反馈不可省略
2. **内联可见**：Token 节点在文本中可见、可交互，用户随时知道输入中包含什么引用
3. **渐进增强**：基础文本输入始终可用，高级特性（建议面板、粘贴/拖拽）在不干扰基本流程的前提下增强体验
4. **主题一致**：使用 AI Shared 主题 CSS 变量，确保在浅色/深色主题下视觉一致性

## Accessibility & Inclusion

- 键盘导航完整：Tab 在工具栏元素间切换，Enter 提交，方向键在建议面板中导航
- 所有操作按钮有 aria-label 或 title 提示
- 颜色对比度符合 WCAG AA 标准