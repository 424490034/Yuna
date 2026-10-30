# WS-V 锚点追踪核对报告（V1）

> 工作流：四期计划 WS-V（docs/omp1期/32-四期计划.md 第 5 节）。
> 核对对象：steering 注入点、context-hook 类注入点、anthropicCacheCore 断点建立位置。
> 结论先行：**注入层无 marker 丢失（无包裹变换）；真实丢失点 = 注入区消息逐 step 迁移导致滚动断点链断裂**，落点为 `anthropicCacheCore.selectCacheBreakpointIndexes`，已按最小加固实现（见 §4）。

## 1. 注入点与断点建立位置盘点

### 1.1 steering 注入点（live steering，J3-B）

| 环节 | 位置 | 行为 |
|---|---|---|
| steer 出队 | `ideChatService.ts` prepareStep 内 `takeSteerFollowUp(threadId)` | 每 step 开头原子取出队首 steer 条目 |
| 账本登记 | `appendPendingSteer(contextEntries, text)`（stepLedger.ts） | 以 `kind:'steer'` 条目登记，**整轮保持未消费**，同内容去重 |
| 旧路径注入 | `withSteer = [...stepMessages, ...injectedTexts.map(text => ({role:'user', content:text}))]` | 消费过的 steer/后台结果/旁注/重定向/提醒逐 step **重注入到数组尾部** |
| 条目路径注入 | `buildContext(entries)`（buildContext.ts 第三遍） | 未消费 steer 以 user 消息追加到派生序列末尾 |
| 落库 | `persistSteerConsumedEntry(threadId, text)`（fire-and-forget） | steer 原文写入会话历史，下一轮基线包含同字节消息 |

### 1.2 context-hook 类注入点（同型尾部注入）

后台结果折入（`takeAsyncResultFollowUps`）、advisor 旁注（`takeAdvisorNotes`）、跨轮循环重定向（`takePendingLoopRedirect`）、中途待办校准提醒（`midRunNudgeTracker.takeNudge`）——全部经 `appendPendingSteer` 登记并走与 steering 相同的「尾部 user 消息注入 + 逐 step 重注入」通路。另有主轮步数软预算收尾通知（`buildMainTurnBudgetNotice`，mainTurnBudgetCore.ts）经 `buildStepRequestMessages` 的 `trailingNotices` 以 user 消息追加在请求尾部，**文案内嵌已完成步数，逐 step 变化**（典型的逐请求重建内容）。

### 1.3 缓存断点建立位置

| 路径 | 位置 | 时机 |
|---|---|---|
| 轮启动基线 | `ideChatService.ts` `cacheMessages = applyAnthropicCacheBreakpoints(redactedMessages, ...)` | 每轮一次 |
| 每 step 滚动重算 | `withRollingCacheBreakpoints` → `canonicalizeToolResultOrder` + `applyAnthropicCacheBreakpoints(ordered, anthropicMessageCacheOpts)` | prepareStep 内每 step 一次，作用于**含注入区与收尾通知的最终出站数组** |
| 缓存预热重放 | `PromptCacheWarmer.replay` → `applyAnthropicCacheBreakpoints(turnMessages, ...)` | 轮末 idle 兜底（仅基线、不含注入区） |

断点选择算法（`selectCacheBreakpointIndexes`）：优先级 尾部候选（最后一条非 assistant）> decimation 锚点（第 15 倍数 user turn）> stable-prefix 主断点（倒数第二条非 assistant），按预算去重后升序输出。

## 2. 「锚点在哪一步丢失」分析

### 2.1 无 marker 丢失（omp steering wrap 语义在本仓为空集）

omp 修复 f93da033f5（cache marker 穿透 steering wrap 保留）针对「steering 消息经信封包裹变换时丢失逐请求来源标记」的问题。本仓 steering 注入为**纯文本原样注入**（无信封包裹、无来源标记变换）：注入字节 = 落库字节 = 下一轮回放字节，三处同源。不存在能丢弃 marker 的变换环节，该修复语义在本仓为空集（零删减对照见 §5）。

### 2.2 真实丢失点：注入区迁移断裂滚动链（最小复现）

steering 消息不在 SDK 消息基线内（prepareStep 覆盖仅对单步生效），因此每个 step 重注入时都被追加到**当前最新工具结果之后**。新工具结果插入其前 → 注入消息的数组位置逐 step 后移（迁移）。

最小复现 wire dump（断点位置按现有算法推演，`@n` = 断点落点下标，✓/✗ = 该断点前缀能否命中既有缓存条目）：

```
step2（普通）  [u0 a0 u1 a1 u2 t2]                     断点 @5(t2)✗写 @4(u2)✓写
step3（steer） [u0 a0 u1 a1 u2 t2 a2 t3 S1]            断点 @8(S1)✗ @7(t3)✗  ← @5/@4 均不被查询
step4（steer） [u0 a0 u1 a1 u2 t2 a2 t3 a3 t4 S1]      断点 @10 ✗ @9 ✗       ← step3 写入的 @8/@7 全部死条目
```

根因：stable-prefix 候选取「倒数第二条非 assistant」。普通追加场景每 step 恰好新增一条非 assistant 消息，倒数第二位恰好对齐上一步尾断点位置（滚动链成立）；注入区场景每 step 新增「1 条工具结果 + 注入消息迁移后移」，倒数第二位落在**本 step 新 arrive 的工具结果**上——该位置必然没有既有条目（字节本 step 才首次出现），上一步写入的尾/稳定条目全部不再被查询。结果是 steer 活跃期内每个 step 的锚点之后段落全价重读，滚动链逐 step 断裂。收尾通知（逐 step 变化的 user 尾注）触发同一形态，次要放大。

### 2.3 非丢失点澄清（证据）

- **轮内字节稳定段**：注入消息之前的数组段仅追加不前移（工具结果按序追加、注入区恒在尾部），故「注入区之前的最后一条真实 user turn」位置与字节双稳定——这是 §4 加固的锚位。
- **decimation 计数**：注入消息计入 user turn 序数在跨轮视角下是稳定的（注入消息最终落库为历史，序数不回退），与 omp「计数限于稳定前缀」的动机（逐请求内容消失导致序数漂移）不同，本仓保持全量计数不改动。
- **跨轮续接**：下一轮基线中注入消息落库为普通历史，轮首请求的 stable-prefix 落在其上并可命中上一轮末尾条目（原文逐字节持久化保证）。

## 3. 落点结论

按 V2 任务行「按 V1 结论落点」：丢失点在断点选择算法与注入区形态的交互，不在 steering 包裹层（无包裹变换）→ 落点为 `anthropicCacheCore.selectCacheBreakpointIndexes`（`steeringInterruptCore.ts` 无需改动，其竞速语义与锚点无关）。

## 4. 最小加固（V2/V3 实现）

`selectCacheBreakpointIndexes` 增加注入区形态识别与稳定锚位规则：

- **形态判定**：末条为 user 且其前最近一条非 user 消息为 `tool`（工具结果后紧跟注入 user 段的轮内形态）。
- **稳定锚位**：形态命中时，跳过尾部 user 连续段与其前 tool/assistant 连续段，取其后最近的 user 消息为 stable-prefix 候选——该位置在注入活跃期内不随工具结果追加而移动（不变量锚位），断点条目可跨 step 续命中。
- **非注入形态零改动**：真实轮首（assistant 分隔）、普通追加（数组以 tool 收尾）、纯 user 相邻等形态保持原选取（倒数第二非 assistant，仅一条取本身）。既有 13 条断点选择用例期望全部不变。

效果（对照 §2.2 复现）：step3 断点 = [@8, @4]，@4 = step2 已写条目位置 → 命中；step4/step5… 稳定锚位恒为 @4 → 注入活跃期滚动链不再断裂；轮首恢复原选取并经 @S1 位置续接上一轮尾条目。

## 5. V5 勘察结论：会话持久化结构

- `chatPersistCore.ts` 仅提供防抖持久化泛型助手，无会话级元数据记录类型；
- 线程归档（threadArchiveCore.ts）面向 transcript 导出；会话/线程持久化类型分散且与其他四期工作流（WS-T 观测、WS-X 成本闸设置域等）存在同文件改动风险；
- provider 身份域（ideProviderIdentityStore / providerOAuthDiscovery）为设置域读写，非会话粒度。

**选型**：按任务预案采用 core 内独立存储——`credentialPinCore.ts` 自持钉账户存储接口（`load/save` 读写适配，默认进程内实现，可注入文件/会话字段适配器升级为跨重启持久化），不动会话持久化类型文件，零冲突。接线面为 `authPoolCore` 最小增量：新增 `getAccount(accountId)` 查询接口（钉住接口复用既有 `select({ affinityAccountId })` 亲和语义）。

## 6. 简化对照（omp → 本仓语义映射）

| omp 语义 | 本仓处理 | 删减说明 |
|---|---|---|
| f93da033f5：cache marker 穿透 steering wrap 保留 | 空集（无包裹变换，注入文本原样进出） | 零删减——语义前提不存在 |
| e8ac5b8cb5：断点选取限于稳定前缀（per-call 内容后不可锚定） | 注入区形态识别 + 不变量锚位规则（§4） | 以「形态判定」替代 omp 的 per-call 标记：本仓注入消息最终落库（非逐请求消失），无法也无须引入标记位 |
| e8ac5b8cb5：decimation 计数限于稳定前缀 | 不采纳（保持全量计数） | 本仓注入内容跨轮持久化、序数稳定，采纳反而引入跨轮序数漂移 |
| credential-pin.ts：会话文件记录 `credential_pin` 条目 + hash 摘要 | core 内独立存储 + 可注入读写适配（§5） | 删减 hash 摘要层：本仓钉 id 为鉴权池内部 id，非含邮箱/租户的 OAuth 身份元组，无脱敏诉求；跨重启持久化经适配器升级，不在本次只读约束内落文件 |
