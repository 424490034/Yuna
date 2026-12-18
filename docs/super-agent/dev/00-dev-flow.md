# Super-agent 开发流程总纲

> 本文是**开发执行流程**，回答「每一步做什么、谁做、依赖什么、如何并行」。
> 设计细节见 [design/](../design/00-overview.md)；决策依据见 [solution.md](../solution.md)。
>
> **核心策略：契约先行 → 三泳道并行 → 阶段门禁**。

## 1. 并行开发的三条前提

前后端能否并行，不取决于「谁先写完」，而取决于三件事是否**在编码前就固定**：

| 前提 | 内容 | 冻结时点 |
|---|---|---|
| **P1 API 契约** | 全部路由、请求/响应类型、错误码 | 阶段 0 结束 |
| **P2 DTO 类型** | 视图层返回的数据结构（与契约同源） | 阶段 0 结束 |
| **P3 数据形态** | Agent 侧行为（trigger 结构、ticket 阶段、report 状态） | 阶段 0 结束 |

**为什么是这三条**：前端只需要「我能拿到什么、能发什么」；后端只需要「我该产出什么、接受什么」。两者之间唯一的耦合面就是契约。**契约一旦冻结，前端可以对着契约写界面，后端对着契约写实现，互不阻塞。**

**反例（不可并行）**：如果契约边写边改，前端每接一个接口都要等后端确认，实际退化为串行。

## 2. 三泳道设计

```
泳道 A（契约）     ──▶ 一次冻结，全程只读（变更需走变更流程）
                          │
泳道 B（后端）     ──▶ 阶段 1 ─▶ 2 ─▶ 3 ─▶ 4 ─▶ 5
                          │      │     │     │
泳道 C（前端）     ──▶ 外壳 ─▶ 骨架 ─▶ 接页 ─▶ 接页 ─▶ 联调
                          │      │     │     │
                          └──────┴─────┴─────┘
                           每阶段结束有集成点
```

| 泳道 | 责任 | 特点 |
|---|---|---|
| **A 契约** | API 类型、DTO 类型、错误码常量 | 一次性产出，后续只读 |
| **B 后端** | Engine / Effects / Store / Source / Executor | 严格按依赖顺序，不可跳跃 |
| **C 前端** | 外壳 / 路由 / 组件 / 页面 / 主题 | 可与 B 并行，用契约桩推进 |

## 3. 阶段依赖图

```mermaid
flowchart TB
  P0[阶段0 契约冻结] --> P1[阶段1 Trigger抽象]
  P0 --> U0[前端: 外壳+路由+主题]
  P1 --> P2[阶段2 订阅表]
  P1 --> U1[前端: 六页骨架]
  P2 --> P3[阶段3 Eval+工单]
  U0 --> U1
  P3 --> P4[阶段4 可靠性]
  U1 --> U2[前端: Overview+Execution 页]
  P3 --> U2
  P4 --> P5[阶段5 状态解耦]
  U2 --> U3[前端: 其余四页]
  P4 --> U3
  P5 --> M[里程碑: 端到端可用]
  U3 --> M
```

**关键并行窗口**：

| 窗口 | 后端在做 | 前端可在做 |
|---|---|---|
| W1 | 阶段 1（Trigger 抽象） | 外壳、路由、主题、Dock 入口 |
| W2 | 阶段 2-3（订阅、Eval、工单） | 六页骨架（静态布局 + 契约桩） |
| W3 | 阶段 4（可靠性） | 接 Overview / Execution 真实接口 |
| W4 | 阶段 5（解耦） | 接其余四页 + 联调 |

## 4. 阶段 × 泳道矩阵

| 阶段 | 泳道 A 契约 | 泳道 B 后端 | 泳道 C 前端 | 并行度 |
|---|---|---|---|---|
| **0 契约冻结** | 全部路由 + DTO | — | — | 串行（前置） |
| **1 Trigger 抽象** | 只读 | Trigger/Thread 键/Intake | 外壳 + 路由 + 主题 | **高** |
| **2 订阅表** | 只读 | 订阅表 + 扇出 | 六页静态骨架 | **高** |
| **3 Eval + 工单** | 只读 | gate/assessment/Ticket/Views | Overview + Execution 页 | **中**（需契约桩→真数据） |
| **4 可靠性** | 只读 | Effects/Outbox/Executor/后台 | 其余四页 | **高** |
| **5 状态解耦** | 只读 | Store 迁移 + 目录锁 | 联调 + 互跳 | **低**（联调期） |
| **6 收口** | — | 缺陷修复 | 视觉核对 + 走查 | 串行 |

## 5. 里程碑

| 里程碑 | 达成条件 | 可验证的端到端能力 |
|---|---|---|
| **M0 契约就绪** | 阶段 0 完成，类型编译通过 | 前后端可独立开工 |
| **M1 事件可入库** | 阶段 1 完成 | 任一渠道消息 → Trigger 落库可查 |
| **M2 工单可创建** | 阶段 3 完成 | IM 消息 → 判定 → 建单 → 派工启动 |
| **M3 工单可完成** | 阶段 4 完成 | 派工 → 执行 → 报告 → 结果回写 IM |
| **M4 端到端可用** | 阶段 5 + 阶段 6 完成 | 界面点击全流程 + 重启不丢 |

## 6. 每个 Work Package 的固定结构

本文档所有任务以 Work Package（WP）为单位，每个 WP 必须写清五项：

```markdown
### WP-B1.3 实现 Intake 摄入与扇出

| 项 | 内容 |
|---|---|
| 责任 | 后端 |
| 依赖 | WP-B1.1（契约类型）、WP-B1.2（Store 基础表） |
| 产出文件 | superagent/intake.ts、intake.test.ts |
| 实现要点 | 幂等检查 → 过滤 → 扇出 → 无主入队（详见 design/02-intake.md） |
| 验收 | ① 单测覆盖 duplicate/filtered/stored 三分支<br>② 扇出目标与 disposition 一致<br>③ 无主 Trigger 入队 Eval |

**粒度要求**：单个 WP 的编码工作量应在 0.5–2 天。超过 2 天必须再拆。
```

## 7. 质量门禁（每阶段必过）

| 门禁 | 命令/方式 | 要求 |
|---|---|---|
| **G1 类型** | `pnpm run typecheck` | 零错误 |
| **G2 单测** | `pnpm test <改动路径>` | 全绿，新增逻辑有覆盖 |
| **G3 规范** | `pnpm run rules:check` | 零违规 |
| **G4 Lint** | `pnpm run lint` | 零 error |
| **G5 集成验证** | 见各阶段检查点 | 功能被实际调用 |
| **G6 UI 完整性** | 实机打开页面 | 无空白/重复/错位 |

**项目强制规则（不可跳过）**：

| 规则 | 来源 |
|---|---|
| 一个 Task = 实现 + 集成（禁止拆分） | `docs/rules/development.md` 一·2 |
| 主进程核心逻辑必须有测试 | `AGENTS.md` 核心行为准则 |
| 渲染层强制 `useRequest` / `usePageRequest` | `AGENTS.md` 请求封装 |
| 与后端通信的按钮必须有 loading | `AGENTS.md` Loading 强制规则 |
| 禁止 any、禁止内联样式、禁止硬编码颜色 | `AGENTS.md` Coding Style |
| 单文件 ≤250 行 | `AGENTS.md` 代码组织 |
| 并行 implementer 禁跑 typecheck/eslint | `project_memory`（3 并发会 OOM） |

## 8. 分支与提交

```
iteration/super-agent                      ← 迭代主分支
├── iteration/super-agent/feat/contract    ← 阶段 0
├── iteration/super-agent/feat/backend-p1  ← 后端阶段 1
├── iteration/super-agent/feat/frontend-shell ← 前端外壳
└── ...
```

| 规则 | 说明 |
|---|---|
| 每个 WP 一个功能分支 | 便于独立评审 |
| 提交信息中文 | `feat(superagent): 实现 Intake 摄入扇出` |
| 功能分支不自动推送 | 仅 main / vite 自动 push（`AGENTS.md`） |
| 合并到迭代分支需评审 | 见 `docs/rules/branch.md` |

## 9. 阻塞处理

| 阻塞类型 | 处理 |
|---|---|
| 契约不够用，后端需新增字段 | **走契约变更流程**（见 01-contract.md 第 5 节），前端同步更新类型 |
| 后端接口未就绪，前端要联调 | 前端先用契约桩（**仅限开发期**，提交前必须替换） |
| 后端实现发现设计不可行 | 暂停该 WP，回到 design 目录修订，不得自行偏离 |
| 测试环境问题 | 记录到该 WP 的备注，不阻塞其它 WP |

**契约桩红线**：项目规则严禁 mock 功能。契约桩只允许存在于开发中的分支，**不得进入合并到迭代分支的提交**。

## 10. 文档索引

| 文档 | 内容 |
|---|---|
| [01-contract.md](01-contract.md) | 阶段 0：契约冻结（并行前提） |
| [02-phase1-trigger.md](02-phase1-trigger.md) | 阶段 1：Trigger 抽象 + 前端外壳 |
| [03-phase2-subscription.md](03-phase2-subscription.md) | 阶段 2：订阅表 + 六页骨架 |
| [04-phase3-eval-ticket.md](04-phase3-eval-ticket.md) | 阶段 3：Eval + 工单 + 两个核心页 |
| [05-phase4-reliability.md](05-phase4-reliability.md) | 阶段 4：可靠性 + 其余四页 |
| [06-phase5-decoupling.md](06-phase5-decoupling.md) | 阶段 5：状态解耦 + 联调 |
| [07-phase6-closure.md](07-phase6-closure.md) | 阶段 6：收口与验收 |
