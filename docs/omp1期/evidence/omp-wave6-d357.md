# 六期 WS-D D3~D7 实现记录（会话存储与空闲维护）

> 执行日期：2026-11-17
> 工作分支：`port/omp-w6-d357`（自集成分支 `308450e03` 切出）
> 上游基线：`887509b77e`
> 本批任务：D3 空闲维护 epoch/串行化、D4 目录/工作区恢复、D5 原生续跑、D6 日期/cwd journal、D7 会话端到端验收

## 1. 范围与落点

| 任务 | 交付 | 主要文件 |
|---|---|---|
| D3 | 维护代际（epoch）作废 + 焦点切换串行 + 迟到结果不落新状态 | `sessionIdleMaintenanceCore.ts`、`sessionIdleMaintenanceHost.ts`、`chatRpc.ts` |
| D4 | 记录目录缺失/移动时在当前目录恢复，索引迁移只重建一次 | `sessionReloadCore.ts`、`workspaceWalkCacheCore.ts`、`workspaceFileIndexService.ts`、`workspaceFileIndexSingleton.ts`、`chatRpc.ts` |
| D5 | 原生续跑判定收敛到续跑纯核；纯附件提问也可原样续跑；丢弃截断轮不改写原始 prompt | `chatContinuationCore.ts`、`turnResumeCore.ts`、`chatRpc.ts` |
| D6 | journal 基线未加载时不盲记当天；跨日/移动 cwd 只追加一次；提醒字节稳定 | `dateCwdJournalHost.ts`、`chatRpc.ts` |
| D7 | S1/S3 组合场景端到端测试与接线证据 | `sessionRecoveryE2E.test.ts`、`chatRpcResumeWiring.test.ts` |

## 2. 上游依据

- 空闲维护：`packages/coding-agent/src/session/idle-maintenance.ts`（`invalidate()` 换代，代际不符的定居检查不得再武装计时或宣布结果）、`session-settle.ts`。
- 目录恢复：`3c1d3c96f1`（记录目录缺失时在当前目录继续并给出警告）、`51f48e1da9`（工程目录移动/被移除后的 stranded 会话迁移与恢复报错）。
- 原生续跑：`cbeebecee9`（`prepareResume()` 识别未被回答的 prompt、丢弃截断轮，不再合成用户消息）。
- 日期/cwd journal：`packages/coding-agent/src/session/date-cwd-reminder.ts`（按放置点记录，恢复后按历史放置重放，不重写 system 前缀）。

本仓实现只吸收语义，注释与命名使用通用表达。

## 3. 实现摘要

### D3 空闲维护 epoch/串行化

- 调度器新增 `epoch` 与任务上下文 `{ epoch, isCurrent() }`；`markActivity`/`cancel`/`refresh`/`dispose` 递增代际，旧代际任务的成功与失败都不再上报。
- 宿主新增串行任务队列 `createSerialTaskQueue`；焦点切换 `applySessionIdleFocusChange` 串行作废切出线程维护并清理切入线程复用 id 的旧调度器。
- `threads:select` / `threads:create` 接入焦点切换；线程删除沿用销毁。维护任务只在代际仍当前时清理内存索引。

### D4 目录/工作区恢复

- 新增 `resolveSessionCwdRecovery` / `normalizeCwdForComparison`：记录目录可用时原地恢复；缺失或不可进入时回落到当前工作区根，只有真实迁移才标记一次索引重建。
- `WorkspaceWalkCache.rebaseRoot` 丢弃旧根条目并换代，同一（旧根 → 新根）迁移只重建一次；索引服务与单例透出 `rebaseRoot`，迁移时作废旧根预热登记。
- 回合派发前 `recoverThreadWorkspaceRoot` 应用恢复结论：首次恢复推送一次提示，后续轮次沿用当前根且不重复重建。

### D5 原生续跑

- `chatContinuationCore` 新增 `planNativeTurnResume` / `buildNativeResumeMessages` / `isCutOffAssistantTurn`：截断空尾丢弃后原样续跑原始 prompt；纯附件提问（无正文）同样视为未回答 prompt；上轮已有正文或工具产出回落合成续跑。
- `turnResumeCore` 保留原导出形态并委托新纯核；`chatRpc` 的 `chat:continue` 改用纯核构造续跑上下文，不新增用户消息、不改写上一轮内容。

### D6 日期/cwd journal

- 宿主新增 `sessionExists` 输入：会话文件已存在但 entries 尚未加载时基线未知，本轮不记录，避免以“initial + 当天”重放历史提醒；加载后从落盘记录恢复基线。
- `chatRpc` 只在缓存命中时传 `entries`，并显式传 `sessionExists`；无变化轮次传 `null` 提醒，system 前缀与末条 user 字节保持不变。
- 跨日与工作目录迁移都只追加一次；相同快照的提醒文本字节稳定。

### D7 会话端到端验收

- 新增 `sessionRecoveryE2E.test.ts`：写失败自愈、读头降级、目录恢复与索引一次性重建、截断空尾续跑、journal 跨日/恢复不重放。
- `chatRpcResumeWiring.test.ts` 新增目录恢复接线与 journal 同日多轮只追加一次用例，并补齐缺失的服务层 mock 导出。

## 4. 验证结果

命令：

- `npx jest <D3~D7 相关 13 个套件> --runInBand --forceExit`
- `npx eslint <本批修改 ts>`
- `pnpm run typecheck`
- `pnpm run rules:check`

结果：

- 测试套件：13 passed / 13
- 用例：173 passed / 173
- ESLint：修改文件无 error/warning
- typecheck：通过
- rules:check：通过（注释溯源机械校验无违规）

## 5. 残余风险

- 会话归属身份仍按创建时的 `workspaceRoot` 记录：工程目录改名后，旧目录桶中的历史会话不会自动出现在新目录的侧栏列表；本批只保证恢复后的回合使用当前目录并重建索引。
- 空闲维护代际只保护本调度器的任务；当前维护任务本身是同步内存清理，异步任务接入时需继续在 await 前后使用 `isCurrent()`。
- 会话文件存在但 entries 加载失败（损坏/未 hydrate）时，日期/cwd 提醒会延后一轮，属“宁可不发也不重放”的取舍。
- 索引迁移去重键为进程内（旧根 → 新根）记忆，进程重启后同一迁移会再重建一次。
