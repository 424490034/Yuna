# Proposal: Add Workspace Suggestion ($)

## Why

当前 AI 对话中的 `/`（命令）、`@`（引用）、`#`（知识库）三种触发字符已覆盖大部分交互场景，但缺少一种快速指定**工作区**的方式。

用户在与 AI 对话时，经常需要让 AI 在特定项目目录下执行操作（如读文件、运行命令）。目前只能在消息中手动描述项目路径，既繁琐又容易出错。

## What

在输入框中新增 `$` 触发字符，弹出的 QuickPanel 展示 `features/project` 中的所有项目列表。用户选中项目后：

1. 在编辑器中插入 `$项目名` 的 composerToken（chip 节点）
2. 设置当前对话的工作区（`cwd`）为该项目的 `projectLocalPath`

### 范围

- 新增 `$` suggestion 源（`composer-dollar-suggestion`），复用现有 Tiptap Suggestion 架构
- 新增 `projectListSource.ts`，调用 `useProjectList` API 获取项目列表并转换为 QuickPanelItem
- 用户选中后插入 `kind: 'workspace'` 的 composerToken
- Inputbar 读取 token 中的 `projectLocalPath`，传递给后端作为 `cwd`

### 非目标

- 不修改项目管理功能本身
- 不支持跨工作区多选（单选即可）
- 不在 Agent 会话中区分行为（所有会话类型统一支持）

## 集成要求

本功能必须集成到实际的 AI 对话业务流程中：
- `$` 触发源必须注册到 `createDefaultSuggestionSources`，与 `/`、`@`、`#` 并列生效
- 选中项目后生成的 `cwd` 必须实际传递给后端消息发送接口
- 集成验证通过 `idea check-integration` 或代码审查确认