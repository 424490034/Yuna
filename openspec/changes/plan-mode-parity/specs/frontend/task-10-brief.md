# Task 10: 前端 — 添加 enter_plan_mode 到渲染器系统

## 目标文件

### 10.1 toolIconMap.tsx 添加 enter_plan_mode 图标

- **路径**: `src/renderer/src/components/ai/shared/Messages/components/ToolRenderers/toolIconMap.tsx`
- 在 `exit_plan_mode` 条目旁边添加 `enter_plan_mode` 图标映射
- 使用 `EnterOutlined` 或 `LoginOutlined` 图标（从 `@ant-design/icons` 导入）
- 参考现有 `exit_plan_mode: <CloseCircleOutlined />` 条目

### 10.2 getToolActivity.ts 添加 enter_plan_mode 活动描述

- **路径**: 在 `src/renderer/src/components/ai/shared/Messages/components/ToolRenderers/` 下查找 `getToolActivity.ts`
- 如果不存在，需要创建该文件，添加 `enter_plan_mode` 的活动描述
- 活动描述格式：`{ label: '进入计划模式', description: 'Agent 正在进入计划模式...' }`
- 参考现有 `exit_plan_mode` 的活动描述格式

## 验证

运行 `pnpm run typecheck` 检查类型错误。