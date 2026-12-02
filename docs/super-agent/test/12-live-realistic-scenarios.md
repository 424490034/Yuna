# Super-agent 复杂真实使用模拟（实机可执行版）

> **目标**：不是「跑通一个功能」，而是**像真实团队那样把它用乱**——多工作区、多轮追问、
> 中途改主意、反复介入、跨项目切换、长链任务。
>
> 每条场景都由「人物画像 + 时间线 + 冲突点 + 断言」组成，**允许且要求多次交叉**。
>
> 前置必读：[11-live-stress-test.md](11-live-stress-test.md) §1「能力边界」。
> 那里列出了哪些能力当前不存在；本文所有场景都只在**已实现能力**上展开。

---

## 0. 为什么需要这一篇

现有 [07-test-e2e-scenarios.md](07-test-e2e-scenarios.md) 的十个场景是**单线程直线**：

```
TC-E2E-09「多工单并行」= 同时提 3 个互不相关的请求
```

真实使用不是这样的。真实团队会：

1. 一边让 A 干活，一边追问 B，中途推翻 B 的方案；
2. 把同一个需求分给两个工作区做对比；
3. 想起一个遗漏点，回头追加给已经「完成」的工单；
4. 一边等人回答，一边继续催新任务；
5. 关掉窗口去吃午饭，回来看还在不在跑。

**本篇把这五类行为做成可执行脚本。**

---

## 1. 人物画像与工作区矩阵

### 1.1 三个角色

| 角色 | 行为特征 | 对应真实身份 |
|---|---|---|
| **M（Maintainer）** | 一次说清需求，偶尔追加，关注结果正确性 | 团队负责人 |
| **F（Fidgeter）** | 频繁追问、反复改主意、中途 stop/retry | 焦虑的产品经理 |
| **O（Operator）** | 不动手，只观察面板、读评估、偶尔 ignore 判定 | 运维/值班 |

### 1.2 工作区矩阵（本篇的核心变量）

**重要限制**（[11 篇 §1.3](11-live-stress-test.md)）：单实例的 worker 工作根**首次解析后终身缓存**，
且 `prepareCommand` 不执行。所以：

| 工作区组合 | 是否可行 | 用法 |
|---|---|---|
| 单实例 + 单工作区 | ✅ | 所有「业务复杂度」场景 |
| 单实例 + 中途切工作区 | ❌ | **不要写这种用例**（worker 不跟随） |
| **多实例 + 各自工作区** | ✅ | 「多工作区」的唯一正确姿势 |

### 1.3 多实例矩阵搭法

**先解决一个硬前提**：`.worktrees/plugin-system` 分支**不含** `src/main/utils/aiRuntime/superagent/`，
用它当实例 B 会直接跑不出超级代理。必须从 **`vite` 分支**新建测试 worktree。

| 维度 | 实例 A | 实例 B |
|---|---|---|
| worktree | `.worktrees/super-agent-harness`（已存在） | `.worktrees/sa-instance-b`（需新建，来自 `vite`） |
| `PORT`（Vite dev server） | `3000` | **`3001`**（必须不同，否则窗口打开到对方页面） |
| `YUNA_DEBUG_USER_DATA` | `node_modules/.cache/sa-a` | `node_modules/.cache/sa-b` |
| `YUNA_DEBUG_CDP_PORT` | `9223` | `9224` |
| `YUNA_DEBUG_INSPECT_PORT` | `9230` | `9231` |
| 打开工作区 | 各自 worktree 根（`yunaWinId=''`） | 同 |
| 预期 servePort | 13114 | 13115（自动递增） |
| stateDir | `sa-a/super-agent` | `sa-b/super-agent` |

```powershell
# 0) 新建实例 B 的 worktree（一次性）
cd d:\code\me\yuan-platform
git worktree add .worktrees/sa-instance-b vite
cd .worktrees\sa-instance-b
pnpm install --frozen-lockfile

# 1) 实例 A
cd d:\code\me\yuan-platform\.worktrees\super-agent-harness
$env:PORT='3000'; $env:YUNA_DEBUG_CDP_PORT='9223'; $env:YUNA_DEBUG_INSPECT_PORT='9230'
$env:YUNA_DEBUG_USER_DATA='node_modules/.cache/sa-a'
$env:YUNA_DEBUG_STARTUP='ide'; $env:YUNA_DEBUG_FORCE_DEV='1'
node node_modules\vite\bin\vite.js

# 2) 实例 B
cd d:\code\me\yuan-platform\.worktrees\sa-instance-b
$env:PORT='3001'; $env:YUNA_DEBUG_CDP_PORT='9224'; $env:YUNA_DEBUG_INSPECT_PORT='9231'
$env:YUNA_DEBUG_USER_DATA='node_modules/.cache/sa-b'
$env:YUNA_DEBUG_STARTUP='ide'; $env:YUNA_DEBUG_FORCE_DEV='1'
node node_modules\vite\bin\vite.js
```

**校验**：两实例各自的 `ready-ide.json`（`ide` 模式）互不覆盖（cwd 不同），
`servePort` 分别为 13114 / 13115，两个 `orchestrator.sqlite` 是不同文件。

> **降级路径**：若无法新建第二个 worktree，LR-03 / LR-07 标 `SKIP`（写明原因），
> 不要用单实例伪装成「多工作区」——单实例的 worker 工作根终身缓存，切工作区无效。

---

### 1.4 所有场景共用的一次性准备

每跑一个场景前，重复以下四步（否则断言会大面积失真）：

```powershell
# ① 启动实例（单场景用这个；双实例见 §1.3）
cd d:\code\me\yuan-platform\.worktrees\super-agent-harness
$env:PORT='3000'; $env:YUNA_DEBUG_CDP_PORT='9223'; $env:YUNA_DEBUG_INSPECT_PORT='9230'
$env:YUNA_DEBUG_USER_DATA='node_modules/.cache/sa-a'
$env:YUNA_DEBUG_STARTUP='ide'; $env:YUNA_DEBUG_FORCE_DEV='1'
node node_modules\vite\bin\vite.js

# ② 等 ready-ide.json，取 servePort
$readyFile='node_modules\.cache\yuna-debug\ready-ide.json'
while (-not (Test-Path $readyFile)) { Start-Sleep -Milliseconds 500 }
$ready = Get-Content $readyFile -Raw | ConvertFrom-Json
$base = "http://127.0.0.1:$($ready.servePort)"

# ③ 打开工作区（yunaWinId 必须是空串，见 11 篇 §3.2）
$b = @{ action='workspace:openPath'; args=@('D:\code\me\yuan-platform\.worktrees\super-agent-harness'); yunaWinId='' } | ConvertTo-Json -Depth 5
Invoke-RestMethod -Uri "$base/api/ide/workspace/rpc" -Method Post -ContentType 'application/json' -Body $b

# ④ 确认工作根已写入全局快照（必须回显 worktree 路径）
$c = @{ action='workspace:get'; args=@(); yunaWinId='' } | ConvertTo-Json -Depth 5
(Invoke-RestMethod -Uri "$base/api/ide/workspace/rpc" -Method Post -ContentType 'application/json' -Body $c).root
```

**三条投递铁律**（违反则场景必然跑偏）：

| 铁律 | 原因 | 违反后果 |
|---|---|---|
| 同场景内「追问/追加」必须用**同一个 `threadId`** | 否则各自建单（`httpWrite.ts:239-242`） | 场景变成多张单，断言全废 |
| 需要**多张独立单**时，必须传**不同 `threadId`** | 同 Thread 会合批（`evalDriver.ts:132-140`） | 12 条只建出 1 张单 |
| 连续投递**间隔 ≥5ms** | `objectId` 用 `Date.now()`（`httpWrite.ts:244`），同毫秒会幂等判重 | 返回 400 `notAdmissible` |

**每条投递的模板**：

```powershell
$body = @{ threadId='lr01'; text='统计 docs/super-agent/design 下有多少个 markdown 文件' } | ConvertTo-Json
$r = Invoke-RestMethod -Uri "$base/api/ai/superagent/triggers/human" -Method Post -ContentType 'application/json' -Body $body
$r | ConvertTo-Json -Depth 5   # { stored, threadKey, triggerId, fanout }
```

> 响应体形如 `{ stored, threadKey, triggerId, fanout }`。**`fanout` 是判断「是否并入既有工单」的唯一依据**。

---

## 2. 场景总览

| 编号 | 场景名 | 角色 | 工作区 | 复杂度来源 |
|---|---|---|---|---|
| LR-01 | 一句话起手，四轮深化 | M | 单 | 需求逐步长出来 |
| LR-02 | 反复改主意 | F | 单 | 方案推翻重建 |
| LR-03 | 双工作区对照实验 | M+O | **双实例** | 同需求两仓库并行 |
| LR-04 | 完成后再追加 | M | 单 | 已 ready 工单复活 |
| LR-05 | 等人回答时继续催活 | F | 单 | person 与 working 交叉 |
| LR-06 | 值班员一整天 | O | 单 | 长时观察与判定处置 |
| LR-07 | 全组大会战 | M+F+O | **双实例** | 三角色同时施压 |
| LR-08 | 午饭关窗 | M | 单 | 窗口生命周期与宿主解耦 |

---

## 3. 场景详情

### LR-01 一句话起手，四轮深化

**人物**：M。只说一句，看到结果再想下一步——这是最常见的真实形态。

| 项 | 内容 |
|---|---|
| 起点 | 空 stateDir，工作区已打开（`yunaWinId=''`） |
| 断言重点 | 每轮都在**同一张工单**内演进，而不是每轮新建 |

#### 关键前提（决定断言怎么写）

用户文字**不会完整进入 worker 上下文**：落库只有 `preview = text.slice(0, 500)`（`httpWrite.ts:271`），
工单 `inputs` 只存 `{id, kind, triggerId, at}`（`ticketEngine.ts:107-119`），worker 靠
`orchestrator_read(resource:'trigger', id)` 才能读到那 500 字（`executorTools.ts:157-173`）。

因此本场景四轮正文都要**控制在 200 字符以内**，否则第 500 字符之后的内容根本不可达，
「理解 T4 的修正」就成了不可断言的事。三、四轮必须用**同一个 `threadId`**（如 `lr01`）投递。

#### 时间线

| 轮 | 时间 | 人做什么 | 期望系统行为 |
|---|---|---|---|
| T1 | 0s | 「统计 docs/super-agent/design 下有多少个 markdown 文件」 | 建单 A，worker 执行，报 ready |
| T2 | 等 A 到 `person/review` 后 | 「其中文件名带 flow 的有几个」 | **不新建单**，作为输入投递给 A，A 被唤醒 |
| T3 | 等 A 再次 `person/review` | 「把这两个数字整理成一句可贴群的话」 | 同上，A 第三次唤醒 |
| T4 | 同上 | 「纠正：我说的 flow 是指文件名，不是正文」 | 同上，A 需理解修正并重算 |

#### 断言

| # | 断言 | 采集 |
|---|---|---|
| 1 | 全程 `ticket` 计数 == **1** | `SELECT COUNT(*) FROM ticket` |
| 2 | A 的 `json_array_length(inputs_json)` == **4** | DB |
| 3 | `json_array_length(assignments_json)` == **1**（无新建派工） | DB |
| 4 | 每轮 `POST triggers/human` 响应的 `fanout` **含 A 的 id** | HTTP 响应体 |
| 5 | 四轮 `preview` 全部完整（每轮 < 500 字符，不以 `…` 结尾） | `SELECT length(preview) FROM trigger_row` |
| 6 | 全程 `sample().deliveryFailed === 0` | 采集器 |
| 7 | 最终 report 提到「文件名」这一修正后的口径 | `assignments_json[0].report.summary` 文本 |

| 失败判据 | 含义 |
|---|---|
| `ticket` > 1 | 扇出失效（误建新单） |
| `fanout` 为空 | 同 Thread 未命中订阅 |
| `inputs` < 4 | 消息丢失 |
| `assignments` > 1 | 每轮都重启了 worker 而不是复用 |

**证据**：四轮 HTTP 响应 + 末次 `SELECT * FROM ticket` + worker 最终 summary。

> **T4 判定留余地**：若 worker 读完 `preview` 后未正确理解「文件名 vs 正文」，
> 记为「实现观察」而非缺陷——500 字符以外的上下文确实不可达（[11 篇](11-live-stress-test.md) §1.1）。

---

### LR-02 反复改主意

**人物**：F。典型「先这样…不，还是改成那样」。

| 项 | 内容 |
|---|---|
| 复杂度 | 包含 **stop 后重启任务** 与 **中途追问** 两种干扰 |
| 断言重点 | 人 stop 的语义必须立刻生效；retry 后沿用同一 Mandate |

#### 时间线

**步骤 1/2/6 必须用同一个 `threadId`**（如 `lr02`），否则第 2 步会新建单而不是追加。

| 步 | 人做什么 | 期望 |
|---|---|---|
| 1 | 投「重写 README 的安装章节」（threadId=`lr02`） | 建单 B，worker 开始读文件 |
| 2 | 30 秒后（B 在 working）同 threadId 投「另外把常见问题也加进去」 | 作为输入追加到 B，`fanout` 含 B 的 id |
| 3 | 又 30 秒后点「停止」 | B **立即** `ended(by:human, outcome:stopped)`，不等 worker |
| 4 | 观察 worker 是否真的停了 | worker 随后收敛（不再产生新工具调用） |
| 5 | 点「重试」 | HTTP 返回 400 `notRetryable`——**这是正确行为** |
| 6 | 同 threadId 再投一条同主题任务 | 建**新单 C**（B 被人 stop → `canReach` 为假，见断言 4） |

#### 断言

| # | 断言 | 说明 |
|---|---|---|
| 1 | 步骤 3 后 `GET /tickets?stage=ended` 中 B 的 stage 为 `ended` | 注意用 `stage=ended`：`stage=open` 会排除已结束工单（`views.ts:240-241`） |
| 2 | B 的 `ended_json.by == 'human'` 且 `outcome == 'stopped'` | DB 原始值 |
| 3 | 步骤 5 返回 **400** 且 `body.code == 'notRetryable'` | 已 ended 的工单不可 retry（`canRetry` 要求 `!ended`） |
| 4 | 步骤 6 后 `ticket` 总数为 2，C 与 B 的 `id` 不同 | 验证「stop 后新请求不再扇出到死单」：`canReach` 对 `endedByHuman` 返回 false（`intakeCore.ts:72-80`） |
| 5 | 步骤 6 的响应 `fanout` **不含 B 的 id** | 扇出层已排除人停的死单 |
| 6 | B 在被 stop 后不再出现新的工具调用日志 | 日志切片 |

| 失败判据 | 含义 |
|---|---|
| B 没有立刻 ended | 停止动作被 worker 阻塞 |
| B 在 stop 后仍被写入 input | 扇出未检查 endedByHuman |
| 步骤 6 的 `fanout` 仍含 B | 恢复条件误判（P0） |
| 步骤 5 返回 200 | 允许重试已结束工单（逻辑错误） |

> **设计对照**：`design/05` 规定「已结束工单：必须人发、非被人 stop、非 context-only」才可恢复。
> 本例正是因为「被人工 stop」，所以**不可恢复**——这条断言是在验证该规则真的生效。

---

### LR-03 双工作区对照实验

**人物**：M+O。同一需求，两个仓库各做一遍，比较结果。

| 项 | 内容 |
|---|---|
| 前提 | 双实例（§1.3）都已就绪，各自打开不同 worktree |
| 断言重点 | 两实例的 DB、端口、槽位、工作区**完全隔离** |

#### 时间线

每条用**不同 `threadId`**（如 `lr03-a1`、`lr03-b1`），否则同实例内会合批。

| 步 | 实例 A | 实例 B |
|---|---|---|
| 1 | 投「统计本仓库 src/main 下 .ts 文件数」（`lr03-a1`） | 同一句话（`lr03-b1`） |
| 2 | 等 ready/ended | 等 ready/ended |
| 3 | 两实例各再投 2 条不同任务 | 同 |
| 4 | 实例 A 再投 6 条制造并发 | 空闲 |
| 5 | 观察 A 满负荷时 B 的响应时延 | — |

#### 断言

| # | 断言 | 采集 |
|---|---|---|
| 1 | 两实例 `servePort` 不同（13114 / 13115） | 各自 `ready-ide.json` |
| 2 | 两实例 `orchestrator.sqlite` 路径不同，`ticket` 计数互不影响 | 两 DB 分别 count |
| 3 | A 的工单结果只描述 A 的仓库文件数，B 只描述 B 的 | `report.summary` 文本 |
| 4 | A 满负荷（running=3）时，B 的 `running` 仍为 0~3，且 B 的新任务响应时延无显著劣化 | 各自 `sample()` 时序 |
| 5 | `kill -9` 实例 A 后，实例 B 继续正常处理新任务 | B 的后续投递成功 |
| 6 | 两实例 `state.lock` 的 pid 分属两进程 | `Get-Content <各 stateDir>/state.lock` |

| 失败判据 | 含义 |
|---|---|
| 两实例 servePort 相同 → 一启动就失败 | 端口递增失效 |
| 两实例 DB 相同 | stateDir 未隔离（`YUNA_DEBUG_USER_DATA` 未生效） |
| A 的 report 出现 B 仓库的文件 | 工作根串了 |
| A 崩溃拖垮 B | 进程隔离失效 |

**这是本篇最能体现「多工作区」价值的场景**，也是唯一能验证隔离性的场景。

> **注意**：两实例的 worktree 不同，`report.summary` 里的数字天然不同，
> 但**不能只看数字**——要看它引用的路径前缀是否指向自己的 worktree。

---

### LR-04 完成后再追加

**人物**：M。常常在看到结果后才想起遗漏。

| 项 | 内容 |
|---|---|
| 复杂度 | 工单已 `ended(completed)` 后，人再发消息 |
| 断言重点 | 是否能「原地复活」，还是必须新单 |

#### 时间线

| 步 | 人做什么 | 期望 |
|---|---|---|
| 1 | 投「统计 design 目录文件数」（threadId=`lr04`） | 建单 D，完成，`ended(completed)` |
| 2 | **同 threadId** 投「再补一个：把带 flow 的也数一下」 | 观察归属 |

#### 代码事实（先读这段，否则会误判）

| 位置 | 逻辑 | 结果 |
|---|---|---|
| `intakeCore.ts:72-80` `canReach` | 已结束工单：`human && !endedByHuman && !contextOnly` → **true** | 追加**会**投进 D |
| `intakeCore.ts:89-94` `hasOwner` | 只认 `open && !contextOnly` | D 已 ended → **无拥有者** |
| `intakeCore.ts:133-135` | 无拥有者 → `queueForEval` | 于是**同时**进入评估 |
| `httpWrite.ts:289-296` `saveDisposition` 的 owners 过滤 | 要求 `!ticket.ended` | D 不算 owner → disposition 保持 `pending`，不进 `fanned-out` |

**推论**：本实现下「既追加到 D、又新建单 E」是**确定性结果**，不是二选一。
所以断言要按这个事实写，而不是按设计文档的猜测写。

#### 断言与判定

| # | 观察项 | 预期（按当前实现） |
|---|---|---|
| 1 | D 的 `json_array_length(inputs_json)` | **+1**（确实追加了） |
| 2 | 是否出现新工单 E | **出现**（因为无 owner，进入评估并建单） |
| 3 | 第 2 步的 `trigger_row.disposition` | `pending` 或 `evaluating`，**不是** `fanned-out` |
| 4 | D 的 `ended_json` | **仍非空**（追加不复活已结束工单） |
| 5 | D 的 `stage` | 仍为 `ended` |

**这条用例的真正目的**：把这个「双写」行为**记录清楚并判定它是否可接受**。

| 观察结果 | 如何写报告 | 建议 |
|---|---|---|
| 如上述（追加 + 新建并存） | 记录「已结束工单会收到输入但不会复活，同时该消息另建新单」 | 这是设计缺口：人看到的是「新单」，但旧单里多了一条**永远不会被处理**的输入 |
| 只有追加、无新单 | 说明 `hasOwner` 被改过 | 需要复核是否引入回归 |
| 只有新单、无追加 | 说明 `canReach` 对 completed 返回 false（更符合直觉） | 记录为实现已修正 |

| 失败判据 | 含义 |
|---|---|
| 两者都不发生（消息消失） | 消息丢失（P0） |
| D 的 `ended_json` 被清空 | 状态被误复活，且没有对应派工 |
| `disposition` 标成 `fanned-out` | owners 过滤失效（会把「无主」误判为「已处理」） |

> **证据**：`SELECT inputs_json,ended_json FROM ticket WHERE id='D'`、
> `SELECT id,disposition,payload FROM trigger_row ORDER BY at DESC LIMIT 1`、
> 第 2 步 HTTP 响应的 `fanout` 数组（应含 D 的 id）。

---

### LR-05 等人回答时继续催活

**人物**：F。既在等一个问题的答案，又不停塞新需求。

| 项 | 内容 |
|---|---|
| 复杂度 | 工单处于 `person/answer`（worker 提问）时，同 Thread 继续涌入消息 |
| 设计依据 | `design/30` 4.2：`state:progress` 时「工单继续 working」，可以既等人又干活 |

#### 制造「提问」的方法（可复现性有限，务必这样写报告）

让 worker 用 `orchestrator_report` 的 `human_action` 提问是**模型自主行为**，不能保证触发。
推荐任务：

```
统计本仓库 package.json 的 name 与 version；如果需要我提供额外信息，请用 human_action 问我
```

判定分支（**三种都属正常，不要判失败**）：

| 实际分支 | DB 特征 | 报告怎么写 |
|---|---|---|
| A. 模型提问 | `ticket.attention_json` 非空，stage=`person/answer` | 继续走完整断言 |
| B. 报 `waiting` | `report.state='waiting'`，stage=`idle` | 记「未触发提问，降级验证输入追加」，断言 2/3 仍可测 |
| C. 直接完成 | `ended_json` 非空 | 本场景记为 `SKIP`（+原因），换一个更难的任务重试一次 |

> 若连续两次都是 C，把场景标记为 `BLOCKED`：说明当前模型能力下该路径难以稳定复现，
> 这本身是有价值的信息，比强行断言一个不稳定行为更诚实。

#### 时间线

| 步 | 人做什么 | 期望 |
|---|---|---|
| 1 | 投上述任务（threadId=`lr05`） | 建单 W |
| 2 | 等 W 进入 `person/answer` 或 `idle` | — |
| 3 | **不回答**，同 threadId 投「顺便看下 package.json 的 name」 | 作为新输入追加，worker 处理这个不需要私有信息的部分 |
| 4 | 再投「再把 version 也报一下」 | 同上 |
| 5 | （可选）回答最初那个问题 | worker 清除 attention |

#### 断言

| # | 断言 | 适用分支 |
|---|---|---|
| 1 | 分支 A 时 `sample().personCount ≥ 1` | A |
| 2 | 步骤 3/4 之后 `ticket` 计数不变（仍 1 张） | 全部 |
| 3 | W 的 `json_array_length(inputs_json)` == 3 | 全部 |
| 4 | 文字类子任务（package.json 的 name/version）确实被回答 | 全部 |
| 5 | 若步骤 5 执行，`attention_json` 变 null（worker 显式清除） | A |

| 失败判据 | 含义 |
|---|---|
| 新消息被丢弃 | 等人状态下拒绝输入 |
| 新建第二单 | 扇出把 person 态当 ended 处理 |
| 文字子任务未被回答 | 输入未真正到达 worker |

> **注意**：「被回答」的判定不能只看 `report.summary` 文本猜，
> 还要看 `trigger_row` 中步骤 3/4 的 trigger 是否 `disposition='fanned-out'`（确实扇出到 W）。

---

### LR-06 值班员一整天

**人物**：O。不动手，只观察与处置判定。

| 项 | 内容 |
|---|---|
| 复杂度 | 长时（建议 30~60 分钟）、多次取样、所有面板动作各用一次 |
| 断言重点 | 面板数据与 DB 一致；判定处置（ignore/requeue）真实生效 |

#### 时间线

**dismiss 有硬限制**：只有 `kind='unavailable'` 的判定可被忽略
（`engine.ts:413-427` 只查 `['unavailable']`；前端 `DecisionLine.tsx:79` 也只对 `dismissible` 显示按钮）。
所以如果这一轮没有产生 `unavailable` 判定，dismiss 步骤**无法执行**——按下面的降级方案处理。

| 时段 | 人做什么 | 断言 |
|---|---|---|
| 0-5min | 投 3 条任务（不同 threadId） | 三张单正常推进 |
| 5-10min | Eval 页找 `kind=unavailable` 的判定点「忽略」；若没有 → 记 `SKIP dismiss`（原因写「本轮未产生 unavailable 判定」） | 该 decision 的 `dismissed=1` |
| 10-15min | Trigger 页对一条**未被工单拥有**的 trigger 点「重新评估」；若被工单拥有 → 会返回 400 `workerDecides`（属正确行为，记录后换一条） | 出现新的 eval 行 |
| 15-20min | Trigger 详情页取消某 Thread 订阅 | `subscription` 表对应行消失 |
| 20-30min | 每 2 分钟记录六页截图与 `sample()` | 数据一致 |
| 30min+ | 再投 3 条，验证长时间运行后仍灵敏 | 新单正常建出并推进 |

#### 断言

| # | 断言 | 备注 |
|---|---|---|
| 1 | 每次取样，`/tickets?stage=open` 的 items 数与 `SELECT COUNT(*) FROM ticket WHERE ended_json IS NULL` 一致 | 不能用全量 ticket 数比 |
| 2 | dismiss（若执行）后 `GET /decisions` 中该条 `dismissed=true` | 仅 unavailable 可 dismiss |
| 3 | requeue 后 `eval_row` 计数 +1，或该 trigger 的 disposition 回到可评估态 | 被拥有时预期 400 |
| 4 | unsubscribe 后该 Thread 不再出现在 `GET /threads?filter=subscribed` | |
| 5 | 30 分钟后新投任务仍能建单（不因长跑而退化） | |
| 6 | 全程 `sample().problemCount` 不持续增长 | 允许短时波动 |

| 失败判据 | 含义 |
|---|---|
| 面板数与 DB 不一致 | 视图层读缓存未刷新 |
| dismiss 返回 200 但 `dismissed` 仍为 0 | 写入未落库 |
| unsubscribe 后 `GET /threads?filter=subscribed` 仍含该 key | 订阅未真正删除 |
| 长跑后不建单 | 状态机卡在某处 |

> **requeue 的真实语义**（`engine.ts:393-407`）：若该 trigger 已被一个活跃工单拥有，
> 会抛 `workerDecides` → HTTP 400。这**不是缺陷**，是「人不能抢 worker 的排队权」的设计。
> 报告里要区分「400 拒绝」和「操作失败」。

---

### LR-07 全组大会战（最复杂）

**人物**：M+F+O 同时在线，双实例。

| 项 | 内容 |
|---|---|
| 复杂度 | 三角色 × 双实例 × 交叉动作 |
| 目的 | 这是「能多复杂就多复杂」的极限演练 |
| 注意 | 若双实例不可用（缺第二个 worktree），降级为单实例版本，并在报告标注 |

#### 编排（时间线）

**threadId 规则**：A 的 3 条用 `lr07-a1..a3`；B 的模糊任务用 `lr07-b1`，
B 的 5 条追问**必须复用 `lr07-b1`**（否则会各建单，断言 3 直接失败）。

| 时刻 | 实例 A（M 在操作） | 实例 B（F 在操作） | O（观察） |
|---|---|---|---|
| 0s | 投 3 条明确任务（`lr07-a1..a3`） | 投 1 条模糊任务（`lr07-b1`） | 开始每 30s 采样 |
| 60s | — | 同 `lr07-b1` 追加 5 条追问 | 记录 A/B 的 running |
| 120s | 投第 4 条（`lr07-a4`，应排队） | 点「停止」B 的那张单 | 记录 A 的 queued 数 |
| 150s | — | 投新任务（`lr07-b2`） | 记录 B 是否新建单 |
| 180s | 对已 ready 的单追加 1 条（复用其 threadId） | 同 `lr07-b2` 再追加 3 条 | — |
| 240s | — | — | 在 A 面板尝试 dismiss 一条判定 |
| 300s | 再投 2 条（`lr07-a5/a6`） | `Stop-Process -Id <B 的 pid> -Force` 且**不重启** | 记录 A 是否受影响 |
| 360s | — | — | 汇总两实例数据 |

> **B 的 kill 要用 B 的 `ready-ide.json` 里的 pid**，不要用进程名（会误杀 A）。

#### 断言

| # | 断言 | 归属 |
|---|---|---|
| 1 | 实例 A 全程 `running ≤ 3` | A |
| 2 | 实例 A 在实例 B 崩溃后仍正常建单与推进 | A 隔离性 |
| 3 | 实例 B 的 5 条追问全部落到**同一张单**（`ticket` 计数不因追问增加） | B 扇出 |
| 4 | 实例 B 被 stop 的单确实变 `ended(by:human, outcome:stopped)` | B 人工介入 |
| 5 | A 的 dismiss：**仅当**存在 `kind='unavailable'` 判定才断言 `dismissed=1`；否则记 `SKIP`（原因写清） | A 判定处置 |
| 6 | A 与 B 的 DB 计数各自独立，无交叉写入 | 隔离性 |
| 7 | 各实例 `effect` 队列最终收敛为 0 | 稳定性 |
| 8 | B 崩溃后其 `state.lock` 仍由死进程 pid 持有；A 完全不受影响 | 崩溃隔离 |

| 失败判据 | 含义 |
|---|---|
| B 崩溃导致 A 无法新建单 | 进程耦合 |
| B 的追问生成多张单 | 并发扇出缺陷（检查 threadId 是否复用） |
| A 的 running 超 3 | 槽位失效 |
| B 崩溃后 A 的 health 出现 `runtime` error | 锁跨实例污染（P0） |

**这是本篇的压轴场景**，同时验证：并发、扇出、人工介入、判定处置、进程隔离、崩溃隔离。

---

### LR-08 午饭关窗

**人物**：M。投完任务就关窗去吃饭。

| 项 | 内容 |
|---|---|
| 目的 | 验证 `window-all-closed` 的「Super-agent 有工作则驻留」逻辑 |
| 关键 | 这是**唯一**能验证 `main.ts:1734-1746` 那段驻留判定正确性的场景 |

#### 启动前提（不满足则测的是另一条分支）

| 条件 | 说明 |
|---|---|
| **不能设 `YUNA_DEBUG_STARTUP='ide'`** | `isIdeOnlyDebugMode()` 为真时直接跳过驻留判定（`main.ts:1736`），走强制退出 |
| 因此就绪文件是 **`ready.json`**（不是 `ready-ide.json`） | `debugReady.ts:27` |
| 默认 CDP 端口用 **9222**（`start:debug`）而非 9223 | `package.json:44` |

```powershell
cd d:\code\me\yuan-platform\.worktrees\super-agent-harness
$env:PORT='3000'; $env:YUNA_DEBUG_CDP_PORT='9222'; $env:YUNA_DEBUG_INSPECT_PORT='9229'
$env:YUNA_DEBUG_USER_DATA='node_modules/.cache/sa-close-test'
$env:YUNA_DEBUG_FORCE_DEV='1'
# 关键：不设 YUNA_DEBUG_STARTUP
node node_modules\vite\bin\vite.js
```

#### 时间线

| 步 | 操作 | 期望 |
|---|---|---|
| 1 | 投一条长任务（逐份统计 design 目录 50 个文件，threadId=`lr08`） | 建单并进入 working |
| 2 | 等 30 秒确认 worker 在跑 | `sample().executor.running=1` |
| 3 | 关闭 IDE 窗口（标题栏关闭按钮 / `Alt+F4`） | 进程**不退出**（有工作要推进） |
| 4 | 等 2 分钟，只看 DB | `ticket.updated_at` 持续变化 |
| 5 | 重开窗口（托盘 / 再次启动同 userData） | 面板显示最新状态 |

#### 断言

| # | 断言 | 采集 |
|---|---|---|
| 1 | 步骤 3 后 `Get-Process -Id $ready.pid` 仍存活 | PowerShell |
| 2 | 步骤 4 中 `ticket.updated_at` 持续增长 | DB 轮询 |
| 3 | 该工单最终到 `ended(completed)` 或 `person` | DB |
| 4 | 该工单完成后再关窗，进程**应退出** | PowerShell |

| 失败判据 | 含义 |
|---|---|
| 关窗即退出且工单停在 working | 驻留判定失效 |
| 工单完成后关窗仍强驻留 | 判定条件过宽（`enabledSources>0` 导致永久驻留） |

> **断言 4 的现实风险**：`shouldKeepEngineRunning` 在「无开单但 `enabledSources>0`」时仍驻留
> （`engineHost.ts:25-33`）。若渠道来源被计入 `sources`，进程会一直不退出——
> 这属于**设计预期**而非缺陷，但必须在报告里明确记录「该配置下进程常驻」。

---

## 4. 交叉验证矩阵

把上述场景的「验证点」按机制归类，确保没有机制被漏测：

| 机制 | 被哪些场景覆盖 |
|---|---|
| 摄入扇出（同 Thread 归并） | LR-01、LR-05、LR-07、PS-03 |
| 幂等（同 trigger 不重复） | LR-01、PS-03、**PS-14** |
| 每 Thread 单评估串行 | LR-01、LR-05 |
| 同线程轮次串行 | LR-01、LR-05、PS-04 |
| 人工 stop 立即生效 | LR-02、LR-07、PS-05 |
| retry 语义 | LR-02、PS-05 |
| 已结束工单的恢复规则 | LR-02（不可）、LR-04（探测） |
| person 与 working 共存 | LR-05 |
| 判定处置（dismiss/requeue） | LR-06、LR-07 |
| 订阅解绑 | LR-06 |
| 槽位并发上限 | LR-03、LR-07、PS-01 |
| 进程/DB 隔离 | LR-03、LR-07、PS-12 |
| 崩溃隔离 | LR-03、LR-07、PS-09 |
| 窗口生命周期 | LR-08 |
| 长跑稳定性 | LR-06、PS-10 |
| 输入截断边界 | **PS-11**、LR-01（断言 5） |

---

## 5. 执行顺序建议

**按依赖与成本排序**（先轻后重，先单实例后双实例）。两条低成本的先跑，用来确认投递链路通：

| 顺序 | 场景 | 预估单次耗时 | 前置 |
|---|---|---|---|
| 0 | **PS-14 / PS-11**（见 11 篇） | 各 1-3 分钟 | 单实例就绪；不需模型轮 |
| 1 | LR-01 | 10-15 分钟（4 轮模型调用） | 单实例就绪 |
| 2 | LR-02 | 8-12 分钟 | 同上 |
| 3 | LR-04 | 5-8 分钟 | 同上 |
| 4 | LR-05 | 10-20 分钟（可能需重试触发提问） | 同上 |
| 5 | LR-08 | 8-10 分钟 | **非 ide-only 模式**（用 `start:debug`，ready.json） |
| 6 | LR-06 | 40-60 分钟 | 单实例 |
| 7 | LR-03 | 20-30 分钟 | **双实例** |
| 8 | LR-07 | 40-60 分钟 | **双实例** |

> 每条场景之间建议**清空测试数据**（删 `orchestrator.sqlite` + 重启），避免跨场景污染。
> 清理方式：停实例 → 删 `node_modules/.cache/sa-*/super-agent/orchestrator.sqlite*` → 重启。
> 注意 `-wal` 和 `-shm` 也要删，否则 WAL 会把旧事务重放到新库。

---

## 6. 记录与判定

### 6.1 每条场景的记录要求

| 项 | 内容 |
|---|---|
| 时间线实际执行情况 | 每步的实际时刻与是否偏离脚本 |
| 断言逐条结果 | 用表格：断言号 / 实测值 / 通过与否 |
| 意外行为 | 任何**未在断言里**但值得记录的现象（含「实现与你预期不同」） |
| 证据 | HTTP 响应副本、DB 导出 JSON、截图、日志切片 |

### 6.2 特别说明：LR-04 的记录方式

LR-04 **不是**「二选一探测」——按当前代码它必然是「追加 + 新建」并存（见该节的代码事实表）。
这条用例的价值在于**把这个双写行为记录下来**，并评估它对真实用户的影响：
用户看到的是新单，但旧单里多了一条永远不会被处理的输入。

### 6.3 报告模板

复制 [09-test-execution-log.md](09-test-execution-log.md)，`测试阶段` 填 `LR`，
用例编号用 `LR-xx`，并在「四、失败详情」后追加一节：

```markdown
## 四·补 实现行为观察（非缺陷记录）

| 场景 | 观察到的行为 | 与设计文档的关系 | 建议 |
|---|---|---|---|
| LR-04 | 已结束工单收到输入但不复活，同消息另建新单 | 设计未明确此双写 | 需要产品决策：是否应阻止对已结束工单追加 |
```
