# IDE Agent 能力补齐路线图（omp → IDE 原生）

> 目的：把参考实现（omp）的提示词/执行逻辑补全为 IDE 原生能力。本文件是**跨会话续接锚点**，新窗口先读本文件即可知道进度与下一步。
> 工作方式：走 Idea 全流程（`/idea-open → /idea-design → /idea-build → /idea-verify → /idea-archive`），每个变更独立周期。
> 隔离：不切分支，直接在 `vite` 上开发。

## 状态总览

| # | 变更名 | 范围 | 状态 |
|---|--------|------|------|
| 1 | `ide-tool-naming-unify` | omp/oh-my-pi → IDE 原生命名（目录/标识符/key/配置/注释/前端/打包） | ✅ **已归档**（archive/2026-10-13-ide-tool-naming-unify） |
| 2 | `ide-prompt-governance-fix` | 提示词治理缺陷修复 | ⏳ 待开 |
| 3 | `ide-adaptive-system-prompt` | 能力门控自适应系统提示词 | ⏳ 待开 |
| 4 | `ide-tool-surface-expansion` | 工具面扩展（含写类，含前端同步） | ⏳ 待开 |
| 5 | `ide-context-engineering` | 已落未接线核心逐项接线 | ⏳ 待开 |
| 6 | `ide-orchestration` | 编排（worktree/IRC/typed yield）逐项重评 | ⏳ 待开 |

> 统一批次：`issue_id = null`（各变更为独立分支/工作区）。若希望归同 issue，可在各变更 open 时指定同一 issue_id。

## 变更 2 范围（下一步，已确认的缺陷清单）

来源：`docs/omp-*` 审查（2026-10-12）。落地模块现位于 `src/main/utils/ai/tools/ide/`、`src/main/utils/aiRuntime/ide/`。

1. **base 与 ide-core 去重**：`buildIdeSystemPrompt`（`ideChatService.ts`）中 `agent.system.base`（中文）与 `agent.ide.core`（英文）纯拼接、无语义去重 → 段级去重（复用 `systemPromptGovernanceCore.dedupeAlwaysApplyRulesWithSources`）。
2. **注入条件对齐**：`agent.ide.core` 注入仅判 `isIdeNativeToolMode()`，未判 `workspaceRoot`；而原生工具注入要求 `workspaceRoot && mode==='ide'` → 无工作区时提示词教用不存在工具。补齐条件一致性。
3. **空禁令清理**：`ide-core.md` 中引用 IDE 不存在的工具名禁令（find/ast/think 等）裁掉。
4. **loop guard 语义去重**：`ideToolCallLoopGuard.ts` 仅拦逐字节相同调用；补近重复（滚动窗口 + 归一化）判定。
5. **salvage 写类续跑**：`streamSalvageCore.ts` 仅直执行只读工具；评估写类幂等续跑（或明确保持 fail-safe）。

## 变更 3–6 关键决策（来自 2026-10-12 评估，待逐项确认）

- **3 自适应**：采用**能力门控装配器**（config 条件拼段，不引 Handlebars 模板引擎）；保留目录覆盖生效。
- **4 工具面**：含写类（审批面扩展）；**先检查是否已有等价工具，已有则替换不新增**；含 IDE 前端同步。逐项过协议/worker/审批/冒烟。
- **5 上下文工程**：接线二期「已落未接线」核心（append-only / speculative / compaction shake / tokenizer / soft-requirement→toolChoice 等）；注意 `sentToolDefinitions` 与「按需暴露工具」设计冲突（已判不适用）。
- **6 编排**：worktree 物理隔离在 Windows 无原生 reflink/overlayfs；IRC/typed yield —— **逐项重新评估后再定**（尊重既有「不搬」结论或推翻需依据）。

## 已知偏差 / 待补（变更 1 遗留）

- `pnpm run typecheck`（tsgo）本机 OOM；`pnpm run build` 可正常 EXIT=0。
- guard 的 build 检查在 `$ErrorActionPreference='Stop'` 下把 Vite stderr 告警误判为失败 → 用 `PULSE_SKIP_BUILD=1`（先直接验证 build）。
- 真实 Bun worker 冒烟（`ideToolSmoke.real`）、CDP 端到端、idea-review 门禁：变更 1 未跑，如需补跑建议另开变更。
