# 六期 WS-CL 第二批（CL4~CL6）证据

- 分支：`port/omp-w14-cl`
- 基线：`40a07ea41`
- 日期：2026-11-18
- 范围：CL4 修复闭环、CL5 进度/报告、CL6 真实检查器验收

## 1. CL4 修复闭环

| 验收点 | 落点 | 结论 |
| --- | --- | --- |
| 只报告可定位到行 | `repairClosureCore.ts`、`loopCore.ts` | 文件 + 正整数行号才进入派发；缺行号诊断单独记账并按「跳过/未修复」呈现 |
| 二轮未过即停 | `loopCore.ts` | 默认 `DEFAULT_MAX_ROUNDS=2`；验证仍残留或验证检查器失败即停止后续轮次 |
| 验证不可用不伪装清零 | `executorAdapter.ts`、`loopCore.ts` | 验证检查器未发现或命令失败上抛，循环记录 `verificationFailures` 并停止重试 |
| 不自动提交 | `dispatchCore.ts` | 修复任务书显式禁止 `git add / git commit / git push / 创建分支` |
| 失败保留可诊断上下文 | `reportCore.ts` | `failureContexts` 保留批次诊断、执行器输出与验证检查器/诊断快照 |

## 2. CL5 进度/报告

| 验收点 | 落点 | 结论 |
| --- | --- | --- |
| 运行状态卡 | `CleanseStatusCard.tsx`、`cleanseRunStore.ts` | 展示轮次、批次进度、已修复/未修复/跳过，支持停止 |
| 完成卡 | `CleanseStatusCard.tsx` | 完成/失败后切换卡片，含已修复/未修复/跳过与失败上下文计数 |
| 事件接线 | `useStreamingChat.ts`、`ipcTypes.ts` | `cleanse_started/progress/report/failed` 全量消费；`/cleanse stop` 真实取消 |
| 主题一致性 | `CleanseStatusCard.tsx` | 使用 `--void-*` 令牌、既有字号/字重/间距常量，明暗主题同源 |
| 报告内容 | `reportCore.ts`、`cleanseSessionTextCore.ts` | 报告含已修复、未修复、跳过（缺失检查器 + 无法定位）与失败上下文 |

## 3. CL6 真实检查器矩阵

执行方式：临时工程写入各语言最小可诊断样例，经 `discoverCleanseCatalog` 真实双通道发现，命中后经 `collectCheckerDiagnostics` 真实子进程运行并解析。

| 语言 | 检查器 | 结果 | 证据 |
| --- | --- | --- | --- |
| TypeScript | `tsc --noEmit --pretty false` | 实跑 | 退出码 2，诊断 1 条：`bad.ts:1 TS2322 Type 'string' is not assignable to type 'number'.` |
| Python | `ruff check --output-format=json .` | 实跑 | 退出码 1，诊断 1 条：`bad.py:1 F401 os imported but unused` |
| Go | `go vet -json ./...` | 用例已补；本机缺 `go` 显式 `it.skip` | `checkersRealMatrix.test.ts` |
| Rust | `cargo clippy --message-format=json -- -D warnings` | 用例已补；本机缺 `cargo`/clippy 显式 `it.skip` | `checkersRealMatrix.test.ts` |
| Java | `javac -Xlint:all -d .cleanse-out <sources>` | 实跑 | 退出码 1，诊断 1 条：`Bad.java:1 incompatible types: String cannot be converted to int` |

> 缺失检查器均进入 skipped 清单并在报告与会话文本中明文提示，不静默丢弃。Go/Rust 用例在工具可用（含项目内便携二进制）时真跑，本机缺工具按显式 `it.skip` 处理，CL6 验收为 **partial**。

## 4. 验证命令

```text
pnpm exec jest src/main/utils/aiRuntime/ide/cleanse/__tests__/repairClosureCore.test.ts \
  src/main/utils/aiRuntime/ide/cleanse/__tests__/loopCore.test.ts \
  src/main/utils/aiRuntime/ide/cleanse/__tests__/reportCore.test.ts \
  src/main/utils/aiRuntime/ide/cleanse/__tests__/executorAdapter.test.ts \
  src/main/utils/aiRuntime/ide/cleanse/__tests__/cleanseService.test.ts \
  src/main/utils/aiRuntime/ide/cleanse/__tests__/checkersAcceptance.test.ts \
  src/main/utils/nodeServer/server/ideAsync/__tests__/loopCleanseWiring.test.ts \
  src/renderer/packages/ide/src/features/yuna/utils/__tests__/cleanseProgressCore.test.ts \
  src/renderer/packages/ide/src/features/yuna/hooks/__tests__/useCleanseRunStatus.test.ts \
  src/renderer/packages/ide/src/features/yuna/hooks/__tests__/useStreamingChatCleanseWiring.test.tsx \
  src/renderer/packages/ide/src/features/yuna/components/panel/__tests__/CleanseStatusCard.test.tsx --runInBand
```

## 5. 缺口补齐（port/omp-fix-misc）

- CL2：迟到诊断经 sendCleanseFollowUp 入队原代理（详见 omp-fix-misc-closeout.md §1）。
- CL4：新增 epairDiffGuard，只允许诊断行变更；越界即停（§2）。
- CL6：新增 javac 真实路径与项目内便携二进制；TS/Python/Java 实跑，Go/Rust 用例已补且工具可用（含便携二进制）即真跑，本机缺 go/cargo 按显式 `it.skip` 标记，验收为 partial（§3）。
