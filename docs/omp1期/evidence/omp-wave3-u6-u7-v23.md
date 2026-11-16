# 六期第三批辅助服务与传输验收记录（U6/U7、V2/V3）

> 执行日期：2026-11-16
> 分支：`port/omp-w6-u6v23`（自集成分支 `2f8baeae6` 切出）
> 上游基线：`887509b77e`

## 1. 范围与上游依据

| 流 | 任务 | 上游提交 | 本仓落点 |
|---|---|---|---|
| U6 | autolearn 写入后刷新会话技能，描述按词边界截断 | `80a885dccf`、`6c018be505` | `ide/autolearn/autolearnService.ts`、`ide/autolearn/managedSkills.ts`、`ide/chat/skillDescriptionCore.ts` |
| U7 | 辅助服务 S6 端到端验收 | U1~U6 组合 | `core/judgment/__tests__/auxiliaryServiceAcceptance.test.ts`、本文件 |
| V2 | Bedrock 断流快速失败 | `3f9a64f2eb` | `core/bedrockStreamGuardCore.ts`、`ai/provider/extensions/bedrock.ts` |
| V3 | Gemini 长解码续段与用量归一 | `1aa73b27a5`、`913ec7ac9f` | `core/googleContinuationCore.ts`、`core/googleContinuationFetch.ts`、`core/modelFactory.ts` |

## 2. U6 验收

| 验收项 | 结论 | 证据 |
|---|---|---|
| 新技能下一轮可用 | 通过 | 受管技能写入生效后触发会话技能清单刷新；`runAutolearnAfterStop 技能刷新 > 新技能刷新后下一轮技能清单可见` 断言刷新回调重读技能库后包含新 slug，且下一轮关闭学习时清单仍可用 |
| 中英文截断不裂词 | 通过 | `skillDescriptionCore` 保留词边界下限 40：中英混排截断点落在空白处；中文长描述夹英文词时不切入词内部 |
| 无文件变化不刷新 | 通过 | `ManagedSkillWriteResult.changed` 忽略仅时间戳变化；`runAutolearnAfterStop 技能刷新 > 受管技能内容无变化时不触发刷新` 在同内容跨节流窗口场景断言刷新仅 1 次 |

## 3. U7 验收（S6 辅助服务）

场景：辅助判官链路关闭 / 超时 / 失败，主轮工具轮不被阻塞。

| 路径 | 结论 | 证据 |
|---|---|---|
| 关闭 | 通过 | `judge: 'off'` 与 `session-provider` 跨 provider 均判定为不允许，辅助调用 0 次 |
| 超时 | 通过 | 硬超时 10s 到点立即降级为 `timeout-fallback`；冷却期内第二次判定走 `guarded-fallback` 且模型调用仍为 1 次 |
| 失败 | 通过 | 上游 500 降级为 `error-fallback`，不向主轮抛错；成功路径不受影响 |

U1~U6 既有验收套件：

- U1 辅助服务开关：`src/shared/ide/__tests__/auxiliaryModelPolicy.test.ts`、`ide/chat/__tests__/auxiliaryModelPolicyWiring.test.ts`、`settings/SettingsAuxiliaryModelPolicyCard.test.tsx`
- U2 judge 超时/冷却/耗尽凭证：`core/judgment/__tests__/judgmentRunnerTimeout.test.ts`、`judgmentRunnerGatewayExhaustion.test.ts`、`core/__tests__/gatewayExhaustionCore.test.ts`
- U3 记忆相关性门控：`ide/memory/memoryRecallGate.test.ts`、`ide/memory/recallSelectCore.test.ts`
- U4 记忆告警脱敏/有界：`ide/memory/findRelevantMemories.test.ts`
- U5 脱敏批量/前缀门：`ide/chat/__tests__/secretsRedactCore.test.ts`、`core/__tests__/credentialPatternsCore.test.ts`
- U6 技能刷新/截断：`ide/autolearn/__tests__/autolearn.test.ts`、`ide/chat/__tests__/skillDescriptionCore.test.ts`

## 4. V2 验收（Bedrock 断流）

| 验收项 | 结论 | 证据 |
|---|---|---|
| 截断流不被当成功 | 通过 | 流在 messageStop 之前结束时扣留 finish 并抛出可重试断流错误；`bedrockStreamGuardCore.test.ts` 断言无 finish 放行 |
| 已产出内容保留 | 通过 | 断流前已下发的 text-delta 仍被消费，仅终态失败 |
| 错误可分类 | 通过 | 错误码 `bedrock_incomplete_stream`、`retryable=true`，文案含 `stream closed`，命中传输层可重试分类 |
| 不进入长重试 | 通过 | 归类为传输瞬态，走有界建连/调用重试上限，不进入额度类长退避 |
| 接线 | 通过 | Bedrock Provider Extension 的 `languageModel` 与直接调用入口统一附加守卫，其余模型入口透传 |

## 5. V3 验收（Gemini 长解码）

见 U7 之后的 V3 记录。

## 6. 门禁

| 项 | 命令 | 结果 |
|---|---|---|
| U6 测试 | `npx jest src/main/utils/aiRuntime/ide/autolearn/__tests__/autolearn.test.ts src/main/utils/aiRuntime/ide/chat/__tests__/skillDescriptionCore.test.ts --runInBand --forceExit` | 2 套件 / 29 用例通过 |
| U7 测试 | `npx jest src/main/utils/aiRuntime/core/judgment/__tests__/auxiliaryServiceAcceptance.test.ts --runInBand --forceExit` | 1 套件 / 5 用例通过 |
| V2 测试 | `npx jest src/main/utils/aiRuntime/core/__tests__/bedrockStreamGuardCore.test.ts src/main/utils/aiHelper/ai/provider/__tests__/bedrockStreamGuardWiring.test.ts --runInBand --forceExit` | 2 套件 / 11 用例通过 |
| 类型检查 | `pnpm run typecheck` | 通过 |
| 规范校验 | `pnpm run rules:check` | 通过 |
