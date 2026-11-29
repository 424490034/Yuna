# 27 链路：面板一次点击的完整前后端

> 覆盖：从界面点击 → HTTP → Engine → 响应 → 界面更新
> 原型依据：`proto:src/client/provider.tsx`、`proto:src/client/api.ts`、`proto:src/app/http.ts`、`proto:src/app/api.ts`

## 1. 采用什么设计

**面板是纯读取 + 命令式动作的同源 HTTP 客户端，5 秒轮询；每个动作有防重入、忙碌态、错误归一。**

```
┌──────────────────────────────────────────────────────┐
│ 面板（React）                                          │
│  ├─ PanelProvider：轮询 GET state（5s）+ 重启检测       │
│  ├─ usePoll：各页独立轮询自己的数据                     │
│  ├─ useAction：动作防重入 + busy + 错误 toast           │
│  └─ call()：拼 URL + 打标头 + 解析错误                  │
└──────────────────────┬───────────────────────────────┘
                       │ POST /orchestrator/api/tickets/:id/stop
                       │ header: x-orchestrator-request: 1
┌──────────────────────▼───────────────────────────────┐
│ http.ts：路由表（字符串键 → handler）                  │
│  'POST tickets/:id/stop' → engine.stopTicket(id)      │
└──────────────────────┬───────────────────────────────┘
                       │
┌──────────────────────▼───────────────────────────────┐
│ Engine（全同步）→ 入队 Effects → 返回 { stopped: true } │
└──────────────────────────────────────────────────────┘
```

## 2. 采用什么方案

### 2.1 API 契约是「类型即路由」

```ts
export interface Api {
  'GET state': { response: StateView }
  'GET overview': { response: OverviewView }
  'GET tickets': { query?: Paged & { state?: TicketFilter }; response: TicketListView }
  'GET tickets/:id': { response: TicketPageView }
  'POST tickets/:id/retry': { response: { retried: true } }
  'POST tickets/:id/stop': { response: { stopped: true } }
  'POST executor/pause': { body: { paused: boolean }; response: { paused: boolean } }
  'POST threads/:key/unsubscribe': { response: { removed: boolean; thread: string; context_delivery: Delivery } }
  'POST triggers/:id/requeue': { response: { queued: boolean } }
  ...
}
```

出处：`proto:src/app/api.ts#L20-L46`。

**关键设计**：键名是 `"METHOD path"`，路径里的 `:id` 自动解析为参数类型。

```ts
type Path<K> = K extends `${string} ${infer P}` ? P : never
type Params<P> = P extends `${string}:${infer Name}/${infer Rest}`
  ? Record<Name, string> & Params<Rest>
  : P extends `${string}:${infer Name}` ? Record<Name, string> : unknown
```

出处：`proto:src/app/api.ts#L47-L50`。

**为什么这样做**：

- 面板与宿主共用同一份类型定义，**不会漂移**
- 新增路由只改一处，编译期自动发现不匹配
- 面板只 `import type`，不打包宿主代码（`api.ts` 首行注释明确）

### 2.2 面板调用链

```ts
async function api<T>(messages: ApiMessages, path: string, method: string, body?: unknown): Promise<T> {
  try {
    response = await fetch(`/orchestrator/api/${path}`, {
      method,
      ...json,
      headers: { 'x-orchestrator-request': '1', ...json.headers },
    })
  } catch {
    throw new ApiError(messages.offline, 0, { unreachable: true })
  }
  ...
}
```

出处：`proto:src/client/api.ts#L33-L43`。

**三个要点**：

| 要点 | 作用 |
|---|---|
| `x-orchestrator-request: 1` 标头 | 宿主据此判定「来自本面板」，拒绝跨站请求 |
| 网络异常 → `unreachable: true` | 区分「主机没响应」与「记录不存在」 |
| 空响应体容错 | 宿主重启期间路由未挂载，返回空 404 |

### 2.3 错误分类（四类，处理不同）

```ts
export class ApiError extends Error {
  get issues() { return this.details.issues ?? [] }
  /** 宿主确认记录不存在（非不可达） */
  get missing() { return this.status === 404 && !this.details.unreachable }
}
```

出处：`proto:src/client/api.ts#L16-L24`。

| 类型 | 判定 | 界面行为 |
|---|---|---|
| **不可达** | `unreachable: true` | 显示「主机未运行」，**不把 404 当"记录不存在"** |
| **记录不存在** | `404 && !unreachable` | 显示「已被删除」，返回列表 |
| **校验失败** | `issues[]` 非空 | 字段级错误提示 |
| **用户拒绝** | `code` 匹配 `USER_ERRORS` | 用本地化文案展示原因 |

**为什么必须区分 `unreachable`**：宿主重启期间路由会短暂消失，返回 404。如果误判为「记录不存在」，用户会以为工单被删了。

### 2.4 动作执行：防重入 + 忙碌 + 自动重载

```ts
export function useAction<A extends unknown[]>(action: (...args: A) => Promise<unknown>,
  { reload }: { reload?: () => Promise<unknown> } = {}) {
  const { notify } = usePanel()
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const run = async (...args: A): Promise<boolean> => {
    if (running.current) return false        // 重入保护
    running.current = true
    setBusy(true)
    try { await action(...args); await reload?.(); return true }
    catch (failure) { notify(errorText(failure)); return false }
    finally { running.current = false; setBusy(false) }
  }
  return { run, busy }
}
```

出处：`proto:src/client/provider.tsx#L42-L56`。

**四个保证**：

| 保证 | 实现 |
|---|---|
| 不重复提交 | `running.current` 引用锁（比 state 更即时） |
| 用户感知 | `busy` 驱动按钮 loading |
| 成功后刷新 | `reload?.()` |
| 失败不静默 | `notify(errorText(failure))` → toast |

**与 Yuna 项目规则的对应**：项目要求「任何发起后端请求的交互元素，在请求完成前必须让用户感知到操作正在执行」。`useAction` 正是这个要求的实现范式。

### 2.5 轮询策略

```ts
export function PanelProvider({ t, interval = 5000, ... })
```

出处：`proto:src/client/provider.tsx#L74`。

| 层级 | 轮询内容 | 间隔 |
|---|---|---|
| PanelProvider | `GET state`（全局状态 + setup + running 数） | 5 秒 |
| 各页面 | 自己的列表/详情（`usePoll`） | 5 秒（继承） |

**为什么是 5 秒**：

- 面板是「运维监督」用途，不需要毫秒级实时
- 5 秒足够让人感觉「及时」
- 相比 WebSocket：零连接管理、零重连逻辑、天然幂等

### 2.6 重启检测

```ts
/** 每次 dsh-superagent 从重启中恢复时递增，依赖视图据此重新拉取 */
restarts: number
```

出处：`proto:src/client/provider.tsx#L26-L27`。

**机制**：PanelProvider 轮询 `GET state`，其中的 `masterId` 若变化说明发生了重启（新进程重新生成）。`restarts` 递增后，所有依赖它的视图自动重拉。

**为什么需要**：宿主重启后内存状态全部重建，面板的旧数据可能失效（如指向已不存在的工单）。

### 2.7 宿主侧路由表

```ts
'GET state': () => stateView(runtime),
'GET overview': () => overview(views(runtime), runtime.health, policyVersion(store.settings()), ...),
'GET tickets': ({ query }) => ...,
'POST tickets/:id/retry': ({ params }) => { const id = ticket(params.id); runtime.engine.retryTicket(id); return { retried: true } },
'POST tickets/:id/stop': ({ params }) => { const id = ticket(params.id); runtime.engine.stopTicket(id); return { stopped: true } },
'POST executor/pause': async ({ body }) => runtime.settings.pause(z.object({ paused: z.boolean() }).parse(await body()).paused, 'panel'),
```

出处：`proto:src/app/http.ts#L156-L212`。

**共同模式**：

```ts
// 每个 handler 三步：解析参数 → 调 Engine → 返回最小响应
({ params }) => {
  const id = ticket(params.id)          // ① 解析 + 存在性校验
  runtime.engine.stopTicket(id)         // ② 调 Engine（同步）
  return { stopped: true }              // ③ 最小响应
}
```

**关键**：handler **不等待**后续异步工作。`stopTicket` 只改状态 + 入队 stop effect；真正的「停 worker」在提交后由 Effects 执行。

### 2.8 路由注册

```ts
ctx.webServer.register({ kind: 'prefix', path: '/orchestrator', handler: async (req, res) => { ... } })
```

出处：`proto:src/app/http.ts#L234`。

前缀 `/orchestrator`，面板请求 `/orchestrator/api/...`。

## 3. 一次「停止工单」的完整时序

```
t0  人点击「Stop」按钮
    ↓
t1  useAction.run(() => call('POST tickets/:id/stop'))
    → running.current = true, busy = true（按钮转圈）
    ↓
t2  fetch POST /orchestrator/api/tickets/T-001/stop
    headers: { 'x-orchestrator-request': '1' }
    ↓
t3  http.ts 匹配 'POST tickets/:id/stop'
    → ticket('T-001') 校验存在
    → engine.stopTicket('T-001')
        ├─ 改 Ticket.ended = { by: 'human', ... }
        ├─ 撤回 Mandate
        ├─ 入队 effect: launch 的取消
        └─ emit 'ticket.ended'
    → 返回 { stopped: true }
    ↓
t4  面板收到响应 → await reload() → 重拉工单列表
    ↓
t5  busy = false（按钮恢复）
    ↓
t6  Effects 提交后执行：真正停掉 worker（kill shell jobs / 释放子代理）
    ↓
t7  下一轮轮询（≤5s）拿到 updated 数据 → 界面阶段变为 ended
```

**关键观察**：

- t3 的事务是**同步完成**的（毫秒级）
- t6 的停 worker 是**异步**的，但人不需要等它
- t7 界面更新依赖轮询，最长 5 秒延迟

**为什么可以接受 5 秒延迟**：t4 的 `reload()` 已经在 t3 返回后立即重拉，所以实际延迟是「一个 HTTP 往返」，通常几十毫秒。5 秒轮询只是兜底（捕捉别的用户/进程造成的变化）。

## 4. 为什么这样设计

### 4.1 为什么不用 WebSocket 推送

| 维度 | 5 秒轮询 | WebSocket |
|---|---|---|
| 实现复杂度 | 低 | 高（连接管理、重连、心跳） |
| 断线恢复 | 天然 | 需额外逻辑 |
| 实时性 | 5 秒 | 毫秒 |
| 服务端压力 | 每客户端 5 秒一次查询 | 长连接 |

**判断依据**：面板是「监督」用途，人看的时候才需要数据，不在看的时候 5 秒一次也无谓。5 秒的实时性对「监督」足够。

### 4.2 为什么动作不等异步完成

如果 `stop` 要等到 worker 真停：

- HTTP 请求可能持续数十秒（等 worker 收尾）
- 用户看到一个转圈 30 秒，不知道发生了什么
- 网络超时风险高

改为「只改状态，异步停」后：响应即时，状态先变（界面立刻显示 ending/ended），实际清理在后台完成。

**代价**：存在短暂窗口「界面显示已结束，但 worker 还在跑」。原型的处理是 `stop` 走 `afterCommit`，保证只在事务提交后才真正停。

### 4.3 为什么错误要分四类

如果所有错误都显示「操作失败」：

- 用户不知道是自己填错了、还是服务挂了、还是记录没了
- 无法采取正确的下一步动作

四类分法让每种情况都有**明确的下一步**。

### 4.4 为什么用 `x-orchestrator-request` 标头

CSRF 防护。面板与宿主同源，但标头可以区分「面板发起的请求」与「其它页面伪造的请求」。

## 5. 有何好处

| 好处 | 体现 |
|---|---|
| 契约不漂移 | 类型即路由，面板与宿主共用 |
| 错误可行动 | 四类错误各有明确下一步 |
| 不重复提交 | 引用锁防重入 |
| 响应即时 | 只改状态，异步清理 |
| 重启可恢复 | restarts 计数触发全量重拉 |
| 实现简单 | 无 WebSocket 复杂度 |

## 6. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| 类型即路由契约 | 有 `NodeIPCServerUrl` 枚举 + LogicStrategyPattern | **改造**：新增 superagent 路由组，保持枚举风格 |
| `useAction` 防重入 | 有 `useRequest` hook | **改造**：加防重入与 busy 态（项目规则已要求 loading） |
| 5 秒轮询 | 有 `useRequest` / `usePageRequest` | **新增** `usePoll`（或复用 useRequest 加定时） |
| 四类错误分类 | axios 拦截器 | **扩展**：加 `unreachable` / `missing` 判定 |
| restarts 重启检测 | 无 | **新增** |
| 同源标头 | 有 nodeServer 鉴权 | **复用** |

**Yuna 实现要点**：

1. 项目规则要求「渲染层 axios 强制用 `useRequest`，分页用 `usePageRequest`」。新面板必须遵守，不能直接用 fetch。
2. 项目规则要求「所有 Modal.confirm 及自定义 Modal 必须挂到当前窗口容器」。面板的确认弹窗（如停止工单）必须遵守。
3. 项目规则要求「与后端通信的按钮必须 loading」。`useAction` 的 busy 态正是此要求的实现。

## 7. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 实时性 | 5 秒轮询 | WebSocket | 监督用途足够，零连接管理 |
| 动作响应 | 只改状态即返回 | 等异步完成 | 避免长等待与超时 |
| 错误处理 | 四类分法 | 统一「失败」 | 每类有明确下一步 |
| 契约维护 | 单一类型定义 | 前后端各写 | 防漂移 |
| 重启检测 | masterId 变化 | 心跳失败判定 | 更准确（重启≠短暂不可达） |
