# 35 设置版本化与变更审计

> 覆盖：设置保存的版本化、冲突检测、结构化 diff
> 原型依据：`proto:src/app/settings.ts`、`proto:src/app/settings-history.ts`、`proto:src/app/prompts.ts#L91-L96`

## 1. 采用什么设计

**每次保存都生成一个不可变版本（含 revision 号、前驱、时间、来源），保存须声明 base revision，冲突则拒绝但不丢草稿；面板可看结构化 diff。**

```ts
interface SettingsVersion {
  settings: Settings;
  revision: number;
  predecessor: number | undefined;
  at: string;
  origin: 'panel' | 'tool' | 'sync';   // 谁能改什么
}
```

出处：`proto:src/app/settings.ts`、`proto:docs/007-architecture.md#Settings`。

## 2. 采用什么方案

### 2.1 保存必须声明 base revision（乐观锁）

```ts
save(block, value, revision, origin)   // revision = 调用方读到的版本号
```

若当前 revision ≠ 传入的 revision → **拒绝**，但不删除用户的草稿。

出处：`proto:docs/007-architecture.md#Settings`。

**为什么需要乐观锁**：

```
人 A 打开设置页（读到 revision 5）
人 B 修改并保存（revision → 6）
人 A 修改并保存（基于 5）→ 若直接覆盖，B 的改动丢失
                        → 有乐观锁：A 收到冲突提示，可重新读取
```

### 2.2 origin 四分：谁能改什么

```ts
origin: 'panel' | 'tool' | 'sync' | 'watchdog'
```

| origin | 谁 | 权限 |
|---|---|---|
| `panel` | 面板（人） | **唯一**能改执行环境与 `SETUP_FIELDS` |
| `tool` | Main Session 工具 | 不能改执行环境；且只能响应**显式人工请求** |
| `sync` | 策略同步 | 只改对应 Source 的策略分片 |
| `watchdog` | Watchdog Session（见 [14-watchdog.md](14-watchdog.md)） | 可改 prompts 与准入规则；**不可**改执行环境、`SETUP_FIELDS`、Source 账号 |

> 前三种来自原型（`proto:docs/007-architecture.md#Settings`）。`watchdog` 是我方扩展：原型未实现 Watchdog，但文章 6 节明确它可「在线修正主系统的行为，例如增删提示词、调整触发规则」。若不给它独立 origin，要么它借用 `tool` 被拒（37 篇 2.4 要求显式人工请求），要么借用 `panel` 绕过了「高危配置只有人能改」的防线。

**`watchdog` 的额外约束**：

| 约束 | 说明 |
|---|---|
| 修改必须记录原因 | 版本历史中 `origin: 'watchdog'` 的条目附带 Watchdog 的巡检结论摘要 |
| 修改后通知人 | 不阻塞，但在面板 Overview 显示一条「Watchdog 修改了 X」的 notice |
| 可被关闭 | 设置项 `watchdog.canEditSettings`（默认 `false`）；L4 级介入需人显式开启（14 篇 2.5） |
| 回滚路径 | 版本不可变，人可在 Settings 历史中一键回退到 Watchdog 修改前的版本 |

出处：`proto:docs/007-architecture.md#Settings`：

> Only `panel` can change the execution environment or fields listed in `SETUP_FIELDS`.

**为什么**：

执行环境（工单目录、prepare 命令、禁用命令）是**高危配置**：

- 改错会导致所有工单在错误环境下执行
- 模型（tool / watchdog）可能被注入影响
- 所以只有人能改

### 2.3 保存后立即生效（无需重启）

```ts
// 面板保存的执行环境配置
Changes apply without restart.
```

出处：`proto:docs/006-deployment.md#Machine configuration`。

**例外**：`stateDir` 不可在面板改（需要重启，且涉及数据迁移）。

### 2.4 结构化 diff（第 9 类信息：这个版本改了什么）

```ts
export type SettingsChangeCode =
  | 'ruleAdded' | 'ruleRenamed' | 'ruleInstruction' | 'ruleEnabled' | 'ruleDisabled' | 'ruleRemoved'
  | 'sourceEnabled' | 'sourceDisabled' | 'sourceField'
  | 'sourceRowsAdded' | 'sourceRowsRemoved' | 'sourceRowsChanged'
  | 'sourceAdmission'
  | 'mode' | 'timeout' | 'evalModel' | 'executorModel' | 'maxWorkers'
  | 'paused' | 'resumed'
  | 'executionDirectory' | 'prepareCommand' | 'blockedCommands'
  | 'watchdogEdited'   // 我方扩展：仅 origin: 'watchdog'
```

出处：`proto:src/app/settings-history.ts#L9-L11`（原型 22 种）+ 我方扩展 1 种。

**23 种变更码**，覆盖：

| 类别 | 变更码 |
|---|---|
| 规则 | 新增/改名/改指令/启用/禁用/删除 |
| Source | 启用/禁用/字段/行增删改/准入表 |
| Eval | 模式/超时/评估模型 |
| 执行 | worker 模型/并发数/目录/prepare/禁用命令 |
| 全局 | 暂停/恢复 |
| Watchdog | `watchdogEdited`（修改了 prompts 或准入规则） |

**为什么穷举**：面板要用人话显示「这次改了什么」，而不是「某字段从 X 变成 Y」。

### 2.5 行级 diff 的智能处理

```ts
if (field.type === 'rows') {
  const rowKey = field.columns[0]!.key              // 用第一列做键
  // 优先用第二列（人类可读标签）命名变化行
  const label = (row, item) => String((field.columns[1] && row?.[field.columns[1].key]) || item)
  const added = ...    // 新增的行
  const removed = ...  // 删除的行
  const changed = ...  // 修改的行
}
```

出处：`proto:src/app/settings-history.ts#L25-L36`。

**三个智能点**：

1. **用第一列做行键**：稳定识别「同一行」
2. **用第二列做显示名**：人不关心内部 id，关心可读名
3. **区分增/删/改**：三种变更分别报，而不是笼统「列表变了」

### 2.6 提示词版本的额外语义

提示词的版本化比设置的更严格（见 [13-sessions-prompts.md](13-sessions-prompts.md)）：

| 特性 | 设置 | 提示词 |
|---|---|---|
| 保存不唤醒 Session | — | **明确保证** |
| Session 每次请求读最新 | 否 | **是** |
| 记录 Session 用过的版本 | 否 | **是**（`mayRead` 限定） |
| 覆盖记录 base | 否 | **是** |

## 3. 为什么这样设计

### 3.1 为什么版本不可变

如果版本可原地修改：

- 无法回答「三天前那次改动改了什么」
- 无法回滚
- 无法判断「某个工单是在哪个配置下被创建」

不可变后，每个工单的 Mandate 记录的 Policy 版本始终可查。

### 3.2 为什么 Policy 变化不立即吊销 Mandate

见 [03-policy-gate.md](03-policy-gate.md) 3.4 节。核心：半成品工作比过期授权更糟。

版本化的作用是「记录并通知」，不是「立即执行」。

### 3.3 为什么执行环境只有人能改

如果模型能改 prepare 命令，那么：

- 模型被注入 → 改成恶意命令 → 所有工单执行它
- 模型误解 → 改错配置 → 全部工单失败

执行环境是「一次配置、影响全部后续」的高危项，必须由人把关。

### 3.4 为什么 diff 要穷举变更码

如果只显示「字段 a: 5 → 10」，人不知道这意味着什么。

显示「并发数从 5 改为 10」才有意义。穷举变更码是把这个映射预置好。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 不覆盖他人改动 | 乐观锁 |
| 改动可追溯 | 不可变版本 + 前驱链 |
| 高危项受人控 | origin 四分 |
| 改动可读 | 结构化 diff + 人类可读标签 |
| 立即可生效 | 无需重启（stateDir 除外） |
| Policy 可审计 | 每个 Mandate 记录版本 |

## 5. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| 设置版本化 | 有 `settingsRpc` + `blockRevision` | **复用**，补版本历史 |
| 乐观锁 | 有 `blockRevision` 概念 | **复用** |
| origin 三分（原型）+ watchdog（我方扩展） | 无 | **新增**：区分面板/工具/同步/Watchdog |
| 结构化 diff | 无 | **新增** 23 种变更码 |
| 行级 diff | 无 | **新增** |
| 提示词版本 | omp 搬运已实现版本化 | **复用** |

**Yuna 关键风险**：project_memory 记录「Provider runtime synchronization must include `reconcileDefaultModelToStoreDefault()`」——存在**自动校正配置**的后台逻辑。新增的设置版本化必须与这类自动校正协调，否则会出现「人保存了 A，后台自动改回 B，版本记录混乱」。

**建议**：自动校正也应走 `save(origin: 'sync')` 路径，纳入版本记录。

## 6. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 版本可变性 | 不可变 | 原地修改 | 可追溯、可回滚、可审计 |
| 并发控制 | 乐观锁 | 悲观锁 | 面板场景冲突少，无需锁页面 |
| 执行环境权限 | 仅 panel | tool 也可改 | 防止注入导致全局风险 |
| diff 粒度 | 23 种变更码 | 通用字段 diff | 人需要语义化的"改了什么" |
| Watchdog 权限 | 独立 origin | 借用 tool 或 panel | 借 tool 被拒，借 panel 绕过防线 |
| 自动校正 | 也走 save | 直接改内部状态 | 纳入版本记录，避免混乱 |
