# 编程 CLI 能力补齐 —— 实施进度记录

> 本文档记录按 [`code-cli-capability-gap-port-plan.md`](./code-cli-capability-gap-port-plan.md) 与
> [`code-cli-model-write-version-compat-audit.md`](./code-cli-model-write-version-compat-audit.md) 执行的实际落地情况。
> 范围限定：**仅补齐目标形态已具备、本仓库缺失且不涉及版本差异化定制的项**；
> 版本门禁（C-1）、OpenCode v1/v2 双形态（C-14）、托管云模型边界、Gemini CLI 等目标形态本身没有的能力，暂不引入。

---

## 一、已完成项

### 批次 1：模型写入正确性

| 编号 | 内容 | 落点 | 验证 |
| --- | --- | --- | --- |
| C-3 | 网关模型地址改走统一格式化函数（供应商标识含冒号时报错），写盘与启动两条链路一致 | `nodeServer/server/ai/codeCli/writeConfig.ts`、`.../runtime.ts` `applyGatewayOverride` | 单测覆盖 |
| C-5 | 角色模型优先：已配置详细角色模型时主模型键让位，避免主模型覆盖角色模型 | `configBuilders/claude.ts`、`claudeModels.ts` 新增 `hasClaudeRoleModels` | 单测覆盖 |
| C-6 | 长上下文标记去空格（`model[1M]`）；角色名伴随键剥离标记；主进程剥离兼容带空格历史写法 | 渲染侧 `claudeModels.ts`（ide + legacy）、主进程 `claudeModels.ts` | 单测覆盖 |
| C-12 | Hermes 密钥统一写 env 引用（网关与直连一致），真实密钥落 `.env` | `configBuilders/hermes.ts` | 单测覆盖 |
| C-11 | Pi / Hermes / Antigravity 配置块不透传任意键 | `sanitize.ts` | 单测覆盖 |

新增测试：`src/main/utils/aiRuntime/codeCli/__tests__/modelWrite.test.ts`（16 用例）
既有断言更新：`configBuilders.test.ts`（角色模型让位、Hermes 网关写引用）

### 批次 2：结构性能力

| 编号 | 内容 | 落点 | 验证 |
| --- | --- | --- | --- |
| P0-2 | HERMES_HOME 运行时解析（覆盖优先 + 平台默认回退 + 会话钉死）；配置读写与 Dashboard 子进程使用同一 home；home 目录不存在时先创建 | 新增 `codeCli/hermesHome.ts`；`shared/types/codeCli.ts` 增加 `pathBase: 'hermes-home'`；`configWriter.ts` 异步解析；`hermesDashboard/service.ts` 注入 `HERMES_HOME` 与 `cwd` | 单测覆盖 |
| — | 登录 shell 环境抽为独立模块，解除 CLI 配置路径对 MCP 子系统依赖链的耦合（构建期必要前置） | 新增 `src/main/utils/shellEnv.ts`；`mcp/transport` 改为重导出；`launcher` / `claudeLogin` / `systemProbe` / `deepSeekHarness` / `hermesHome` 改引新模块 | 现有 transport/launcher/claudeLogin 测试全绿 |
| P0-3 | npm 生命周期脚本白名单：mise `allow_builds=[...]` 选项（作用域包名 TOML 转义、已带方括号时合并） | 新增 `binary/miseAllowBuilds.ts`；`shared/types/codeCli.ts` 增加 `npmAllowBuilds`；`BinaryManager` 安装与升级两处接入 | 单测覆盖 |
| P0-6 | 网关长上下文标记回退解析（精确 id 优先 → 剥离标记后匹配账户模型清单） | `gateway/utils/models.ts` | 逻辑内联 |
| P1-1 | 名称查找表原型链防护（`Object.create(null)`） | `shared/data/presets/codeCliTools.ts` `CODE_CLI_TOOL_PRESET_MAP` | 类型检查 |

新增测试：`__tests__/hermesHome.test.ts`（9 用例）、`binary/__tests__/miseAllowBuilds.test.ts`（5 用例）

### 批次 3：产品能力

| 编号 | 内容 | 落点 | 验证 |
| --- | --- | --- | --- |
| P0-4 | 托管进程状态广播：主进程 `setStatus` 作为唯一跃迁入口并广播到全部窗口；渲染层订阅取代 5 秒轮询；保留本地乐观状态，广播为准 | 新增 `nodeServer/utils/managedToolStatusBroadcast.ts`；`IpcMainKey.ManagedToolStatusChanged`；`deepSeekHarness/service.ts`、`hermesDashboard/service.ts` 状态跃迁收敛；新增渲染 hook `useManagedToolStatus`（ide + legacy）并改造 4 个 controller | 单测覆盖（4 用例）+ controller 测试改为订阅模型 |
| P0-5 | CLI 域诊断：托管工具健康（清单完整性 / 操作进行中 / 安装损坏）+ Claude Code 登录态；设置面板新增「诊断」入口与结果对话框 | 新增 `codeCli/doctor.ts`、`NodeIPCServerUrl.CodeCliDiagnose`、`diagnoseHandler`、`apis/codeCli.ts` `useCodeCliDiagnose`、`CodeCliDiagnoseDialog.tsx`、面板入口与中英文案 | 单测覆盖（9 用例） |
| P0-1 | 内置 CLI 技能随装随卸同步：技能模板写入该 CLI 实际读取的技能目录，卸载时按归属标记校验后移除；启动时按应用事实对账（applied 安装 / absent 移除 / broken·unknown 不动） | 新增 `codeCli/skills.ts`、`codeCli/cliSkillDirs.ts`、`resources/code-cli-skills/<folder>/SKILL.md`（7 份）；`CodeCliToolPreset` 增加 `skillFolderName` / `skillNamespace`（命名空间由 id 派生）；安装/卸载 handler 与 nodeServer 启动接入；`package.json` extraResources 登记 | 单测覆盖（13 用例） |
| P1-5 | MiniMax Code 全链路：枚举 → 预设 → `minimax-config` target → YAML 构建器（`custom_provider` + `defaultModel`，按协议三分支 `api`）→ 清理 / own-login / 连接对账 → 渲染层字段与能力集合 | 新增 `configBuilders/minimax.ts`、`configClear/minimaxTools.ts`、`resources/code-cli-skills/code-mate-minimax-code/SKILL.md`；`shared/types/codeCli.ts` 与 `shared/data/presets/codeCliTools.ts` 登记；`runtime.ts` 语义名、`getConnection.ts` 地址归一化、`connectionAudit.ts` 提取、`sanitize.ts` 置空；渲染层双树工具列表 / 供应商过滤 / 协议空态 + 中英文案 | 单测覆盖（构建 3 + 清理 3 + own-login 1 + 对账 3 用例） |
| P1-7 | 端到端回归：配置 Claude Code → 真实拉起终端 → 断言 CLI 进程存在（OS 进程表 + 连接对账 + 磁盘配置三重校验） | 新增 `scripts/e2e-cli/`（`run.ts` 编排、`harness/processes.ts` 跨平台进程表、`harness/cliApi.ts` 端点封装、`harness/fileBackup.ts` 配置快照还原、`cases/cliLaunch.ts`）；`package.json` 增加 `test:e2e:cli` | 实跑 PASS（5.2s，命中 `claude.exe` 真实安装路径），用户配置已还原、无进程/脚本残留 |
| P1-8 | CLI 快捷固定与深链：`?tool=<id>` 深链初始化选中/展开；侧边栏「已固定」区与设置面板快捷区；固定项 localStorage 持久化（两套渲染树共用键） | 新增 `CodeCli/utils/pinnedTools.ts`、`settings/codeCli/pinnedTools.ts`；`useCodeCli` 初始化深链 + 固定状态；`CodeCliSidebar` 固定区与开关；`ToolAccordionItem` 固定开关 + 头部行；`SettingsCodeCliPanel` 深链展开/滚动与快捷区；样式与中英文案 | 单测覆盖（legacy 8 + ide 4 用例）+ 侧边栏 6 用例 |
| P1-2 | 网关来源守卫与三方言凭据：仅回环 peer + 回环 Host（防局域网暴露与 DNS rebinding）；`/v1` 统一接受 `x-api-key` / `Bearer` / `x-goog-api-key` / `?key=` | 新增 `gateway/middleware/sourceGuard.ts`；`app.ts` 在 `onRequest` 最先筛查来源，`v1Routes` 守卫补齐 Gemini 方言头 | 单测覆盖（9 用例，含 peer/Host 双分支） |
| P1-4 | 网关 MCP 代理与知识库路由：MCP 列表/详情/JSON-RPC 代理（initialize、tools/list、tools/call、ping、通知）+ 知识库列表/详情/检索（跨库合并排序） | 新增 `gateway/routes/mcp.ts`、`gateway/routes/knowledge.ts`、`gateway/utils/mcpJsonRpc.ts`、`gateway/utils/knowledgeGateway.ts`；挂载到 `v1Routes` 内（复用鉴权） | 单测覆盖（JSON-RPC 11 + 知识库辅助 7 + 路由集成 14 用例） |

### 批次 4：健壮性收口（P2 阶段 1 剩余项）

| 编号 | 内容 | 落点 | 验证 |
| --- | --- | --- | --- |
| P2-8 | Antigravity 隔离 settings 改原子写（临时文件 0600 + fsync + rename，失败清理临时文件），避免中断留下损坏 JSON 阻断 CLI 启动 | `codeCli/antigravity.ts` `atomicWriteFileSync` | 新增「替换完成后不残留临时文件」用例 |
| P2-6 | 登录态探测并发去重与可中止：无 signal 调用合并为一次探测，带 signal 调用独立执行并透传中止 | `codeCli/claudeLogin.ts` `inflightProbe` + `probeClaudeLogin(signal)` | 新增 2 用例（并发合并 / 中止透传） |
| P2-17 | 清理语义统一：Qwen 顶层 `model` 仅在指向平台注入模型时清理（用户自选写法保留），与 OpenCode 收敛为同一判据 | `configClear/jsonTools.ts` `clearQwenFiles` | 新增 2 用例 + 修正 1 处旧断言 |
| P2-16 | OpenCode「启用推理」开关接线：不再向 `opencode.json` 写未验证的 `env` 段，改为构建器消费的 `reasoningEnabled` 标记，开启时强制写 `models.<id>.reasoning` | `sanitize.ts`、`configBuilders/opencode.ts` | 新增 2 用例 + 更新 sanitize 断言 |

### 批次 5：工具事实与版本链路（P2-9 / P2-10 / P2-12）

| 编号 | 内容 | 落点 | 验证 |
| --- | --- | --- | --- |
| P2-9 | 工具快照补齐 `latestVersion`：仅对 `applied` 工具并行查询（走 10 分钟 TTL 缓存，失败留空），渲染层将该字段作为最新版本兜底来源 | `BinaryManager.getToolSnapshots`；两套渲染树的 `useCliVersionStatuses` | 新增 3 用例（补齐 / 未安装不查询 / 查询失败留空）+ 渲染层 1 用例 |
| P2-10 | 移除不可达的 `conflict` 事实态：多版本并存有 active 时归因 `applied`、无 active 时归因 `broken`；同步删除主进程死分支、共享类型成员、两套渲染树徽标/阻断文案与样式、3 个 i18n 键 | `shared/types/binary.ts`、`BinaryManager`、两套 `VersionStatusCard` 与样式/文案 | 相关测试改为 `broken` 断言；手工核对无残留引用 |
| P2-12 | 「最新版本未知」独立界面态：已托管安装但取不到最新版本时显示「最新版本未知」，不再误显示「已是最新」；`canUpgrade` 仍要求最新版本已知 | `VersionStatus.latestUnknown`（两套渲染树）+ 卡片徽标 + 中英文案 | 新增 4 用例（渲染层 2 + 卡片 2） |

### 批次 6：规避接线与依赖锚点（P2-15 / P2-4）

| 编号 | 内容 | 落点 | 验证 |
| --- | --- | --- | --- |
| P2-15 | Gemini 系「flash 后缀改写」规避接线：网关模式地址对以 `flash` 结尾的模型追加 `@yuan` 哨兵后缀（CLI 不再触发默认模型改写），网关 `geminiSpec` 侧已在解析后剥离；直连模式不改写真实模型名 | `codeCli/antigravity.ts`（`GEMINI_GATEWAY_MODEL_SUFFIX`） | 新增 2 用例（网关 flash 追加 / 直连不追加）；网关剥离侧已有用例覆盖 |
| P2-4 | peer 依赖校验锚点改为「真实安装目录优先」：读取 `mise ls --json` 的 `install_path`（兼容 snake/camel），依次尝试 `<install_path>/node_modules/<pkg>` → `<install_path>` → 推导路径；全部候选都无法解析 host 时仍 fail-open | 新增 `binary/peerAnchor.ts`；`BinaryManager.queryInstalled` / `verifyRequiredPeer` | 新增 3 用例（候选顺序 / 无自报回退 / 重合去重）；binary 全量 122 用例通过 |

### 批次 7：依赖模型统一与版本自报校验（P2-11 / P2-13）

| 编号 | 内容 | 落点 | 验证 |
| --- | --- | --- | --- |
| P2-11 | 依赖模型统一为单一事实源：删除 `packageManager` 内恒空的 `RUNTIME_DEPENDENCIES` 私有副本，改为委托 `binary/depsModel`（`RUNTIME_DEPS` + 扫描逻辑），`binaryDeps` 与 `packageManager.findDependentPackages` 共用同一模型与扫描实现 | 新增 `binary/depsModel.ts`；`binary/binaryDeps.ts` 收敛为薄封装；`codeCli/packageManager.ts` 删除私有副本 | 新增 1 用例（卸载 node 牵连全部 npm 工具，验证模型非空生效）；packageManager 37 用例通过 |
| P2-13 | 二进制自报版本校验：安装/升级成功后对 `npmNativeBinary` 工具执行 `--version` 取自报版本，与安装槽版本比对；不一致时记录告警并落库 `reportedVersion`，由「诊断」输出「版本不符」提示 | 新增 `binary/selfReportedVersion.ts`（版本提取/归一化/不一致判定/探测容错）；`BinaryManager.installTool` / `upgradeTool` 接入探测；`CodeCliToolState.reportedVersion`；`doctor` 新增 `version-mismatch` 判定；`saveInstallStatus` 改对象入参并承载自报版本 | 新增 13 用例（版本提取 2 + 归一化 1 + 不一致判定 3 + 探测 3 + 安装回传 2 + 诊断 2） |

新增测试：`__tests__/doctor.test.ts`（9 用例）、`__tests__/managedToolStatusBroadcast.test.ts`（4 用例）、`__tests__/skills.test.ts`（13 用例）、MiniMax 相关 10 用例

---

## 二、关键设计取舍

1. **状态广播不走 `broadcastToYunaWindows`**
   该函数所在模块会拉入 `main.ts` 全应用图（含 openclaw / tray / ipcRenderer），在测试环境触发无关模块的解析失败。
   改为直接遍历 `BrowserWindow.getAllWindows()`，统一覆盖宿主窗口、壁纸窗口与 IDE 独立窗口，且无重依赖。

2. **登录 shell 环境独立成模块**
   `mcp/transport` 是 MCP 子系统入口，依赖链含 MCP SDK 与内置注册表。
   CLI 配置写盘属轻量路径，不应为其付出该加载成本；抽出 `utils/shellEnv.ts` 后由 `mcp/transport` 重导出，既有引用零改动。

3. **`configWriter` 路径解析改为异步**
   `hermes-home` 目标需运行时解析，无法同步。所有调用点已改为 `await`；`readConfigFile` / `deleteConfigFile` 同步调整签名。

4. **诊断结果类型下沉到共享层**
   `CodeCliDoctorReport` 等类型定义在 `src/shared/types/codeCli.ts`，避免渲染层反向依赖主进程实现。

5. **未引入版本门禁**
   `BuildConfigContext` 仍无版本字段；权限模式与受管键仍按「所有版本能力并集」下发。
   这是目标形态本身也不具备的能力，按约定暂不补齐（见审计文档 D-2）。

6. **技能同步只覆盖已确认技能目录的 CLI**
   仅对 `claude-code` / `openai-codex` / `opencode` / `antigravity-cli` / `github-copilot-cli` / `qoder-cli` / `minimax-code` 七个工具同步技能，
   其余工具（qwen / kimi / pi / hermes / deepseek-harness）暂不登记技能目录 —— 不臆造未被验证的路径，避免在用户磁盘创建垃圾目录。
   技能模板共 7 份，位于 `resources/code-cli-skills/`。

7. **技能归属用标记文件而非数据库**
   目录内写入 `.yuan-skill.json`（命名空间 + 内容指纹）。卸载只删标记匹配的目录，用户自建同名技能不会被误删；
   内容指纹相同则跳过重复写盘。读取侧（`systemSkillSources`）仅新增 `minimax-code` 一项（与写入侧同源），其余条目未改动。

8. **MiniMax Code 的 YAML 写入使用文档模型**
   `custom_provider` 与 `defaultModel` 通过 yaml 文档节点原位改写，保留用户注释与键顺序；
   Hermes 仍使用解析后整体序列化（会丢注释）—— 两者差异已记录，后续统一时需单独评审。

9. **MiniMax Code 的 `api` 字段按供应商协议推导**
   `anthropic-messages` → 同名；`openai-responses` → 同名；其余 → `openai-completions`。
   baseUrl 同步归一化：anthropic 去版本段（CLI 自行拼接），其余补 `/v1`，与连接对账侧同源。

10. **端到端用例独立于浏览器 E2E**
    编程 CLI 用例需要真实二进制与本机终端，前置条件与时长和浏览器回归完全不同，因此独立为 `scripts/e2e-cli/`（复用 `AppLauncher` 与 ready.json 探测）。
    断言不采信应用自报：磁盘配置内容 + 连接对账 + 操作系统进程表三重校验；进程命中真实安装路径（`npm-<pkg>`），并排除终端外壳与临时 bat 进程。
    用例会写用户真实 CLI 配置，结束后按快照还原，并清理临时启动脚本；多轮复扫防终端派生进程残留。

11. **深链只做初始化读取**
    `?tool=<id>` 仅在面板挂载时决定初始选中（独立页面）或初始展开（设置面板），用户后续切换不回写 URL —— 避免与路由/多窗口参数互相覆盖。
    内置工具立即生效；自定义工具在配置加载完成后补一次选中（只消费一次，不覆盖用户手动切换）。

12. **固定项用 localStorage 且两套渲染树共键**
    固定项属于界面偏好，走 `yuanx:code-cli:pinned-tools`（与仓库既有 `yuanx:*` 前缀一致）；独立页面与设置面板共用同一键，跨入口保持一致。
    固定区过滤已不存在的工具，但不主动清理存储 —— 工具重新安装后固定状态自动恢复。

13. **网关来源守卫放在 `onRequest` 最前**
    只接受回环 peer 与回环 Host：前者阻断局域网访问，后者阻断 DNS rebinding。
    缺失 peer 地址视为回环（仅进程内 `app.handle` 出现），保证既有测试与内部调用不受影响。

14. **`/v1` 三方言凭据在守卫内统一提取**
    `x-api-key` > `Authorization: Bearer` > `x-goog-api-key` / `?key=`，与 `/v1beta` 已有行为对齐后由同一 `authorizeApiRequest` 校验，避免两套方言判定漂移。

15. **MCP 代理走 POST JSON-RPC，不引入会话桥**
    直接映射到本机 MCP 运行时（`listMcpTools` / `callTool`），`initialize` 返回网关自身实现信息，`tools/*` 透传；
    通知类请求返回 202。未实现 SSE 长连接与会话存储，避免在无消费者的情况下引入传输层复杂度。

---

## 三、未完成 / 暂缓项

| 编号 | 内容 | 状态 | 原因 |
| --- | --- | --- | --- |
| P0-7 / C-4 | 托管供应商键反映真实供应商 | 暂缓 | 破坏性变更，需先确认决策项 D-1 |
| P1-2 剩余 | 网关 internal 面（独立 loopback 监听器 + 内存态内部 key）与作用域凭据（key → `{path, model}`） | 暂缓 | 本仓库没有「应用内消费者经网关生成」的调用方：CLI 一律走公面 + 持久化 key，新增内部面只扩大攻击面而无收益；如后续出现内部消费者（如本地 Agent 统一走网关）再立项 |
| P1-2 | 网关双面鉴权与作用域凭据 | 部分完成（公面 + LAN 守卫） | internal 面与作用域凭据暂缓，见下表说明 |
| P1-3 | 托管云模型边界 | 不做 | 目标形态特有（托管云模型），本仓库无对应概念 |
| P1-4 | 网关 MCP 代理与知识库路由 | 已完成（REST + JSON-RPC） | 见下表 P1-4 行 |
| P1-5 | MiniMax Code 全链路 | 已完成 | 见下表 P1-5 行 |
| P1-7 | 端到端回归用例 | 已完成（首个用例） | 见下表 P1-7 行 |
| P1-8 | CLI 快捷固定与深链 | 已完成 | 见下表 P1-8 行 |
| C-1 / C-14 | 版本门禁 / OpenCode v1-v2 双形态 | 不做（暂缓） | 目标形态本身不具备 |
| P2-1 | 多 CLI 配置文件写盘并行化 | 暂缓 | 当前为顺序写 + 全局写队列（事务回滚依赖顺序语义）；并行化需重设回滚策略，收益（数文件毫秒级）不足以承担风险 |
| P1-4 剩余 | MCP SSE 长连接（`GET/DELETE /v1/mcps/:id/mcp`）与 OpenAPI 文档端点 | 暂缓 | 当前 JSON-RPC POST 已覆盖 CLI 的 MCP 挂载主链路；SSE 需要会话存储 + 传输桥，OpenAPI 需引入文档生成依赖，二者单独评估 |

---

## 四、验证结果

| 项目 | 结果 |
| --- | --- |
| 主进程类型检查（tsgo，tsconfig.main） | 通过 |
| 渲染侧类型检查（tsc，tsconfig.renderer） | 通过 |
| ESLint（本次改动涉及目录） | 通过（无新增 error / warning） |
| 规范校验 `pnpm run rules:check` | 通过 |
| 单元测试（codeCli / nodeServer / binary / 设置面板 / hooks） | 通过（除既有环境相关失败） |
| 既有失败（与本轮改动无关） | `terminalSwitch.test.ts`（本机 ambient PATH 含 mise shims）；`gitRpcSmartCommit` / `gitRpcStatusForRoot` / `chatIdentityUpgrade`（`whatsapp-login.ts` 的 `require` 重声明在 Jest CJS 转换下解析失败） |
