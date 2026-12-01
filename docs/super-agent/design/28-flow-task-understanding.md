# 28 链路：Agent 如何理解任务

> 覆盖：候选卡片 → assessment 上下文 → 模型判定 → 建单
> 原型依据：`proto:prompts/admission.md`（全文 68 行）、`proto:src/app/assessment.ts`、`proto:src/app/resources.ts`

## 1. 采用什么设计

**理解任务不是「读一句话然后决定」，而是「先建立三个独立事实，再逐规则判定，最后作方向判定」。**

```
候选卡片（含摘要 + trigger_id）
        │
        ▼
【第一步】建立三个事实
  ① 讨论指向本项目？
  ② 参与者表达了「要实现某个具体改动」的意图？
  ③ 方向是否足够明确，可以做一个小范围本地修改？
        │
        ├─ 任一不成立 → ignore（安静地）
        │
        ▼ 三者成立
【第二步】逐条规则判定
  每条 enabled 规则：matched = true/false + 事实理由
        │
        ▼
【第三步】方向判定
  implementation_requested / target_basis / requires_design_decision / evidence
        │
        ▼
【第四步】记录
  intent_evidence（三个事实的原文引用）+ acknowledgement（一句话确认）
```

出处：`proto:prompts/admission.md#L17-L24`。

## 2. 采用什么方案

### 2.1 三个独立事实（这是理解的核心）

原文（`admission.md#L17`）：

> Before matching rules, establish three independent facts: the discussion targets this project, the participants express intent to have a specific change implemented, and the direction is sufficiently settled for a small local edit.

| 事实 | 判定标准 | 反例（不得接单） |
|---|---|---|
| ① 指向本项目 | 讨论的对象是本项目的代码/界面 | 讨论别的产品的截图 |
| ② 表达实现意图 | 参与者希望**某个具体改动被实现** | 只是表达偏好：「我们是不是也应该像他们那样」 |
| ③ 方向足够明确 | 可以做一个小范围本地修改 | 「这个页面感觉怪怪的」 |

**为什么必须三个独立**：任一条件单独成立都不够。

原文举例（`#L20-L21`）：

```
【必须忽略】分享另一个产品的讨论，接着说「也许我们的应用也该像他们那样显示未读数」
  → 只表达偏好，不是已确立的改动请求

【可以接单】本项目截图 + 「这个按钮标签有点怪」+「改成 'Save' 就行吧」
  → 具体的替换目标确立了意图，即使没有祈使句
```

### 2.2 短句同意可以确认更早的具体提议

原文（`#L8-L9`）：

> The source message is a trigger, not the entire request: different participants may identify the problem, propose the change and confirm the direction.
> A short agreement can confirm a concrete earlier proposal; do not require the same author to repeat an imperative, file path or component name.

**含义**：一条「好，就这么改」的消息，如果上下文里有具体的提议，就构成完整请求。

**为什么**：真实群聊里，发现者、提议者、确认者常常是三个人。要求同一个作者重复祈使句会漏掉大量真实请求。

### 2.3 上下文窗口的精确构成

原文（`admission.md#L10`）：

> The window holds the first five thread messages and five on either side of the trigger, each long one cut with its full length in chars, and the other loaded messages as stubs.

| 内容 | 数量 | 形态 |
|---|---|---|
| Thread 前 5 条消息 | 5 | 摘要（长文截断，标注完整字符数） |
| Trigger 前后各 5 条 | 10 | 摘要 |
| 其它已加载消息 | 全部 | 存根（只有 id） |
| 未加载 | — | 通过 `orchestrator_eval_read` 按 id 读取 |

**为什么是「前 5 + 前后各 5」**：呼应局部性原理——话题根（谁提的什么）+ 紧邻上下文（直接因果）。

与 [22-chain-recall.md](22-chain-recall.md) 的 160 字截断配套。

### 2.4 逐规则判定的硬要求

原文（`#L28-L31`）：

> Return rule_assessments with exactly one entry for every enabled rule: rule_id, matched and a factual reason.
> Include negative judgments as matched=false; a reason saying that a rule does not apply cannot be a positive match.
> Never include disabled, unknown or repeated rule IDs.
> The host derives positive-only matches from those booleans.

| 要求 | 含义 |
|---|---|
| 每条 enabled 规则恰好一条 | 不能漏、不能重复 |
| 负面判定也要给出 | `matched: false` + 理由 |
| 「规则不适用」不能算正面命中 | 理由说「不适用」≠ `matched: true` |
| 宿主只从 boolean 派生正面命中 | 理由文本不参与判定 |

**为什么强制逐条**：防止模型因为某条规则被强烈触发，就跳过其它规则的判定。

### 2.5 方向判定的四个字段

原文（`#L36-L39`）：

> Every decision, including ignore and unavailable, must provide direction: implementation_requested, target_basis, requires_design_decision and evidence.
> Evidence must identify the source statements and any established target/reference; do not invent evidence to make the booleans pass.
> Accept only when implementation was requested, target_basis is specified or existing-standard, and no product/design decision remains.
> These declarations are your semantic judgments, not proof supplied by the schema.

| 字段 | 取值 | 含义 |
|---|---|---|
| `implementation_requested` | boolean | 是否要求实现 |
| `target_basis` | `specified` / `existing-standard` / `undetermined` | 目标依据 |
| `requires_design_decision` | boolean | 是否还有待定的设计决策 |
| `evidence` | string | 原文引用（不得编造） |

**`target_basis` 三档的严格定义**（`#L44-L46`）：

| 值 | 要求 |
|---|---|
| `specified` | 给出了具体目标（如「改成 Save」） |
| `existing-standard` | **必须指名一个真实已确立的参照**，不能是「我觉得应该一致」 |
| `undetermined` | 目标不明 → 必然 ignore |

### 2.6 视觉反馈的特殊规则（最容易被误判）

原文（`#L41-L52`）：

> For visual feedback, locating a component, identifying a CSS file or estimating a few changed lines does not establish a small or authorized change.
> A screenshot of something described as inconsistent, ugly or in need of being easier to understand is not by itself a target design.
> Visual style, information hierarchy, rendering format and interaction choices belong to product/design when unsettled; do not choose them for the human.

**明确列举的不成立情形**：

| 输入 | 为何不成立 |
|---|---|
| 「这个和其他卡片不一样」 | 无具体目标 |
| 「表格行还是太高」 | 定位到问题≠确定目标 |
| 「不好看」/「不容易理解」 | 是感受，非目标 |
| 截图 + 「做点改进」 | 无具体目标 |

**可以成立的两种例外**（`#L46`）：

1. 明确的期望结果（「改成 24px」）
2. 相对已确立参照的已知回归（「这个按钮以前是蓝色的，现在变灰了」）

**为什么这么严格**（`#L48-L51`）：

> Do not turn it into permission to restyle icons, text or timestamps or to unify message presentation.
> The known spacing complaint does not authorize the adjacent undefined style change.

即：**一个已知的间距缺陷，不授权顺带改相邻的未定义样式**。

### 2.7 绝不重复建单

原文（`#L66`）：

> The candidate lists the thread's existing tickets, including ended ones: when the discussion continues one of them, use decision=ignore instead of accepting a duplicate; the thread's messages already reach that ticket, and a person's message resumes an ended one unless a person stopped it.

**规则**：候选卡片会列出该 Thread 的全部工单（含已结束的）。如果讨论是在继续其中之一 → `ignore`，不要接重复单。

**为什么**：该 Thread 的消息已经扇出给那个工单；人的消息会恢复已结束的工单。

## 3. 理解任务时模型能看到的上下文

`orchestrator_eval` 返回的内容（`proto:src/app/assessment.ts`）：

| 内容 | 说明 |
|---|---|
| 候选的 Trigger + 批次内其它 Trigger | 该轮要判定的全部事件 |
| Thread 上下文窗口 | 前 5 + 前后各 5（摘要） |
| 该 Thread 的工单列表 | 含已结束（用于防重复建单） |
| 仓库上下文 | 有界读取（`orchestrator_eval_read`） |
| 当前 Policy 的规则清单 | 每条规则的 id / name / instruction |

**明确不给的**：

- 全部历史消息全文（需按需读取）
- 实现计划（这本就是模型要判断的）
- 其它 Thread 的内容（除经 Correlation 关联）

## 4. 为什么这样设计

### 4.1 为什么「三个独立事实」比单一判定可靠

只问「是否要接单」，模型容易受措辞影响：

- 「这个 bug 必须修！」→ 强烈语气 → 误判为请求（可能只是发泄）
- 「也许可以改成 Save」→ 弱语气 → 误判为不接（实际是明确提议）

拆成三个事实后，每个都有客观依据：

- ① 指向本项目 → 可核查（截图/路径）
- ② 实现意图 → 可核查（有无具体提议）
- ③ 方向明确 → 可核查（target_basis）

### 4.2 为什么强制 `intent_evidence` 引原文

防止模型把「描述现象」当作「要求修复」。

如果要求引用原文，模型必须找到那句「要改成 X」，找不到就无法填充 evidence → 无法 accept。

### 4.3 为什么视觉反馈规则最严

视觉改动的歧义最大：

- 「这个按钮太小」→ 改多大？
- 「颜色不协调」→ 改成什么色？
- 「排版乱」→ 怎么排？

如果允许模型自行决定，等于让 Agent 替人做设计决策。而文章的核心原则是「人在更高层做决策」。

**所以**：视觉类必须有「明确目标」或「已确立的参照」，否则一律 ignore。

### 4.4 为什么 ignore 要「安静」

原文（`#L23`）：

> When intent remains uncertain, ignore quietly and let subsequent messages establish it; do not ask humans to confirm routine chatter.

如果每次都问「你是想让我改这个吗？」：

- 群里充满 Agent 的确认问题
- 人被迫回应无意义的问题
- 真正的请求淹没在噪音里

「安静地 ignore，让后续消息确立意图」更符合真实群聊节奏。

### 4.5 为什么 `unavailable` 与 `ignore` 严格区分

原文（`#L64-L65`）：

> Use decision=unavailable for missing evidence caused by a tool, permission or model-capability failure; this records a failed assessment, not a rule mismatch.
> Use ignore for readable discussion that does not establish a qualifying change.

| 情形 | 决策 | 后续 |
|---|---|---|
| 图片读不了（工具故障） | `unavailable` | 面板可「重新评估」 |
| 讨论读得懂但不构成请求 | `ignore` | 正常结束 |

**混淆的后果**：如果把工具故障记成 ignore，那次评估就永久丢失，没人知道「其实没判断成」。

## 5. 完整的判定伪代码

```ts
function assess(candidate, context, policy) {
  // ① 三个事实
  const targetsProject = context.discussionTargetsThisProject
  const expressesIntent = context.participantsWantSpecificChange
  const settled = context.directionSufficientForLocalEdit

  if (!targetsProject || !expressesIntent || !settled) {
    return { decision: 'ignore', reason: { code: '...' } }   // 安静 ignore
  }

  // ② 逐规则（必须全覆盖）
  const ruleAssessments = policy.enabledRules.map(rule => ({
    rule_id: rule.id,
    matched: judgeMatch(rule, context),
    reason: factualReason(rule, context),
  }))

  // ③ 方向
  const direction = {
    implementation_requested: expressesIntent,
    target_basis: resolveTargetBasis(context),      // specified / existing-standard / undetermined
    requires_design_decision: hasOpenDesignChoice(context),
    evidence: quoteSourceStatements(context),       // 必须真实引用
  }

  // ④ 结论
  if (!directionAllowed(direction)) return { decision: 'ignore', reason: { code: 'directionUnsettled' } }
  if (!ruleAssessments.some(r => r.matched)) return { decision: 'ignore', reason: { code: 'noRuleMatched' } }
  if (!direction.evidence) throw new Error('Acceptance requires intent_evidence')

  return {
    decision: 'accept',
    title, scope, worktree_name,
    acknowledgement,                                // 一句话确认
    rule_assessments: ruleAssessments,
    direction,
  }
}
```

配合 [04-assessment.md](04-assessment.md) 的 `assessmentOutcome` 五道门做最终校验。

## 6. 有何好处

| 好处 | 体现 |
|---|---|
| 不误判语气 | 三个客观事实替代语气判断 |
| 不误判视觉 | 视觉类必须有明确目标或参照 |
| 不重复建单 | 候选列出已有工单 |
| 不打扰人 | 不确定时安静 ignore |
| 失败可区分 | unavailable 与 ignore 分开 |
| 判定可审计 | 逐规则 + 原文引用 |

## 7. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| admission 提示词 | 无 | **新增**，按原型 68 行结构编写 |
| 三事实判定 | 无 | **新增** |
| 逐规则强制 | 无 | **新增**（代码层校验） |
| direction 四字段 | 无 | **新增** |
| intent_evidence 必填 | 无 | **新增**（代码层 throw） |
| 视觉类严格规则 | 无 | **新增** |
| 安静 ignore | 无（现有行为倾向追问） | **改造** |
| 上下文窗口（5+5+存根） | 无 | **新增** |

**Yuna 关键改造**：现有 Agent 遇到不确定时倾向「追问用户」。新方案要求「安静 ignore，让后续消息确立意图」。这是行为模式的根本改变，需要在提示词层明确。

**风险提示**：如果 ignore 太激进，可能漏掉真实请求。缓解手段：面板的 Trigger 页可查看「被判 ignore 的候选及理由」，人可手动「重新评估」。

## 8. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 判定结构 | 三事实 + 逐规则 + 方向 | 单一总体判断 | 防语气误判 |
| 意图证据 | 强制引原文 | 可选说明 | 防「描述」当「要求」 |
| 视觉类 | 必须有明确目标 | 允许模型自定 | 设计决策属于人 |
| 不确定时 | 安静 ignore | 追问确认 | 避免噪音 |
| 工具故障 | unavailable | 混入 ignore | 否则评估永久丢失 |
| 重复讨论 | ignore | 接重复单 | 消息已扇出给原工单 |
