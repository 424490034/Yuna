# 23 角色模型分档

> 覆盖 solution.md：7.4 模型档位配置
> 原型依据：`proto:src/app/role-models.ts`（全文 44 行）、`proto:src/policy.ts#L70-L71`、`proto:docs/006-deployment.md#Prerequisites`

## 1. 采用什么设计

**每个角色（Main / Executor）可配独立模型；未配置则回落 profile 默认模型；配置只在新建会话时注入，不污染全局默认。**

```ts
/** 单角色模型配置 */
const RoleModelSchema = z.object({
  provider: z.string().trim().min(1),
  model: z.string().trim().min(1),
  reasoningEffort: z.string().trim().min(1).optional(),
}).strict()
```

出处：`proto:src/policy.ts#L70-L71`。

## 2. 采用什么方案

### 2.1 注入时机：只在新会话首请求前

```ts
export async function initializeRoleModel(ctx, agent, model: RoleModel | null): Promise<void> {
  if (!model) return
  // 已有请求头或模型选择事件 → 不覆盖
  if (agent.session.requestHeader() ||
      agent.session.snapshotEvents().some(e => e.type === 'model/selection')) return

  const selected = await resolveRoleModel(ctx, model)
  // 关键：不走 selectModel（会改全局默认），直接 append 选择事件
  agent.session.append('model/selection', selected)
  ...
}
```

出处：`proto:src/app/role-models.ts#L15-L20`。

**三个判断**：

| 条件 | 含义 |
|---|---|
| `!model` | 未配置 → 什么都不做，用 profile 默认 |
| 已有请求头 | 会话已开始过 → 不覆盖 |
| 已有模型选择事件 | 用户或系统已选过 → 不覆盖 |

### 2.2 为什么不能调 `selectModel`

```ts
// 原型注释原文
// Avoid selectModel because it mutates the global DSH default;
// inject the selection for the initial request only.
```

出处：`proto:src/app/role-models.ts#L19`。

**全局污染问题**：`selectModel` 会改变 profile 级的默认模型。如果 Main Session 设了轻量模型后调 `selectModel`，用户自己新开的会话也会变成轻量模型——这是不可接受的副作用。

### 2.3 只影响「初始请求」的实现

```ts
let initial = true
agent.ctx.effect(() => {
  const disposers = [
    // ① 组装系统提示词时，若还是初始阶段，注入 provider/model 变量
    agent.ctx.on('system-prompt/assemble', async (_a, _c, next) => {
      const selection = initial ? selected : undefined
      const result = await next()
      assembled = selection
      return selection ? { ...result, variables: { ...result.variables,
        provider: selection.provider, model: selection.model } } : result
    }, { prepend: true }),

    // ② 请求发出前，替换请求的模型
    agent.ctx.on('agent/request', async (_p, next) => {
      const result = await next()
      if (!assembled) return result
      const { reasoningEffort: _inherited, ...rest } = result
      return { ...rest, ...assembled }
    }, { prepend: true }),

    // ③ 一旦出现请求头或模型选择事件，关闭注入
    ctx.on('session/event', (session, event) => {
      if (session === agent.session &&
          (event.type === 'request/header' || event.type === 'model/selection')) initial = false
    }),
  ]
  return () => disposers.forEach(dispose => dispose())
})
```

出处：`proto:src/app/role-models.ts#L21-L42`。

**三段配合的效果**：

```
新会话创建
  → initial = true
  → 首请求：注入配置的模型
  → 请求发出（产生 request/header 事件）
  → initial = false
  → 后续请求：不注入，用会话当前的模型选择
```

这样用户如果在会话里手动切了模型，后续不会被强制改回。

### 2.4 两类角色的默认倾向

文章 2.1 / 2.2 节的判断：

| 角色 | 模型倾向 | 文章依据 |
|---|---|---|
| **Main Session**（Router） | 可较轻量 | 「Router 层的任务常常没有想象中复杂，使用较轻量的模型往往就能兼顾速度与效果」 |
| **Executor**（Worker） | 最强 | 「Worker Session 直接决定任务结果与代码质量，通常需要配置能力最强的模型」 |

**但原型两者都可配置**，没有硬编码倾向。

### 2.5 与 solution.md 7.4 的差异（重要修正）

solution.md 设计的是：

```ts
interface SuperAgentModelPolicy {
  enabled: boolean;                                    // 是否启用分档
  router: SuperAgentRoleModelBinding;
  worker: SuperAgentRoleModelBinding;
  watchdog: SuperAgentRoleModelBinding;
}
```

**原型没有 `enabled` 开关**。它的做法是：每个角色字段可空（`RoleModel | null`），空即回落默认。这是更简洁的设计：

| solution.md 方案 | 原型方案 |
|---|---|
| `enabled: false` 表示全部共用 | 每个角色字段为 `null` 即共用 |
| 需要额外的开关状态 | 无额外状态，空值即默认 |
| 可能出现「enabled=true 但三个都空」的无意义状态 | 不存在无意义状态 |

**建议采用原型方案**，修正 solution.md：

```ts
/** 角色模型配置（均可空；空表示用 profile 默认模型） */
interface RoleModelConfig {
  /** Main Session 模型 */
  orchestrator: RoleModel | null;
  /** Executor 模型 */
  worker: RoleModel | null;
  /** Watchdog 模型（本期未实现时保持 null） */
  watchdog: RoleModel | null;
}
```

## 3. 为什么这样设计

### 3.1 为什么不改全局默认

全局默认是用户的资产。插件改它，用户下次开新会话会发现模型不对，且不知道是谁改的。

「只在会话内注入」把影响限定在本插件的会话内。

### 3.2 为什么只影响初始请求

如果每次请求都注入配置的模型：
- 用户在会话里手动切模型会被立刻改回
- 无法临时用别的模型做对比

只在初始请求注入，等于「设定起点，之后交给人」。

### 3.3 为什么用 `append('model/selection')` 而非改配置

```ts
agent.session.append('model/selection', selected)
```

这是往会话事件流里追加一条「模型选择」记录。相比直接改会话对象属性：

- 与用户手动切模型走同一条路径（语义一致）
- 事件流里有记录，可追溯
- 不需要额外的状态存储

### 3.4 为什么 provider 与 model 一起配

只配 model 不够——不同 provider 的同名模型可能行为不同。一起配才能确定「实际调用的是哪个端点的哪个模型」。

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 不污染全局 | 只影响本插件会话 |
| 用户可覆盖 | 只在初始请求注入 |
| 语义一致 | 走模型选择事件流 |
| 简洁 | 空值即默认，无额外开关 |
| 成本可控 | Main 可用轻量模型省钱 |
| 质量保障 | Executor 可用最强模型 |

## 5. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| 角色模型配置 | `auxiliaryModelPolicy`（judge/auxiliary 两档可否用） | **新增** `superagentModelPolicy`（角色 → 具体模型），与前者正交 |
| 只在初始请求注入 | 有 `maxToolRounds` 等设置 | **新增** 注入逻辑 |
| 不改全局默认 | 模型解析走账户 store | **需谨慎**：确认现有解析链是否有全局写 |
| `reasoningEffort` | 有 `agent.maxToolRounds` 等 | **新增** |

**关键提醒**：project_memory 已记录「Provider runtime synchronization must include `reconcileDefaultModelToStoreDefault()` to auto-correct main model binding」——说明 Yuna 已有「自动校正主模型绑定」的机制。新增角色模型时**必须确认不会触发这个校正**，否则配置会被覆盖。

**建议**：角色模型配置存于独立设置键（如 `superagent.roleModels`），与主模型绑定完全分离，避免被 reconcile 逻辑扫到。

## 6. 配置界面（面板 Settings → Eval / Execution）

| 位置 | 配置项 | 说明 |
|---|---|---|
| Settings → Eval | Main Session 模型 | 「评估用」 |
| Settings → Execution | Executor 模型 | 「执行用」 |
| Settings → Deployment | （无） | 全局默认不在此改 |

出处：`proto:docs/005-panel.md#Settings groups`。

**为什么分两处**：模型是各自概念的属性，跟着概念走，而不是集中在一个「模型」页。

## 7. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 开关 | 无（空值即默认） | `enabled` 布尔 | 消除无意义状态 |
| 影响范围 | 只本插件会话 | 全局默认 | 不污染用户资产 |
| 注入时机 | 仅初始请求 | 每次请求 | 允许用户手动覆盖 |
| 实现方式 | append 模型选择事件 | 改会话属性 | 与手动切换同路径 |
| 配置粒度 | provider + model | 只 model | 同名模型跨端点行为不同 |
