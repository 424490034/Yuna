# 阶段 1：Trigger 抽象 + 前端外壳

> **并行窗口 W1**：后端做 Trigger 收口，前端做外壳。二者零耦合。
> 设计依据：[design/02-intake.md](../design/02-intake.md)、[design/43-deterministic-ids.md](../design/43-deterministic-ids.md)、[design/19-panel-entry.md](../design/19-panel-entry.md)

## 1. 本阶段目标

| 泳道 | 目标 | 可验证结果 |
|---|---|---|
| **后端** | 所有入口先产 Trigger，行为不变 | 任一渠道消息 → Trigger 落库可查 |
| **前端** | Harness 窗口能打开、主题正确、路由可切换 | Dock 点击开窗，六页可切换（空壳） |

**关键约束**：本阶段后端**只收口不改行为**。现有链路继续工作，只是中间多了一层 Trigger。

## 2. 后端 WP 清单

### WP-B1.1 确定性 ID 与基础类型

| 项 | 内容 |
|---|---|
| 依赖 | 阶段 0 |
| 产出 | `superagent/idsCore.ts`、`superagent/modelCore.ts`、`idsCore.test.ts` |
| 实现 | `key()` 派生（SHA-256 前 32 位）；Trigger/ThreadRef/ActorRef 类型 |
| 验收 | ① `key('a','bc') !== key('ab','c')` 单测通过<br>② 同输入必得同 id |
| 参考 | [design/43](../design/43-deterministic-ids.md)、`proto:src/core/ids.ts` |

### WP-B1.2 SQLite 基础表与目录锁

| 项 | 内容 |
|---|---|
| 依赖 | WP-B1.1 |
| 产出 | `superagent/storeCore.ts`、`storeCore.test.ts` |
| 实现 | 复用 `node:sqlite`；建 `trigger_row` / `thread_row` 表（预留 `node_id` 列）；`stateDir` 目录锁 |
| 验收 | ① WAL 模式生效<br>② 第二个连接拿锁失败<br>③ 表结构含 `node_id` 默认 `'local'` |
| 参考 | [design/15](../design/15-store.md)、[design/16](../design/16-deployment.md) |

### WP-B1.3 实现 Intake 摄入与扇出

| 项 | 内容 |
|---|---|
| 依赖 | WP-B1.1、WP-B1.2 |
| 产出 | `superagent/intake.ts`、`intake.test.ts` |
| 实现 | 幂等检查 → SourceScope 过滤 → 存 Trigger → 记 correlation → 扇出 → 无主入队 |
| 验收 | ① `stored`/`duplicate`/`filtered` 三分支单测<br>② 扇出目标与 disposition 一致<br>③ 被过滤的 Trigger 也落库且记原因码 |
| 参考 | [design/02](../design/02-intake.md)、`proto:src/core/intake.ts` |

**关键实现细节**（照 design/02 2.3）：

```ts
// 恢复判定：只对人、非 context Thread 生效
const followed = !!thread.context?.includes(ticketId)
const resumes = trigger.human && ticket?.ended?.by !== 'human' && !followed
if (!ticket || (!liveTicket(ticket) && !resumes)) continue
```

### WP-B1.4 各入口改为产 Trigger

| 项 | 内容 |
|---|---|
| 依赖 | WP-B1.3 |
| 产出 | 改造 `ChannelTurnRunner`、`chatRpc` 入口、cron 任务 |
| 实现 | 构造 Trigger → 调 `intake.receive()` → 继续原路径 |
| 验收 | ① 四个入口（IM/IDE/cron/后台结算）回归通过<br>② 现有行为无变化<br>③ Trigger 可在 Store 查到 |
| 风险 | 现有链路行为变化 → 只加一层，不改原有分支 |

**本 WP 的红线**：不得删除原有代码路径，只能「先产 Trigger，再走原路」。阶段 3 才真正切换。

### WP-B1.5 Thread 键推导

| 项 | 内容 |
|---|---|
| 依赖 | WP-B1.1 |
| 产出 | `superagent/threadKeyCore.ts`、`threadKeyCore.test.ts` |
| 实现 | 按 design/02 6.2 规则推导各来源的 threadKey |
| 验收 | ① 六种来源全覆盖单测<br>② 同对象重启后算出同 key |

**推导规则**：

| 来源 | 格式 |
|---|---|
| GitHub PR | `github:pr:<repo>:<number>` |
| GitHub Issue | `github:issue:<repo>:<number>` |
| IM 话题 | `channel:<type>:<account>:<chat>:<topic>` |
| IDE 会话 | `ide:thread:<threadId>` |
| cron | `cron:<taskId>` |
| CI | `ci:<repo>:<runId>` 或并入 PR |

## 3. 前端 WP 清单

### WP-F1.1 抽取主题初始化公共函数

| 项 | 内容 |
|---|---|
| 依赖 | 无（可最先做） |
| 产出 | `features/yuna/utils/themeBootstrap.ts`；改造 `ideEntry.tsx` |
| 实现 | 把 `ideEntry.tsx` 的初始化序列抽成函数：水合 → 快照 → 根属性 → `applyAppearanceSettingsToDom` |
| 验收 | ① IDE 窗口行为不变（回归）<br>② 明暗切换正常<br>③ 函数被 `ideEntry` 引用（grep 证据） |
| 参考 | [design/18](../design/18-panel-visual.md) |

**这是重构，不改行为**。目的是让 `harnessEntry` 复用同一序列，防漂移。

### WP-F1.2 Harness 页面入口（html + entry）

| 项 | 内容 |
|---|---|
| 依赖 | WP-F1.1 |
| 产出 | `packages/ide/harness.html`、`harnessEntry.tsx`、`vite.config.ts` 登记 |
| 实现 | 极简 html + 独立 entry；**不加载 monaco/xterm/antd-x** |
| 验收 | ① 窗口能打开<br>② 主题与 IDE 一致<br>③ 无白屏、无重依赖加载 |
| 参考 | [design/21](../design/21-yuna-frontend-mapping.md)、`proto:src/client/index.tsx` |

### WP-F1.3 主进程 surface 扩展

| 项 | 内容 |
|---|---|
| 依赖 | WP-F1.2 |
| 产出 | 改造 `yunaAppWindow.ts`、`asyncWindow/manage.ts`、`preload.ts` |
| 实现 | `YunaWindowSurface` 加 `'harness'`；`YunaWindowKind` 加 `'harness'`；单例复用 |
| 验收 | ① `surface=harness` 能开窗<br>② 重复点击聚焦不新建<br>③ `isEditorSurfaceWindow` 未受影响 |
| 参考 | [design/19](../design/19-panel-entry.md) 第 5 节 |

### WP-F1.4 Dock 入口并列

| 项 | 内容 |
|---|---|
| 依赖 | WP-F1.3 |
| 产出 | 改造 `dock.ts`（四处）、`useSystemStart.ts` |
| 实现 | `DockInitMenuNames.HarnessApp` + 名称 + 图标 + 选项 + 点击分支 |
| 验收 | ① Dock 中 Harness 与 IDE 并列<br>② 点击开窗<br>③ grep 确认 `openHarnessApp` 被调用 |
| 参考 | [design/19](../design/19-panel-entry.md) 2.1 |

### WP-F1.5 路由与六页空壳

| 项 | 内容 |
|---|---|
| 依赖 | WP-F1.2 |
| 产出 | `features/harness/index.tsx`、`pages/route.ts`、六个空页组件 |
| 实现 | 路由类型 + sessionStorage 记忆 + 六页切换（每页先渲染标题占位） |
| 验收 | ① 六个标签可切换<br>② 刷新后停留在原页<br>③ 每页有可见标题（非空白） |

**此 WP 不给 mock 数据**——只渲染静态结构，数据接入在阶段 3。

## 4. 阶段 1 集成点

| 检查 | 方式 | 通过标准 |
|---|---|---|
| I1 后端收口 | 发一条 IM 消息 | Store 中能查到对应 Trigger |
| I2 前端外壳 | Dock 点击 | 窗口打开 + 六页可切换 |
| I3 主题一致 | 切换明暗 | 两窗口同步变化 |
| I4 无回归 | 现有 IDE 全流程 | 功能正常 |

## 5. 阶段 1 DoD

- [ ] 五个后端 WP 完成，单测全绿
- [ ] 五个前端 WP 完成，壳可运行
- [ ] 四个入口回归通过（WP-B1.4）
- [ ] `pnpm run typecheck` / `rules:check` 零错误
- [ ] 前端无 mock 数据残留
