# 41 环境探测与命令 shim（Setup）

> 覆盖：部署账号探测、执行环境隔离、setup 就绪门
> 原型依据：`proto:src/app/setup.ts`、`proto:src/infra/environment.ts`、`proto:docs/006-deployment.md`

## 1. 采用什么设计

**Setup 用「以 worker 实际执行方式探测 CLI」来验证账号，再写出一套隔离的 git 配置与命令 shim；未就绪时整个编排停摆。**

```
启动
  │
  ▼
Setup.run(settings)
  ├─ 探测仓库（gh api repos/<owner/name>）
  ├─ 探测账号（gh api user --jq .login）
  ├─ 探测 Feishu bot（lark-cli 配置校验）
  ├─ 写 worker-bin/ 下的命令 shim
  └─ 写 agent 的 git 配置（独立于用户的）
  │
  ├─ 成功 → resolved 有值 → configured() = true
  └─ 失败 → problem 有值 → 编排停摆，等修复
```

## 2. 采用什么方案

### 2.1 关键设计：以 worker 的方式探测

原文（`proto:docs/007-architecture.md#Runtime`）：

> Resolves the repository and the accounts **by probing their CLIs the way worker shells run them**

**含义**：探测命令必须与 worker 实际执行命令时**走同一条路径**——

| 环节 | 要求 |
|---|---|
| PATH | 与 worker 相同（含 shim 目录） |
| 环境变量 | 与 worker 相同的 git 配置指向 |
| 工作目录 | 不影响（但需一致） |

**为什么**：如果宿主用干净 PATH 探测成功，但 worker 用 shim PATH 执行失败，就会出现「setup 说没问题，实际跑不了」。

### 2.2 PATH 的双向处理（最精妙的一处）

```ts
private readonly path: string
  = withoutDirectory(process.env.PATH ?? '', workerBin(host.machine.stateDir))
```

出处：`proto:src/app/setup.ts#L34`。

**含义**：Setup 自己调用 CLI 时，PATH 要**去掉** shim 目录。

**为什么**：

```
worker 的 PATH：.../worker-bin:$PATH
  └─ worker-bin/gh-agent 是一个包装脚本，指向独立的 git 配置

Setup 自己探测时：去掉 worker-bin
  └─ 用自己的 gh，避免「Setup 探测的是 shim 转发的那个」
```

但 `commandEnvironment` 又把它加回来给 worker 用：

```ts
get commandEnvironment() {
  return { ...this.variables, PATH: this.path }   // ← 这里给的是去掉 shim 的
}
```

**再仔细看**：`variables` 里含 `agentVariables(stateDir)`，它设置了指向 shim 的环境变量（如 `PATH` 的追加、git config 路径）。所以最终 `commandEnvironment` 是「基础 PATH + agent 变量」。

**这个双向处理的目的**：

| 调用方 | PATH | 原因 |
|---|---|---|
| 宿主自己的 CLI 调用 | 干净 | 用真实二进制 |
| worker 子进程 | 含 shim | 用隔离的账号/git 配置 |

### 2.3 隔离的 git 配置

```
stateDir/
  ├── gitconfig-agent      agent 的 git 配置（独立于用户的 ~/.gitconfig）
  └── worker-bin/
        ├── gh-agent       包装：GH_CONFIG_DIR=独立目录 exec gh "$@"
        └── lark-bot       包装：LARKSUITE_CLI_CONFIG_DIR=独立目录 exec lark-cli "$@"
```

出处：`proto:docs/006-deployment.md#Accounts`。

**为什么必须隔离**：

- Agent 用独立 GitHub 账号提交/开 PR
- 如果共用用户的 `gh` 配置，Agent 会以**用户身份**操作
- 独立配置后，Agent 的一切外部动作都可追溯到它自己的账号

### 2.4 只在 setup 字段变化时重跑

```ts
const setupFields = (settings: Settings) =>
  JSON.stringify(Object.entries(SETUP_FIELDS).map(([id, keys]) =>
    keys.map(key => settings.sources[id]?.config[key] ?? '')))

export const setupChanged = (before: Settings, after: Settings): boolean =>
  setupFields(before) !== setupFields(after)
```

出处：`proto:src/app/setup.ts#L16-L18`。

**`SETUP_FIELDS`**：列出「setup 会读取的源字段」（如 GitHub 的 repo 与 CLI 路径、Feishu 的 app id）。

**为什么**：修改一个**不影响 setup** 的字段（如轮询间隔）不应该触发重启重跑 setup。

### 2.5 setup 失败的结构化上报

```ts
export class Setup {
  private resolved?: Deployment
  problem?: SetupProblem
  feishuProblem?: SetupProblem

  async run(settings: Settings): Promise<boolean> {
    try { this.resolved = await this.resolve(settings); return true }
    catch (error) {
      if (!(error instanceof SetupError)) throw error     // ← 非 SetupError 直接抛
      this.problem = error.problem                        // ← SetupError 记录
      return false
    }
  }
}
```

出处：`proto:src/app/setup.ts#L25-L52`。

**两类错误的区别**：

| 类型 | 处理 |
|---|---|
| `SetupError` | 记录到 `problem`，返回 false（可修复的配置问题） |
| 其它 Error | 直接抛出（程序 bug，不应吞掉） |

**为什么区分**：`SetupError` 是「用户能修的问题」（账号没配、仓库不存在）；其它错误是「程序 bug」，必须暴露。

### 2.6 Feishu 失败只暂停 Feishu

```ts
problem?: SetupProblem
feishuProblem?: SetupProblem    // ← 独立
```

出处：`proto:src/app/setup.ts#L26-L27`。

对应原型文档（`proto:docs/006-deployment.md`）：

> A failed Feishu bot check pauses only the Feishu Source; other setup problems halt the entire service.

**为什么分开**：

- GitHub 失败 → 整个服务无法工作（没有仓库就没有工作对象）
- Feishu 失败 → 只是聊天渠道不可用，GitHub 流程照常

### 2.7 重启延到下一宏任务

```ts
restart(): void { setTimeout(this.host.restart, 0) }
```

出处：`proto:src/app/setup.ts#L59`。

**为什么**：如果当前是 HTTP 请求触发的重启，直接重启会切断响应。延到下一宏任务后，调用方先收到响应。

### 2.8 就绪门：未配置时不跑 pass

```ts
// passes.ts
if (!this.host.configured() || this.host.closing()) return
```

出处：`proto:src/app/passes.ts#L58`。

**为什么**：setup 未完成意味着命令 shim 未写、环境变量未注册、账号未验证。此时派发必然失败。

## 3. 为什么这样设计

### 3.1 为什么探测要「像 worker 一样」

见 2.1。核心：**探测的路径必须与实际执行路径一致**，否则会「探测通过但执行失败」。

### 3.2 为什么必须隔离 git 配置

如果 Agent 复用用户的 git 配置：

- 提交会显示为用户本人
- 推送用用户的凭据
- **无法区分「人做的」与「Agent 做的」**

隔离后，每次提交都能追溯到 Agent 账号。

### 3.3 为什么 setup 失败要停摆而非降级

如果 setup 失败还继续跑：

- 会在没有正确账号的情况下尝试操作
- 可能用错误身份提交
- 产生混乱的提交历史

停摆 + 明确错误提示，是更安全的选择。

### 3.4 为什么 Feishu 可以单独暂停

GitHub 与 Feishu 是独立的 Source。一个不可用不影响另一个的工作流：

- GitHub 失败 → 无工作对象
- Feishu 失败 → 无聊天渠道，但 GitHub 的 PR 流程仍可进行

## 4. 有何好处

| 好处 | 体现 |
|---|---|
| 探测真实 | 以 worker 路径探测 |
| 身份可追溯 | 独立 git 配置与 shim |
| 不误重启 | 只在 setup 字段变化时重跑 |
| 错误分类 | SetupError 可修，其它是 bug |
| 部分降级 | Feishu 失败不影响 GitHub |
| 响应不被切断 | 重启延到下一宏任务 |

## 5. Yuna 落点

| 原型机制 | Yuna 现状 | 改造 |
|---|---|---|
| CLI 探测 | 有 `mise` / `getLatestVersion` 探测 | **复用**思路 |
| 命令 shim | 有 `mise shim` 机制 | **改造**：新增 worker-bin 隔离目录 |
| 隔离 git 配置 | 无 | **新增** |
| `SETUP_FIELDS` 变更检测 | 无 | **新增** |
| SetupError vs Error | 无区分 | **新增** |
| 分源暂停 | 无 | **新增** |
| 就绪门 | 无 | **新增** |

**Yuna 已有资产**：project_memory 记录「mise npm shell-out 安装布局」与「CodeCliToolPreset.requiredPeer 机制」——这些都是 CLI 探测的现成经验，可直接复用探测逻辑。

**Yuna 关键风险**：project_memory 记录「DSH 子进程 env 必须是最小 env（对齐 cherry）：全量继承会带入宿主污染变量（如 `ICUBE_PROXY_HOST=127.0.0.1`），致 agent-loop 在 LLM 请求前静默挂起」。**新增的 setup 环境变量必须遵循最小 env 原则**，不能全量继承 `process.env`。

## 6. 关键取舍记录

| 取舍 | 选择 | 放弃 | 理由 |
|---|---|---|---|
| 探测路径 | 与 worker 一致 | 宿主干净环境 | 避免探测通过但执行失败 |
| git 配置 | 隔离 | 复用用户 | 身份可追溯 |
| setup 失败 | 停摆 | 降级继续 | 避免错误身份操作 |
| Feishu 失败 | 只暂停 Feishu | 全停 | 两源独立 |
| 重启时机 | 下一宏任务 | 立即 | 响应先送达 |
| setup 重跑 | 仅字段变化 | 每次保存都跑 | 避免无谓重启 |
