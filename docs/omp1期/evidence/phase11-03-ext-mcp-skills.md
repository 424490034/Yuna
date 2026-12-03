# 第十一期 OMP 同步（round 11）轨道 03：扩展 / MCP / Skills / 插件 / Hooks / 命令

> 状态：**只读分析，未修改业务代码，未运行 pnpm / build / test**。
> 上游：`D:\code\oh-my-pi` @ `2c974c4c298004bdfd06ec43e153c5c7afabf1f8`（19.4.1）
> 基线：`0ba99d7b35`（19.2.1），区间 3560 commits
> 下游：`D:\code\me\yuan-platform`（Electron React+TS IDE）
> 落点：`src/main/utils/aiRuntime/`、`src/main/utils/nodeServer/`、`src/renderer/packages/ide/src/features/yuna/`
> 历史参考：`docs/omp1期/56-第九期OMP同步清单.md`、`57-第九期Skills与MCP载入与自主发现安装设计.md`、`evidence/omp-phase9-skills-mcp-market-scan.md`

---

## 1. 范围与方法

### 1.1 范围

- `packages/coding-agent/src/mcp/**`（client / protocol / host / transport / oauth / tool-bridge / manager / config）
- `packages/coding-agent/src/extensibility/**`（extensions / hooks / plugins / skills / skill-descriptions / slash-commands）
- `packages/coding-agent/src/slash-commands/**`、`src/commands/**`（斜杠命令与 CLI 生命周期，取与 IDE 相关部分）
- `packages/coding-agent/src/capability/**`、`src/discovery/**`（发现源、provider 开关，属 Skills/MCP 载入前置）
- `packages/coding-agent/src/skillshare/**`、`src/o2ctl/**`
- `packages/collab-web/**`（仅交叉引用扩展市场/工具渲染部分）

### 1.2 方法

1. `git diff --stat` + `git log` 定位 3560 commits 中本轨道相关文件（mcp 85 文件、extensibility 数十文件、slash-commands 全量重写）。
2. 逐文件读关键 diff（protocol / manager / tool-bridge / peers / http-upstream / marketplace / types）。
3. 用 `grep` 对下游 `src/main/utils/aiRuntime/**`、`src/shared/ai/**`、`src/renderer/.../yuna/**` 做符号级核对，判定「已有 / 部分 / 缺失」。
4. 不执行构建、不执行测试；所有结论均来自静态源码与提交信息。

### 1.3 置信度说明

- MCP 传输、能力声明、工具暴露、插件依赖安装：高置信度（源码与测试双证）。
- OAuth「显式 scope 优先」与下游行为：中置信度（下游有 step-up 合并逻辑，但初始 scope 选择需运行时复核）。
- Skills/Hooks/斜杠命令：中置信度（下游为自研契约，不能按上游逐行对照）。

---

## 2. 改动概览

### 2.1 MCP：协议能力从「固定 roots」变为「按请求声明能力」，新增表单 elicitation

- 基线只有 `MCP_CLIENT_CAPABILITIES = { roots: {} }`，本区间引入 `MCP_ASK_CAPABILITIES`，按请求声明 `roots/list` 与 `elicitation/create`（`src/mcp/protocol.ts:62`、`:71`、`:145`）。
- 新增 `MCPElicitRequest` 类型化 schema（form 模式：string/number/integer/boolean/array、enum/enumNames/oneOf、format 校验），并对 URL 模式、非法必填字段、重复选项做拒绝。
- 新增 `src/mcp/elicitation.ts`：把 requestedSchema 渲染成 HTML 表单，提交值按 schema 校验，失败重开并保留草稿；用户消息触发 `cancel`（不取消工具调用），请求 abort 才 reject。
- `client.ts` 的 `requestWithInput` 从「只答 roots」升级为「按 resolver 答 roots/elicitation 并重试」，`callTool/readResource/getPrompt` 使用 `MCPInputRequestOptions`。
- `errors.ts` 对 `-32021 MissingRequiredClientCapability` 输出「服务端需要哪个能力」的可读指引。
- `host/store.ts` 与 `host/endpoint.ts` 的缓存 key 纳入 `clientCapabilities`；失效按参数前缀匹配；声明 elicitation 的请求不与其他请求共享 in-flight fetch。
- 关键提交：`1be4162aaf`、`0a3b5500e7`、`1c317b30c4`、`fd2f094ccf`、`b392ecf79c`。

### 2.2 MCP：运行时挂载 / 卸载与 OAuth 会话所有权

- 新增 `o2ctl mcp`（`src/o2ctl/mcp.ts`）：`mount` / `unmount` / `status` / `reconnect` / `list`，支持 stdio、`--url`、stdin JSON、`--replace`、`--env`、`--header`；mount 只存在内存，不写配置。
- `MCPManagerApi` 新增 `mountServer` / `unmountServer` / `describeServer` / `getServerConfig`（`src/mcp/manager.ts:338`、`:340`）；`MCPServerOrigin = "config" | "mounted"`；`/mcp reload` 保留 mount。
- `loadAllMCPConfigs` 新增 `activate?: string`：允许临时激活 `enabled:false` / denylist / 内置 drop 的配置，但不改配置文件（`src/mcp/config.ts`）。
- OAuth：`acpOwned` 重命名为 `sessionOwned`，覆盖 ACP 声明与 `o2ctl mount`；会话所有权定义永不回写用户配置；显式 `oauth.scope` 优先于发现值（`src/mcp/oauth-reauth.ts`）。关键提交：`25b111ba0d`、`7550df7708`、`d4ea36c599`。

### 2.3 MCP：传输兼容与稳定性

- `LEGACY_HTTP_STATUS` 从 `{400,404,405}` 扩到 `{400,404,405,415,422}`，握手期 rmcp 服务器返回 415/422 时正确回退 legacy（`src/mcp/host/peers.ts:944`）。
- legacy HTTP 可选 GET SSE 流结束不再等同于会话死亡：只丢弃监听器，由下一次 POST 的 404 暴露会话丢失（`src/mcp/host/http-upstream.ts:264` 起）。
- SSE 数据解析抽为 `sseJsonRpcMessages`，支持单条/批量并过滤非对象；server request 应答抽为 `answerServerRequest`。
- 关键提交：`d3d6cae623`、`4c139ed5e8`、`ac58547d93`、`c013180314`。

### 2.4 MCP：工具暴露保真与会话工具视图授权

- `tool-bridge.ts` 新增 `saveMediaBlob`：inline 图片仍直传；其他二进制媒体（embedded resource blob、audio）写入会话 artifacts 目录，并给模型可读路径说明；`resource_link` 输出 mime/title/description。
- `manager.ts` 重做 scoped tool 授权：`MCPToolGrant { server, tool, entry, issuer }`，`openToolScope(scope, seed|null)`、`closeToolScope(): MCPToolGrant[]`、`grantToolScope()`；revive 只恢复「自己签发 + 同 entry」的授权；会话 dispose 关闭 scope 并回收授权。
- 关键提交：`b6cb669996`、`b63f36b013`、`4ca57534ff`、`09fbcf5bdb`、`cb547a7910`。

### 2.5 Skills：描述不再压缩/截断，插件根与来源规则调整

- 删除 `SkillDescriptionCatalog` 与技能描述模型压缩，改为 `renderSkillDescriptions`：只折叠空白、保留全文（`src/extensibility/skill-descriptions.ts:553`）。
- 原因：截断/压缩会丢掉触发词，导致技能召回失败；提交 `5ad9e0ab89`、`07d1b92f2b`。
- 插件技能：显式声明的技能路径被尊重；插件根 `SKILL.md` 作为单个技能加载（`f2cc16ad11`、`f7179449c2`）。
- `skillshare` 打包固定 gzip OS 字节为 255，保证跨平台 integrity 一致（`d19829429a`）。

### 2.6 插件 / 市场：依赖安装前置、scope 消歧、来源收缩

- 市场插件安装：在暂存目录执行 `bun install --production --ignore-scripts` 后再替换缓存；失败保留旧副本；`DEPENDENCY_INSTALL_ARGS` 与 `readDeclaredDependencies` 为共享契约（`src/extensibility/plugins/marketplace/cache.ts:63`、`:77`）。
- doctor 增加市场插件依赖检查，单个不可读 `package.json` 只失败该检查，不拖垮整个 doctor（`f588b53b68`、`30be776be4`）。
- 安装/卸载遇到 user/project 双装时要求显式 `--scope`（`577aa177b1`）。
- 删除 `plugins/installer.ts`，安装逻辑并入 marketplace/legacy 兼容层；`legacy-pi-compat` 大幅重写模块/依赖解析。
- 关键提交：`def3aa4258`、`ea632df98a`、`4ba8eff785`。

### 2.7 发现源 / provider 开关：上游主动收缩

- 删除 `cline / cursor / gemini / github / vscode / windsurf` 等发现 provider；移除 `enabledProviders`、`isUserSourceEnabled`、`enableUserSource` 与外部 `~/` 配置 opt-in 机制（`55237d7e69`、`837854410a`、`src/capability/index.ts`）。
- `claude-plugins` 只加载经 OMP marketplace registry（`installed_plugins.json`）安装的 Claude 格式插件，不再漫游外部 `~/.claude/plugins`。
- 注意：这与下游第九期文档 57「尽量覆盖全部外部来源」的方向相反，不能直接照搬。

### 2.8 Extensions / Hooks 契约

- 新增 `extensibility/shared-events.ts`，统一 extensions 与 hooks 的事件 payload/result 形状；`hooks/types.ts` 改为复用 `Shared.*ToolResultEvent`，legacy hook 的 `tool_result.isError` 变为可选（`b338859076`、`2460e16e78`）。
- `HookCommandContext` / `ExtensionCommandContext` 改为继承 `SessionControlContext`；扩展上下文新增 `toolContext`（`ui/hasUI/toolCall`）与 `declinableFormDialog`（区分 decline / cancel）（`src/extensibility/extensions/types.ts:433`、`:991`）。
- 新增 `extensions/session-discovery.ts`：`discoverSessionExtensionPaths`、`loadSessionExtensions`、`resolveTrustedExtensionPaths`，信任路径校验独立于 session runtime。
- 扩展 UI 新增 overlay `isFocused()`、`custom({ mouse })`；async job 增加 `cancelAsyncJob`；`agent_view_changed` 事件。

### 2.9 斜杠命令 / 生命周期命令

- 新增 `/schedule`：按持续时间、钟点或用量重置时间发送提示；可列出/取消，持久化到 session（`f35dec6ead`）。
- `/move`、`/wt` 可打断进行中的 turn，并写入 `session-move` transcript notice（`2971378a29`）。
- `/skills` 新增 `learned` / `forget`；`/plugins` 列表改为报告式输出；`/reload` 描述改为「reload 插件技能/命令/agent/MCP，扩展 hooks/tools 需重启」。
- slash command 内部从手写 switch 迁移到结构化 `SlashCommandSpec`，并新增 subagent 会话执行路径（`fd8dbee0ed`、`7e6859cf1d`）。

### 2.10 collab-web 交叉引用

- 本区间 collab-web 改动集中在 transcript/socket/tool-render（新增 `forge.tsx`、`gitlab.tsx`，`github.tsx` 重写），**没有扩展市场/registry 代码**。
- 对本轨道的结论：collab-web 无市场契约可对齐；仅当未来把扩展/MCP 工具渲染到协作页时，需要登记新工具名。

---

## 3. 优先级表（P0 / P1 / P2）

| 级别 | 改动 | 上游证据 | 下游现状 | 判定说明 |
|---|---|---|---|---|
| **P0** | legacy HTTP GET SSE 流结束不再判会话死亡 | `host/http-upstream.ts:264`；`ac58547d93` | `host/remoteHttp.ts:312-323` 流结束即 `#connected=false` + `#settleExit()` | 多数 Streamable HTTP 服务端会主动关闭可选 GET 流；下游会把正常会话误判为断开，触发重连/工具不可用 |
| **P0** | 握手期 415/422 回退 legacy | `host/peers.ts:944`；`d3d6cae623` | `host/peers.ts:661` 仅 `{400,404,405}` | 新版 rmcp 服务器对现代探测返回 422，下游无法回退，直接连接失败 |
| **P1** | MRTR `input_required` 自动补答 + form elicitation | `mcp/client.ts` `requestWithInput`；`mcp/elicitation.ts`；`protocol.ts:62/145` | `dataPlane/hostDataPlane.ts:190` 直接抛 `McpInputRequiredError`；无 elicitation 能力声明 | 下游只识别 MRTR，不闭环；声明 `roots` 但服务端走 `input_required` 时工具调用必然失败 |
| **P1** | `o2ctl mcp` 运行时挂载/卸载（内存态、不写配置） | `o2ctl/mcp.ts`；`manager.ts:338/340`；`25b111ba0d` | `McpClientRuntime.registerEphemeralServer` 有临时配置，但无按名 mount/activate/unmount 语义 | 下游 ACP 临时 server 可复用，但缺少「激活已禁用配置」「替换仅限 mount」等边界 |
| **P1** | OAuth 会话所有权与显式 scope 优先 | `oauth-reauth.ts`（`sessionOwned`、`runtimeBaseConfig.oauth.scope` 优先） | `McpService.reauthorizeMcpServer` 走 ephemeral 配置；无显式 scope 优先证据 | 防止 mount/ACP 定义被回写用户配置；显式 scope 可避免发现值覆盖用户意图 |
| **P1** | MCP 二进制媒体落盘 + resource_link 元数据 | `mcp/tool-bridge.ts:235/321`；`b6cb669996`、`b63f36b013` | `hostDataPlane.mapContent` 丢弃 `resource_link`/audio；`mcpResultSummaryCore` 仅文本占位 | 下游模型拿不到资源类型/标题/描述，二进制（音频/blob）不可读 |
| **P1** | scoped tool 授权按 entry/issuer 隔离并随 dispose 回收 | `manager.ts:137/292/301/1384`；`4ca57534ff`、`09fbcf5bdb` | `mcpSessionToolView*` 已有 session/lease/owner，但无 entry/issuer，`closeSessionState` 不返回可重放授权 | parked/revive 会话可能恢复他人工具，或重启后授权丢失 |
| **P1** | 市场插件安装前安装依赖（`--production --ignore-scripts`） | `plugins/marketplace/cache.ts:63/77/115`；`def3aa4258` | `ide/plugins/pluginInstall.ts` 无 `bun install`/依赖检查 | 带运行期依赖的市场插件安装后无法加载；doctor 也无法修复 |
| **P2** | Skills 描述全文进入系统提示 | `skill-descriptions.ts:553`；`5ad9e0ab89` | `prompt/installedSkillsBridge.ts:44` 仍用 `previewSkillHint` 截断 | 触发词被截断，技能召回率下降；下游无模型压缩，回退成本低 |
| **P2** | 发现源收缩与外部 `~/` opt-in 移除 | `capability/index.ts`；`55237d7e69` | 下游按文档 57 主动扩展来源（cursor/gemini/vscode 等） | 方向冲突，不建议照搬；只需吸收「来源可控 + 信任分级」原则 |
| **P2** | Hooks 共享事件契约 / `session_stop` / `toolContext` | `shared-events.ts`；`extensions/types.ts`；`b338859076` | `ide/hooks` 仅 `pre-tool/post-tool/session-end/pre-shutdown` 四种 kind | 下游为自研 hooks schema，补齐需产品确认；`additionalContext` 已有 |
| **P2** | `/schedule`、`/move`、`/wt`、subagent 斜杠命令 | `f35dec6ead`、`2971378a29`、`fd8dbee0ed` | `shared/ai/agentSlashCommands.ts` 为平台自研命令集，无上述命令 | 属产品能力补齐，不是兼容性缺陷 |
| **P2** | 插件 scope 消歧与市场依赖 doctor | `577aa177b1`；`f588b53b68` | `pluginUpgradeCore.ts` 有 `ambiguous-scope-requires-selection`；安装/doctor 未见同等语义 | 双装场景升级会报错，安装/卸载仍可能选错 scope |
| **P2** | skillshare 包 integrity 跨平台稳定 | `skillshare/pack.ts`；`d19829429a` | 下游 `SkillInstaller`/`skillIntegrityCore` 未见 gzip OS 字节固定 | 跨平台发布同一技能包可能 integrity 不一致 |

---

## 4. 破坏性与协议变更

### 4.1 MCP 协议/能力（高影响）

1. **每请求能力声明**：`requestMeta(capabilities)` / `withRequestMeta(params, capabilities)` 取代固定 capabilities。服务端可据此决定是否发起 `elicitation/create`；缓存 key 也随能力变化（`host/store.ts`）。
2. **新能力 `elicitation.form`**：客户端未声明时服务端不应询问；一旦声明，`tools/call`、`prompts/get`、`resources/read` 都可能进入 `input_required` 循环。
3. **`-32021` 可读化**：错误文案依赖 `data.requiredCapabilities`，属于新可观测契约。
4. **MRTR 补答从 roots-only 扩展为多 ask**：`inputResponses` 的 key 顺序、空 ask 拒绝、最大往返次数仍是硬契约。

### 4.2 MCP 配置 / Manager API

1. `LoadMCPConfigsOptions.activate?: string`：在不改配置的前提下激活禁用 server；下游配置加载器无此参数。
2. `MCPManagerApi.mountServer/unmountServer/describeServer/getServerConfig`：新增公共 API；`MCPServerOrigin` 新枚举值 `mounted`。
3. `MCPToolGrant { server, tool, entry, issuer }`：把「会话可见工具」从 `Set<scope>` 升级为可持久化/可重放的授权对象；`openToolScope` 的 `seed` 允许 `null`。

### 4.3 设置 / 发现（上游破坏性，下游需评估是否跟随）

1. 删除 `enabledProviders` 与 `isUserSourceEnabled`：外部用户级配置从「opt-in」变为「不加载」。旧配置中的 `enabledProviders` 将失效。
2. 删除 `cline/cursor/gemini/github/vscode/windsurf` provider；`claude-plugins` 只认 OMP registry。与下游「广覆盖」设计直接冲突。
3. `capability/extension.ts` 整体删除（Gemini-style extension capability），MCP 扩展改由 provider/plugin 承载。

### 4.4 Skills

1. 契约从「≤100 原样 / >100 压缩到 ≤160」改为「全文、仅折叠空白」；`SkillDescriptionCatalog` 删除。
2. `renderSkillDescriptions` 成为新的系统提示入口；下游 `buildSkillsIndexFragment` + `previewSkillHint` 是旧契约。
3. 插件根 `SKILL.md` 单技能化、显式技能路径优先，影响插件技能命名空间与碰撞结果。

### 4.5 插件 / 市场

1. `plugins/installer.ts` 删除；安装流程改为「暂存 → 依赖安装 → 原子替换」。
2. `DEPENDENCY_INSTALL_ARGS = ["install","--production","--ignore-scripts"]`：默认不跑生命周期脚本，属于供应链安全契约。
3. 双 scope 安装时，删除/修改/升级必须显式 `--scope`，否则报错。

### 4.6 Extensions / Hooks

1. `ToolResultEvent` 形状迁移到 `shared-events.ts`；hooks 的 `isError` 变为可选（legacy 兼容），extensions 仍必填。
2. `HookCommandContext` / `ExtensionCommandContext` 继承 `SessionControlContext`，方法集合变化（`waitForIdle/newSession/branch/navigateTree` 收敛）。
3. 新增 `ExtensionUIContext.declinableFormDialog`、`ExtensionContext.toolContext`、`cancelAsyncJob`、`agent_view_changed`。
4. `ExtensionOverlayHandle.isFocused()`、`ExtensionCustomOptions.mouse`：扩展 UI 能力扩展。

### 4.7 斜杠命令

1. `SlashCommandSpec` 结构化重写，`builtin-*` 文件删除手写 switch；对扩展/插件暴露的 command spec 形状需同步。
2. 新命令：`/schedule`、`/move`、`/wt`、`/skills learned|forget`；subagent 会话可执行斜杠命令（执行上下文变化）。

---

## 5. 下游映射与冲突

### 5.1 已有（可直接复用/对齐）

| 能力 | 下游位置 | 说明 |
|---|---|---|
| MCP host / legacy 双栈、2026-07-28 协议 | `src/main/utils/aiRuntime/mcp/host/*` | `MCP_PROTOCOL_VERSION = '2026-07-28'`，era=mode/legacy 适配齐全 |
| MRTR 结果识别 | `mcp/host/protocol.ts`、`dataPlane/types.ts` | 能识别 `input_required` 与 `requestState`，但只上抛 |
| OAuth refresh / 403 step-up / 单飞 | `mcp/mcpOAuth*`、`oauth/stepUpChallengeCore.ts` | granted/advertised/challenged 合并逻辑已存在 |
| 会话工具视图（session/lease/owner） | `mcp/mcpSessionToolView*.ts` | 有 session 可见集、调用租约、超时回收 |
| 临时（ephemeral）server | `McpClientRuntime.registerEphemeralServer` | ACP 场景已用，可承载 mount 的一部分语义 |
| Skills 扫描/碰撞/managed/`skill://` | `prompt/skills.ts`、`skillCollision.ts`、`SkillInstaller` | 第九期专项已落地 |
| 插件市场/安装/升级/项目 scope | `ide/plugins/*`（catalog、install、replace、upgrade、projectScope） | 本地生命周期较完整，缺依赖安装 |
| Hooks 执行/审批/状态 | `ide/hooks/*` | 有 additionalContext、命令审批、状态存储 |

### 5.2 部分（需补齐）

| 能力 | 下游缺口 |
|---|---|
| MRTR 闭环 | `hostDataPlane.ts:190` 抛错后无调用方补 `inputResponses`；未实现 roots/list 自动应答 |
| 工具结果媒体 | `mapContent` 丢 `resource_link`/audio；`mcpResultSummaryCore` 不落盘 |
| 会话工具授权 revive | 无 `MCPToolGrant` 的 entry/issuer 语义；`closeSessionState` 不产出可重放授权 |
| 插件 scope 消歧 | 升级有 `ambiguous-scope`，安装/卸载未见同等强制 |
| Skills 描述 | `previewSkillHint` 截断，非全文 |
| 斜杠命令 | 平台自研命令集，缺 `/schedule`、`/move`、`/wt`、subagent 执行路径 |
| Hooks 事件 | 仅 4 种 kind；无 `session_stop`、`session_before_*`、`toolContext` |

### 5.3 缺失（需新增）

| 能力 | 说明 |
|---|---|
| MCP form elicitation | 下游只有 ACP `codeCliAcp` 表单链路，MCP 工具调用没有表单面 |
| 每请求 capabilities + elicitation 缓存隔离 | `host/protocol.ts:56` 固定 `{roots:{}}` |
| legacy 415/422 回退 | `host/peers.ts:661` 未收录 |
| GET SSE 流结束保活 | `host/remoteHttp.ts:312-323` 会误杀会话 |
| 市场插件依赖安装 / doctor 依赖检查 | `ide/plugins` 无 bun install |
| `o2ctl mcp` 等价 CLI | 下游有 ephemeral API，但无按名 mount/activate/unmount |

### 5.4 冲突（不要直接跟随）

1. **发现源方向相反**：上游裁剪外部 provider，下游按文档 57 扩展。建议只吸收「优先级/信任/导入边界」，不删除下游已有来源。
2. **Skills 描述压缩**：下游文档 57 设计的是「preview + 模型压缩 + SQLite 缓存」，上游已否决该路线。若跟随，应删除下游 hint 压缩链路，而不是叠加全文。
3. **Hooks schema**：下游 `.yuna/hooks.json` 与上游 hook 事件模型不同，属于产品契约，不能机械迁移。
4. **o2ctl / TUI 命令**：`/schedule` 的状态行倒计时、`o2ctl` 内嵌 shell 属 TUI/CLI 交互，Electron 侧需重新设计入口（nodeServer/UI），不宜逐行移植。

---

## 6. 建议任务卡（6 条）

> 建议顺序：先 P0 传输兼容，再 P1 能力闭环，最后 P2 产品增量。每张卡均需先与 Sir 确认交互入口与验收口径。

### 卡 01（P0）MCP HTTP 传输兼容修复

- **目标**：修复「GET SSE 流结束误判会话死亡」与「415/422 不回退 legacy」。
- **改动点**：
  - `src/main/utils/aiRuntime/mcp/host/remoteHttp.ts`：流结束只清监听器，不改 `#connected`；由下一次 POST 404 决定会话丢失；补 Content-Type 判定。
  - `src/main/utils/aiRuntime/mcp/host/peers.ts`：`LEGACY_HTTP_STATUS` 增加 415/422；保持 401/403 不触发 legacy 回退。
  - SSE 批量消息解析抽共享函数。
- **验收**：单测覆盖「服务端主动关闭 GET 流后 POST 仍可用」；假 rmcp 服务器返回 422 时能落到 legacy 并列出工具。
- **风险**：低；仅影响 host 传输层，不动 legacy `McpClientRuntime`。

### 卡 02（P1）MCP MRTR / elicitation 输入闭环

- **目标**：声明能力与自动补答，让需要用户输入的服务端工具可用。
- **改动点**：
  - `host/protocol.ts`：引入 `MCP_ASK_CAPABILITIES`，`requestMeta(capabilities)` 参数化。
  - `dataPlane/hostDataPlane.ts`：把 `McpInputRequiredError` 改为「上行 resolver」；至少支持 `roots/list`，再按 UI 可用性声明 `elicitation.form`。
  - 新增 `mcp/elicitation.ts` 等价物：schema → 表单 → 校验 → accept/decline/cancel。
  - `host/store.ts`/`endpoint.ts`：缓存 key 纳入 capabilities，elicitation 请求不共享 in-flight。
- **验收**：MRTR roots 自动补答；表单 accept 后工具继续；decline/cancel 不挂死；`-32021` 有可读提示。
- **风险**：中；涉及 UI 表单与工具调用主链路，需与现有 ACP elicitation 去重。

### 卡 03（P1）MCP 运行时挂载与 OAuth 绑定

- **目标**：提供「临时挂载、不写配置、可卸载」的 server 生命周期。
- **改动点**：
  - 在 `McpService`/`McpClientRuntime` 增加按名 mount/unmount/describe，支持激活已禁用配置（不改配置）。
  - `reauthorizeMcpServer` 对 ephemeral/mount 定义不回写用户配置；显式 `oauth.scope` 优先。
  - nodeServer 暴露对应路由（POST），供 UI/命令调用。
- **验收**：mount 后工具可见、reload 后仍在、unmount 后消失；ACP/临时定义 reauth 不落盘。
- **风险**：中；需与现有 ephemeral server、SQLite store、OAuth 存储协调。

### 卡 04（P1）MCP 工具暴露保真与授权回收

- **目标**：媒体/资源不丢，revive 会话只恢复自己的工具。
- **改动点**：
  - `hostDataPlane.mapContent` 支持 `resource_link` 与 audio；`mcpResultSummaryCore` 增加 artifact 落盘路径说明。
  - `mcpSessionToolView*` 引入 entry/issuer 语义；关闭会话返回授权快照，revive 按 entry 重放；dispose 回收。
- **验收**：blob/audio 落盘可读；resource_link 带 title/description；两个会话不会互相授予工具。
- **风险**：中；工具视图状态机复杂，需保留现有 lease 超时行为。

### 卡 05（P1）市场插件依赖安装与 scope 消歧

- **目标**：带依赖的市场插件可安装并运行。
- **改动点**：
  - `ide/plugins/pluginInstall.ts`：暂存目录执行 `bun install --production --ignore-scripts`，失败回滚旧副本。
  - `ide/plugins/doctor` 等价检查：缺失依赖可一键修复；单个坏 manifest 不拖垮整体。
  - 安装/卸载/升级统一要求双装时显式 scope。
- **验收**：带 `dependencies` 的测试插件安装后可加载；依赖安装失败保留旧版本；双装场景报错而非误删。
- **风险**：中；引入外部进程执行，需超时/取消/日志与安全审查。

### 卡 06（P2）Skills / Hooks / 斜杠命令增量对齐

- **目标**：提升技能召回与产品能力，不改变现有主链路。
- **改动点**：
  - Skills：`installedSkillsBridge` 改为全文描述（保留 managed 清洗），移除 preview 截断；同步更新文档 57 的实现说明。
  - Hooks：评估是否增加 `session_stop`/`session_before_*`/`toolContext`；若不加，至少在契约文档标注差异。
  - 斜杠：评估 `/schedule`（可复用现有 scheduler）、`/move`、`/wt`、`/skills learned|forget` 在 Electron 的入口。
- **验收**：技能索引包含完整触发词；新增命令有 UI 入口、loading、错误态；hooks 差异有明确文档结论。
- **风险**：低-中；Skills 变更可能增加 token，需实测上下文占用。

---

## 7. 未纳入与风险

### 7.1 未纳入

- `o2ctl services`、TUI 状态行、内嵌 shell 交互：属 TUI/CLI 形态，Electron 无直接对应。
- `legacy-pi-compat.ts` 670 行重写：上游为 Bun onLoad hook/模块解析，下游扩展运行时不同，不具可移植性。
- `collab-web` 的 `forge/gitlab/github` tool-render：与扩展市场无关，仅记录。
- `/skills learned|forget` 的 managed 技能 provenance UI：下游 autolearn 有独立存储，需单独评估。
- upstream 的 provider 裁剪与其设置迁移：与下游设计冲突，明确不照搬。

### 7.2 风险

1. **契约叠加风险**：若同时保留下游 preview 压缩与上游全文描述，会形成双份技能描述；必须二选一。
2. **表单双通道**：下游 ACP elicitation 与新增 MCP elicitation 可能同时存在，需统一「当前会话表单队列/超时/取消」语义。
3. **缓存键变更**：capabilities 进入 cache key 后，旧缓存行不会命中；下游若用 SQLite/内存缓存，需要版本迁移或自然过期策略。
4. **OAuth scope 行为**：显式 `oauth.scope` 优先后，用户配置的 scope 可能小于服务端 advertised，需确认是否触发 `insufficient_scope` 重授权循环。
5. **插件依赖安装供应链**：`--ignore-scripts` 降低风险但不消除；需固定 registry、超时、取消、失败回滚与审计日志。
6. **本报告未运行测试**：P0/P1 判定基于源码静态对照，落地前需在 worktree 中补集成测试与实机验证。

---

## 8. 证据索引（关键提交）

- MCP elicitation / 能力：`1be4162aaf`、`0a3b5500e7`、`1c317b30c4`、`fd2f094ccf`、`b392ecf79c`
- MCP 运行时挂载：`25b111ba0d`、`7550df7708`
- MCP HTTP 兼容：`d3d6cae623`、`4c139ed5e8`、`ac58547d93`、`c013180314`
- MCP 工具暴露：`b6cb669996`、`b63f36b013`
- MCP 会话工具授权：`4ca57534ff`、`09fbcf5bdb`、`cb547a7910`
- Skills 全文描述：`5ad9e0ab89`、`07d1b92f2b`；插件技能：`f2cc16ad11`、`f7179449c2`
- 市场依赖安装：`def3aa4258`、`ea632df98a`、`30be776be4`、`f588b53b68`
- 插件 scope：`577aa177b1`
- 发现源收缩：`55237d7e69`、`837854410a`
- Hooks/共享事件：`2460e16e78`、`b338859076`、`b91cdbb22a`
- 斜杠/生命周期：`f35dec6ead`、`2971378a29`、`fd8dbee0ed`、`7e6859cf1d`
- skillshare integrity：`d19829429a`
