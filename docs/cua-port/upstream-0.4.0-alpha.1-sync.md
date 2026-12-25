# DSH 0.4.0-alpha.1 CUA 与插件能力同步记录

- 日期：2026-12-24
- 状态：依赖、CUA、插件运行时与 Yuna 辅助模型设置已完成接入；验证结果见下文
- 执行位置：独立 worktree `D:\code\me\yuan-platform\.worktree\codex-port-cua-plugins`
- 功能分支：`codex/port-cua-plugins`（基于 `vite @ 8e0283d15bdd2c32910fcc4fb430ad951d479753`）

## 一、版本记录

| 项 | 同步前 | 同步后 |
|---|---|---|
| 参考仓库 `D:\code\me\deepseek-harness` | `master @ 9e7a0955611d0ce6ad198b8b750cbb90ee1d120b` | `master @ e018ed8b99eca2bef24dcd5299146e4e9ab002c4` |
| 参考仓库版本线 | `0.3.0-rc.2` | `0.4.0-alpha.1` |
| 目标依赖版本线 | `0.3.0-rc.2` | `0.4.0-alpha.1` |
| Cordis 运行线 | `4.2.0` | `4.2.2-alpha.3` |
| Node 引擎 | `>=24.15.0` | `^24.22.3 || >=26.13.1` |

同步期间未改动参考仓库源码；仅在参考仓库执行了快进拉取。

## 二、范围决策

1. 统一采用最新发布线，允许同步根依赖、`packages/dsh-bridge`、patch/override 与 `pnpm-lock.yaml`。
2. CUA 默认开启（`enabled: true`），系统键鼠不设逐会话审批（`requireSystemInputApproval: false`，`blockSystemInput: false`）。这是与最新上游默认授权流程的有意差异；上游的审批超时、首次说明与审批后聚焦流程在本仓不启用。
3. 保留 Yuna 自研插件管理与设置界面；官方插件客户端 bundle 仍可原样挂载，新任务模型设置采用 Yuna 原生卡片。
4. 不单独移植与目标架构不匹配的上游 UI 性能补丁；CUA 动画与帧预览性能随依赖包升级获得。

## 三、依赖与工具链

- 安装隔离 Node `24.22.3` 用于安装、构建和检查；全局默认 Node 仍保持 `24.13.0`。
- `.nvmrc`、`README.md`、根 `package.json` 的 Node 要求同步到 `^24.22.3 || >=26.13.1`。
- `scripts/sync-dsh-host-packages.mjs` 改为默认访问 npm 官方源、按依赖闭包解析实际版本、支持删除已下线包并清理根依赖旧版本。
- 根 `@deepseek-ai/dsh-*` 依赖全部为 `0.4.0-alpha.1`；框架包同步为 `cordis 4.2.2-alpha.3`、`schemastery 3.20.2-alpha.3`、`cosmokit 1.10.2-alpha.3` 等。
- 宿主供包清单当前 349 包；`packages/dsh-bridge/package.json` 同步引用同线版本。
- `@deepseek-ai/dsh-sdk-client` 补丁迁移到 `0.4.0-alpha.1` 并继续提供 `runtimeExecutable` / `runtimeArgs`；旧补丁已移除，override 与 `pnpm-workspace.yaml` 键同步更新。
- 已移除上游不再提供的旧包声明，例如 `dsh-agent-tool-presentation`、`dsh-tool-exec-host`、`dsh-tool-ralph`、`dsh-tool-workflow`、`dsh-workflow`、`dsh-workflow-ptc`。

## 四、CUA 同步内容

- 所有 CUA、帧转发、共享纹理与预览包升级到 `0.4.0-alpha.1`。
- 同步 Windows、macOS、app-cast、frame-forwarding、shared-texture 的原生源码、协议 schema 与生成文件；新增 macOS `KeyChord.swift`，移除不再使用的 `ProcessFamily.cs`、`WindowEligibility.cs`。
- 重新构建并落位 Windows x64 原生产物：共享纹理 hop/ingress、frame-forwarding、CUA Windows helper、animator、app-cast helper 与 MCP 入口。
- C# 协议测试 1502 项通过；构建产物未配置签名证书，保持 unsigned 开发态。
- CUA 宿主行的默认配置改为开启、系统键鼠不永久拦截，并继续显式关闭逐会话审批。
- 官方 CUA 客户端新依赖的 `remote:cuaAccess`、`remote:pluginInventory`、`remote:frameForwarding` 等冒号服务键已由渲染层上下文垫片解析。
- 新增并承接 `plugins.item.preview`、`plugins.bundle.settings` 等插件槽位；为 CUA 新版样式补充 `--dsw-shadow-lv2` 令牌并登记到主题桥接表。
- 官方 CUA 客户端新增的首次说明链项、动作行能力与预览/动画实现随包生效；本仓不启用系统键鼠审批相关提示流程。

## 五、插件运行时与任务模型

- Cordis API 目录按已安装发行包重新生成：140 个服务键、113 个事件键。
- 服务键归一化支持冒号与旧点号写法；`connection:authentication`、`auxiliaryModel` 等新键加入覆盖目录，移除上游已删除的 `workflowEngine`、`sessionFileReferences` 等条目。
- 宿主新增 `ui-settings-models` 行，官方 `auxiliary-model` 与 `auxiliary-model-slot` 行保持启用。
- 新增 `emitCordisAgentRequestFinish`，在现有模型请求失败收口路径先发 `agent/request-finish`，无插件认领时保留旧 `agent/request-error` 兼容链。
- Yuna 原生任务模型卡片通过 `plugins:listBundleRows`、`models/catalog`、`settings/describe`、`settings/mutate` 读写任务模型与推理强度；按启用行和设置命名空间归属任务，带 revision 围栏、保存中禁用、失败重读与重试。
- 任务模型卡片接入插件详情页与行配置详情；官方 `plugins.bundle.settings` 已有贡献时原生卡片让位，避免重复。

## 六、性能项

### 6.1 随包升级获得

CUA 动画零权重跳过、帧转发与预览的包内优化随 `0.4.0-alpha.1` 升级获得；上游 `ui-code-viewer`、CodeMirror 与语法包裁剪面向不同的编辑器实现，本仓为 Monaco/Shiki，无同构落点，不强搬。

### 6.2 工具卡按可见性延迟工作

- 折叠态不再解析 `read`、`find`、`web_search` 等只在展开区使用的详情；`formatArgs`、`formatResult` 只在展开后执行并随参数/展开状态缓存。
- keyed 工具视图（如 CUA 动作行）不再构造通用摘要、媒体路径、错误预览和 read 警告。
- 通用摘要按入参引用缓存；未知工具摘要限制字符串、数组和对象字段的预览量，不再为了 80 字标题序列化整个大参数对象/数组。
- 新增性能回归：折叠 `web_search` 不调用解析器；包含超大数组的参数不会在摘要阶段读取尾部字段。

### 6.3 插件管理目录快照按发现代际缓存

- 在已有的目录快照 LRU 与插件扫描 LRU 上，增加按 `pluginDiscoveryVersion` 的快速命中：同一发现代际内直接复用快照，跳过全目录递归指纹；安装、卸载、启停、刷新、HMR 或文件监听递增发现代际后，重新校验目录指纹。
- 完整性校验与激活前清单校验继续使用带指纹的严格读取，不以代际缓存替代安全校验；显示摘要、诊断与前置检查使用代际快读。显式 `reloadPlugin` 先释放目录快照，避免读取旧清单。
- 360 次缓存命中（60 个插件、每插件 18 个文件、6 轮）的微基准：传统每次指纹校验 282.4ms，代际快读 1.1ms；该数据只反映目录快照读取路径，不等同于端到端 UI 收益。

### 6.4 其他上游性能项评估

- `ui-code-viewer` 搜索缓存、CodeMirror 大结果回退、语法包裁剪：本仓为 Monaco/Shiki，无同构实现，不搬。
- 官方 `plugin-manager` 的 inventory 延迟读取、插件元数据共享缓存、按名称裁剪 bundle 查询：目标自研插件管理/市场不走对应官方 UI store；已吸收“按发现代际缓存并显式失效”的设计到目录快照，未复制整套官方 store。
- `session-title` 投影缓存等依赖官方会话投影链路的优化，目标路径不同，未强行改入。
- Cordis 错误栈延迟、共享工具行监听器等提交位于官方 UI 工具包与 vendor Cordis；目标自有工具卡与上下文垫片结构不同，本轮只采用可见性延迟原则，不整段搬运。

### 6.5 会话型 PowerShell 与高频渲染热路径

- Windows 下 `executeCommand` 在能确定会话键时复用同一 PowerShell 宿主，同一对话的变量、函数、当前目录与环境变量会保留；首次启动约 0.34 秒，随后短命令不再重复支付进程启动成本。无会话键时仍走一次性 PowerShell，非 Windows 路径不变。
- 命令经独立命名管道送入，子进程标准输入与协议通道分离；同一会话调用串行执行，空闲 15 分钟回收，最多保留 16 个会话。超时或外部取消会终止进程树、返回当前输出并释放会话，下一条命令自动重建，避免旧状态残留。
- 宿主在同一作用域执行命令，标准输出经 `Out-String -Stream` 在稳定结果行之前写出；标准错误由单独结束标识确认后再结算，保留 PowerShell 表格格式、stdout/stderr 分离与真实退出码。会话级接口不再需要每次命令重新解析 shell。
- shell 配置按路径类环境变量组成的缓存键复用，环境变化时重新解析；命令翻译在不存在重定向、链操作符或 `cd /d` 改写点时直接返回，避免逐字符扫描。PowerShell 子进程默认注入 `POWERSHELL_TELEMETRY_OPTOUT=1` 与 `POWERSHELL_UPDATECHECK=Off`，已显式配置的值保持不变。
- 本机微基准（PowerShell 7，12 次短命令复用）：首次会话启动约 340ms，复用调用中位 0.5ms；一次性命令 8 次中位 285ms。该数据只衡量短命令执行通道，不代表完整工具调用或模型轮次的端到端耗时。
- DSH 会话视图装配原先对每个助手实时片段同步全量重放。现在仅含实时片段的窗口变化合并到下一个动画帧装配一次，普通事件、结算与 Definition 注册变化仍立即装配；回归用 30 个同帧片段断言只触发一次装配。
- grep 结果卡的 Monaco 着色增加 280px 视口观察，远离视口的卡片进入视口后才发起着色；已有 read 结果卡和聊天大代码块已具备视口/空闲延迟，未重复改造。
- 批量探测与按名查询复核后未新增实现：目标插件面板已在同一请求内复用安装扫描结果，扫描与目录快照均有代际缓存和在途去重；`searchPlugins` 需要用完整已安装集合同时检索并标注市场结果，按名称裁剪会改变语义，因此保留现有路径。

### 6.6 隔离实例实机复核（2026-12-25）

- 环境：以独立端口 `PORT=5327`、`YUNA_DEBUG_CDP_PORT=9323`、`YUNA_DEBUG_INSPECT_PORT=9324`、`YUNA_DEBUG_SERVE_PORT=13527` 启动 `start:debug:ide`；userData 为从本机已有配置复制的临时目录（不含生产会话历史，测试后删除）。本机调试壳继承 `ELECTRON_RUN_AS_NODE=1`，启动包装器显式移除该变量并用 Node 24.22.3 的 PATH 拉起 Electron。
- 启动与界面：真实应用创建 1200×800 IDE 窗口，加载隔离工作区，欢迎页、项目树、会话列表与 composer 均正常渲染，无空白或重复标题。已保存[工作区截图](evidence/2026-12-25-live-workspace.png)。
- 真实模型与 PowerShell：配置的订阅模型 `plm-trae:glm-5.3-flash` 首次返回 HTTP 401；切换到本机已配置的 `996-ai` 网关 `glm-5.3-flash` 后完成真实对话。首轮默认智能体走 `run_command` 并在外层 shell 中再次启动 `powershell.exe`，两次调用未共享变量；追问改用产品原生 PowerShell 基础能力后，模型通过终端设备建立常驻原生 PowerShell 会话（PID 8116），两次独立调用分别设置并读取 `$global:YUNA_LIVE_42`，第二次返回 `value=persist-42` 且 `PID=8116`，确认同一会话内变量与进程保持。界面正常显示流式思考、工具进度与结果代码块，见[终端会话结果截图](evidence/2026-12-25-live-powershell-session.png)。
- 真实搜索请求：模型多次调用项目搜索并最终返回文件与行号汇总，流式更新与最终 Markdown 渲染正常，见[实机回复截图](evidence/2026-12-25-live-real-model-reply.png)。
- **覆盖边界**：默认 IDE 智能体使用 `run_command` 与终端工具，未调用延迟注册的旧版 `executeCommand`；本轮实机未触发 `executeCommandPowerShellSession`、`DshConversationRuntime` 或 `AgentGrepResultCard`。这三条兼容路径由真实 PowerShell 子进程集成测试、会话装配回归与组件测试覆盖，未将其表述为实机 UI 已验证；后续如产品提供旧版兼容 agent 入口，应再补对应实机路径。

## 七、验证记录

- `scripts/check-dependency-placement.mjs`：通过（依赖放置正确）。
- 依赖安装：使用隔离 Node 24.22.3 完成，`pnpm-lock.yaml` 中旧 `0.3.0-rc.2` 行为 0。
- 原生构建：`prepare-cua-artifacts.mjs --arch x64` 通过，1502 项 C# 协议测试通过。
- 关联 Jest：基础同步相关集合 155 个套件、1361 项测试全部通过；追加性能优化后，插件主进程 144 个套件、1304 项测试通过，工具卡 7 个套件、29 项测试通过。新增任务模型数据面/组件测试 11 项，CUA 预览工厂回归测试 6 项通过。
- TypeScript：追加优化后最终 `pnpm run typecheck` 退出码 0。
- 改动文件 lint：追加优化后 `pnpm run lint:changed` 退出码 0；规则检查 `pnpm run rules:check` 全部通过。
- 本轮 PowerShell 会话、经过 tool adapter 的会话键传递、会话视图合并与 grep 离屏着色：8 个 Jest 套件、56 项测试通过；最终 typecheck、lint:changed、rules:check 再次通过。
- 规则与打包资源：`pnpm run rules:check`、`pnpm run check:package-resources` 均通过。
- 实机：以 `PORT=5317`、CDP `9313`、Inspector `9314`、专用 userData 启动 `start:debug:ide`。生态→插件页显示“自动电脑操作”卡片、预览图实际加载为 640×360，配置入口可打开；CUA 设置详情在浅色与深色主题下均完整可读。默认开关实测为：CUA 开启、实时预览开、操作动画开、系统键鼠开关开，系统键鼠说明为“无需再次确认”。CUA host 远程返回 `platform=windows`、`sessionLocked=false`、`captureAvailable=true`、`helper=dsh-cua-windows`，预览与动画均可用；`models/catalog` 与 `settings/describe` 远程面正常返回。
- 实机启动环境：代理壳默认继承 `ELECTRON_RUN_AS_NODE=1`，需在该 worktree 的测试启动命令中移除，否则 Electron 被当作普通 Node 执行；此变量未写入仓库。

## 八、已知限制与未验证项

- macOS 原生链只同步源码与构建脚本；当前 Windows 环境未执行 macOS 编译、签名、公证与实机验收。
- Windows helper 未签名；正式分发前仍需配置证书。
- 系统键鼠逐会话审批、审批超时与首次说明按用户决定不启用，因此这些上游流程不列入验收。
- `agent/request-finish` 当前只在模型请求失败收口路径派发，正常完成与取消路径尚未接入；`usage`、`retryPolicy` 等可选载荷可能缺失。
- CUA 暂停提示依赖官方 `agent/paused` / `agent/resumed` 事件；本仓暂停门是进程级实现，尚未桥接该事件，因此暂停提示不做已验证承诺。
- 任务模型卡片已接入详情页并用单元测试覆盖；隔离 profile 中未安装声明任务的插件，`models/catalog` 返回 `auxiliarySlots=0`，因此未做真实任务设置卡片的界面点击验收。
- 本轮未完成真实项目内由真实模型驱动的 CUA 桌面操作全流程验收；已覆盖原生 helper 握手、设置默认值、预览资产与插件页/主题实机检查。
- `check:headless-runtime` 在未执行 `server:build`、缺少 ignored `dist-server` 的 worktree 中不可用，本轮未作为门禁。

## 九、回滚

- 所有改动位于 `codex/port-cua-plugins` 分支；主工作区与参考仓库未修改。
- 回滚可回到基线 `8e0283d15bdd2c32910fcc4fb430ad951d479753`，移除 worktree 并恢复依赖安装。
- 原生产物为可重新生成的 ignored 产物，可重新执行 `node scripts/prepare-cua-artifacts.mjs --arch x64`。
