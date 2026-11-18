# 六期 WS-M 第二批（M8）证据

- 分支：`port/omp-w15-a`
- 基线：`93b86183f`
- 日期：2026-11-18
- 范围：M8 扩展包验收（advisor + 记忆 + 审查）

## 1. 验收矩阵

| 验收点 | 落点 | 结论 |
| --- | --- | --- |
| 主轮/advisor 隔离 | `advisorScopeCore.ts` | 主轮只取 `main` 与通用条目；子代理只取 `subagent` 与通用条目，互不串扰 |
| 作用域优先级 | `advisorScopeCore.ts` | 任务 > 会话 > 工作区 > 全局；同名条目只保留最高优先级 |
| 记忆 global 开关 | `memoryGlobalScopeCore.ts` | 默认只落 project；缺少全局落点返回 `global-scope-unavailable`；能力就绪但开关未开返回 `global-scope-disabled`；显式打开后允许 global |
| PR 审查目标 | `reviewTargetCore.ts` | PR 地址/简写解析为 `owner/repo#N`，仓库指令声明只读临时 checkout 与相对路径基准 |
| 无凭证泄露 | `recallFailureNoticeCore.ts` | 召回告警同时脱敏已知 token 形态与 `password=`/`Authorization:` 键值形态；提示有界（200 字符）且同失败冷却去重 |

## 2. 修复说明

`recallFailureNoticeCore.sanitizeRecallErrorText` 原先只走已知 token 形态脱敏，`password=hunter2` 会原样进入提示。本次在同链路补上键值形态与授权头脱敏（先脱敏再截断），M8 验收用例覆盖该泄露路径。

## 3. 验证命令

```text
pnpm exec jest src/main/utils/aiRuntime/ide/__tests__/m8Acceptance.test.ts --runInBand
```

结果：1 个测试套件、11 项全部通过。

## 4. 未实测项

- 未拉起真实 PR 远端（GitHub 网络与凭据不在本工作区），PR 链路验证止于目标解析、只读指令与既有 `codeReviewService` 接线；
- advisor 的真实模型调用与 UI 展示未在本证据内声明通过，验收覆盖名册作用域与隔离纯核心。
