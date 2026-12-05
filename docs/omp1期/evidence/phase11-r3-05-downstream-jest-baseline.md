# 第十一期 R3-05：下游 Jest 基线采集（实施前）

> 只读基线：仅运行 Jest，未修改任何源码；除本证据文件外未写入仓库文件。
> 采集时间：2026-12-03；执行目录：`D:\code\me\yuan-platform`；分支：`vite`；HEAD：`91a163e00`。
> 环境：Windows / Node `v24.13.0` / pnpm `10.28.2` / Jest `29.7.0`。

## 1. 背景

本轮下游深挖将改动以下区域，故在实施前采集这些区域的 Jest 通过情况，作为合并时的回归对照：

- `src/main/utils/aiRuntime/ide/chat/**`（压缩 / 恢复 / 循环 / 队列）
- `src/main/utils/aiRuntime/core/**`（error / transport / tokenizer / serviceTier）
- `src/main/utils/aiRuntime/mcp/**`（host / dataPlane）
- `src/main/utils/aiRuntime/ide/session/**`（providerRefusal / contextNotes）
- `src/main/utils/aiRuntime/ide/chat/commit/**`（native / selective；注意实际路径在 `ide/chat/commit` 而非 `ide/commit`）
- `src/main/utils/aiRuntime/ide/stats/**`（usage / cost / pricing）
- 补充：`src/main/utils/aiRuntime/prompt/**` 与 `src/main/utils/ai/tools/ide/__tests__/engineVersion.test.ts`（目标文件涉及）

### 执行方式与注意事项

- 统一使用 `pnpm exec jest --runInBand --silent --runTestsByPath <显式文件列表> --json --outputFile=<temp>`，禁止 `--watch`，命令均正常退出。
- **必须使用 `--runTestsByPath`**：仓库内存在嵌套 worktree `.worktree/ide-multi-session-freeze`，若按普通路径正则匹配，同一测试会被重复执行（实测 `serviceTierCore` 一次匹配到 2 个套件）。`--runTestsByPath` 只跑主仓库显式文件，避免重复计数。
- 各批次按目录/关键字拆分；单批最长约 52s，未触发超时。
- 统计口径：套件与用例按主仓库唯一文件去重（`restoreInterruptedTurnCore` 同时命中"恢复"与"队列"两批，只计一次）。

## 2. 执行命令与耗时

示例命令（其余批次替换文件列表）：

```powershell
pnpm exec jest --runInBand --silent --runTestsByPath <file1> <file2> ... `
  --json --outputFile="C:\Users\1\AppData\Local\Temp\opencode\jest-baseline-r3\<batch>.json"
```

| 批次 | 范围 | 文件数 | 耗时(墙钟) |
|---|---|---|---|
| A1 | ide/chat 压缩（Compaction，含 nativeCompaction 子目录） | 35 | 24.7s |
| A2 | ide/chat 恢复/重试/续跑（restore/recovery/resume） | 9 | 6.7s |
| A3 | ide/chat 循环（loop） | 10 | 7.8s |
| A4 | ide/chat 队列/调度/中断（queue/workpool/scheduler/interrupt/turnRoute） | 10 | 6.6s |
| B1 | core error + transport（含 ide/__tests__/llmTransportCore） | 15 | 18.6s |
| B2 | ide/chat/tokenizer 全部 tokenizer 测试 | 17 | 10.6s |
| B3 | core + ide/chat serviceTier | 6 | 6.2s |
| C | mcp host + dataPlane | 18 | 12.6s |
| D | ide/session providerRefusal + contextNotes | 4 | 7.8s |
| E | ide/chat/commit 全部（selective / native / changeLineDelta 等） | 13 | 52.0s |
| F | ide/stats usage + cost + pricing | 13 | 9.1s |
| G | prompt 全部 + ai/tools/ide engineVersion | 9 | 8.7s |

> 注：B2 实际文件数 17（含 tokenizer 子目录），F 实际文件数 13（`usageJournalPerfSmoke` 因 jest 配置 `PerfSmoke` 忽略规则未计入套件）。

## 3. 实施前基线表（套件 | 通过 | 失败 | 跳过）

### 3.1 分批明细

| 批次 | 套件 | 用例通过 | 用例失败 | 用例跳过 | 套件结果 |
|---|---|---|---|---|---|
| A1 压缩 | 35 | 350 | 0 | 0 | 35 通过 |
| A2 恢复 | 9 | 142 | 1 | 0 | 8 通过 / 1 失败 |
| A3 循环 | 10 | 135 | 0 | 0 | 10 通过 |
| A4 队列 | 10 | 116 | 0 | 0 | 10 通过 |
| B1 core error/transport | 15 | 233 | 0 | 0 | 15 通过 |
| B2 tokenizer | 17 | 193 | 0 | 0 | 17 通过 |
| B3 serviceTier | 6 | 50 | 0 | 0 | 6 通过 |
| C mcp host/dataPlane | 18 | 73 | 0 | 0 | 18 通过 |
| D session | 4 | 33 | 0 | 0 | 4 通过 |
| E commit | 13 | 67 | 0 | 5 | 12 通过 / 1 整组跳过 |
| F stats | 12 | 86 | 0 | 0 | 12 通过 |
| G prompt/tools | 9 | 118 | 0 | 0 | 9 通过 |
| **去重合计** | **157** | **1578** | **1** | **5** | **154 通过 / 1 失败 / 2 含跳过** |

> 分批用例数合计 1602，去重后 1584：差值为 `restoreInterruptedTurnCore`（18 个用例）在 A2/A4 各跑一次。

### 3.2 去重总览

- 唯一套件：157
- 用例：1584（通过 1578 / 失败 1 / 跳过 5）
- 套件级：154 全通过；1 失败（`secretsRestoreWiring`）；2 个套件含跳过（`selectiveCommitNative` 整组跳过、`piNativesVcs` 单条跳过）

## 4. 已知失败 / 跳过（基线，非本轮引入）

### 4.1 失败

| 套件 | 用例 | 原因 | 判定 |
|---|---|---|---|
| `ide/chat/__tests__/secretsRestoreWiring.test.ts` | `secrets inbound restore wiring > 面向提示与剧色边界（站内还原）` | 源码字符串断言过期：测试期望 `chatRpc.ts` 含 `restoreInboundMessages(transcriptMessages`，实际源码 `nodeServer/server/ideAsync/chatRpc.ts:10898` 为 `restoreInboundMessages(messages, secretRestorer)`；`createRuntimeSecretRestorer` 仍存在 | **既有基线失败**（源码重构后断言未同步）。该文件未在本次工作区改动列表中，属 HEAD 已存在失败。因正处 secrets 还原目标区，合并时需决定修测试断言或回调源码 |

### 4.2 跳过

| 套件 | 跳过用例数 | 原因 |
|---|---|---|
| `ide/chat/commit/__tests__/selectiveCommitNative.test.ts` | 4（整组） | 真实原生集成，需原生入口且 `YUNA_PI_NATIVES_E2E=1` 才启用；默认 `describe.skip`（Jest ESM VM 无法可靠加载真实原生插件） |
| `ide/chat/commit/__tests__/piNativesVcs.test.ts` | 1 | "原生探测·通过打包目录动态导入"需已打包原生入口，未准备时跳过 |

## 5. 回归对比建议

1. **基线锚点**：合并后重跑本文件第 2 节全部批次（保持 `--runInBand --silent --runTestsByPath`），对照第 3 节数字。
2. **判定规则**：
   - 通过数只允许 ≥ 基线；新增失败一律视为回归。
   - `secretsRestoreWiring` 的 1 个失败为已知基线；若合并后仍失败且断言未变，按"既有失败"放行，但需在合并说明中标注；若本轮改动触及 secrets 还原链路，则应顺带修复该断言。
   - `selectiveCommitNative` / `piNativesVcs` 的跳过保持基线；不得因改动让原本通过的用例转为跳过。
3. **重点回归区**（改动命中概率最高）：A1 压缩（350）、B1 core error/transport（233）、E commit（67）——这三处一旦出现数字下降需优先定位。
4. **注意 worktree 干扰**：重跑务必用 `--runTestsByPath`，否则 `.worktree/ide-multi-session-freeze` 会让套件/用例数翻倍，导致误判。

## 6. 风险

- **既有失败干扰**：`secretsRestoreWiring` 在目标区内已有 1 个红项，合并时容易与新增回归混淆；建议合并前先明确该用例处理策略（修测试或修源码）。
- **原生相关跳过**：commit native 相关能力在当前环境未被真实覆盖，`piNativesVcs` / `selectiveCommitNative` 的通过不代表原生路径已验；涉及原生改动的回归需另起 `YUNA_PI_NATIVES_E2E=1` 环境验证。
- **worktree 重复计数**：仓库内嵌 worktree 是持续存在的陷阱，任何按路径正则跑测试的统计都会失真。
- **性能类用例**：`usageJournalPerfSmoke` 等被 jest 配置忽略，本基线未覆盖性能阈值回归。
- **测试写缓存**：Jest/ts-jest 可能写缓存目录，属正常，不影响源码。
