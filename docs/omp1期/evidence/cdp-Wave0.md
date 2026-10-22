# Wave 0 · CDP 验证项

> 对应 `docs/omp1期/09-测试与门禁矩阵.md` §1「端到端：每工作流 ≥1 条真实链路证据」。
> 证据形态：截图 + 关键日志；日志已落档于 `docs/omp1期/evidence/`。

## 1. Wave 0 能力项清单

| 能力项 | 任务 | 可否自动测 | 验证形态 |
|---|---|---|---|
| 原生压缩能力判定三元组 | T0.1 | 可自动测 | 纯函数 + 单测 |
| Anthropic 压缩 beta 契约探针 | T0.2 | 可自动测 | 真实网络请求 + 落档记录 |

## 2. 验证项

| 编号 | 能力项 | 触发方式 | 观测点 | 判据 | 证据 | 状态 |
|---|---|---|---|---|---|---|
| CDP-W0-01 | 原生压缩能力判定三元组（T0.1） | `npx jest src/main/utils/aiRuntime/ide/chat/nativeCompaction/__tests__/nativeCompactionCapability.test.ts` | 四类端点判定用例：官方 Anthropic / 自建代理 / Bedrock / 聚合端点；另有「禁止按厂商粗判」反例组 | 2 套件 / 38 用例全绿；同厂商不同端点、同端点不同厂商、同厂商同协议不同模型三组反例结论互不相同 | 命令输出见 `Wave0-T0.1.md` §4 | ✅ 已通过 |
| CDP-W0-02 | Anthropic 压缩 beta 契约探针（T0.2） | `pnpm exec tsx scripts/probe-anthropic-compaction.ts`（真实向 `anthropic-messages` 端点发 1 次最小请求） | HTTP 状态码、响应内容类型、响应顶层字段名、内容块类型列表、压缩块字段名、签名存在性 | 探针须产出确定的权限结论与契约结论；记录落档且不含 API Key 与完整端点地址 | `T0.2-anthropic-compaction-probe.json` + `Wave0-T0.2.md` | ✅ 已通过（结论：当前环境无原生压缩端点，R1 触发） |
| CDP-W0-03 | 能力判定在 IDE 运行时接入后的真实链路 | `pnpm run start:debug` → 切换到一个 `anthropic-messages` 协议账户 → 触发一次上下文压缩 → 观察请求体 | 网络面板中压缩请求是否携带 `anthropic-beta: compact-2026-09-04`；压缩请求是否被判定为不支持而回退本地摘要 | 判定层接线后，压缩请求要么携带 beta 头走原生压缩，要么完全不发起（回退本地摘要），不得出现「发起但无压缩块」的中间态 | 待 T4.1 / T4.5 接线后执行 | ⏸ 待接线（T0.1/T0.2 为库级能力，本轮无 UI 触发面） |
| CDP-W0-04 | 官方 Anthropic 端点的压缩 beta 契约 | 在 IDE 中配置 `anthropic` 厂商账户（需官方 API Key）→ 重跑 CDP-W0-02 | 响应内容块类型是否出现 `compaction`；压缩块是否带 `signature` | 出现 `compaction` 内容块且带签名 → 契约判定 `matched`；仍为 `text` → 该端点不支持压缩 beta | 待补官方凭据后执行 | ⏸ 待实机（缺 `anthropic` 厂商凭据，见执行报告「待人工决策」） |

## 3. 未通过项处置

| 编号 | 现象 | 处置 |
|---|---|---|
| CDP-W0-02 | 探针在第三方中转端点上取得 `200` + Anthropic Messages 契约字段，但内容块为 `text`，无 `compaction` 块 | 判定该端点未实现压缩 beta；结合「`anthropic` 厂商账户数为 0」判定当前环境无可用原生压缩端点 → R1 触发，切本地摘要备选路线（启动包 §2 决策表 A6） |
| CDP-W0-04 | 官方端点未覆盖 | 不伪造通过；已登记为待实机项，需补官方 API Key 后复测 |
