# 第十二期 UI/主题补测（明暗双主题面板冒烟）

> 日期：2026-12-12。工作区：`D:\code\me\yuan-platform-wt12\e2e`（基于 `vite` `e6ad5a4b3`，worker/native 19.5.1）。
> 命令：`pnpm test:ui:smoke -- --theme=both`（`scripts/ui-smoke/run.ts`，自起 Electron 实例，明暗两套主题逐一采集面板快照并判定，自动清理）。

## 结果

`status: pass`，`total 26 / passed 26 / failed 0`（耗时 75.1s，EXIT=0）。

- 覆盖检查：`localModels`、`mcpSanitized`、`settingsEventRefresh`、`approvalSanitized` 等；明暗两套主题均判定通过（无空白块、无重复标题/卡片/字段、文字可见、对比/背景色生效）。
- 4 项 skip（均非错误，默认视图不渲染该面板）：`errorBubbleCollapse`（`.ref-md-root--chat-error`/`.ref-error-body` 未渲染）、`streamingTail`（`.ref-msg-slot--assistant` 未渲染），light/dark 各一项——与历期 ui-theme-smoke 口径一致。

原始报告：[phase12-ui-theme-smoke-report.json](./phase12-ui-theme-smoke-report.json)。

## 结论 / 边界
- 本轮 UI 变更（T09 thinking 双图标 / persistent ∞ 等）随全量面板在**明暗双主题**下通过冒烟，无布局/文字/主题回归。
- **T02/T06/T01 的真实链路触发需「会发工具调用的真实模型」或「plan-cap provider / 拒答 provider」**，本机仅有 mock 模型与未配置 plan-cap provider，无法在 mock 下端到端触发；这三项由单测/集成用例覆盖（T02 107、T06 16、T01 149，均绿），真实链路留待具备真实模型环境时补测。
