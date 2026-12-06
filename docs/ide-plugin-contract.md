# IDE 插件契约（外部插件 → 宿主聚合口）

> 适用范围：M1 内核（cordis 运行时 + 贡献聚合）。
> 本契约只描述"插件提供什么形状的产物，宿主如何消费"，不包含 IDE 内置插件的源码。

## 1. 设计原则

1. **插件源码在 IDE 仓库之外**：IDE 只负责加载与适配，不 vendor 任何第三方插件代码。
2. **只读转换**：清单转换器只读源文件，绝不改写插件依赖与声明（重转可复现）。
3. **失败隔离**：单个插件加载失败/贡献非法，只影响自身，不阻断宿主与其他插件。
4. **非默认注入**：工作流类插件启用只注册惰性能力，真正注入由门控层在激活时放行。

## 2. 四种可识别格式

| 格式 | 识别依据 | 入口模块 |
|---|---|---|
| `dsh-bundle`（清单式） | `package.json` 的 `dsh.bundle.patch` → `cordis.patch.yml` | patch 首个 `insert[].name` |
| `dsh-bundle`（cordis 包） | `package.json` 声明 `@deepseek-ai/cordis` 对等依赖且有 `main` | `package.json.main` |
| `claude-plugin` | `.claude-plugin/plugin.json` 或根 `plugin.json` / `.omp-plugin/plugin.json` | 无（纯资源） |
| `skills-only` | 无清单，但有 `skills/<slug>/SKILL.md` | 无（纯资源） |

> **cordis 包形态说明**：官方能力插件（工具/命令/技能发布包）普遍不带 `plugin.json` 与 `cordis.patch.yml`，
> 只声明 `peerDependencies['@deepseek-ai/cordis']` 与 `main`。这类包按上式识别为 `dsh-bundle`，
> 无需为发布另加清单文件。

### 2.1 最小 bundle 示例

```json
{
  "name": "my-todo-plugin",
  "version": "0.1.0",
  "type": "module",
  "main": "lib/index.js",
  "dsh": { "bundle": { "patch": "cordis.patch.yml" } }
}
```

```yaml
# cordis.patch.yml
- insert:
    - name: ./lib/index.js
      config:
        allowParallelInProgress: false
```

```js
// lib/index.js —— cordis 插件形态
export const name = 'my-todo-plugin'
export const inject = ['tools']

export const Config = undefined // 可选：Schemastery schema

export function apply(ctx, config) {
  ctx.tools.register({
    name: 'todo_write',
    description: '记录完整任务清单',
    parameters: {
      type: 'object',
      properties: { todos: { type: 'array' } },
      required: ['todos'],
    },
    async execute(args) {
      return { todos: args.todos, counts: { pending: 0, inProgress: 0, completed: 0 } }
    },
  })
}
```

## 3. 插件可见的服务面（M1）

插件 `inject` 后可读写以下服务；服务统一按 **插件作用域** 归集贡献。

宿主在运行时启动时挂载以下**官方能力服务**（直接实例化官方公开包实现，不复制其逻辑）：

| 服务 | 官方实现 | 说明 |
|---|---|---|
| `ctx.invariants` | `@deepseek-ai/dsh-invariants` | 包级运行时不变量注册表（`register(packageName, installer)`） |
| `ctx.sessionProjections` | `@deepseek-ai/dsh-session-projection` | 会话投影注册表（`register({key,stateSchema,init,apply,wire,stateVersion})` / `stateOf` / `snapshot` / `onChanged`） |
| `ctx.systemPrompt` | `@deepseek-ai/dsh-system-prompt` | 系统提示词分节注册（`section` / `context` / `tools` / `variable` / `getSectionOrder`） |
| `ctx.fs` | `@deepseek-ai/dsh-fs-local` | 本地文件系统（`resolve` / 读写 / 编辑 / 观察） |
| `ctx.subprocess` | `@deepseek-ai/dsh-subprocess-local` | 本地子进程 |
| `ctx.shell` | Windows `dsh-pwsh-local` / 其他平台 `dsh-bash-local` | 命令执行后端（按平台选型） |
| `ctx.shellEnv` | `@deepseek-ai/dsh-shell-env` | 每次 shell 执行的受信 `DSH_*` 变量注册表 |

> 这些服务是生态插件的**激活门槛**：`inject` 声明了却未提供时，插件 fiber 不会进入 ACTIVE。
> `systemPrompt` 以「不注入内建身份段与运行时快照段」配置构造，插件注册的段落并入宿主 system 提示词静态段。

### 3.1 `ctx.tools`

| 方法 | 说明 |
|---|---|
| `register(definition, options?)` | 注册工具，返回 disposer；同插件同名重复注册报错 |
| `get(name)` / `executable(name)` | 读取定义；带 `when` 条件的工具在无条件上下文不可执行 |
| `definitions()` / `schemas()` | 列出定义 / 模型可见 schema（仅 name/description/parameters） |
| `restrict(filter)` | 临时收窄本插件可见范围，返回还原函数 |
| `resolve(context)` | 评估本步 `when` 条件，返回准入集合 |
| `guard(fn)` / `checkGuards(exec)` | 注册拒绝型守卫 / 依次检查并返回首个拒绝原因 |
| `setExecutor(executor)` / `execute(input)` | 注入执行器 / 委派批量派发 |

`definition` 字段：`name`（必填，`^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`）、`description`、`parameters`（JSON Schema object）、`execute(args, exec)`、`timeoutMs`。

**保留名**：`run_code` 不允许注册（PTC 传输占位）。

### 3.2 `ctx.commands`

| 方法 | 说明 |
|---|---|
| `register(definition)` | 注册命令（`name` 不带 `/`，归一为小写），返回 disposer |
| `list()` / `find(slash)` | 列出 / 查找本插件命令 |
| `execute(slash, args)` | 执行本插件命令 |

`definition` 字段：`name`、`title`、`description`、`body`（支持 `{{args}}`）、`prompt`（true 表示按提示词注入）、`execute(args, ctx)`（handler 型）。

### 3.3 `ctx.skills`

| 方法 | 说明 |
|---|---|
| `register(definition)` | 注册技能（`name` 归一为小写 slug） |
| `registerProvider(fn)` | 一次性提供多条技能，返回批量回收函数 |
| `list()` / `snapshot()` / `get(slug)` | 读取本插件技能 |

`definition` 字段：`name`、`title`、`description`、`content`、`rank`。
`rank` 常量：`RUNTIME = 250`、`BUNDLED = 600`；**同层先到者胜**，后到者只告警并返回 no-op disposer；低 rank（更优先）可覆盖高 rank。

### 3.4 `exec.agent.session`（DSH 会话兼容面）

DSH 生态插件常通过 `exec.agent.session.append(type, data)` 写事件溯源会话日志。IDE 的会话模型不是事件日志，因此宿主提供兼容层：

- 已知事件 `todo/write` → 投影为结构化任务清单文本（`[x]` / `[~]` / `[ ]`）
- 未知事件 → 按通用 JSON 投影（不静默丢弃）
- 投影结果经 IDE 既有「钩子附加上下文」管道，在下一 step 注入模型上下文
- 不同会话作用域（threadId）互不串扰；无活动会话时只记录不注入

同时提供插件 `exec` 面上的最小会话信息：

| 字段 | 说明 |
|---|---|
| `exec.signal` | 取消信号（宿主未传时给一个永不中止的信号，避免插件空引用） |
| `exec.agent.session.header.id` | 当前会话线程 id（无会话时缺省） |
| `exec.agent.session.header.cwd` | 当前会话工作区绝对路径（插件据此推断相对路径基准） |

插件无需改代码即可继续使用 `session.append`。

### 3.5 `Config`（Schemastery）

插件可导出 `Config`：

```ts
import Schema from '@deepseek-ai/schemastery'
export const Config = Schema.object({
  allowParallelInProgress: Schema.boolean().required().description('是否允许并行进行中'),
})
```

宿主据此：
1. `resolvePluginConfig` 校验原始配置并合并默认值（失败返回错误列表，不静默吞掉）；
2. `describePluginConfig` 生成表单字段元数据（type/title/default/description/required/enum/min/max，`hidden` 字段不渲染）；
3. `diffPluginConfig` 对比新旧配置，供热更链路判定是否需要重挂。

## 4. 贡献如何进入宿主

```
插件 apply(ctx)
  → ctx.tools/commands/skills.register(...)
  → cordis 贡献注册表（内存，含插件归属）
  → aggregateBridge 投影（gated 过滤）
  → PluginRuntimeState（宿主聚合口）
  → 宿主既有消费点：工具段 / 命令三源 / 技能合并
```

- **工具执行**：宿主调用 `executePluginTool` 时，`execution.kind === 'cordis'` 走主进程内直接调用，无子进程、无序列化损失。
- **参数校验**：宿主在进入插件执行前按 `inputSchema` 校验必填与顶层类型，失败直接返回错误，不调用插件。
- **卸载回收**：插件停用/卸载时按插件 id 回收其工具、命令、技能与全部贡献条目。

## 5. 门控投影（workflow 类插件）

工作流插件启用后**不能立即注入**。注册时携带门控标记：

```ts
// 仅当对应工作流激活时才对宿主可见
currentGate = { kind: 'workflow', id: 'idea' }
```

宿主读取聚合结果时按当前激活工作流过滤：

```ts
filterByGate(items, activeWorkflowId)
// activeWorkflowId 为 null → 仅返回无门控条目
// 否则返回无门控条目 + gate.id 匹配的条目
```

## 6. 约束清单

- 插件模块可以是 ESM 或 CJS；主进程原地加载（无子进程隔离）。
- 插件内 `ctx.set(key, value)` 前必须 `ctx.provide(key)`（cordis 语义）。
- 插件崩溃（`apply` 抛错 / 工具执行抛错）不得冒泡到宿主进程，由运行时记录并通过错误订阅上报。
- 插件不得占用保留名 `run_code`。
- 清单转换器**不改写** `package.json` 的任何字段。
- 插件入口必须是插件目录内的文件（`file://` 或绝对路径越界一律拒绝）；入口文件缺失时跳过运行时接入，仅保留磁盘贡献。
- cordis 插件包（无清单的 `package.json` 形态）要求 `main` 非空；无 `main` 时按纯资源包处理。

## 7. 插件 UI（client 声明）

插件可在清单里声明客户端入口，把 UI 挂到宿主固定扩展点（槽位），无需改动宿主页面代码：

```json
{
  "name": "my-panel-plugin",
  "version": "0.1.0",
  "client": {
    "entry": "dist/client.js",
    "slots": ["settings.plugins.detail"]
  }
}
```

**加载链**：宿主 `plugins:getClientEntries` 返回入口地址 →
渲染层 `GET /ide/plugin/file` 取源码 → `Blob` → 动态 `import` → 模块 `slots` 注册。

`entry` 约束：
- 必须是插件目录内的相对路径（POSIX 风格；绝对路径与 `../` 越级一律拒绝）
- 只分发 `.js` / `.mjs` / `.cjs`；其它扩展名返回拒绝
- 端点仅接受本机回环 Host，且安装目录必须位于已登记插件根内（用户根或项目根）

**模块导出形状**：

```js
// dist/client.js —— 与宿主共享 React（宿主模块表提供，禁止重复打包 React）
export const slots = {
  'settings.plugins.detail': (ctx) => {
    // ctx: { threadId, workspaceRoot, activeWorkflowId, t }
    return null
  },
}
```

**宿主内置槽位**（`HOST_SLOT_IDS`）：

| 槽位 | 位置 |
|---|---|
| `chat.composer.above` | 输入框上方 |
| `chat.composer.actions` | 输入框操作区 |
| `chat.message.after` | 消息之后 |
| `chat.header.right` | 会话头右侧 |
| `sidebar.right.tab` | 右栏 Tab |
| `settings.plugins.detail` | 插件配置弹窗详情区 |

**契约要点**：
- 插件 bundle 必须是**自包含产物**：Blob 模块内的相对导入无法解析，构建期须把依赖 bundle 进产物
- 声明了 `slots` 时只允许挂载声明内的槽位（越界注册被过滤）
- 单个插件渲染抛错只跳过自身（错误边界隔离），不影响宿主与其他插件
- 停用/卸载插件时按插件 id 回收其全部槽位贡献
- 运行时插件 id 由安装目录派生（`cordis-<sha1 前 12 位>`）；同一目录在不同进程重启后 id 保持一致，面板据此把运行时贡献归并回磁盘插件视图。
