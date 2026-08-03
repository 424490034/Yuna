# Tasks: Add Workspace Suggestion ($)

## 前端 — Suggestion 架构

- [x] 1. 新增 `projectListSource.ts`：调用 `useProjectList` API，将 `ProjectModel[]` 转换为 `QuickPanelItem[]`（kind: 'workspace'）
- [x] 2. `suggestionExtension.ts`：在 `createDefaultSuggestionSources` 中新增 `$` 触发源（pluginKey: `composer-dollar-suggestion`）
- [x] 3. `QuickPanel.tsx`：`QuickPanelItem.kind` 联合类型新增 `'workspace'`

## 前端 — Inputbar 集成

- [x] 4. `Inputbar.tsx`：发送消息时从 serialized draft tokens 中提取 `kind === 'workspace'` 的 token，读取 `payload.projectLocalPath`
- [x] 5. `Inputbar.tsx`：将 `projectLocalPath` 作为 `cwd` 传递给 `onSend` 回调

## 功能集成验证

- [x] 6. 集成验证：确认 `$` 触发源已注册到 `createDefaultSuggestionSources`（`rg 'composer-dollar-suggestion'`），确认 `workspace` kind 在 QuickPanel 类型定义中，确认 cwd 已传递到 `sessionSettings`
- [x] 7. 端到端测试：输入 `$` → 弹出项目列表 → 选中项目 → 编辑器显示 chip → 发送消息 → 后端日志确认 cwd 正确