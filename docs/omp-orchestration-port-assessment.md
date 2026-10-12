# omp 编排 / 模型调研 / 高级工具 搬运评估（Phase C + B2）

> 评估日期：2026-10-12
> 前置：[omp-prompt-port-plan.md](./omp-prompt-port-plan.md)（A/B 已落地）、[omp-optimization-checklist.md](./omp-optimization-checklist.md) + [round2.md](./omp-optimization-round2.md)（机制层已搬清单）
> 目的：对 omp 的**编排（orchestration）**、**模型调研（model research）** 及 `ast_edit` 做搬运价值评估，给出「搬 / 不搬 / 择机」结论。

---

## 一、结论速览

| 项 | omp 机制 | IDE 现状 | 结论 |
|----|---------|---------|------|
| C1 task/子代理 | worktree 隔离（pi-iso）+ IRC 对等通信 + typed yield | TaskCreate 族 + subAgentCore + asyncJobManager + 墓碑（已搬） | ⚪ 不搬（等价物充分；worktree 隔离按需） |
| C2 advisor 旁路模型 | 第二模型逐轮审阅 + 注入 + 输出隔离 | outputQuarantineCore（已搬隔离）；**无 advisor 运行时** | 🟢 **唯一候选**（需设计第二模型角色 + 注入链路） |
| C3 模型调研/compat rules | KDL 规则树集中管理模型身份/温度/思考/路由 | provider 网关 + modelResolver + 散落 compat 判定 | ⚪ 不搬（架构不同，KDL 迁移成本 >> 收益） |
| C4 plan-mode / goals | 文件化 handoff + 预算 | plan 模式 + goals 已搬 | ⚪ 不搬（已等价） |
| B2 ast_edit | stage → `xd://resolve` 落盘 | 无 `xd://` 体系 | ⏳ 阻塞（需先自建 resolve 通道，见第三节） |

**总评**：Phase C 的绝大多数项 IDE 已有等价物或架构不兼容；**唯一有增量价值的是 C2 advisor**。

---

## 二、逐项评估

### C1 — task / 子代理编排
omp `task` 的差异化能力：① **worktree 隔离**（`pi-iso`：apfs/btrfs/reflink/overlayfs），每个子代理独立工作树；② **IRC 对等通信**（子代理间 `agent://` 消息）；③ **typed yield**（schema 校验的结构化返回）。
- IDE 现状：`TaskCreate/TaskList/TaskGet/TaskOutput/wait_agent/send_input/resume_agent/TaskStop` + `subAgentCore` + `asyncJobManagerCore` + `subagentTombstoneCore` + `toolConcurrencyScheduler`（写独占/shared 并行）。
- 差异结论：IDE 单工作区编辑模型与 worktree 隔离目标不同（IDE 的并行编辑靠调度屏障而非物理隔离）；IRC 对等在 IDE 的父子任务模型下收益低。**判定：不搬**。若未来 IDE 引入"每子任务物理隔离"，再评估 `pi-iso`。

### C2 — advisor（旁路第二模型审阅）🟢 候选
- omp 机制：`advisor/runtime.ts` 主模型每轮动作后，由配对的**第二模型**读同一轮上下文产出旁注（aside / concern / blocker），注入主轮；含 watchdog（循环检测）、emission-guard（防刷屏）、输出隔离（危险输出改写/拦截）。提示词在 `prompts/advisor/*.md`。
- IDE 现状：`outputQuarantineCore.ts`（round2 已搬输出隔离，接在 TaskOutput/TaskWait）；**无 advisor 运行时与第二模型角色**。
- 缺口：需要一个 `advisor` 模型角色 + 每轮触发点 + 旁注注入主轮上下文 + 隔离门。
- 收益：复杂任务的主模型自我纠偏（catch 遗漏/错误）；成本：中（新角色 + 注入链路 + 提示词搬运）。
- **判定：候选，建议单独立项**（先确认第二模型角色是否纳入设置页 role 模型体系）。

### C3 — 模型调研 / compat rules
- omp：`packages/catalog` 用 KDL 规则树（taxonomy/classes/providers/runtime）编译为 `rules.json`，集中管理模型身份、thinking 档、温度限制、路由、价格。
- IDE 现状：自有 provider 网关（OpenClaw gateway）、`idePlatformModelResolver` / `ideRoleModels` / `isReasoningModelFixedTemperature` 等**散落判定**。
- 差异结论：omp 的 KDL 是与其 60+ provider 发现链强耦合的重资产；IDE 模型来源/路由体系完全不同，迁移 KDL 成本极高且不解决 IDE 的核心问题。**判定：不搬**；可选的低成本改良是**把 IDE 现有散落 compat 判定集中为一张表**（属 IDE 自身重构，与 omp 无关）。

### C4 — plan-mode / goals
- omp plan-mode（文件化 handoff、autosave `wx` 独占、`local://` 加载）与 goals（预算）相比 IDE：IDE 已有 plan 模式（`agent.mode.plan` + `planDraftCore` + 计划执行注入）与 goals（`ide/goals/`，checklist 已标 Goal 模式已搬）。**判定：不搬**。

---

## 三、B2 — ast_edit 阻塞与设计

**omp ast_edit 语义**：对匹配结果 **stage 为 proposal（不落盘）**，模型随后写一句话到 `xd://resolve`（应用）或 `xd://reject`（丢弃）才真正落盘。

**IDE 阻塞点**：IDE 无 `xd://` 内部设备体系；`ast_edit` 调用后无法"落盘确认"，会永久停在 staged 态（对模型表现为无效果）。

**可选接入路径**（择机）：
1. **复用 omp write 的 xdev 路由**：omp `write` 工具原生支持 `xd://<tool>`；若 worker 会话启用 `tools.xdev`，则模型 `write` 到 `xd://resolve` 即可触发落盘。IDE 侧 `write` 代理对非本地路径（`xd://…`）放行（`isNonLocalPath`），但 **write 落盘前需过审批门**（写入语义应弹审批卡）——需确认 `xd://resolve` 的审批 gate key 与快照语义。
2. **自建 resolve 通道**：IDE 侧拦截 write 的 `xd://resolve` 参数，转为显式"应用预览"操作。成本更高。
- **风险**：xd:// 依赖 worker xdev 开关与 `xd://` 设备注册，shim 会话下是否生效未验证；ast_edit 与既有 `edit` 工具能力重叠。
- **判定**：暂不接入；如需，先补一个 `ast_edit` 的**真实 worker 冒烟**验证 `xd://resolve` 在 shim 会话下可落盘，再评估审批映射。

---

## 四、建议

1. Phase C 除 **C2 advisor** 外**不搬**（IDE 已有等价物 / 架构不兼容）。
2. C2 advisor 建议**单独变更**立项：需先确认「advisor 第二模型角色」的产品形态（设置页 role 模型 + 每轮触发 + 旁注 UI）。
3. B2 ast_edit **暂缓**；若推进，先做 `xd://resolve` 在 shim 会话的可行性冒烟。
4. 工具面：B 阶段已接入 `ast_grep`（只读）与 `bash`（审批门）；后续如需继续扩工具，优先**只读类**（低风险），写类工具逐一评估审批/落盘语义。
