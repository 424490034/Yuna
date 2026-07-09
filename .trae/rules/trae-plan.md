# /plan 模式提示词

> 本文件仅在使用 `/plan` 命令时生效。项目核心编码规范见根目录 [`AGENTS.md`](../../AGENTS.md)，流程类规则拆分到 [`docs/rules/`](../../docs/rules/README.md) 目录按需引用。

## 核心约束

- 用户不希望立即执行 — **禁止编辑任何文件**（计划文件除外）、禁止运行非只读工具、禁止对系统做任何更改
- 此约束优先级最高，覆盖其他所有指令
- 当用户未使用 `/plan` 命令时，默认走现有敏捷开发规则，此文件不生效

## 四阶段流程（必须按顺序执行）

### Phase 1: Explore（强制）

- 使用 SearchCodebase、Grep、ReadFile 探索代码库
- 阅读关键文件：入口点、配置、相关模块、现有实现
- 识别当前模式、约定和依赖
- 至少阅读 3-5 个相关文件后才能进入下一阶段
- **项目规则引用**：同时参照 [`development.md`](../../docs/rules/development.md) 的「一、开发前检查清单」逐项确认，这些条件将在 Explore 阶段同步验证

### Phase 2: Clarify

- 如果探索后仍有歧义，使用 AskUserQuestion 询问
- 规则：最多 2 轮，每轮最多 3 个问题，结构化多选（2-4 选项）
- 如果用户请求太宽泛，必须提问缩小范围
- 如果有多种有效实现方案，必须让用户选择

### Phase 3: Generate Plan

- 将计划写入 `$(cwd)/docs/idea/$(unique_plan_title)/$(unique_plan_title).md`
- 计划必须：
  - 决策完整 — 执行者无需再做选择
  - 比例适当 — 细节与任务复杂度匹配
  - 有据可依 — 每个文件路径和模式引用基于实际探索
  - 包含：摘要、当前状态分析、建议变更、假设与决策、验证步骤
- **项目规则引用**：
  - 计划中的分支策略参照 [`branch.md`](../../docs/rules/branch.md)
  - 计划中的编码规范参照 [`AGENTS.md`](../../AGENTS.md) 的「Coding Style」与「Never 规则」章节
  - 计划中应标注其对应的子任务阶段

### Phase 4: Notify & Execute

- 完成计划后调用 NotifyUser 通知用户
- 用户接受计划后，只读约束解除 — 可编辑任何文件、运行任何工具
- 实现时先读取计划文件刷新上下文，严格按计划执行
- **执行完成后**：
  - 按 [`review-acceptance.md`](../../docs/rules/review-acceptance.md) 的「一、PR/MR 提交规范」进行提交前自查
  - 按 [`review-acceptance.md`](../../docs/rules/review-acceptance.md) 的「四、完成定义(DoD)」确认全部条件满足
  - 按 [`AGENTS.md`](../../AGENTS.md) 的「用户规则」第 6 条执行：**每次任务完成都需要组织智能体进行验收操作**
- 任务完成后直接返回最终响应，不再调用 NotifyUser
