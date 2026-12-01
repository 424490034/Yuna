# 16 部署与单实例

> 覆盖 solution.md：14.1 部署形态
> 原型依据：`proto:src/app/runtime.ts#L87-L95`、`proto:docs/006-deployment.md`、`proto:scripts/dsh-superagent`

## 1. 采用什么设计

**首期严格单实例：一个 StateDir、一把目录锁、一个进程。**

```
启动序列：
  1. mkdir(stateDir)
  2. lockSync(stateDir, { stale: 30_000 })   ← 拿不到即失败
  3. 打开 SQLite
  4. 构造各组件
  5. 启动 setup / passes / effects
```

出处：`proto:src/app/runtime.ts#L87-L95`。

## 2. 采用什么方案

### 2.1 目录锁的实现

```ts
mkdirSync(machine.stateDir, { recursive: true, mode: 0o700 })
const compromised = (error: Error) => {
  this.runtimeHealth.set({ state: 'error', detail: error.message })
  this.stopped.abort()   // 锁丢失 → 主动停止全部工作
}
const release = lockSync(machine.stateDir, { stale: 30_000, onCompromised: compromised })
```

出处：`proto:src/app/runtime.ts#L90-L94`。

**三个设计要点**：

| 要点 | 作用 |
|---|---|
| 先锁后开库 | 防止两个进程并发迁移或写库 |
| `stale: 30_000` | 崩溃残留的锁 30 秒后失效，避免永久死锁 |
| `onCompromised` | 锁**丢失**（不是从未获得）时主动中止全部工作 |

**为什么锁丢失要主动停止**：如果锁被别的进程抢走（如 stale 误判），两个进程会同时写库。此时立即停止比继续写更安全。

### 2.2 状态目录结构

```
<stateDir>/
  ├── orchestrator.sqlite     领域库（见 15-store.md）
  ├── <lock>                  目录锁
  ├── worker-bin/             命令 shim（gh-agent、lark-bot 等）
  ├── work/                   工单工作目录（默认）
  └── git 配置                 agent 身份的 git 设置
```

出处：`proto:docs/006-deployment.md#Machine configuration`。

### 2.3 部署形态：独立 profile

原型要求在 DeepSeek Harness 中用**独立 profile**（`superagent`）：

> Keep it separate from the profile you work in: the plugin changes process-wide `PATH` and git settings, and its process needs independent restarts and upgrades.

出处：`proto:docs/006-deployment.md#What runs`。

**为什么必须独立**：插件会改进程级 `PATH` 与 git 配置。如果和人自己工作的 profile 共用，会污染人的开发环境。

### 2.4 脚本层面的重复实例防护

`scripts/dsh-superagent` 的行为：

| 命令 | 行为 |
|---|---|
| `start` | 在 tmux 中运行；**拒绝重复实例**（含脚本外启动的）；等最多 1 分钟就绪 |
| `stop` | 优雅关闭，最多等 5 分钟 Executor；**从不 force-kill** |
| `status` | 打印 pid、健康、setup 问题 |

退出码语义：

| 码 | 含义 |
|---|---|
| 0 | 正常运行 |
| 1 | 未运行 / 跑了两次 / 不响应 / runtime 报错；重启可能修复 |
| 2 | 在运行但某部件（Source、Policy sync）报错；重启不修复 |
| 3 | 在运行但等 setup；重启不修复 |

出处：`proto:docs/006-deployment.md#Start and stop`。

**为什么退出码要区分**：后续接自动化时，「重启能修」与「需人工」必须可区分。

## 3. 为什么这样设计

### 3.1 为什么不做多主机（首期）

`proto:docs/006-deployment.md` 的定位很清楚：**一个仓库、一个团队、一台机器**。

文章第 8.3 节把「多实例 / A2A」列为**开放问题**：

> 前文讨论的始终是单个 Super-agent 实例内部的设计……一旦组织内或组织间存在多个彼此隔离的实例……如何实现安全、可靠的 A2A 通信与协作，仍需进一步探索。

即：**连作者都认为这是未解决问题**。首期沿用单实例是稳妥的。

### 3.2 为什么用目录锁而非端口锁

| 方案 | 问题 |
|---|---|
| 端口锁 | 端口可配置，多实例可用不同端口绕过 |
| PID 文件 | 进程崩溃留残留；PID 可复用 |
| **目录锁** | 与状态强绑定——**写状态的唯一入口必须先拿锁** |

目录锁的语义最准确：**谁拥有状态目录，谁就有权写状态**。

### 3.3 为什么 stale 是 30 秒

太短：可能误判活进程为死锁，导致两个进程同时写。
太长：崩溃后要等很久才能重启。

30 秒是与「正常关停耗时」匹配的经验值。

### 3.4 为什么 stop 从不 force-kill

Executor 可能正在推代码、开 PR。强杀会留下不可逆的外部副作用（推到一半的分支）。

原型选择：等最多 5 分钟让它自己收尾；超时则报告但仍不强杀。

## 4. 多主机扩展预留（首期不实现）

solution.md 14.1 已确定留钩策略：

| 扩展点 | 首期 | 后续 |
|---|---|---|
| 部署形态 | `SuperAgentDeployment = 'standalone'`（枚举） | 加 `'host'` / `'client'` |
| Ticket id | 生成函数**接受 `nodeId` 入参**，传固定值 | 传真实 nodeId |
| threadKey | 推导函数**接受 `nodeId` 入参**，传固定值 | 传真实 nodeId |
| 订阅表 | `node_id` 列恒为 `'local'` | 加分区过滤 |
| Source 读位置 | 存于 StateDir | 各节点独立维护 |

**原则**：宁可显式分区，不做隐式路由。跨节点协同退化为「人」的角色（由人在两个界面间切换）。

## 5. 有何好处

| 好处 | 体现 |
|---|---|
| 零并发写风险 | 目录锁与状态强绑定 |
| 崩溃可恢复 | stale 超时自动释放 |
| 锁丢失安全 | 主动停止而非继续写 |
| 部署极简 | 单进程、单目录、单库 |
| 环境不污染 | 独立 profile |
| 关停温和 | 不强杀，避免外部副作用 |
| 扩展留钩 | `node_id` 预留，不需重构 |

## 6. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| `stateDir` 目录锁 | 无（Electron 单实例锁是进程级的） | **新增** `stateDir` 级目录锁 |
| 状态目录结构 | 有 `%APPDATA%\Yuna` / `C:\ProgramData\YuanPlatform` | **复用**，其中划出 superagent 子目录 |
| `onCompromised` 中止 | 无 | **新增** |
| 优雅关停等 Executor | 有窗口关闭流程 | **改造**：加「等工单收尾」 |
| 退出码语义 | 无 CLI | N/A（GUI 应用） |
| 独立 profile | 有 `%APPDATA%\Yuna-dev` 与生产隔离 | **复用**思路 |

**Yuna 特别注意**：Electron 已有单实例锁（`requestSingleInstanceLock`），但那是**进程级**的，不能防止「同一 stateDir 被不同 Electron 实例打开」。仍需 `stateDir` 级目录锁。

## 7. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 实例数 | 单实例 | 多主机对等 | 作者也列为开放问题，首期不冒险 |
| 锁类型 | 目录锁 | 端口锁 / PID 文件 | 与状态写入强绑定 |
| stale 时长 | 30 秒 | 更短 / 更长 | 匹配正常关停耗时 |
| 锁丢失处理 | 主动停止 | 继续运行 | 双写比停产更危险 |
| 关停方式 | 等待 | force-kill | 避免不可逆外部副作用 |
| 多主机 | 留钩不实现 | 首期实现 | 避免分布式一致性复杂度 |
