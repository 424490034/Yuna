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

本次未增加额外性能补丁。CUA 动画零权重跳过、帧转发与预览的包内优化随 `0.4.0-alpha.1` 升级获得；上游 `ui-code-viewer`、CodeMirror 与语法包裁剪面向不同的编辑器实现，本仓为 Monaco/Shiki，无同构落点，不强搬。

## 七、验证记录

- `scripts/check-dependency-placement.mjs`：通过（依赖放置正确）。
- 依赖安装：使用隔离 Node 24.22.3 完成，`pnpm-lock.yaml` 中旧 `0.3.0-rc.2` 行为 0。
- 原生构建：`prepare-cua-artifacts.mjs --arch x64` 通过，1502 项 C# 协议测试通过。
- 关联 Jest：最终相关集合 155 个套件、1361 项测试全部通过；主进程插件管理/设置集合此前也以 154 个套件、1343 项通过。新增任务模型数据面/组件测试 11 项，CUA 预览工厂回归测试 6 项通过。
- TypeScript：最终 `pnpm run typecheck` 退出码 0。
- 改动文件 lint：`pnpm run lint:changed` 退出码 0，0 error（仅有一个既有 ignored 文件 warning）。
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
