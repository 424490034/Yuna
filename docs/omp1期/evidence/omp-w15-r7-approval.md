# 六期收口 B · R7 审批规则 patterns / 分段 bash 验收证据

> 执行分支：`port/omp-w15-b`
> 基线提交：`93b86183f`
> 执行日期：2026-11-18
> 范围：审批规则匹配、复合命令分段、deny 免弹窗、破坏性命令保守裁决、规则撤销/恢复

## 1. 审计结论

| 能力 | 既有落点 | 审计结论 |
|---|---|---|
| 规则记录覆盖常用命令 | `toolPermissionRuleEngine` + `permissionGlobMatch` | 已支持工具名别名、命令/路径 glob 与内容前缀匹配，无需重写 |
| 复合 bash 分段 | `shellSegmentCore`、`shellPermissionRuleCore` | 已按段聚合 deny > ask > allow，字面量 && 链仅在每段显式 allow 时放行 |
| deny 去 prompt | `ideChatService.resolveToolGateDecision`、`channelHeadlessGateCore` | 桌面与无头路径均在规则层直接拒绝，不进入审批卡 |
| 破坏性命令保守裁决 | `commandCriticalGuard`、桌面审批门 | 桌面 rules 档已升级审批；无头路径此前可被 always 档或 allow 规则放行，属真实缺口 |
| 规则撤销/恢复 | `approvalPolicyStore`、设置页规则列表 | 支持按工具移除后重新添加恢复 |

## 2. 本次补齐

| 落点 | 说明 |
|---|---|
| `src/main/utils/aiRuntime/ide/chat/channelHeadlessGateCore.ts` | 无头渠道 shell 分支先做破坏性命令判定：命中即拒绝，任何档位与 allow 规则都不放行 |
| `src/main/utils/aiRuntime/ide/chat/__tests__/channelHeadlessGateCritical.test.ts` | 覆盖 always 档、allow 规则、复合命令破坏性段三类绕过反例 |
| `src/main/utils/aiRuntime/ide/chat/__tests__/shellPermissionRuleCore.test.ts` | 覆盖一条 glob 规则命中同族常用命令与参数变体 |
| `src/main/utils/aiRuntime/core/tools/__tests__/approvalPolicyStore.test.ts` | 覆盖撤销后重新添加恢复、移除不存在项幂等 |

## 3. 场景验收

| 场景 | 验收内容 | 结果 |
|---|---|---|
| 规则覆盖常用命令 | `git *` 同时命中 `git status`、`git diff --stat`、`git log --oneline -5` | 通过 |
| 复合链放行 | `git status && git diff --stat` 每段命中 allow 才放行 | 通过 |
| deny 优先 | `rm *` 命中复合命令任一段时压过整条 allow | 通过 |
| deny 去 prompt | 桌面规则拒绝直接返回 reject；无头 ask 降级为 deny | 通过 |
| 破坏性命令 | `rm -rf /`、`mkfs.ext4`、复合命令破坏性段在无头路径一律拒绝 | 通过 |
| 规则撤销/恢复 | 移除后列表不含该工具，重新添加后恢复；移除不存在项无副作用 | 通过 |

## 4. 验证命令与结果

```bash
pnpm exec jest \
  src/main/utils/aiRuntime/ide/chat/__tests__/channelHeadlessGateCore.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/channelHeadlessGateCritical.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/shellPermissionRuleCore.test.ts \
  src/main/utils/aiRuntime/ide/chat/__tests__/agentApprovalCore.test.ts \
  src/main/utils/aiRuntime/core/tools/__tests__/approvalPolicyStore.test.ts \
  --runInBand --forceExit
```

结果：5 套 / 102 用例通过。

```bash
pnpm exec eslint <本次改动文件>
pnpm run typecheck
pnpm run rules:check
```

结果：ESLint 无告警；类型检查通过；规范校验通过。

## 5. 残余说明

- 桌面 `always` 档仍遵循用户显式选择，不额外改写破坏性命令；无头渠道因无法确认，统一拒绝。
- 规则只能通过设置页或审批卡写入与移除，当前不提供跨工具批量撤销入口。
