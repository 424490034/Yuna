# .trae/rules/

本目录的重复规则文件已全部删除，项目规则统一以根目录 [`AGENTS.md`](../../AGENTS.md) 为唯一规范源（Single Source of Truth）。

## 说明

- **禁止**在本目录重新新增与 `AGENTS.md` 重复的流程规则文件
- 仅允许放置 Trae 工具命令行为定义（如 `trae-plan.md`、`trae-spec.md`），且必须引用回 `AGENTS.md`
- 防复发校验：提交前执行 `pnpm run rules:check`，CI 在 `docs-lint.yml` 的 `rules-check` job 强制校验

## Trae 命令定义

本目录已同步 Trae 工具 `/plan`、`/spec` 命令行为定义（与 `.claude/rules/` 保持一致）：

- `trae-plan.md` — /plan 模式（只读探索 → 澄清 → 生成计划 → 执行）
- `trae-spec.md` — /spec 模式（Brainstorming → 需求分析 → 方案设计 → 文档生成 → 审核确认）

> 两个文件均引用回 `AGENTS.md` 作为唯一规范源，不包含独立的流程规则。

## 多平台 AI 工具中立

项目支持以下 AI IDE 平台，各平台的命令定义和 skills 保持同步：

| 平台 | 规则目录 | 命令定义 | Skills |
|------|---------|---------|--------|
| Trae | `.trae/rules/` | ✅ trae-plan.md + trae-spec.md | ✅ 15 个 |
| Claude Code | `.claude/rules/` | ✅ trae-plan.md + trae-spec.md | ✅ 15 个 |
| Cursor | `.cursor/rules/` | （未使用） | — |
| OpenCode | `.opencode/AGENTS.md` | 平台原生约定 | ✅ 15 个 |
