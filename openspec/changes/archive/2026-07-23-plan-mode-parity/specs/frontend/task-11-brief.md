# Task 11: 前端 — 默认 Agent 表单 Plan 模式

## 目标文件

### 11.1 修改 AgentFormModal/index.tsx

- **路径**: `src/renderer/src/features/ai/pages/AgentManager/components/AgentFormModal/index.tsx`
- 将新建 Agent 的默认 `permissionMode` 从 `'default'` 改为 `'plan'`
- 具体修改第 172 行的 `permissionMode: 'default'` → `permissionMode: 'plan'`

## 当前代码上下文

文件中有三处涉及 `permissionMode`：

1. 第 148 行（编辑模式）：`permissionMode: editAgent.permissionMode || 'default'` — 保持不动
2. 第 172 行（新建模式）：`permissionMode: 'default'` — 改为 `'plan'`
3. 第 215 行（提交）：`permissionMode: (values.permissionMode as PermissionMode) || 'default'` — 改为 `'plan'` 兜底

## 验证

运行 `pnpm run typecheck` 检查类型错误。