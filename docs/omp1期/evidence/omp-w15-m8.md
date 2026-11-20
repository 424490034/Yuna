# 六期 WS-M 第二批（M8）证据

- 分支：`port/omp-fix-acc`
- 基线：`0feffc90e`（本轮补测起点）
- 日期：2026-11-18
- 范围：M8 扩展包验收（advisor + 记忆 + 审查）与本轮 M5 真实 PR 链路补测

## 1. 验收矩阵

| 验收点 | 落点 | 结论 |
| --- | --- | --- |
| 主轮/advisor 隔离 | `advisorScopeCore.ts` | 主轮只取 `main` 与通用条目；子代理只取 `subagent` 与通用条目，互不串扰 |
| 作用域优先级 | `advisorScopeCore.ts` | 任务 > 会话 > 工作区 > 全局；同名条目只保留最高优先级 |
| 记忆 global 开关 | `memoryGlobalScopeCore.ts` | 默认只落 project；缺少全局落点返回 `global-scope-unavailable`；能力就绪但开关未开返回 `global-scope-disabled`；显式打开后允许 global |
| PR 审查目标 | `reviewTargetCore.ts` | PR 地址/简写解析为 `owner/repo#N`，仓库指令声明只读临时 checkout 与相对路径基准 |
| 无凭证泄露 | `recallFailureNoticeCore.ts` | 召回告警同时脱敏已知 token 形态与 `password=`/`Authorization:` 键值形态；提示有界（200 字符）且同失败冷却去重 |

## 2. 本轮 M5 真实 PR 链路补测

| 验收点 | 验收方式 | 结论 |
| --- | --- | --- |
| PR clone/fetch/checkout | 临时本地裸仓库模拟远端，`preparePrCheckout` 依次执行 `git clone --no-checkout`、`fetch refs/pull/1/head`、`checkout FETCH_HEAD`、`merge-base` | 解析到合法基准 SHA，checkout 内容为 PR head |
| diff 冻结 | `collectPrDiff` 首次采集得到 `fetchedAt`；随后改动同文件工作树再次采集，钉住 `fetchedAt` 只读旧快照 | 冻结 diff 与首次一致，实时采集反映后续改动 |
| 非 git 目录 | `collectWorkspaceDiff` 对非 git 目录按无改动返回；`resolveExternalCheckout` 拒绝非仓库目录 | 通过 |

## 3. advisor 真实模型调用

| 项 | 结果 |
| --- | --- |
| 本机模型探测 | `userData/local-models` 仅有 embedding/ocr/onnxruntime，无 LLM 权重；`http://127.0.0.1:11434/api/tags` 不可达，未提供 `YUNA_ADVISOR_E2E=1` 与 `YUNA_ADVISOR_MODEL_JSON`，真实模型调用用例明确 `skipped` |
| 可执行入口 | `advisorRealCallAcceptance.test.ts` 通过环境变量注入模型配置后调用 `runAdvisorReview`，不提交任何密钥；具备本机模型时设置两项环境变量即可 opt-in 实跑 |
| UI 展示 | 未启动 Electron 核对 advisor 旁注 UI |

## 4. 验证命令

```text
pnpm exec jest \
  src/main/utils/aiRuntime/ide/__tests__/m8Acceptance.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/reviewPrAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/advisorRealCallAcceptance.test.ts \
  --runInBand
```

结果：2 套 / 13 项通过；advisor 真实调用 1 套跳过（本机无本地 LLM，且未提供模型配置环境变量）。

```text
pnpm exec eslint \
  src/main/utils/aiRuntime/ide/__tests__/reviewPrAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/advisorRealCallAcceptance.test.ts
pnpm run typecheck
```

结果：ESLint 无告警；类型检查通过。

## 5. 未实测项

- 未拉起真实 GitHub PR 远端；PR 链路以临时本地 git 远端模拟，覆盖生产 clone/fetch/checkout 与 diff 冻结代码路径。
- advisor 真实模型调用与 UI 展示未在本轮声明通过；需在具备本机模型配置的环境执行 opt-in 用例。
