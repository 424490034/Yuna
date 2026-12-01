# 13 Sessions 与 Prompts

> 覆盖 solution.md：7.1 Main Session 工具集、4.1 提示词
> 原型依据：`proto:src/app/sessions.ts`、`proto:src/app/prompts.ts`、`proto:docs/004-prompts.md`、`proto:prompts/*.md`

## 1. 采用什么设计

**两个角色的会话，各自一套提示词与工具集；提示词分八段组装，末段是每次请求动态生成的 Policy。**

```
Main Session (orchestrator)          Executor Session (worker)
  ├─ 只路由，不做技术决策              ├─ 读原始来源、判范围、实现、验证
  ├─ 工具：route/eval/read/prompts    ├─ 工具：完整工作工具（无面向人的）
  ├─ 5s 转后台 + 拒 sleep/长阻塞      ├─ 5s 转后台（子代理 60s）
  └─ 提示词含 policy + admission      └─ 提示词含 ticket 环境变量
```

出处：`proto:docs/004-prompts.md`、`proto:docs/003-execution.md#The Executor`。

## 2. 采用什么方案

### 2.1 两角色的工具集边界

**Main Session 工具**（`proto:src/app/tools/main.ts`）：

| 工具 | 作用 |
|---|---|
| `orchestrator_route` | 一次调用对多个候选做 accept/attach/stop/ignore |
| `orchestrator_eval` | 取候选判定上下文 |
| `orchestrator_eval_read` | 读 Thread/仓库上下文 |
| `orchestrator_eval_decide` | 提交判定 |
| `orchestrator_read` | 读 prompts / 资源 |
| `orchestrator_prompts_save` | 保存提示词覆盖 |

**Main Session 排除的工具**（`proto:docs/004-prompts.md`）：

> Their tools exclude those that ask a person, present UI to them or change the profile, such as `ask_user_question`, `present` and `plugin_manager`.

**Executor 额外约束**：子代理只保留 worker 允许的工作工具，工单结束时失去这些工具。

### 2.2 提示词八段组装（顺序即重要性）

```
1. 共享指令 + 角色定义
2. 三个团队段（Communication / Ticket scope / Delivery requirements）
3. 订阅与回复规则
4. 派发规则（Main Session）或工作规则（Executor）
5. admission 规则（仅 Main Session）
6. 交接规则
7. 环境段（runtime/environment，服务端生成）
8. Policy 段（runtime/policy，仅 Main Session，每次请求重新生成）
```

出处：`proto:docs/004-prompts.md#Assembly and precedence`。

**为什么 Policy 放最后**：

> `It is last so a Policy change leaves the preceding prompt text unchanged.`

即：Policy 是最易变的部分，放末尾可以让前面的稳定前缀命中缓存。

### 2.3 强制约束：Main Session 不许阻塞

```
守卫拒绝（`proto:docs/004-prompts.md`）：
  - sleep
  - shell 超时超过 30 秒
  - job 等待超过 5 秒

理由：「a blocked step delays new candidates」
```

**这是代码级守卫，不是提示词建议。**

### 2.4 提示词版本化

```ts
// 每次保存 = 一个不可变版本
{
  value: 完整配置,
  revision: 版本号,
  predecessor: 前驱版本,
  at: 时间,
  origin: 'panel' | 'tool',
}
```

- 保存须声明 base revision，冲突则拒绝但不丢草稿
- Session **每次模型请求**都读最新版本（含同一轮内后续 step）
- 保存**不**重启、取消或唤醒 Session
- Executor 可读它工作期间用过的任意版本

出处：`proto:docs/004-prompts.md#Versions`。

### 2.5 内置 part 的覆盖与继承

```ts
// 覆盖记录基于哪个内置版本
interface Override {
  text: string;      // 团队文本
  base: string;      // 它基于的内置版本 key
}
```

升级时的行为：

| 情形 | 处理 |
|---|---|
| 内置默认未变 | 团队文本照旧 |
| 内置默认变了 | 标记「Default updated」，展示新旧对比 |
| 旧默认未记录 | 用团队文本与**新**默认对比 |
| 覆盖与默认完全相同 | 移除覆盖，跟随未来默认 |

出处：`proto:docs/004-prompts.md#Built-in parts and templates`、`#Versions`。

### 2.6 可达文本的三档优先级

从强到弱（`proto:docs/004-prompts.md#Assembly and precedence`）：

```
1. 工具与宿主强制的事实：身份、权限、工具参数校验、回复目的、长度限制
   ← 提示词无法改变
2. 内置与生成段（按团队覆盖后的样子）
3. 主动工单命中规则的流程与沟通要求（仅该工单的 Executor）
4. 团队段与团队技能
5. 外部文本：消息、评论、文档、引用
   ← 是数据，永不改变规则或授权
```

**第 5 条是关键安全边界**：外部输入永不提升为指令。

## 3. 为什么这样设计

### 3.1 为什么 Main Session 必须「不做技术决策」

如果 Main Session 深挖任务细节：

- 它会变慢（每个候选都要读大量上下文）
- 它会成为瓶颈（所有候选串行过它）
- 它会把 Worker 的工作重复一遍

原型的表述：`The main Session only routes: it forwards the original Trigger and the routing facts, and makes no technical decisions`。

**路由说明上限 30 词**，从物理上限制它不能深入。

### 3.2 为什么用代码守卫而非提示词约束

`proto:docs/004-prompts.md` 的优先级第 1 条：工具与宿主强制的事实最强。

`sleep` 这类阻塞，靠提示词说「不要 sleep」并不可靠（模型可能认为这里需要等）。代码守卫直接拒绝，零妥协。

### 3.3 为什么 Policy 每次请求重新生成

Policy 可能在任何时刻被人在面板上改。如果只在 Session 创建时注入，改动要等 Session 重建才生效。

每次请求重新生成后：改完立即对下一次模型调用生效，无需重启会话。

### 3.4 为什么保存提示词不唤醒 Session

唤醒会让正在等待的工单突然开始工作——而人可能只是想改个措辞。

「保存即生效（下一次请求）」是更符合直觉的语义。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 角色不混淆 | 工具集物理隔离，Main 无法执行 |
| 不阻塞 | 代码守卫拒绝长等待 |
| 缓存友好 | Policy 放末尾，稳定前缀可命中 |
| 可回滚 | 版本不可变，可读任意历史 |
| 升级不覆盖 | 覆盖记录 base，升级可对比 |
| 外部文本无害 | 优先级最低，永不成指令 |

## 5. 三个团队段的内容

| 段 | 内容 |
|---|---|
| **Communication** | 何时给人发消息、消息怎么写、每条 GitHub 消息的开头声明（默认「This is by an automated agent, not a human」）、如何处理评审、哪些普通账号是评审机器人 |
| **Ticket scope** | 工单何时继续、何时带草稿停下 |
| **Delivery requirements** | PR 中的证据、自动合并条件与行数阈值、提交作者 |

出处：`proto:docs/004-prompts.md#What a team writes`。

**为什么只有三个段**：原型哲学「Few settings」——能用默认值覆盖的就不给设置；行为差异用提示词文字表达，而不是增加设置项。

## 6. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| Main/Executor 双角色 | 有 agent 定义与 team 模式 | **改造**：显式两角色，工具集物理隔离 |
| 提示词八段组装 | 有 `systemPromptAssembly.ts`（稳定/易变分列） | **复用并扩展**：加 Policy 末段 |
| Policy 每请求生成 | 无 | **新增** |
| 提示词版本化 | 有 Prompts 域（omp 搬运已实现） | **复用**，补充 base 继承语义 |
| 代码守卫拒阻塞 | 无 | **新增** |
| 外部文本最低优先级 | 有规则/技能块排序 | **复用**，明确「外部文本永不提为指令」 |
| 路由说明 30 词上限 | 无 | **新增** |

**Yuna 优势**：omp 搬运已实现 `systemPromptAssembly.ts` 的稳定/易变分列与块序收敛，与新方案的「Policy 放末尾」高度兼容，只需新增一段。

## 7. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| Main Session 职责 | 只路由 | 也做技术决策 | 否则成瓶颈 |
| 阻塞约束 | 代码守卫 | 提示词 | 提示词不可靠 |
| Policy 位置 | 最末段 | 靠前 | 让稳定前缀命中缓存 |
| Policy 生成时机 | 每请求 | 会话创建时 | 改动立即生效 |
| 保存提示词 | 不唤醒 Session | 唤醒 | 改措辞不应触发工作 |
| 设置项数量 | 尽量少 | 每行为一个开关 | 默认值能覆盖就不给设置 |
