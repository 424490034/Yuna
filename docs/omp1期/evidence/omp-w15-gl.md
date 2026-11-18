# 六期 WS-GL 目标 / 长程任务（GL1~GL4）证据

- 分支：`port/omp-w15-gl`
- 基线：`93b86183f`
- 日期：2026-11-18
- 范围：GL1 状态机、GL2 状态条/注入、GL3 恢复/中止、GL4 长程目标验收

## 1. GL1 goal 状态机

| 验收点 | 落点 | 结论 |
| --- | --- | --- |
| 生命周期状态 | `goalModeCore.ts`、`goalTransitions.ts` | `active` / `budget-limited` / `paused` / `complete`（完成）/ `dropped`（中止）；`complete`、`dropped` 为终态 |
| 合法迁移 | `goalTransitions.ts`、`goalModeRuntime.ts` | active/budget-limited → paused、complete、dropped；paused → active、complete、dropped；预算耗尽走 active → budget-limited |
| 非法迁移拒绝 | `goalTransitions.ts`、`goalModeRuntime.ts` | 终态无出边；`resume` 拒绝 complete/dropped，`pause` 拒绝 complete，`drop` 拒绝 complete，错误文本含 `illegal goal transition: <from> -> <to>` |
| 可持久化 | `goalModeStore.ts` | `goals` 表 upsert；active/budget-limited 可按 `thread_id` 重挂；中止落 `dropped` 并清 `thread_id`，不再被按线程恢复 |
| 审计结论 | 既有 `ide/goals` 等价核 | 迁移/记账/持久化能力已在仓库，本次只补状态机断言与中止持久化缺口，未重复实现 |

## 2. GL2 状态条 / 注入

| 验收点 | 落点 | 结论 |
| --- | --- | --- |
| 状态可见 | `GoalStatusBar.tsx` | 展示目标原文、状态徽标、token 用量/预算进度；无目标与 dropped 不渲染 |
| 只追加 | `goalInjection.ts`、`turnContextCore.ts` | `<goal-mode-context>` / `<goal-continuation>` 追加到末条 user 消息尾部 |
| system 前缀不变 | `turnContextCore.ts` | 注入不改写 system 与既有历史；测试逐字节比对 system 内容并校验原历史未被变更 |
| 单次单段 | `goalInjection.test.ts` | 一次注入只出现一个 `<goal-mode-context>`；paused/complete/dropped 不注入 |
| 主题一致 | `GoalStatusBar.tsx`、`index.css` | 目标条与停止按钮仅用 `--void-*` 令牌、既有字号/圆角/间距，未引入私有主题或硬编码颜色 |
| 停止入口 | `GoalStatusBar.tsx` | 仅 active/budget-limited 显示停止按钮；请求期间按钮禁用并显示“停止中…”，失败给出可见提示 |

## 3. GL3 恢复 / 中止

| 验收点 | 落点 | 结论 |
| --- | --- | --- |
| 重启恢复状态 | `goalBoot.ts`、`goalModeHost.ts`、`goalModeStore.ts` | 启动扫描每线程最新可重挂 goal（active/budget-limited/paused/complete）；active 恢复记账水位，paused 可直接 `/goal resume`，complete 状态一致 |
| 恢复不重复注入 | `goalModeHost.ts`、`goalInjection.test.ts` | 重挂只恢复内存态，不追加消息；验证重挂后上下文块仍只有一段目标原文 |
| 用户可停止 | `goalStateRpc.ts`、`useGoalState.ts`、`GoalStatusBar.tsx` | 状态条停止按钮 → `action=stop` → `runtime.pauseGoal()`；暂停落库并推送 `goal_updated`；另保留 `/goal stop` |
| 中止不再注入 | `goalModeRuntime.ts`、`goalInjection.test.ts` | drop 清空状态；paused/complete/dropped 注入为空 |
| 无幽灵目标 | `goalModeStore.ts`、`goalModeHost.test.ts` | 中止行状态为 `dropped`、`thread_id` 置空、写 `finished_at`；重启重挂返回 undefined |

## 4. GL4 长程目标验收

| 验收点 | 落点 | 结论 |
| --- | --- | --- |
| 多目标 | `goalModeCore.test.ts` | complete 后可创建新目标；drop 后可创建新目标且旧目标状态为空 |
| 暂停/恢复 | `goalModeCore.test.ts` | active → paused → active，pause 落 `goal_paused`、resume 落 `goal` |
| 中止 | `goalModeCore.test.ts`、`goalModeStore.test.ts` | drop 置 dropped 并清状态；持久行为 dropped 且不按线程恢复 |
| 重启恢复 | `goalModeHost.test.ts`、`goalModeStore.test.ts` | 持久层 active/paused/complete 行重挂成功；active 恢复记账水位，paused 可直接 resume 回 active，complete 状态一致 |
| 缓存不退化 | `goalInjection.test.ts` | 注入仅追加末条 user 尾部，system 前缀逐字节稳定 |

## 5. 验证命令与结果

```text
pnpm exec jest src/main/utils/aiRuntime/ide/goals \
  src/main/utils/nodeServer/server/ideAsync/__tests__/goalStateRpc.test.ts --silent
# Test Suites: 11 passed, 11 total
# Tests:       113 passed, 113 total

pnpm run typecheck
# exit 0

pnpm run rules:check
# exit 0（规范源、依赖放置、注释溯源均通过）
```

## 6. 提交

| 任务 | 提交 |
| --- | --- |
| GL1 | `29614122a` feat(omp-gl1): 目标状态机非法迁移拒绝与中止持久化 |
| GL2 | `c04bd98d8` feat(omp-gl2): 补齐目标状态注入只追加与前缀稳定校验 |
| GL3 | `9f384c4c9` feat(omp-gl3): 目标状态条停止入口与恢复无重复注入 |
| GL3 修复 | `850412cba` fix(omp-gl3): 重启后恢复暂停与完成目标状态 |

## 7. 未做项

- 未在真实 Electron 窗口内做明暗两套主题的逐屏视觉走查；样式仅按既有 `ref-goal-status*` 共享类与 `--void-*` 令牌新增，TypeScript/ESLint/规则校验通过。
