# 第十一期 P1-01 恢复接生产交付证据

> 工作区：`D:\code\me\yuan-platform-wt11\fix-01`；分支 `p14/fix-01-recovery`；基线 `f4edbe7df`。
> 目标：把 01-agent-core 的恢复能力接到生产路径，补齐 P0-03/P0-04 残留（恢复通知、不重派、不重放、失败尾裁剪、dsh 签名拒绝守卫）。
> 约束：按任务要求**未运行** pnpm / npm / node / npx / jest / tsc / eslint / cargo / build / start 等任何代码检查、构建或安装命令；门禁由主控统一执行。

---

## 1. 覆盖任务

| 任务 | 状态 | 落点 |
|---|---|---|
| chatRpc 恢复读取 `snapshot.subAgentTasks`、计算最后一批 `continuingSubagents`、消费 `restored-subagents` | 完成 | `chatRpc.ts`、`restoreInterruptedTurnCore.ts` |
| 向模型注入 `display:false` 的 `<system-notice>` 声明已中断且禁止重派 | 完成 | `restoreInterruptedTurnCore.ts`、`chatRpc.ts` |
| `replayToolsAllowed`/`suppressedToolCallIds` 在真实恢复路径生效（非仅 salvage 动作） | 完成 | `restoreInterruptedTurnCore.ts`、`chatRpc.ts` |
| 失败尾裁剪 `pruneTerminalFailure`/`buildRetryPlan` 接重试/失败收尾 | 完成 | `chatRpc.ts`、`retryRecoveryCore.ts`（复用） |
| dsh `handleTurnError` 签名拒绝守卫（与 IDE 主链同口径） | 完成 | `dshSessionMaintenance.ts`、`DshRuntimeConnection.ts` |
| 集成/单测（只写不运行） | 完成 | 三份测试文件 |
| 不改 07 摘要、02 `agentChatSegments`、04 设置、06 discovered、lock、66/67/69 | 遵守 | 未触碰 |

---

## 2. 改动文件

### 2.1 生产代码

#### `src/main/utils/aiRuntime/ide/chat/restoreInterruptedTurnCore.ts`

- 新增 `buildReplayGuardNotice(ids)`：把已启动且结果未知的调用 id 汇成 `<system-notice>`，明确「禁止重新发起或重放」。
- 新增 `RestoredTurnEmissionKind` / `RestoredTurnEmission` / `buildInterruptedTurnRestoreEmissions(plan)`：
  - 消费 `restore-record` 动作产出失败记录（`status:'failed'`）；
  - 消费 `restored-subagents` 动作（或二次恢复 `duplicate`）产出隐藏子代理通知；
  - 依据 `!plan.replayToolsAllowed` + `suppressedToolCallIds` 产出隐藏重放抑制通知；
  - 过期计划（无动作且非重复）不产出任何消息。
- 隐藏通知统一带 `display:false`，仅注入模型上下文、渲染层隐藏。

#### `src/main/utils/nodeServer/server/ideAsync/chatRpc.ts`

- `IdeChatMessage` 新增可选 `display?: boolean`。
- 启动恢复循环（`hydrateSnapshotFromJsonl`）：
  - 用 `collectContinuingSubagents(snapshot.subAgentTasks, checkpoint.threadId)` 收集活跃子代理映射；
  - 传入 `buildInterruptedTurnRestorePlan({ continuingSubagents })` 得到恢复计划；
  - 以 `buildInterruptedTurnRestoreEmissions(plan)` 追加失败记录与隐藏通知，隐藏通知按内容幂等去重；
  - 失败记录/重复计划仍清理待发队列，阻止启动排空重复执行。
- 新增 `toRetryTurnEntry` / `pruneTrailingTerminalFailure`：
  - 把落库消息折算为失败尾裁剪条目（解析结构化助手工具调用）；
  - 在 `dispatchTurn` 构建模型历史时对末条失败助手调用 `buildRetryPlan([...], { replayTools:false })`，命中即从**模型上下文**删除失败尾并清空重放集合；落库与展示不受影响。

#### `src/main/utils/aiRuntime/ide/session/sessionStoreCore.ts`

- `SessionStoreMessage` / `StoredMessageEntry` 新增 `display?: boolean`。
- `storedEntryFromMessage` / `entryToStoreMessage` 透传 `display:false`，保证隐藏通知写入 JSONL 后跨重启仍保持隐藏。

#### `src/main/utils/aiRuntime/runtimes/dsh/dshSessionMaintenance.ts`

- `handleTurnError(error, api?)` 新增签名拒绝守卫：先用 `isSignedContentRejection(api, { status, message })` 判定，命中直接短路，绝不触发溢出压缩；未命中才走原有 `isContextOverflowError` → `recoverFromOverflow`。
- 状态码从任意对象 `status/statusCode` 读取（兼容非 Error 对象），消息用 `extractErrorMessage`。

#### `src/main/utils/aiRuntime/runtimes/dsh/DshRuntimeConnection.ts`

- `error` 收尾改为 `handleTurnError(reason.error, this.input.injection.api)`：透传原始错误与协议，与 IDE 主链同口径。

#### 渲染层

- `src/renderer/.../types/threadTypes.ts`：`ChatMessage` 新增 `display?: boolean`。
- `src/renderer/.../components/panel/AgentChatPanel.tsx`：`chatVisiblePersistedMessages` 过滤 `display===false`。
- `src/renderer/.../components/panel/RewindPanel.tsx`：回退面板过滤 `display===false` 的隐藏通知。

---

## 3. 主控接线点

| # | 接线点 | 说明 |
|---|---|---|
| 1 | `chatRpc.hydrateSnapshotFromJsonl` 恢复循环 | 传入 `continuingSubagents`、消费恢复产出；启动后子代理通知与重放抑制通知进入模型上下文 |
| 2 | `chatRpc.dispatchTurn` 模型历史构建 | `buildRetryPlan(replayTools=false)` 裁剪末条失败助手，重试/续跑不重放脏尾巴 |
| 3 | `DshRuntimeConnection.handleTurnEnd('error')` | 把原始错误 + `injection.api` 交给 `handleTurnError` 判定签名拒绝 |
| 4 | `restoreInterruptedTurnCore.buildInterruptedTurnRestoreEmissions` | 恢复计划 → 待追加消息的单一出口（记录 + 两类隐藏通知） |

---

## 4. 测试清单（只写未运行）

| 文件 | 新增/覆盖 |
|---|---|
| `src/main/utils/aiRuntime/ide/chat/__tests__/restoreInterruptedTurnCore.test.ts` | 新增 `恢复产出装配（P1-01 接线）`：失败记录 + 隐藏子代理通知 + 隐藏重放抑制通知；完成批次不产重放抑制；过期检查点零产出；二次恢复补通知不重复落记录；抑制通知去重/空集/null/不声称仍在运行 |
| `src/main/utils/aiRuntime/ide/chat/__tests__/retryRecoveryCore.test.ts` | 新增：多调用失败尾连同全部合成结果整体删除且清空重放集合；尾部健康完成轮不受裁剪 |
| `src/main/utils/aiRuntime/runtimes/dsh/__tests__/dshSessionMaintenance.test.ts` | 新增：签名内容拒绝不触发 dsh 溢出压缩；非 anthropic 协议不套用签名拒绝（同文案仍按溢出恢复） |

覆盖映射：
- 恢复通知 → `restoreInterruptedTurnCore.test.ts` 恢复产出装配。
- 不重派 → 子代理通知含「请勿重新派发」且不含「仍在运行」。
- 不重放 → `replay-guard` 隐藏通知含抑制调用 id 与「请勿重新发起或重放」；完成批次不产抑制。
- 失败尾删除 → `retryRecoveryCore.test.ts` 整体删除 + `buildRetryPlan` 清空重放集合。
- 签名拒绝不触发 dsh overflow → `dshSessionMaintenance.test.ts` 两条用例。

---

## 5. 未完成 / 风险

1. **门禁未跑**：按任务要求未执行 typecheck/lint/jest/rules:check，最终以主控统一门禁为准。
2. **子代理不真正复活**：仍只声明「已中断、禁止重派」，不承诺任务继续运行（与 01 轨道原边界一致）。
3. **`snapshot.subAgentTasks` 时序**：启动恢复按持久化快照读取；若在会话首次 hydration 之前发生过 `pushAgentSessionSync`，`subAgentTasks` 可能已被注册表快照（running→failed）覆盖，导致本次收集不到活跃子代理。当前 hydration 在首次消息读取即触发，窗口极窄；如需彻底消除，可在模块加载时先快照原始活跃任务再收敛。
4. **隐藏通知的副影响**：`display:false` 用户消息会进入模型历史与部分主进程计数（记忆抽取轮次等），但不进入渲染与回退面板；对文件变更归因等旁路 hook 仍是普通 user 消息，属可接受的低风险残留。
5. **失败尾裁剪范围**：仅裁剪末条失败助手（快照消息只含 user/assistant，工具结果内嵌于助手结构化载荷），不处理不存在的独立 tool-result 消息序列。

---

## 6. 提交

- 本次提交：`fix(omp): 接通恢复通知与失败尾清理`（仅本分支，未 push）。
