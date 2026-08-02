# Tasks: Add Workspace Suggestion ($)

## 前端 — Suggestion 架构

- [ ] 1. 新增 `projectListSource.ts`：调用 `useProjectList` API，将 `ProjectModel[]` 转换为 `QuickPanelItem[]`（kind: 'workspace'）
- [ ] 2. `suggestionExtension.ts`：在 `createDefaultSuggestionSources` 中新增 `$` 触发源（pluginKey: `composer-dollar-suggestion`）
- [ ] 3. `QuickPanel.tsx`：`QuickPanelItem.kind` 联合类型新增 `'workspace'`

## 前端 — Inputbar 集成

- [ ] 4. `Inputbar.tsx`：发送消息时从 serialized draft tokens 中提取 `kind === 'workspace'` 的 token，读取 `payload.projectLocalPath`
- [ ] 5. `Inputbar.tsx`：将 `projectLocalPath` 作为 `cwd` 传递给 `onSend` 回调

## 验证

- [ ] 6. 手动测试：输入 `$` → 弹出项目列表 → 选中项目 → 编辑器显示 chip → 发送消息后后端 cwd 正确
