# 编程 CLI 能力补齐与分阶段实施计划

> 本文档记录 Yuna 现有「编程 CLI」子系统与外部成熟实现之间的能力差距，并给出分阶段补齐路径。
> 文档只描述本仓库行为与通用工程实践，不含任何外部项目标识。
> 配套文档：[`code-cli-model-write-version-compat-audit.md`](./code-cli-model-write-version-compat-audit.md)（各工具模型写入与版本兼容审计）。

---

## 1. 现状总览

### 1.1 能力矩阵

| 维度 | 外部成熟形态 | Yuna 现状 | 判定 |
| --- | --- | --- | --- |
| 工具目录 | 14 个预设 | 11 个预设 + OpenClaw 快捷卡片 | 缺 3 |
| 配置写盘 target | 13 个 | 10 个 | 缺 3 |
| 通信通道 | 4 条强类型 IPC | 16 条 `/ai/code-cli/*` REST + 17 条 ACP REST | Yuna 更细 |
| 终端启动 | 独立 OS 终端窗口 | 独立 OS 终端窗口 + ACP 内嵌对话 | Yuna 更强 |
| API 网关 | 双面鉴权（public / internal） | 单面鉴权 | 缺双面 |
| 网关路由 | messages / chat / responses / models / gemini / mcps / knowledge-bases | messages / chat / responses / models / gemini | 缺 `/mcp` 与知识库 |
| 二进制管理 | 2396 行管理器 | 998 行管理器 | 略薄 |
| 托管进程状态 | 共享缓存广播推送 | 5 秒轮询 | 需补齐 |
| 诊断检查 | runtime 域 doctor 框架 | 仅 OpenClaw 自带 doctor | 需补齐 |
| 技能模板 | 14 份 SKILL.md 随装同步 | 无 | 需补齐 |
| 端到端回归 | 断言真实进程拉起 | 无 | 需补齐 |

### 1.2 Yuna 已具备且无需重复建设

| 能力 | 位置 |
| --- | --- |
| ACP 内嵌 CLI 对话（28 文件 / 31 测试） | `src/main/utils/codeCliAcp/**` |
| 终端 PTY 会话池（环形缓冲 / 窗口作用域 / 孤儿回收） | `src/main/utils/aiRuntime/ide/terminal/terminalSessionService.ts` |
| 终端内 CLI 动态 profile（15 分钟缓存 + in-flight 去重） | `terminalCodeCliProfiles.ts` |
| 终端上下文菜单启动 CLI（mise exec + 凭据注入） | `codeCli/terminalSwitch.ts` |
| ACP 握手能力快照缓存 | `nodeServer/store/ai/acpHandshakeCatalog.ts` |
| DSH 配置跨进程文件锁（锁文件 + 孤儿回收 + 幂等回滚） | `codeCli/deepSeekHarness/config.ts` |
| ACP 进程注册表与异常退出对账 | `codeCliAcp/process-registry.ts`、`reconcile.ts` |
| 原生二进制补装与体积校验（bin / vendor 双形态） | `codeCli/packageManager.ts` `patchNpmNativeBinary` |
| Gemini 网关哨兵后缀与保留 id 判定 | `src/shared/utils/apiGateway.ts` |
| Antigravity 隔离启动（`gemini-api://` 地址 + 独立数据目录） | `codeCli/antigravity.ts` |
| 终端可用性并行探测与旧缓存保留 | `codeCli/terminals.ts` |
| 托管工具 peer 依赖运行时解析校验 | `binary/BinaryManager.ts` `verifyRequiredPeer` |

---

## 2. 差距清单

### P0 级（正确性 / 可用性，建议优先）

#### P0-1 内置 CLI 技能模板随装随卸同步

**目标形态**

- 每个 CLI 预设携带 `skillFolderName` 与 `skillNamespace`（形如 `code-cli:<id>`）
- 资源目录 `resources/code-cli-skills/<folder>/SKILL.md`，frontmatter 仅 `name` + `description`
- 技能同步与二进制安装/卸载联动：工具可用则安装/刷新技能，工具缺失且状态为「已消失」则卸载技能，状态为「损坏 / 冲突 / 未知」时保持不动
- 同步前做目录归属校验：目录名被非内置技能占用、或命名空间不匹配时拒绝覆盖
- 目录树哈希比对，命中才重写；写入版本标记文件
- 投影到 CLI 技能目录时，内置技能在 POSIX 也用复制而非软链（避免写入污染源目录）；投影前复验哈希，被外部篡改则移除投影
- 卸载时校验命名空间归属，不匹配则拒绝删除

**Yuna 现状**：无。`resources/skills/` 仅 2 个 JSON；`SkillService.buildSystemSkillSources` 方向相反（从 CLI 目录导入技能，不向 CLI 目录投递）。

**落点**

| 位置 | 动作 |
| --- | --- |
| `src/shared/types/codeCli.ts` → `CodeCliToolPreset` | 增加 `skillFolderName` / `skillNamespace` |
| `src/main/utils/aiRuntime/codeCli/skills.ts`（新建） | `reconcileCliSkills` / `installCliSkill` / `reconcileCliSkill` |
| `src/main/utils/aiRuntime/skills/SkillService.ts` | 增加 `syncBuiltinSkill` / `uninstallBuiltinSkill` |
| `resources/code-cli-skills/<name>/SKILL.md`（新建 11 份） | 技能模板 |
| `src/main/utils/binary/BinaryManager.ts` | 安装成功后调技能安装；卸载后调技能对账 |
| `src/main/utils/nodeServer/server/ai/codeCli/handlers.ts` | 挂接入口 |

**SKILL.md 结构模板**

```markdown
---
name: <folder-name>
description: Run <Tool> non-interactively for coding tasks. Use when the user asks to delegate work to <Tool>.
---

# <Tool Name>

## Run

1. 将 Bash 工作目录设为用户指定项目，并设置有限超时（通常 10 分钟）。
2. 用 `command -v <exe>` 检查可用性；缺失则停止并提示用户在 CLI 面板中安装。
3. 执行一次任务后退出：`<exe> -p "<prompt>" --output-format json`

## Authentication And Permissions

永不读取、打印或复制凭据。默认只读工具权限，仅在用户明确要求时授予编辑或执行能力，不使用权限绕过模式。
```

#### P0-2 Hermes home 运行时解析

**目标形态**

- 新增 `resolveHermesHome(env)`：优先读 `HERMES_HOME`（Windows 大小写不敏感匹配）并绝对化，否则回退平台默认目录（Windows `%LOCALAPPDATA%\hermes`，POSIX `~/.hermes`）
- 新增 `getHermesHome()`：以 Promise 记忆方式钉死，保证读盘 / 写盘 / Dashboard 子进程三处看到同一个 home
- 配置 target 增加 `pathBase: 'hermes-home'`，写盘按 base 解析

**Yuna 现状**：`src/shared/types/codeCli.ts` 硬编码 `~/.hermes/config.yaml` 与 `~/.hermes/.env`；`configWriter.ts` 直接拼 `homedir()`；全仓库 `HERMES_HOME` 零命中。用户设置了 `HERMES_HOME` 时写盘位置与 Hermes 实际读取位置不一致，配置不生效。

**落点**

1. `src/shared/types/codeCli.ts` → `CLI_CONFIG_FILE_SPECS` 增加 `pathBase?: 'hermes-home'`
2. 新建 `src/main/utils/aiRuntime/codeCli/hermesHome.ts`
3. `configWriter.ts` `resolveTargetPath` 改为异步并支持 hermes-home base
4. `hermesDashboard/service.ts` 的 `cwd` 与 `HERMES_HOME` 注入改用同一解析值

#### P0-3 npm 生命周期脚本白名单

**目标形态**

- mise 支持在 tool spec 上携带 `allow_builds=[...]` 选项，作为**安装期**的可执行脚本白名单
- 作用域包名需做 TOML Unicode 转义（`@` → `\u0040`），因为 mise 会先按 `@` 切分 tool spec
- 已带 `extras=...]` 的 spec 需把选项追加进同一括号内并逗号分隔
- 白名单外的包：安装仍成功，但原生编译被跳过，运行时才暴露问题

**Yuna 现状**：无。全局 `--ignore-scripts=true` + 手工补装原生二进制，对必须源码编译的包（如带 `better-sqlite3` 的包）无解。

**落点**

1. `src/shared/types/codeCli.ts` → `CodeCliToolPreset` 增加 `npmAllowBuilds?: readonly string[]`
2. `src/main/utils/binary/BinaryManager.ts` 增加 `addNpmAllowBuildsOption()`，在 `installTool` 拼 spec 处应用

> 与既有 `npmNativeBinary` 机制互补而非替代：前者处理「有预编译平台包」，后者处理「必须源码编译」。

#### P0-4 托管进程状态广播推送

**目标形态**

- 主进程持有权威状态字段，初始化时与每次状态跃迁时发布到共享缓存
- 值变更广播到所有渲染窗口；值相等时仅 TTL 变更才广播
- 渲染侧用 `useSyncExternalStore` 订阅缓存镜像，取代定时轮询
- 状态跃迁去重（相同状态不重复发布），异常退出时先置错误态再清理子进程，避免晚到的 `exit` 事件把状态覆盖为「已停止」

**Yuna 现状**：只有模块级 getter + 5 秒轮询（`useDeepSeekHarnessController` / `useHermesDashboardController`）。`nodeServer/server/gateway/SharedCache.ts` 的 `getOrCreateCache` 基础设施已就绪但零调用点。

**落点**

1. 接线 `SharedCache`（命名空间如 `feature.deepseek_harness.status`、`feature.hermes_dashboard.status`）
2. DSH / Hermes / OpenClaw 服务的状态跃迁点写入共享缓存
3. 渲染侧改订阅，移除 `setInterval`
4. 事件通道可复用 `nodeServer/utils/binaryChangeBroadcast.ts` 的 `broadcastToAllWindows` 范式

#### P0-5 CLI 域诊断检查

**目标形态**

两个检查项（`scope: 'global'`，`tier: 'quick'`，`timeoutMs: 20_000`）：

**检查 A：托管工具健康**

1. 二进制管理器未就绪 → 抛错
2. 存在状态为「未知」的工具 → 抛错（清单不完整）
3. 存在「安装中 / 移除中」的工具 → 抛错（操作仍在进行）
4. 无「失败」工具 → 通过
5. 否则 → 警告 + `attribution: 'user-fixable'` + 计数 + 跳转到依赖页动作 + 失败工具名证据（本地数据）

**检查 B：Claude 登录态**

1. 没有使用外部 CLI 供应商的 Claude agent → 通过
2. CLI 服务未就绪 → 抛错
3. 登录态探测为真 → 通过
4. 否则 → 警告 + `not_logged_in` + 跳转到供应商设置页

**登录态探测语义**

- macOS：`security find-generic-password -s 'Claude Code-credentials'`，**不带 `-w`**（不读取密钥、不触发权限弹窗），退出码 44 → 未登录
- Linux / Windows：读 `<CLAUDE_CONFIG_DIR>/.credentials.json`，`ENOENT` → 未登录
- `CLAUDE_CONFIG_DIR` 必须从**登录 shell 环境**解析（GUI 启动进程不继承 shell rc 导出变量）
- 并发调用共享同一次探测，最后一个等待者离开才中止

**Yuna 现状**：无 CLI 域诊断。可复用积木：`codeCli/claudeLogin.ts`（已用 `getShellEnv()`，但无并发去重与中止信号）、`codeCli/systemProbe.ts`、`nodeServer/server/ai/codeCli/runtime.ts` 的 `detectToolSource`、`binary/BinaryManager.ts` 的 `getToolSnapshots()`。

**落点**：新建 `src/main/utils/aiRuntime/codeCli/doctor.ts`；渲染侧接入 IDE 既有诊断面板。

#### P0-6 网关模型地址的长上下文标记解析

**目标形态**

```ts
// 去掉尾部空白与长上下文标记（大小写不敏感）
function stripClaudeContextMarker(apiModelId: string): string {
  return apiModelId.replace(/\s*\[1m\]\s*$/i, '').trimEnd()
}
const normalized = stripClaudeContextMarker(apiModelId)
const match =
  candidates.find(({ id }) => id === apiModelId) ??            // 精确 id 优先
  (normalized && normalized !== apiModelId
    ? candidates.find(({ id }) => id === normalized)             // 回退：剥离标记后匹配
    : undefined)
```

顺序关键：**精确 id 优先**，目录中本身以 `[1m]` 结尾的模型仍可寻址；仅精确匹配失败才回退到剥离标记的形态。

**Yuna 现状**：`gateway/utils/models.ts` 的 `resolveGatewayModelAddress` 只做首个冒号切分，**无标记剥离、无候选匹配**。长上下文标记逻辑只存在于 Claude Code 运行侧（`contextWindowSuffix.ts`、`claudeModels.ts`），网关侧完全缺失 → 带标记的模型经网关访问时上游收到 `model[1M]`，模型不存在。

**落点**：`src/main/utils/aiRuntime/gateway/utils/models.ts`；同时 `getModels()` 需保证回退可命中。

#### P0-7 托管供应商键反映真实供应商（破坏性变更，需先决策）

**现状**：托管供应商键是固定工具名（`yuna-codex` / `yuna-opencode` / `yuna-kimi` / `yuna-pi`），不随用户选中的供应商变化。

**后果**：
- 切换供应商时配置文件内容几乎不变（仅 baseUrl / apiKey / model 变化）→ 用户无法从配置文件确认当前连的是哪个供应商
- 连接对账只能靠 baseUrl + 模型比对，无法按供应商键匹配
- 网关模式与直连模式在配置里无法区分

**破坏性**：改后已落盘的 `yuna-<tool>` 键会变成新键段，需要迁移或兼容读取。

**落点**：`configBuilders/*`（键段生成）、`nodeServer/server/ai/codeCli/connectionAudit.ts`、`getConnection.ts`、`configClear/*`、`configOwnLogin.ts`、渲染侧 `useConfigMetadata` / `ProviderCard` / `GatewayCard`。

> 方案取舍见审计文档 [第 7 节 D-1](./code-cli-model-write-version-compat-audit.md#7-待确认决策项)。

#### P0-8 模型写入链路的直接缺陷（4 项）

按修复成本从低到高：

| 编号 | 缺陷 | 后果 | 落点 |
| --- | --- | --- | --- |
| C-6 | 长上下文标记**带空格**写（`model [1M]`） | CLI 只剥离 bracket token，残留尾随空格导致模型 id 不匹配 | 渲染侧 `settings/codeCli/claudeModels.ts`；主进程 `codeCli/claudeModels.ts` |
| C-3 | 写盘用裸模板拼 `providerId:model`，**未走会抛错的严格格式化函数** | 供应商标识含冒号时产出不可解析地址；写盘成功但对账失败 | `nodeServer/server/ai/codeCli/writeConfig.ts:218` |
| C-12 | Hermes **网关模式写明文密钥** | 破坏受管引用判定 → 清理 / 自身登录无法清 YAML | `configBuilders/hermes.ts` |
| C-5 | 角色模型场景下**仍写**主模型键 | 主模型覆盖角色模型 → 角色配置不生效 | `configBuilders/claude.ts` |

---

### P1 级（能力补齐）

#### P1-1 名称查找表原型链防护

`Object.fromEntries` 产出的对象带 `Object.prototype`，`['constructor']` / `['toString']` 等继承名返回真值，被误判为内置工具。

修法：

```ts
Object.assign(Object.create(null), Object.fromEntries(entries))
```

**Yuna 现状**：`src/shared/data/presets/codeCliTools.ts` 的 `CODE_CLI_TOOL_PRESET_MAP` 走 `Object.fromEntries`，无防护。当前按 id 查找，风险面有限；但按名查找（自定义工具路由）一旦引入必复现。

**落点**：`src/shared/data/presets/codeCliTools.ts`、`binary/BinaryManager.ts` 的 name→recipe 映射。

#### P1-2 网关双面鉴权与作用域凭据

- `public` 面：只认持久化的单一 api key，三种方言头（`x-api-key` > `Authorization: Bearer` > `x-goog-api-key` / `?key=`），定时安全比较
- `internal` 面：独立 loopback 监听器，只认内存态内部 key（不落盘、不展示）
- 作用域凭据：`<内部key>` → `{path, model}`，只允许 `POST <path>` 且 `body.model === scope.model`
- LAN 守卫：HTTP 监听器仅 loopback，LAN 来源直接拒绝
- key 生命周期：首次启动网关时惰性签发，停止后保留；设置页可手动轮换

**Yuna 现状**：`gateway/app.ts` 单面鉴权；无 internal 面、无作用域凭据、无 LAN 守卫等价物。

#### P1-3 托管云模型边界

- 显式拒绝谓词：模型是否可经公网网关与 CLI 面板暴露
- 效果：不出现在模型列表、被公网网关模型解析拒绝、不作为 CLI 直连供应商暴露
- 内部面仍可达，但需声明 feature 才路由

**Yuna 现状**：无 tier / source 概念。`ModelCatalogItem` 无 tier 字段；供应商分类（`official` / `compatible` / `local` / `custom`）纯描述性、从不强制。

#### P1-4 网关 MCP 代理与知识库路由

外部 CLI 可通过网关直接挂载平台 MCP server 与知识库，无需在 CLI 配置文件里写 MCP 段。

| 路径 | 方法 | 说明 |
| --- | --- | --- |
| `/v1/mcps` | GET | MCP server 列表 |
| `/v1/mcps/:server_id` | GET | 详情 |
| `/v1/mcps/:server_id/mcp` | POST | MCP 调用 |
| `/v1/mcps/:server_id/mcp` | GET | SSE 流（文档隐藏） |
| `/v1/mcps/:server_id/mcp` | DELETE | 结束会话（文档隐藏） |
| `/v1/knowledge-bases` | GET | 知识库列表 |
| `/v1/knowledge-bases/search` | POST | 知识库检索 |
| `/v1/knowledge-bases/{id}` | GET | 知识库详情 |

配套：会话存储、流式代理、防 DNS rebinding 的来源校验、OpenAPI 文档。

**Yuna 现状**：网关路由仅 `chat` / `gemini` / `geminiSpec` / `messages` / `models` / `responses`。

#### P1-5 MiniMax Code 工具管理

需要补齐的完整链路：枚举项、预设、`minimax-config` target、配置构建器（YAML + `api_mode` 分支）、清理逻辑、渲染侧字段组件、登录能力集合、网关能力集合。

**Yuna 现状**：无该工具。但模型侧已支持 MiniMax 系列，缺口在 CLI 管理侧。

#### P1-6 Gemini 家族补齐评估

**结论：不做**。Yuna 已有 Antigravity（含 `gemini-api://` 地址格式与隔离数据目录），能力覆盖 Gemini 家族。仅需确认 Antigravity 是否补齐「工作区信任」类环境开关。

#### P1-7 端到端回归用例

首个用例：配置 Claude Code → 启动 → 断言 `claude` 进程真实存在。复用 Yuna 既有的 CDP 调试基建（`pnpm start:debug` + `ready.json` 探测）。

**Yuna 现状**：`tests/` 下无编程 CLI 端到端用例。

#### P1-8 CLI 快捷固定与深链

- 选中工具由 URL 驱动（`?tool=<id>`），支持深链与外部跳转
- 侧边栏可固定单个 CLI 到快捷入口

**Yuna 现状**：选中项是纯组件内状态，不从 URL 派生；无固定入口。可复用 `useEditorGroups` 的 tab 固定范式与 `shell/workspaceLaunchers.ts` 的本地偏好存储范式。

#### P1-9 OpenCode v1 / v2 配置形态双支持

**背景**：OpenCode v2 的配置结构相对 v1 有系统性重命名与重整：

| v1 形态（本仓库当前无条件下发） | v2 原生形态 |
| --- | --- |
| `provider`（单数） | `providers`（复数） |
| `provider.<k>.npm` | `provider.<k>.package`（`aisdk:` 前缀或 `@opencode/ai/providers/*`） |
| `provider.<k>.options.{apiKey, baseURL, headers}` | `settings.{apiKey, baseURL}` + 独立的 `headers` / `body` |
| `models.<id>.options.*` | `models.<id>.settings.*` |
| `models.<id>.id` | `models.<id>.modelID` |
| `models.<id>.reasoning: true` | **无对应，被忽略并告警** |
| `mcp.<n>.enabled: true` | `mcp.servers.<n>` + `disabled: false`（v2 **无** `enabled` 字段） |
| 顶层 `permission: 'ask' \| 'deny'` | `permissions: [{action, resource, effect}]` |
| `compaction.auto` / `limit.context` | **完全一致**（安全） |

**实际失效项**（本仓库当前无条件下发，v2 下被忽略）：

1. `provider.<k>.models.<id>.reasoning` → 推理开关失效
2. `mcp.<n>.enabled: true`（由 `configBuilders/mcp.ts` 与 `configBuilders/opencode.ts` 的归一化器**主动补**）→ MCP 条目整条被忽略
3. 顶层 `provider` 单数键 → 供应商条目可能整体不生效

**其他风险**：

- 线上 `https://opencode.ai/config.json` **仍是陈旧 v1 且 `additionalProperties: false`** → 写 v2 形态时编辑器会拒绝 `providers` 键；v2 形态建议**省略 `$schema` 行**
- v2 安装器会**替换**同名 v1 二进制，升级不可逆；本仓库 OpenCode 走 mise registry 后端且**无版本 pin**，随时可能被装上 v2

**目标形态**：

- 预设层引入配置形态描述（`shape: 'v1' | 'v2'`、`omitSchema`）
- 形态判定按已安装主版本：≥2 → v2 形态；<2 或版本未知 → v1 形态（**不可统一升级形态**：v2 形态在 v1 下完全无法识别）
- OpenCode 构建器按形态分叉（供应商段、模型段、推理开关、MCP 注入、权限段、schema 行）
- MCP 归一化器按形态分叉（v1 形态的归一化在 v2 下会固化 v1 专有键）
- 升级前在界面提示形态变更（升级不可逆）

**依赖**：需先落地版本透传基建（见审计文档批次 D 第 14-15 项）。

**Yuna 现状**：无任何版本差异化逻辑，无条件下发 v1 形态。

### P2 级（健壮性 / 体验）

| 编号 | 内容 | Yuna 现状 |
| --- | --- | --- |
| P2-1 | 单 CLI 多配置文件写盘并行化 | 顺序逐文件处理；全局写队列 |
| P2-2 | 技能目录哈希冲突检测与命名空间归属 | 随 P0-1 一并补齐 |
| P2-3 | 网关模型地址格式严格校验（供应商标识含冒号时报错、保留标识判定） | 已具备 |
| P2-4 | peer 依赖解析锚点改为工具真实 shim | 当前锚在 wrapper 目录，mise 调整目录规则会失效 |
| P2-5 | 终端探测失败保留旧缓存 | 已具备 |
| P2-6 | 登录态探测并发去重与可中止 | 缺并发去重与中止信号 |
| P2-7 | 诊断结果跳转依赖页 | 随 P0-5 落地 |
| P2-8 | Antigravity 设置文件改为原子写（临时文件 + fsync + rename） | 当前为直接写入，含 API Key 需改 |
| P2-9 | 工具快照补齐最新版本字段 | 声明了字段但从未赋值，注入点也未接线，导致「可升级」判定失准 |
| P2-10 | 应用事实模型的冲突态落地 | 事实计算永不产出「冲突」，管理器内的冲突分支为死代码 |
| P2-11 | 依赖模型统一 | 包管理器内存在两份依赖模型（一份为空），需合并 |
| P2-12 | 「最新版本未知」独立界面态 | 最新版本查询失败时界面显示「已是最新」，registry 故障被误报 |
| P2-13 | 二进制自报版本校验 | 已安装版本只来自安装槽元数据，从不执行二进制；被替换的原生二进制与包装版本不一致时不可见 |
| P2-14 | Pi / Hermes 补配置块过滤器 | 无过滤器，用户配置原样透传到受管配置文件 |
| P2-15 | 「flash 后缀改写」规避接线 | 哨兵后缀机制已有但未在写盘/启动链路产出 → Gemini 系地址可能被 CLI 改写成默认模型 |
| P2-16 | OpenCode `env.OPENCODE_REASONING` 死代码 | 过滤器产出该键但构建器从不写 |
| P2-17 | Qwen / OpenCode 清理语义统一 | Qwen 无条件删顶层 `model`，OpenCode 仅当以 `yuna-` 开头才删 |

---

## 3. 实施阶段

### 阶段 1：正确性修复（低风险高收益）

- [ ] P0-6 网关长上下文标记解析（单文件，直接修缺陷）
- [ ] P0-8 模型写入链路 4 项直接缺陷（C-6 长上下文标记去空格 / C-3 严格地址格式化 / C-12 Hermes 密钥引用 / C-5 角色模型优先）
- [ ] P1-1 名称查找表原型链防护（单文件，修安全缺陷）
- [ ] P2-4 peer 依赖解析锚点改为真实 shim
- [ ] P2-8 Antigravity 设置文件原子写
- [ ] P2-9 工具快照补齐最新版本字段
- [ ] P2-10 应用事实模型补齐冲突态
- [ ] P2-12 「最新版本未知」独立界面态
- [ ] P2-14 Pi / Hermes 配置块过滤器
- [ ] P2-16 OpenCode 推理开关死代码修正
- [ ] P2-17 清理语义统一

### 阶段 2：能力补齐（修「写到错误位置」类缺陷）

- [ ] P0-2 Hermes home 运行时解析
- [ ] P0-3 npm 生命周期脚本白名单
- [ ] P0-5 CLI 域诊断检查
- [ ] P0-4 托管进程状态广播推送（复用已就绪未接线的共享缓存）
- [ ] P2-6 登录态探测并发去重与可中止
- [ ] P2-15 「flash 后缀改写」规避接线
- [ ] P2-13 二进制自报版本校验

### 阶段 3：产品功能

- [ ] P0-1 内置 CLI 技能模板随装随卸同步（工作量最大：11 份模板 + 技能服务扩展）
- [ ] P0-7 托管供应商键反映真实供应商（**破坏性变更，先做决策项 D-1**）
- [ ] P1-5 MiniMax Code 工具管理
- [ ] P1-2 网关双面鉴权与作用域凭据
- [ ] P1-3 托管云模型边界
- [ ] P1-4 网关 MCP 代理与知识库路由
- [ ] P1-7 端到端回归用例
- [ ] P1-8 CLI 快捷固定与深链

### 阶段 4：版本兼容基建（双方共同空白，单独立项，见决策项 D-2）

- [ ] 版本大小比较能力（`binarySemver` 补 `compareVersions` / `satisfiesMinimum`）
- [ ] 预设增加版本能力描述（`minSupportedVersion` + `keyIntroducedIn`）
- [ ] 配置构建上下文透传已安装版本
- [ ] 权限模式 / 推理强度按版本过滤（优先 `bypassPermissions` / `fullAccess`）
- [ ] 渲染层字段组件引入版本参数

### 阶段 5：OpenCode 双形态（依赖阶段 4）

- [ ] P1-9 OpenCode v1 / v2 形态分流与构建器分叉
- [ ] OpenCode MCP 注入按形态分叉
- [ ] OpenCode 升级前形态变更提示

### 阶段 6：体验优化

- [ ] P2-1 写盘并行化
- [ ] P2-2 技能目录哈希冲突检测
- [ ] P2-7 诊断结果跳转
- [ ] P2-11 依赖模型统一

---

## 4. 实施注意事项

1. **通道形态不同**：外部形态走 4 条强类型 IPC，本仓库走 nodeServer REST + `NodeIPCServerUrl` 枚举。落位时统一转为 `src/main/utils/nodeServer/server/ai/codeCli/handlers.ts` 的 handler 形态（`{data: ...}` 返回体），不引入 IPC schema 体系。

2. **预设字段落位**：本仓库的 `CodeCliToolPreset` 定义在 `src/shared/types/codeCli.ts`（非 `data/presets/`），新增字段一律加在此处，保持单一事实源。

3. **两类安装机制并存**：`npmNativeBinary`（有预编译平台包时从 registry 拉 tarball 覆盖 stub）与 `npmAllowBuilds`（无预编译包时允许源码编译）互补，两者都需保留，不可二选一。

4. **模块边界**：本仓库已按 `launcher.ts` / `packageManager.ts` / `configWriter.ts` 拆分，禁止合并为单一文件；单文件不超过 250 行。

5. **命名与脱敏**：新增代码沿用 `yuan-` / `YUNA_` / `@yuan` 前缀体系；注释只描述本仓库行为，禁止出现外部项目名称与溯源表述。提交前执行 `pnpm run rules:check`。

6. **模型写入路径的既有缺陷（本次一并修正）**：
   - 网关模式写盘用裸模板拼 `providerId:model`，未走 `formatGatewayModelId`（供应商标识含冒号时产出不可解析地址，而对账路径会抛错）
   - 托管云模型排除谓词、作用域凭据、模型地址保留标识判定需与 P1-3 一并引入
   - 全量 `yuna-` 前缀条目在每次写入时被清空，用户自建的同名前缀条目会被误删
   - 完整清单与逐工具落点见 [审计文档第 2 节](./code-cli-model-write-version-compat-audit.md)

7. **测试要求**：新增与修改的代码需补齐 Jest 单测；主进程逻辑层按 TDD 推进；渲染侧组件补 `__tests__`。

8. **版本差异化定制的边界**：当前写盘路径**完全版本盲**。引入版本分流后需注意：
   - 版本比较能力目前只有归一化与精确相等，**缺大小比较**，需先补 `compareVersions`
   - 「版本未知」必须走**保守默认**（按最老版本写），不得默认按最新版写
   - OpenCode v2 形态**不可逆**：v2 形态在 v1 下完全无法识别 → 只能按已安装版本分流，不能统一升级形态
   - v2 形态需**省略 `$schema`**（线上 schema 仍为陈旧 v1 且 `additionalProperties: false`，否则编辑器报红）
   - 逐键对照表见 [审计文档第 3.7 节](./code-cli-model-write-version-compat-audit.md)

---

## 5. 验收标准

- 阶段 1：新增/修改文件通过 `pnpm run lint`、`pnpm run typecheck`、对应 Jest 用例；`pnpm run rules:check` 通过
- 阶段 2：Hermes home 解析在自定义 `HERMES_HOME` 下写盘命中正确目录；诊断检查在托管工具损坏与未登录场景给出正确结论；托管进程状态变化在 1 秒内反映到界面（不再依赖 5 秒轮询）
- 阶段 3：安装旧版本 CLI 后高版本专属选项不再写入；OpenCode v1 写出 v1 形态、v2 写出 v2 形态，两形态下模型可选、凭据生效、MCP 条目被识别、推理开关生效；「最新版本未知」有独立提示
- 阶段 4：安装/卸载 CLI 时技能模板同步到位且归属校验生效；MiniMax Code 可完整走「安装 → 配置 → 启动」；网关双面鉴权与作用域凭据的越权请求被拒绝
- 阶段 5：写盘耗时下降且回滚语义不变；诊断结论可一键跳转到对应设置页
- 阶段 6：切换供应商后配置文件内容随之变化；连接对账仍能正确识别磁盘连接；旧键段在下次写盘时被清理

---

## 6. 待确认决策项

| 编号 | 决策 | 影响 | 建议 |
| --- | --- | --- | --- |
| D-1 | 托管供应商键是否改为反映真实供应商（P0-7） | **破坏性变更**：已落盘配置文件的键段形态改变；需同步构建器 / 对账 / 清理 / 界面 / 自身登录判定 | 方案 A（直接切换 + 读侧兼容新旧键） |
| D-2 | 版本兼容是否单独立项 | 需为每个受管键补「引入版本」元数据，长期维护成本随上游发版增长 | 方案 A（单独立项，但先只做权限模式按版本过滤 + OpenCode 双形态） |
| D-3 | OpenCode v1 / v2 形态分流策略（P1-9） | 统一升级形态会打断仍装 v1 的用户；统一维持 v1 形态会让 v2 下推理开关与 MCP 静默失效 | 方案 A（按已安装主版本分流，版本未知走 v1） |

> 决策项的完整方案对比与代价评估见 [审计文档第 7 节](./code-cli-model-write-version-compat-audit.md#7-待确认决策项)。

---

## 7. 问题清单索引（审计文档 C 编号 → 本文档 P 编号）

| C 编号 | 摘要 | 本文档条目 | 阶段 |
| --- | --- | --- | --- |
| C-1 | 全链路零版本门禁（双方共同空白） | 阶段 4 | 4 |
| C-2 | 已安装版本从不执行二进制获取 | P2-13 | 2 |
| C-3 | 写盘绕过严格地址格式化函数 | P0-8 | 1 |
| C-4 | 托管供应商键用固定工具名 | P0-7 | 3 |
| C-5 | 角色模型场景仍写主模型键 | P0-8 | 1 |
| C-6 | 长上下文标记带空格写 | P0-8 | 1 |
| C-7 | 最新版本查询失败误报「已是最新」 | P2-12 | 1 |
| C-8 | 工具快照最新版本字段从未赋值 | P2-9 | 1 |
| C-9 | 应用事实模型永不产出「冲突」态 | P2-10 | 1 |
| C-10 | 两套并行依赖模型 | P2-11 | 1 |
| C-11 | Pi / Hermes 缺配置块过滤器 | P2-14 | 1 |
| C-12 | Hermes 网关模式写明文密钥 | P0-8 | 1 |
| C-13 | Gemini 系「flash 后缀改写」规避未接线 | P2-15 | 2 |
| C-14 | 无版本差异化逻辑，OpenCode 无条件下发 v1 形态 | P1-9 | 4 / 5 |

---

## 8. 关联文档

| 文档 | 内容 |
| --- | --- |
| [code-cli-model-write-version-compat-audit.md](./code-cli-model-write-version-compat-audit.md) | 逐工具模型写入规格、版本兼容审计、版本差异化定制专项、问题清单 C-1 ~ C-14、批次实施顺序、决策项 |
| [ide-agent-parity-roadmap.md](./ide-agent-parity-roadmap.md) | IDE 智能体能力路线图（编程 CLI 相关的智能体侧能力） |
