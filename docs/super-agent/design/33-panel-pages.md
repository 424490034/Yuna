# 33 面板六页逐页设计

> 覆盖：六个标签页的区块划分、数据源、交互动作、空态
> 原型依据：`proto:src/client/overview.tsx`、`execution.tsx`、`eval.tsx`、`rows.tsx`、`widgets.tsx`

## 1. 采用什么设计

**六页各有明确职责，页面之间只通过链接跳转；每页内部遵循「问题优先 → 列表 → 详情」的同一节奏。**

| 页 | 主对象 | 一句话职责 |
|---|---|---|
| Overview | 待办 + 健康 | 现在需要我做什么 |
| Source | 来源 | 每个来源是否在正常工作 |
| Trigger | Thread | 环境里有什么事件、去了哪里 |
| Eval | Decision | 系统是怎么判的、为什么 |
| Execution | Ticket | 工作推进到哪、要不要人 |
| Settings | 配置 | 规则、来源、执行、提示词 |

## 2. 采用什么方案

### 2.1 Overview（首屏）

**区块顺序（严格）**：

```
① 问题区（ProblemList）
     setup / no-source / no-allowed / source-error / executor-paused
     / runtime-error / eval-overdue / eval-unavailable / outgoing
     ← 每项都可点击跳转到能修复它的地方

② 需要人行动的工单（person 阶段）
     ← 直接用 TicketLine，带动作按钮

③ 24 小时漏斗（flow）
     received → filtered → triggers → judged → accepted
     evaluating / dropped

④ 执行器负载
     running / maxWorkers · queued · idle
```

出处：`proto:src/app/views/overview.ts#L71-L78`。

**关键交互**：

| 元素 | 行为 |
|---|---|
| 问题行 | 点击标题 → 跳到对应设置页 / 详情页 |
| 问题区特定行 | 带内联动作（如 `executor-paused` 带「恢复处理」按钮） |
| 工单行 | 点击标题 → Execution 详情页；带 Retry / Stop / 打开会话 |
| 漏斗数字 | 可点击 → 跳到 Trigger 页对应筛选 |
| 负载 | 只展示，无交互 |

**空态**：无问题时问题区**完全不渲染**（不显示「一切正常」）。

出处：`proto:src/client/overview.tsx#L26-L58`。

### 2.2 Source（来源）

**区块**：

```
① 每个 Source 一张卡片
     ├─ 开关（启用/停用）
     ├─ 状态标记（正常 / 报错 / 未配置）
     ├─ 配置字段（按 kind 的 fields 渲染）
     ├─ 事实（facts：如 GitHub 仓库名、账号 login）
     └─ 高级项（折叠：轮询间隔等）

② 被过滤的 Trigger（24 小时窗口）
     ← 与本页的「非零计数」共用同一时间窗口

③ 被丢弃的消息
```

出处：`proto:docs/005-panel.md#Tabs`、`proto:src/client/source.tsx`。

**关键交互**：

| 元素 | 行为 |
|---|---|
| 开关 | 立即生效（无保存条） |
| 字段 | 走保存条（见 2.6） |
| 「刷新标签」 | `POST sources/:id/labels` |
| 「Sync now」 | `POST policy-sync/:id` |
| 被过滤 Trigger | 点击 → Trigger 页，显示过滤原因 |

**空态**：无 Source → 显示「添加来源」引导。

### 2.3 Trigger（事件）

**区块**：

```
① 筛选 Pills：已订阅 / 评估中 / 24h 新 Trigger / 全部

② Thread 列表
     每行：
       ├─ 阶段标记（活跃 / 休眠 / 有错误）
       ├─ Thread 标题（可点击 → 详情）
       ├─ 触达的工单（"fix login" +N）
       ├─ 轮询错误（若有）
       └─ 计数

③ Thread 详情（点击后）
     ├─ Trigger 列表（最新优先）
     │    每条：发送者、摘要、去向（扇出给了谁 / 被过滤 / 评估中）
     ├─ Decision 与该 Thread 的关联
     └─ 订阅（哪些工单订阅了它，含 context-only 标记）
```

出处：`proto:docs/005-panel.md#Tabs`、`proto:src/client/trigger.tsx`、`proto:src/client/thread.tsx`。

**关键交互**：

| 元素 | 行为 |
|---|---|
| Thread 行 | 点击 → 详情 |
| Trigger 行 | 显示 `disposition`：扇出目标 / filtered 原因 / handback 理由 |
| 「重新评估」 | `POST triggers/:id/requeue` |
| 「取消订阅」 | `POST threads/:key/unsubscribe`（对整条 Thread） |
| context-only 标记 | 显示 `ContextTag` |

**关键展示规则**（`proto:src/client/rows.tsx#L51-L60`）：

```
Thread 行的「触达」文案：
  live.length > 0 → 「"<工单标题>" +N」   （排除当前工单）
  live.length = 0 → 不显示
```

**为什么排除当前工单**：在工单详情页看它订阅的 Thread 时，不需要说「这个 Thread 触达了当前工单」——显然的事。

### 2.4 Eval（判定）

**区块**：

```
① 暂停横幅（若 processing paused）
     "评测记录已暂停" + 跳转恢复

② 筛选 Pills：工作 / 忽略 / 不可用 / 全部 + 「仅最近一天」

③ Decision 列表
     每条：
       ├─ 决策标记（accept / ignore / unavailable / stop）
       ├─ 理由（reason code 可读化）
       ├─ 命中的规则
       ├─ 审计（折叠）：逐规则判定 + direction + evidence
       └─ 关联的 Thread / Trigger

④ 无有效判定的 Trigger（可重新评估 / 忽略）
```

出处：`proto:src/client/eval.tsx#L15-L39`、`proto:docs/005-panel.md#Tabs`。

**关键交互**：

| 元素 | 行为 |
|---|---|
| 筛选 Pills | 切换 `kind` 与 `window=24h` |
| 「重新评估」 | `POST triggers/:id/requeue` |
| 「忽略」 | `POST decisions/:id/dismiss`（仅 unavailable 可忽略） |
| 审计折叠 | 展开看逐规则判定与 evidence |

**为什么 unavailable 可忽略而 ignore 不可**：

- `ignore` 是正常结论，无需处理
- `unavailable` 是「没判成」，需要人决定「重新评估还是算了」

### 2.5 Execution（执行）—— 核心页

**区块**：

```
① 状态头（StatusHead）
     ├─ 状态：运行中 / 已暂停 / 等待 setup
     ├─ 负载：running / maxWorkers · queued
     └─ 「暂停 / 恢复处理」按钮（带确认）

② 筛选 Pills：Open / Pending / Working / Waiting / Ended

③ 工单列表
     每行（统一三行高度）：
       第 1 行：阶段标记 + 标题
       第 2 行：Thread chips + 未投递数 + 时间/注记
       第 3 行：动作按钮（答复 / 重试 / 停止 / 打开会话）  ← 永远渲染容器

④ 工单详情（点击后）
     ├─ 立即动作
     ├─ 发起 Trigger
     ├─ Decision + 理由
     ├─ 授权（Mandate）：basisFacts 渲染为一串事实
     ├─ 等待/已投递的 Input（折叠分组：人工 vs 自动运行）
     ├─ 订阅的 Thread
     └─ 派工历史（折叠）：每个 Assignment 的状态与报告
```

出处：`proto:src/client/execution.tsx#L14-L50`、`proto:src/client/ticket.tsx`。

**关键交互**：

| 元素 | 触发条件 | 行为 |
|---|---|---|
| 答复链接 | `stage=person && action=answer` | 跳到原会话回答 |
| 重试 | `canRetry(ticket)` | 确认 → `POST tickets/:id/retry` |
| 打开会话 | 有 `sessionId` | 打开 Executor Session |
| 停止 | 工单 open | 确认 → `POST tickets/:id/stop` |
| 暂停/恢复 | 恒有 | 确认 → `POST executor/pause` |
| 工单标题 | 恒有 | → 详情页 |

**三个精细设计**：

1. **统一三行高度**（`rows.tsx#L30-L31` 注释原文）：

   > Always render the actions container so every Ticket row keeps a uniform three-line height.

   即使没有动作按钮，也渲染空容器。否则列表高度参差。

2. **Input 分组折叠**（`ticket.tsx#L36`）：`automatedRuns(inputs, sender)` 把连续的自动消息折叠为「N 条自动运行」，避免 CI 消息淹没人工消息。

3. **交回的提示**（`ticket.tsx#L27`）：若某 Input 被交回过，显示 `inputHandedBack` 与理由。

### 2.6 Settings（设置）

**五个分组**：

| 分组 | 内容 |
|---|---|
| Sources | 每源一张卡（同 2.2） |
| Eval | Policy 版本 + 规则列表 + 各 Source 的 allowed/admission/bots |
| Execution | worker 模型、并发数、目录根、prepare 命令、禁用命令 |
| Prompts | 团队段落、内置 part、技能、版本历史 |
| Deployment | stateDir、机器上限、setup 状态 |

**统一保存条规则**（`proto:docs/005-panel.md#Principles` 原则 7）：

```
每个设置块一个保存条
只在三种情况可见：有改动 / 保存中 / 保存失败
```

出处：`proto:src/client/draft.tsx`（`SaveBar`）。

**关键交互**：

| 分组 | 特殊交互 |
|---|---|
| Eval → 规则 | 展开编辑、复制规则、删除规则、显示 instruction 预览 |
| Execution | 点可用变量插入 prepare 命令 |
| Prompts | 「Full prompt」看组装结果、「History」看版本、覆盖与默认对比 |
| Deployment | 「Check again」重跑 setup |

**为什么每个块独立保存条**：一个页面有几十个字段，如果只有一个全局保存按钮，人容易误以为改别的块也会被保存。

## 3. 为什么这样设计

### 3.1 为什么六页而不是「一个详情页搞定」

单页会退化为「聊天列表」的变体——什么都有，什么都不突出。六页的划分让**每个数据有唯一位置**：

```
想知道「这个 Trigger 去哪了」→ 只在 Trigger 页
想知道「为什么接了这单」→ 只在 Eval 页
想知道「现在卡在哪」→ 只在 Execution 页
```

### 3.2 为什么 Overview 只做汇总

如果 Overview 显示「最近 10 张工单」，它会演变成第二个 Execution 页，两处维护同一逻辑必然不一致。

Overview 每个块只有「数字 + 链接」，指向真正的详情页。

### 3.3 为什么工单行要统一高度

列表里高度参差会让眼睛无法快速扫读。统一三行高度后，人可以用「阶段标记」这一列的视觉位置快速定位。

代价是「即使无动作也渲染空容器」，但这换来了可扫读性。

### 3.4 为什么 Input 要分组折叠

一个工单可能收到几十条 CI 消息。如果全部平铺，人工消息（真正的跟进）会被淹没。

`automatedRuns` 把连续的自动消息折叠为一行「N 条自动运行」，人展开才看细节。

### 3.5 为什么保存条按块独立

见 2.6。核心是「让改动的后果可预期」。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 位置唯一 | 找任何数据只在一处 |
| 首屏高效 | 问题优先，健康不占位 |
| 可扫读 | 工单行统一三行高度 |
| 噪音可控 | 自动消息折叠 |
| 动作明确 | 每种阶段对应明确按钮 |
| 改动可预期 | 保存条按块独立 |

## 5. Yuna 落点

| 页 | 文件 | 数据源 | 关键改造 |
|---|---|---|---|
| Overview | `pages/OverviewPage.tsx` | `GET overview` | 十种问题 kind 的渲染分支 |
| Source | `pages/SourcePage.tsx` | `GET sources` + `POST sources/:id/labels` | 字段描述驱动表单 |
| Trigger | `pages/TriggerPage.tsx` | `GET threads` + `GET threads/:key` | disposition 展示 |
| Eval | `pages/EvalPage.tsx` | `GET decisions` + 两个动作 | 审计折叠 |
| Execution | `pages/ExecutionPage.tsx` | `GET tickets` + `GET tickets/:id` + 四个动作 | 工单行 + 详情 + 负载 |
| Settings | `pages/SettingsPage.tsx` | `GET settings` + `PUT settings/:block` | 五分组 + 独立保存条 |

**共享组件**（建议抽 `components/`）：

| 组件 | 用途 |
|---|---|
| `TicketLine` | 工单行（Overview / Execution 共用） |
| `ThreadLine` | Thread 行（Trigger / 工单详情共用） |
| `DecisionLine` | Decision 行（Eval / 工单详情共用） |
| `StageMark` | 阶段标记（三处共用） |
| `SaveBar` | 保存条（Settings 五组共用） |
| `DisclosureRow` | 折叠行（多处） |
| `ConfirmButton` | 二次确认按钮（所有破坏性动作） |

**必须遵守的项目规则**：

1. 破坏性动作（停止工单）必须二次确认，且 Modal 挂到当前窗口容器。
2. 所有动作按钮必须有 loading 态（对应 `useAction` 的 busy）。
3. 禁止内联样式，全部走 styled-components 或令牌类。
4. 列表渲染必须有 key。

## 6. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 页面划分 | 六页 | 单页 | 单页无重点 |
| Overview 内容 | 只汇总 | 也列明细 | 否则重复维护 |
| 工单行高 | 统一三行 | 自适应 | 可扫读优先 |
| 自动消息 | 折叠 | 平铺 | 避免淹没人工消息 |
| 保存条 | 按块 | 全局一个 | 改动后果可预期 |
| unavailable | 可忽略 | 不可处理 | 它是「没判成」，需人决定 |
