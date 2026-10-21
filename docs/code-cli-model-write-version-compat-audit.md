# 编程 CLI 逐工具模型写入与版本兼容审计

> 本文档逐工具审计「编程 CLI」的**模型写入**（模型 id 落到配置文件哪个键、写成什么形态）与**版本兼容**（是否存在按已安装版本的门禁、版本如何获取、如何比较）两条链路。
> 文档只描述本仓库行为与通用工程实践，不含任何外部项目标识。
> 配套文档：[`code-cli-capability-gap-port-plan.md`](./code-cli-capability-gap-port-plan.md)（能力差距与分阶段实施计划）。

---

## 1. 审计结论摘要

| 编号 | 结论 | 影响 |
| --- | --- | --- |
| C-1 | **全链路零版本门禁**。配置写路径的每一个键都不按已安装版本条件化；权限模式、推理强度、上下文标记全部按「所有版本能力的并集」静态枚举下发 | 旧版本 CLI 收到不认识的枚举值时行为未定义，平台无防御 |
| C-2 | **已安装版本从不通过执行二进制获取**。版本只来自 `mise ls --json` 的安装槽元数据 | 被替换/被补装的原生二进制与包装版本不一致时不可见；`runnable` 等价于「有安装条目」，不校验可执行 |
| C-3 | **写盘与启动两条链路的模型地址格式不一致**。写盘用裸模板拼 `providerId:model`，启动与对账走会抛错的严格格式化函数 | 供应商标识含冒号时产出不可解析地址 |
| C-4 | **托管 provider 键使用固定工具名**（如 `yuna-codex`），不反映用户实际选中的供应商 | 配置文件看不出当前是哪个供应商；对账只能靠 baseUrl + 模型比对，换供应商时配置文件内容几乎不变 |
| C-5 | **角色模型场景下仍写主模型键**，主模型会覆盖角色模型 | 用户配置了 sonnet/opus 角色模型后，主模型键仍被写入，角色配置不生效 |
| C-6 | **长上下文标记带空格写入**（`model [1M]`） | 目标 CLI 只剥离 bracket token，会残留尾随空格导致模型 id 不匹配 |
| C-7 | **「最新版本」查询失败时界面显示「已是最新」** | registry 故障被误报为已是最新，且无「版本未知」态 |
| C-8 | **工具快照的最新版本字段声明但从未赋值**，注入点也未接线 | 「可升级」判定失准；轮询快照拿不到最新版本 |
| C-9 | **应用事实模型永不产出「冲突」态**，管理器内相关分支与界面徽标为死代码 | 多版本残留被降级为「安装异常」，语义不准 |
| C-10 | **两套并行依赖模型**，其中一套为空且为死代码 | 卸载阻断依赖判定与包管理器的依赖模型不一致 |
| C-11 | **Pi / Hermes 缺少配置块过滤器**，用户配置原样透传 | 用户可写入任意键到受管配置文件 |
| C-14 | **无任何版本差异化定制逻辑**：写盘无条件下发 **OpenCode v1 形态**，其中 3 个键在 OpenCode v2 下被明确忽略 | V2 下推理开关失效、MCP 条目被忽略、编辑器 schema 校验报错 |

---

## 2. 模型写入全链路

### 2.1 公共管线

```
渲染层选择模型
  → 剥离 provider 前缀（providerId/ 前缀）
  → 网关模式改写为 providerId:apiModelId
  → 构建器按工具写入配置文件
  → 启动时按工具决定是否追加 --model 参数
```

模型 id 解析顺序（`nodeServer/server/ai/codeCli/writeConfig.ts:130-179`）：

1. 渲染层显式传入的 `model`（前缀已剥离）
2. 供应商账户默认模型 → 剥离前缀
3. 面板存储记录 `configs[toolId].providers[providerId].modelId` → 剥离前缀
4. 皆无 → 报错「缺少模型参数，请先在面板中选择模型」

网关改写（`writeConfig.ts:218`）：

```ts
modelValue = modelValue ? `${providerId}:${modelValue}` : ''
```

> **C-3**：此处为裸模板拼接，未走 `formatGatewayModelId`（该函数在供应商标识含冒号时抛错）。对账路径 `getConnection.ts:91` 走的是严格函数 → 写盘能成功、对账会失败。

### 2.2 逐工具写入规格

| 工具 | 配置文件 | 模型键 | 写入值 | 网关模式值 | 供应商键 | 上下文窗口键（缺省） | 备用模型展开 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| claude-code | `~/.claude/settings.json` | `env.ANTHROPIC_MODEL` | 裸模型 id | `providerId:apiModelId` | 无 | 无 | 无 |
| openai-codex | `~/.codex/config.toml` + `auth.json` | 顶层 `model` | 裸模型 id | `providerId:apiModelId` | `model_provider = yuna-codex` | 无（`model_context_window` 每次被删） | 无 |
| opencode | `~/.config/opencode/opencode.json` | 顶层 `model` | `yuna-opencode/<id>` | `yuna-opencode/providerId:apiModelId` | `provider["yuna-opencode"]` | `limit.context`（缺省省略） | ✅ 追加到 `models` 映射 |
| qwen-code | `~/.qwen/settings.json` | `model.name` | 裸模型 id | `providerId:apiModelId` | 无（`envKey: YUNA_QWEN_API_KEY` 标记） | 无 | 无 |
| kimi-code | `~/.kimi-code/config.toml` | `models.<key>.model` | 裸模型 id | `providerId:apiModelId` | `providers` / `models` 共用 `yuna-kimi` | `max_context_size`（缺省 `128000`） | 无 |
| pi | `~/.pi/agent/models.json` + `settings.json` | `settings.defaultModel` | 裸模型 id | `providerId:apiModelId` | `defaultProvider = yuna-pi` | `models[].contextWindow`（缺省省略） | ✅ 追加到 `models` 数组 |
| hermes | `~/.hermes/config.yaml` + `.env` | `model.default` | 裸模型 id | `providerId:apiModelId` | 无（`model.provider = 'custom'`） | 无 | 无 |
| antigravity-cli | 无配置文件 | — | 启动参数 `--model` | `gemini-api://<providerId>/models/<apiModelId>` | 无 | 无 | 无 |

补充事实：

- **Codex**：`wire_api: 'responses'` 与 `requires_openai_auth: true` 为硬编码字面量，与供应商协议无关。
- **OpenCode**：`provider.<key>.name` 写的是键本身（`"yuna-opencode"`）。
- **Kimi**：`default_model` 放的是**供应商键**而非模型 id，模型 id 只在 `models.<key>.model`。这是全链路唯一特例。
- **Hermes**：`model.api_key` 直连模式写引用 `${YUNA_HERMES_API_KEY}`，真实密钥在 `.env`；**网关模式写明文密钥** → 破坏 `isHermesManagedRef` 判定，导致清理/自身登录路径无法清除 YAML（见 C-12）。
- **Antigravity**：`--model` 参数 + `--gemini_dir=<隔离目录>`，隔离目录内写 `settings.json`（`modelProvider: 'gemini'`）；真实 `~/.gemini` 不受影响；注入 `GEMINI_API_KEY` 与可选 `GOOGLE_GEMINI_BASE_URL`。
- **备用模型来源**：`runtime.ts:135-141` 从供应商账户的 `fallbackModels` 读取 → 去前缀 → 去重 → 排除主模型；**仅直连模式**转发（`writeConfig.ts:250`）。

### 2.3 协议到包名 / api 字段映射

**OpenCode `npm` 字段**（`configRender.ts:258`）：

| 协议 | npm 包 |
| --- | --- |
| `anthropic-messages` | `@ai-sdk/anthropic` |
| `openai-responses` | `@ai-sdk/openai` |
| `google-gemini` | `@ai-sdk/google` |
| `openai-completions` / 缺省 | `@ai-sdk/openai-compatible` |

推理选项（仅当 `supportsReasoning` 为真）：

| 协议 | 写入 |
| --- | --- |
| `anthropic-messages` | `reasoning: true` + `options.thinking = { budgetTokens: 10000, type: 'enabled' }` |
| `google-gemini` | `reasoning: true` + `options.thinkingConfig = { includeThoughts: true, thinkingBudget: -1 }` |
| 其他 | `reasoning: true` + `options.reasoningEffort = 'medium'` |

**Pi `api` 字段**（`configRender.ts:272`）：

| 协议 | api |
| --- | --- |
| `anthropic-messages` | `anthropic-messages` |
| `google-gemini` | `google-generative-ai` |
| `openai-responses` | `openai-responses` |
| `openai-completions` / 缺省 | `openai-completions` |

Pi 的 baseUrl 归一（`configRender.ts:64`）：

| api | baseUrl |
| --- | --- |
| `google-generative-ai` | 追加 `/v1beta` |
| `anthropic-messages` | 裸主机（不加 `/v1`，已有 `/v1` 保留） |
| 其他 | 追加 `/v1` |

**Hermes `api_mode`**（`configBuilders/hermes.ts:15`）：

| 协议 | api_mode |
| --- | --- |
| `anthropic-messages` | `anthropic_messages` |
| `openai-responses` | `codex_responses` |
| 其他 | `chat_completions` |

### 2.4 受管键清单

`src/main/utils/aiRuntime/codeCli/constants.ts`：

**Claude 顶层**：`attribution`、`effortLevel`
**Claude 权限**：`permissions.defaultMode`
**Claude 环境变量（26 项）**：

```
ANTHROPIC_BASE_URL            ANTHROPIC_MODEL                   ANTHROPIC_API_KEY
ANTHROPIC_AUTH_TOKEN           ANTHROPIC_DEFAULT_SONNET_MODEL    ANTHROPIC_DEFAULT_SONNET_MODEL_NAME
ANTHROPIC_DEFAULT_OPUS_MODEL   ANTHROPIC_DEFAULT_OPUS_MODEL_NAME ANTHROPIC_DEFAULT_FABLE_MODEL
ANTHROPIC_DEFAULT_FABLE_MODEL_NAME                                   ANTHROPIC_DEFAULT_HAIKU_MODEL
ANTHROPIC_DEFAULT_HAIKU_MODEL_NAME                                   CLAUDE_CODE_SUBAGENT_MODEL
ENABLE_TOOL_SEARCH             CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS
CLAUDE_CODE_EFFORT_LEVEL       DISABLE_AUTOUPDATER
CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC                              CLAUDE_CODE_MAX_OUTPUT_TOKENS
CLAUDE_CODE_DISABLE_BUNDLED_SKILLS                                    DISABLE_COMPACT
CLAUDE_CODE_DISABLE_1M_CONTEXT CLAUDE_CODE_MAX_CONTEXT_TOKENS
CLAUDE_CODE_DISABLE_TERMINAL_TITLE                                    DISABLE_EXTRA_USAGE_COMMAND
CLAUDE_CODE_ATTRIBUTION_HEADER
```

> `ANTHROPIC_API_KEY` 列入受管但**从不写入**——目的只是把磁盘上残留的同名键删掉，避免它优先于 `ANTHROPIC_AUTH_TOKEN` 造成静默覆盖。

**Codex 顶层（11 项）**：`approval_policy`、`sandbox_mode`、`default_permissions`、`model_reasoning_effort`、`disable_response_storage`、`personality`、`model_verbosity`、`model_context_window`、`model_auto_compact_token_limit`、`review_model`

**OpenCode 顶层**：`autoCompact`、`maxTurns`、`permission`；可写：`autoCompact`、`permissionMode`

**Qwen 分节**：
- 可写：`general.vimMode`、`general.enableAutoUpdate`、`ui.hideBanner`、`privacy.usageStatisticsEnabled`、`tools.approvalMode`、`permissions.autoMode`
- 受管（额外）：`general.preferredEditor`、`general.outputLanguage`、`general.cleanupPeriodDays`、`context.fileName`

**Kimi 顶层**：`default_permission_mode`、`default_plan_mode`、`merge_all_available_skills`、`telemetry`
**Kimi 分节**：
- 可写：`thinking.enabled`、`background.keep_alive_on_exit`、`experimental.micro_compaction`
- 受管（额外）：`thinking.effort`、`loop_control.max_steps_per_turn`、`loop_control.max_retries_per_step`、`loop_control.reserved_context_size`、`background.max_running_tasks`

**Hermes 模型段**：`provider`、`default`、`base_url`、`api_key`、`api_mode`

**Pi / Antigravity**：无受管键常量。Pi 的「受管」完全由 `yuna-` 前缀与 `defaultProvider`/`defaultModel` 这一对键界定。

### 2.5 自身登录与清理

| 工具 | 自身登录（写入文件 / 移除的键） | 清理（移除的键） |
| --- | --- | --- |
| claude-code | 写 `settings.json`；移除 `ANTHROPIC_*` 三键 | 顶层受管键 + `permissions.defaultMode` + 全部受管环境变量 |
| openai-codex | 写 `config.toml`（+ 可能删 `auth.json`）；移除 `model`、`model_provider`、全部 `yuna-` 供应商 | 同上 + `auth.json` 的 `OPENAI_API_KEY`；无 ChatGPT 令牌时**删除文件** |
| qwen-code | 写 `settings.json`；移除 `model`、`YUNA_` 环境变量、受管模型条目、`security.auth.selectedType` | 同自身登录 |
| kimi-code | 写 `config.toml`；移除 `default_model`、全部 `yuna-` 表 | 受管顶层 + 受管分节 + `yuna-` 表 + `default_model` |
| pi | 写 `models.json` + `settings.json`；移除 `yuna-` 供应商；`defaultProvider` 为 `yuna-` 前缀时才删 `defaultProvider`/`defaultModel` | 同自身登录 |
| hermes | 复用清理逻辑（写 `config.yaml` + `.env`） | `model` 五键（**仅当 `api_key` 是平台引用**）+ `.env` 条目 |
| opencode | **不支持**（不写任何文件） | 顶层受管键 + `compaction.auto` + `yuna-` 前缀的顶层 `model` + `yuna-` 供应商 |
| antigravity-cli | 无配置文件 | 无（隔离设置文件保留） |

### 2.6 配置块过滤规则

| 工具 | 允许持久化的用户字段 | 校验规则 |
| --- | --- | --- |
| claude-code | `attribution`、`effortLevel`、`permissions.defaultMode`、角色模型环境变量（4 角色 × 2 键）+ `CLAUDE_CODE_SUBAGENT_MODEL`、其余受管环境变量仅接受布尔型值 | `defaultMode ∈ CLAUDE_PERMISSION_MODES`；`effortLevel ∈ CLAUDE_REASONING_EFFORTS`；角色模型值去标记后非空；其余受管环境变量仅接受 `true/false/'true'/'1'/'0'` |
| openai-codex | `goalMode`、`remoteCompaction`、`disableResponseStorage`、`permissionMode`、`reasoningEffort` | `permissionMode ∈ CODEX_PERMISSION_MODES`；`reasoningEffort ∈ CODEX_REASONING_EFFORTS` |
| opencode | `autoCompact`、`permissionMode`；`env.OPENCODE_REASONING` 仅接受字面量 `'true'` | `permissionMode ∈ OPEN_CODE_PERMISSION_MODES` |
| qwen-code | 按分节白名单 | `tools.approvalMode ∈ QWEN_APPROVAL_MODES`；`permissions.autoMode` 仅保留 `classifyAllShell: true` |
| kimi-code | 顶层 + 分节白名单 | `default_permission_mode ∈ KIMI_PERMISSION_MODES` |
| **pi / hermes / antigravity** | **无过滤器，配置块原样透传** | 无（C-11） |

> 另注：`env.ANTHROPIC_MODEL` 出现在用户配置块中会被**丢弃**（既不在角色列表、值也不是布尔型）→ 平台写入值始终生效。

---

## 3. 版本兼容全链路

### 3.1 已安装版本获取

| 环节 | 实现 |
| --- | --- |
| 命令 | `mise ls --json <tool>` |
| 输出形态 | 映射 `{ [后端spec]: Array<{version?, active?}> }` |
| 展平 | 取所有值后展平，过滤无 `version` 的条目 |
| 「可运行」判定 | `entries.length > 0`（**等价于有安装条目，不执行二进制**） |
| 权威条目 | 优先 `active === true`；否则取唯一条目；否则取首个条目 |
| 失败语义 | 任何异常 → `{ entries: [], runnable: false }`，与「未安装」不可区分 |
| 二进制自报版本 | **从不获取**。全仓库的 `--version` 调用仅存在于：AI agent 工具的 `checkCliInstalled`、终端应用探测、DSH 错误信息装饰、Python 运行时校验 |

**影响**：包装版本与补装的原生二进制版本可以不一致而不被察觉；坏掉的存根二进制仍被报告为「已就绪」。

### 3.2 最新版本获取与比较

| 环节 | 实现 |
| --- | --- |
| 命令 | `mise latest [--minimum-release-age 0s] <tool>` |
| 缓存 | 10 分钟，键为 mise spec |
| 失效点 | 安装成功、升级成功 |
| 预发布 | 仅 DSH 预设开启，附加 `--minimum-release-age 0s` 且置 `MISE_PRERELEASES=1` |
| 失败 | 返回 `null`；空输出会被缓存为 `null`（与注释描述不一致） |
| 第二份缓存 | 包管理器内另有一份 10 分钟缓存，键为包名 + 预发布后缀，**生产环境无调用点**（死代码） |

**可升级判定**（渲染层）：

```ts
canUpgrade =
  managed &&
  latest !== null &&
  latest !== current &&
  (current ? isNewerVersion(latest, current) : true)
```

- `managed` 要求 `installStatus === 'installed'`；系统 PATH 安装的版本**永不显示可升级**
- `isNewerVersion`：两侧均为合法 semver 时用 `semver.gt`；否则退化为字符串不等（**任何差异都算更新，含降级**）
- `latest === null` → `canUpgrade === false` → 界面显示「已是最新」（C-7）

**界面状态模型**（`VersionStatus`）：

- `installed`、`isSystemInstalled`、`installStatus`、`installError`、`current`、`latest`、`canUpgrade`
- `operation`（install/upgrade/remove × installing/updating/failed）**声明但从未赋值**，实际操作状态分散在三处：持久化的 `installStatus`、组件内 `Set` 集合、组件内错误对象
- `applicationFact`（应用事实）与 `uninstallBlockReason`（卸载阻断原因）

### 3.3 应用事实模型

事实计算（`binaryFacts.ts:29-68`）：

| 条件 | 结果 |
| --- | --- |
| 无安装条目且可运行 | `unknown`（`query_failed`） |
| 无安装条目且不可运行 | `absent` |
| 多版本并存且无 active 条目 | `broken`（版本取末条） |
| 指定版本未命中 | `broken` |
| 有安装但不可运行 | `broken`（**生产路径不可达**：非空条目必然 `runnable === true`） |
| 其他 | `applied` |

**「冲突」态永不可达**（C-9），导致以下分支全是死代码：

- 安装决策树中的「检测到多个版本并存，请先手动清理后再安装」
- 卸载决策树中的「检测到多个版本并存，无法安全卸载」
- 界面上的「多版本并存」危险徽标与提示
- 对应的三条多语言文案

实际生效的多版本信号是 `broken` → 徽标「安装异常」+ 提示「检测到安装残留，建议重装以恢复完整功能」。

### 3.4 版本门禁：**完全缺失**

已逐项核查全部 11 个工具的写盘键，**没有任何一个按已安装版本条件化**：

| 工具 | 键 | 门禁 |
| --- | --- | --- |
| claude-code | `effortLevel`、`attribution`、`permissions.defaultMode`、`env.ANTHROPIC_*`、长上下文标记 | 无。仅枚举成员校验（枚举取值是所有版本能力的并集） |
| openai-codex | `features.goals`、`disable_response_storage`、`model_reasoning_effort`、`approval_policy`/`sandbox_mode`、`wire_api: 'responses'` | 无 |
| opencode | `compaction.auto`、`permission`、`options.thinking`、`options.thinkingConfig`、`options.reasoningEffort`、`limit.context` | 无。门禁来自**供应商协议**与**模型能力**，与 CLI 版本无关 |
| qwen-code / kimi-code / pi / hermes | 全部键 | 无 |
| deepseek-harness | 凭据文档布局（`version: 1`） | 无。这是**配置文件自身的文档结构版本**，不是 CLI 版本 |

配套事实：

- 配置构建上下文 `BuildConfigContext` **没有版本字段**；预设 `CodeCliToolPreset` 也没有
- 写盘入口 `writeConfigFilesHandler` **从不调用**版本查询
- 权限模式**不按版本校验**：`bypassPermissions`（Claude）、`fullAccess`（Codex，对应 `approval_policy: 'never'` + `sandbox_mode: 'danger-full-access'`）无论已安装版本多旧都会写盘
- 渲染层字段组件的 props **没有 version 字段**（`{ cliTool, config, onChange }`），即使想做门禁也拿不到版本
- 长上下文支持是**模型侧静态常量**（ fable/opus/sonnet/subagent 支持，haiku 不支持），与 CLI 版本无关
- 平台内**唯一的版本 pin** 是 ACP 桥接包的精确版本（禁 range 防漂移），钉的是桥接包不是 CLI 本体
- **没有最小/最大支持版本区间，没有已知不兼容版本清单**

> 结论：版本兼容是**两侧共同的空白**，不是单向差距项。但它是真实风险：旧版本 CLI 收到不认识的枚举值或键时行为未定义。

### 3.5 升级链路

`BinaryManager.upgradeTool` 完整序列：

| 步骤 | 动作 |
| --- | --- |
| 1 | 操作互斥（串行化所有破坏性操作） |
| 2 | 解析定义与注入点 |
| 3 | 计算目标版本（显式目标 → 预设请求版本 → `latest`） |
| 4 | 校验目标版本（`latest` 或合法 semver） |
| 5 | **运行中进程拦截**（Windows 任务列表查同名进程；失败放行）——置于版本查询之前，避免白做网络往返 |
| 6 | **解析 latest**：`latest` 必须先解析为具体版本，解析失败**拒绝升级**（不盲升 `@latest`） |
| 7 | 执行 `mise use -g <spec>@<version>`（pipx 后端走 pip 镜像链；shell-out 后端先确保 node 运行时就绪） |
| 8 | `mise prune` + `reshim`（**容错**：失败仅告警，不连坐升级；pipx 后端跳过） |
| 9 | 原生二进制补装（失败即升级失败） |
| 10 | 升级后事实复验（非 `applied` 即失败） |
| 11 | 必需 peer 依赖运行时解析校验 |
| 12 | 失效最新版本缓存 + 广播变更事件 |

**回滚：无。** 升级中途失败时：

- 没有快照/恢复逻辑
- 旧版本仍留在磁盘上，但**全局配置指针已指向新版本**，旧版本不再是生效版本
- 可恢复手段只有手动 `mise use -g <tool>@<旧版本>` 或 `mise unuse -g <tool>`
- 唯一「旧版本仍生效」的场景是 prune 失败：新版本已生效，升级报成功
- 面板持久化的版本号不回滚（仍显示升级前版本），错误行会显示失败原因

### 3.6 安装决策树

| 事实状态 | 有无定向版本 | 结果 |
| --- | --- | --- |
| 未知工具 | — | 拒绝「未知的工具」 |
| 非法版本号 | — | 拒绝「非法版本号」 |
| 冲突 | — | 拒绝「检测到多个版本并存」（**死分支**） |
| 未知 | — | 拒绝「无法确认当前安装状态，已阻止安装」（fail-closed） |
| 已就绪 | 无 | 成功「该工具已安装，无需重复安装」 |
| 已就绪 | 有 | 转安装流程（定向重装） |
| 已消失 | 任意 | 转安装流程 |
| 安装异常 | 任意 | 转安装流程（自愈路径） |

---

### 3.7 版本差异化定制逻辑专项排查

#### 3.7.1 结论

> **两侧仓库都不存在任何「按 CLI 版本分支」的配置 / 启动 / 参数逻辑。**
> 写盘路径 100% 版本盲。OpenCode 亦**无 v1 / v2 分流处理**，两侧都**无条件下发 V1 形态**的 `opencode.json`。

这不是搜索遗漏，而是可复核的结构性事实：

- 本仓库配置写盘入口 `nodeServer/server/ai/codeCli/writeConfig.ts` **全文不含** `version` / `getInstalledVersion`
- `BuildConfigContext`（`configBuilders/context.ts:14-48`）**无版本字段**
- `CodeCliToolPreset`（`src/shared/types/codeCli.ts:24-54`）**无版本字段**
- 外部形态的 `src/renderer/pages/code/cliConfig/**` 整棵树**零**引用 CLI 已安装版本（只有供应商端点 URL 版本辅助函数）

#### 3.7.2 排查证据

| 排查项 | 结果 |
| --- | --- |
| 版本字面量（`v1`/`v2`/`2.0`/`1.0`） | 两侧命中全部是**供应商端点 URL**（`/v1`、`/v1beta`、`/v2beta`）、**配置文件结构版本**（DSH 凭据文档 `version:1`）、**注释**（`terminalCommands.ts:26` 记录某 CLI 版本实测行为但代码不分支）、或**测试夹具**。生产代码无 CLI 版本字面量 |
| 版本比较（`>= 2`、`major === 2`、`semver.satisfies`） | 两侧编程 CLI 路径**零命中**。本仓库仅有的 semver 比较是「可升级」徽标与安装目标版本校验 |
| 版本读取点 | 本仓库 4 处：来源探测、确保安装、界面状态载荷、安装目录路径拼装 —— **全部与配置写盘无关**。外部形态 2 处：只读 `availability.source` / `availability.path` |
| 配置 schema URL | 两侧均为**无版本号**的 `https://opencode.ai/config.json`；**无** `config.v2.json` 或任何带版本变体 |
| `node_modules` / `packages` / `vendor` 内的 opencode 包 | 两侧**均无**（CLI 运行时由 mise 安装，非项目依赖） |
| `package.json` / `pnpm-lock.yaml` 的 opencode 依赖或版本 pin | 两侧**均为零命中** |

#### 3.7.3 OpenCode v1 → v2 破坏性变化逐键对照

OpenCode v2 的官方迁移指南明确「V1 形态受支持，运行时内存归一化，不重写源文件」，但同时列出了一批**「接受但不生效」**的字段 —— 这些字段被 V2 忽略并发出警告。另有社区 issue 报告线上 schema 仍为陈旧 V1 且 `additionalProperties: false`，编辑器会拒绝 V2 的 `providers` 键。

**本仓库当前写盘的 OpenCode 键集**（`configBuilders/opencode.ts`，203 行）：

| 作用域 | 键 | 行号 |
| --- | --- | --- |
| 顶层 | `$schema` | 157 |
| 顶层 | `model` | 159 |
| 顶层 | `provider`（单数） | 160 |
| 顶层 | `compaction.auto` | 187 / 154 |
| 顶层 | `permission`（`'ask'` / `'deny'`） | 188-189 |
| 顶层 | `mcp` | 200 |
| `provider.<k>` | `npm` | 163 |
| `provider.<k>` | `name` | 164 |
| `provider.<k>` | `options` → `{apiKey, baseURL, headers?}` | 165 / 41-53 |
| `provider.<k>` | `models` | 168 |
| `…models.<id>` | `name` | 94 |
| `…models.<id>` | `limit.context` | 32 / 95 |
| `…models.<id>` | `reasoning` | 65 / 76 / 82 |
| `…models.<id>` | `options.thinking` | 67 |
| `…models.<id>` | `options.thinkingConfig` | 76 |
| `…models.<id>` | `options.reasoningEffort` | 83 |
| `mcp.<n>` | `type`、`command`（argv）、`environment`、`enabled: true`、`url`、`headers` | `configBuilders/mcp.ts:107-125` |

**与 V2 的逐键对照**：

| 本仓库写的 V1 形态 | V2 原生形态 | 兼容性 | 影响 |
| --- | --- | --- | --- |
| `provider`（单数） | `providers`（复数） | 官方称接受并归一化；社区 issue 报告 V2 运行时读复数、忽略单数 | 供应商条目可能整体不生效 |
| `provider.<k>.npm` = `@ai-sdk/*` | `package` = `aisdk:@ai-sdk/*` 或 `@opencode/ai/providers/*` | V1 接受并归一化 | 需注意 v2 的 `@opencode/ai/providers/*` 是不同包名空间 |
| `provider.<k>.options.{apiKey, baseURL, headers}` | `settings.{apiKey, baseURL}`，请求头与请求体分出为 `headers` / `body` | V1 接受并归一化 | — |
| `provider.<k>.models.<id>.options.*` | `settings.*` | V1 接受并归一化 | — |
| `provider.<k>.models.<id>.reasoning: true` | **无对应** | ❌ **接受但不生效**（V2 忽略并发警告） | **推理开关在 V2 下失效** |
| `mcp.<n>.enabled: true` | `disabled: false`（**V2 无 `enabled` 字段**） | ❌ **接受但不生效**；且「仅 `enabled` 无 `type` 的 V1 条目」被明列为忽略项 | **MCP 条目在 V2 下被忽略** |
| 顶层 `permission: 'ask' \| 'deny'` | `permissions: [{action, resource, effect}]` | V1 接受并归一化 | 语义变化：V2 中外部目录默认允许 |
| `models.<id>.id` | `modelID` | V1 接受 | — |
| `models.<id>.tool_call` / `modalities` | `capabilities.tools` / `capabilities.input` / `capabilities.output` | V1 接受 | — |
| `models.<id>.variants`（对象） | `variants`（数组，条目带 `id`） | V1 接受 | — |
| `compaction.auto` | `compaction.auto` | ✅ **完全一致** | 安全 |
| `models.<id>.limit.context` | `limit.context` | ✅ 一致 | 安全 |
| `models.<id>.limit.output` | `limit.output` | ✅ 一致 | 本仓库未写（无数据源） |
| `$schema: https://opencode.ai/config.json` | 同一 URL，但**线上仍是陈旧 V1 且 `additionalProperties: false`** | ⚠️ | 编辑器会拒绝 `providers` 键；社区给出的规避是**省略 `$schema` 行** |

**另一处结构性风险**：v2 的安装器会**替换**同名的 v1 二进制（两者都用 `opencode` 命令，默认不并存）。本仓库 OpenCode 走 mise registry 后端（`install: 'registry'`，mise 解析 `opencode` 可执行名），**升级到 v2 会直接替换 v1**；且 `mise` 侧无版本 pin，解析的是 registry 最新版。

#### 3.7.4 OpenCode v2 下**实际失效**的本仓库写盘键（3 项）

| 失效项 | 本仓库写入点 | 后果 |
| --- | --- | --- |
| `provider.<k>.models.<id>.reasoning: true` | `configBuilders/opencode.ts:65, 76, 82` | V2 忽略该键并告警 → 推理能力开关不生效 |
| `mcp.<n>.enabled: true` | `configBuilders/mcp.ts:113, 124` + `configBuilders/opencode.ts:126-128`（归一化器**主动补** `enabled: true`） | V2 无 `enabled` 字段 → MCP 条目被判为「无 type 的仅 enabled 条目」→ 整条被忽略并告警 |
| 顶层 `provider`（单数） | `configBuilders/opencode.ts:160` | 若 V2 运行时确实只读复数键 → 供应商条目整体失效（模型不可选） |

> 附带影响：`configBuilders/opencode.ts:126-128` 的 MCP 归一化器是**为 v1 形态设计的**（把字符串 `command` 转 argv、`env` 转 `environment`、`local` 补 `enabled: true`）。在 v2 下这套归一化本身就是把 v1 条目「规范化成 v1 形态」，反而固化了 v1 专有键。

#### 3.7.5 其他 CLI 的版本敏感键清单

以下键在两侧均为**无条件写入**（或仅按用户开关 / 枚举成员过滤），**无任何版本门禁**：

| 工具 | 版本敏感键 | 本仓库行为 | 说明 |
| --- | --- | --- | --- |
| claude-code | `effortLevel`、`attribution`、`permissions.defaultMode`、`ENABLE_TOOL_SEARCH`、`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`、`CLAUDE_CODE_ATTRIBUTION_HEADER`、`CLAUDE_CODE_MAX_CONTEXT_TOKENS` | 全部无条件写入 | 后几项是较新版本引入的特性开关，旧版本收到后行为未定义 |
| openai-codex | `features.goals`、`wire_api: 'responses'`、`model_providers.*`、`approval_policy` / `sandbox_mode` | `features.goals` 按用户开关写；`wire_api` 硬编码 | `features.goals` 是较新版本特性 |
| opencode | 见 3.7.3 全表 | 无条件下发 V1 形态 | **本仓库最严重的版本敏感面** |
| qwen-code | `general.checkpointing`、`general.defaultApprovalMode`、`context.includeDirectories` | **均不写** | 两侧一致缺失，不构成版本风险 |
| kimi-code | `experimental.micro_compaction`（可写）、`thinking.effort`、`loop_control.*`（受管但从不写） | `micro_compaction` 无条件写 | `micro_compaction` 是较新版本特性 |
| gemini-cli | `general.checkpointing`、`general.defaultApprovalMode`、`model.maxSessionTurns`、`model.compressionThreshold`、`context.includeDirectories` | 本仓库**无该工具** | 外部形态无条件写前两项，后三项受管但从不写 |

#### 3.7.6 建议的版本能力描述数据结构

要支撑按版本定制，需要在预设层引入「键 → 引入版本」的映射，并在构建上下文透传已安装版本：

```ts
// 预设层：声明该工具各受管键的引入版本（缺省视为「首个支持版本即支持」）
interface CodeCliToolVersionProfile {
  /** 该工具的首个受支持版本（低于此版本不做任何定制） */
  minSupportedVersion?: string;
  /** 受管键 → 引入版本；未列出的键按「始终支持」处理 */
  keyIntroducedIn?: Record<string, string>;
}

// 构建上下文：透传已安装版本
interface BuildConfigContext {
  /** 已安装版本（未安装或查询失败为 null）；由 BinaryManager.getInstalledVersion 提供 */
  installedVersion?: string | null;
  /** 预设的版本能力描述 */
  versionProfile?: CodeCliToolVersionProfile;
}
```

配合 `binarySemver.ts` 的比较能力（当前只有归一化与精确相等，**缺大小比较**）：

```ts
// binarySemver.ts 需补：归一化后比较大小
export function compareVersions(a: string, b: string): number
export function satisfiesMinimum(version: string | null | undefined, min: string): boolean
```

**OpenCode v2 的双形态支持**还需要一个独立的形态开关（不是简单的版本比较，因为官方允许 v1 形态在 v2 下继续工作）：

```ts
// 预设层：OpenCode 的配置形态
interface OpenCodeConfigShape {
  /** 写盘形态：v1（provider 单数 + npm + options）或 v2（providers 复数 + package + settings） */
  shape: 'v1' | 'v2';
  /** v2 下是否省略 $schema（线上 schema 仍是陈旧 V1 且 additionalProperties:false） */
  omitSchema?: boolean;
}
```

**形态判定建议**：读已安装版本，主版本 ≥ 2 → 写 v2 形态；主版本 < 2 或版本未知 → 写 v1 形态。理由：
- v1 形态在 v2 下**大部分可归一化**，但 `reasoning` / `mcp.enabled` 两个键**确实失效** → 若继续无条件下发 v1，v2 用户会遇到「推理开关无效 + MCP 被忽略」
- v2 形态在 v1 下**完全无法识别** → 不可逆，因此必须按版本分流，不能统一升级形态

---

## 4. 逐工具差距明细

### 4.1 claude-code

| 项 | 现状 | 需补齐 |
| --- | --- | --- |
| 主模型键 | 总是写 `env.ANTHROPIC_MODEL` | 角色模型模式下应**删除**主模型键（C-5） |
| 角色模型 | 角色键存在，但主模型键仍写入，角色配置被覆盖 | 引入「角色模型优先」判定：检测到角色模型时移除主模型键 |
| 长上下文标记 | 渲染层写 `${base} [1M]`（**带空格**） | 改为 `${base}[1M]`（**不带空格**）：CLI 只剥离 bracket token，带空格会残留尾随空格导致模型 id 不匹配（C-6） |
| 角色名伴随键 | 保留原值（含标记） | 写 `*_MODEL_NAME` 时剥离标记 |
| 角色优先级 | 面板侧枚举 fable/opus/sonnet/haiku | 读取时按同一优先级取首个非空，并忽略 `CLAUDE_CODE_SUBAGENT_MODEL` |
| 上下文模型回读 | 无 | 需新增「从角色模型反推当前上下文模型」能力（供面板展示与对账使用） |
| 受管环境变量 | 26 项，与外部形态一致 | 无 |
| 自身登录 / 清理 | 与外部形态一致 | 无 |

### 4.2 openai-codex

| 项 | 现状 | 需补齐 |
| --- | --- | --- |
| 供应商键 | 固定 `yuna-codex` | 应反映用户实际选中的供应商（C-4） |
| `model_providers.<键>.name` | 固定 `"codex"` | 应为用户供应商显示名 |
| 协议校验 | 硬编码 `wire_api: 'responses'`，不校验供应商是否支持 Responses 协议 | 供应商只暴露 chat 协议时应**明确拒绝**并给出原因，而非静默写一个跑不通的配置 |
| `model_context_window` / `model_auto_compact_token_limit` | 在受管列表中，每次写盘被删但不写 | 确认是否需写入（外部形态同样只删不写） |
| 自身登录 / 清理 | 与外部形态一致（含 ChatGPT 令牌回退判定） | 无 |

### 4.3 opencode

| 项 | 现状 | 需补齐 |
| --- | --- | --- |
| 供应商键 | 固定 `yuna-opencode` | 应反映用户实际选中的供应商（C-4） |
| 供应商名 | `provider.<键>.name` 写键本身 | 应为用户供应商显示名 |
| 供应商名清洗 | 仅 `.` → `-` | 应保留 `A-Za-z0-9_-`，空格转 `-`，**非 ASCII 全丢并回退到供应商标识**（避免中文名产出空段） |
| 启动参数 | 不带 `--model`（模型来自配置文件） | 与外部形态一致 |
| 推理开关 | 过滤器产出 `env.OPENCODE_REASONING`，但构建器从不写 → 死代码 | 补写或在过滤器中移除 |
| 备用模型 | 展开为额外 `models` 映射项 | **本仓库增强项**，保留 |
| 自身登录 | 不支持（不写文件） | 与外部形态一致（明确不支持） |
| **配置形态版本分流** | **无条件下发 V1 形态** | **按已安装主版本分流 v1 / v2 形态（C-14，详见 3.7）** |
| **`reasoning` 键** | 无条件写 `provider.<k>.models.<id>.reasoning: true` | **V2 下被忽略并告警** → 推理开关失效；v2 形态需改写位置 |
| **`mcp.<n>.enabled: true`** | 归一化器**主动补**该 V1 专有键 | **V2 无 `enabled` 字段** → MCP 条目整条被忽略并告警；v2 形态需改为 `disabled: false` |
| **MCP 归一化器** | 为 V1 形态设计（字符串 command → argv、env → environment、local 补 enabled） | v2 形态下这套归一化会把条目「规范化成 v1 形态」，反而固化 v1 专有键 → 需按形态分叉 |
| **`$schema`** | 固定 `https://opencode.ai/config.json` | 线上 schema 仍为陈旧 V1 且 `additionalProperties: false` → 写 v2 形态时编辑器会拒绝 `providers` 键；v2 形态建议**省略 `$schema` 行** |
| **`limit.output`** | 不写（无数据源） | 外部形态会写；如需补齐需引入最大输出 token 数据源 |
| **同机并存** | mise registry 装 `opencode` 可执行名，无版本 pin | v2 安装器会替换 v1 二进制，升级不可逆 → 需在升级前提示形态变更 |


### 4.4 qwen-code

| 项 | 现状 | 需补齐 |
| --- | --- | --- |
| 模型键 | `model.name` + `modelProviders.openai[]` 条目 | 与外部形态一致 |
| 供应商标记 | `envKey` 前缀 `YUNA_` | 与外部形态一致 |
| 清理对称性 | 清理时**无条件**删除顶层 `model` | OpenCode 侧是「仅当以 `yuna-` 开头才删」。两套语义不一致，建议统一为条件删除 |
| `security.auth.selectedType` | 写入 `openai`，清理时移除 | 一致 |

### 4.5 kimi-code

| 项 | 现状 | 需补齐 |
| --- | --- | --- |
| `default_model` | 放供应商键（`yuna-kimi`） | 与外部形态一致（外部也放供应商键） |
| 上下文窗口 | `max_context_size` 缺省 `128000` | 与外部形态一致 |
| 供应商键 | 固定 `yuna-kimi` | 应反映用户实际选中的供应商（C-4） |

### 4.6 pi

| 项 | 现状 | 需补齐 |
| --- | --- | --- |
| 模型键 | `settings.defaultModel` + `models[].id` | 与外部形态一致 |
| 备用模型 | 展开为 `models` 数组追加项 | **本仓库增强项**，保留 |
| 配置块过滤 | **无过滤器，原样透传** | 补齐过滤（C-11） |
| 自身登录 / 清理 | `defaultProvider` 为 `yuna-` 前缀时才删 `defaultProvider`/`defaultModel` | 与外部形态一致 |

### 4.7 hermes

| 项 | 现状 | 需补齐 |
| --- | --- | --- |
| 模型键 | `model.default` + `model.api_mode` | 与外部形态一致 |
| 密钥引用 | 直连写引用 `${YUNA_HERMES_API_KEY}`；**网关写明文** | 网关模式也应写引用，真实密钥统一落 `.env`（否则清理/自身登录判定失效）（C-12） |
| 自身登录 / 清理 | 复用清理逻辑，仅当 `api_key` 是平台引用才清 YAML | 与外部形态一致 |
| 配置块过滤 | **无过滤器，原样透传** | 补齐过滤（C-11） |
| 配置文件定位 | 硬编码 `~/.hermes` | 需按运行时 home 解析（见能力差距文档 P0-2） |
| YAML 编辑方式 | 整段渲染 | 外部形态用文档级编辑，保留用户注释与锚点；建议改为文档级编辑 |

### 4.8 antigravity-cli

| 项 | 现状 | 需补齐 |
| --- | --- | --- |
| 模型传递 | `--model gemini-api://<providerId>/models/<apiModelId>` | 与外部形态一致 |
| 隔离目录 | `--gemini_dir=<隔离目录>` + 独立 `settings.json` | 与外部形态一致 |
| 设置文件写入 | 直接写入（非原子） | 改为临时文件 + fsync + rename |
| 协议 | 供应商标识含路径分隔符时报错 | 一致 |
| 「flash 后缀改写」规避 | **缺失** | 外部形态对 Gemini 系 CLI 有专门规避：CLI 会把以 `flash` 结尾的模型名改写成默认模型，导致 `providerId:modelId` 地址被破坏；规避手段是追加哨兵后缀并在网关侧剥离。Yuna 已有哨兵后缀机制（`GEMINI_GATEWAY_MODEL_SUFFIX`）但**未在写盘/启动链路产出**（C-13） |

### 4.9 deepseek-harness

| 项 | 现状 | 需补齐 |
| --- | --- | --- |
| 配置 | 独立配置模块，含跨进程文件锁、幂等回滚、路由归属保护 | 无 |
| 状态推送 | 5 秒轮询 | 改广播推送（见能力差距文档 P0-4） |
| 凭据环境变量清理 | 启动前清理受管凭据键 | 一致 |

### 4.10 qoder-cli / github-copilot-cli

| 项 | 现状 | 需补齐 |
| --- | --- | --- |
| 供应商 | provider-less，仅面板内登录引导 | 一致 |
| 配置文件 | 无 | 一致 |
| 字段组件 | 无 | 一致 |

### 4.11 MiniMax Code（尚未引入）

| 项 | 需补齐 |
| --- | --- |
| 枚举与预设 | 新增 |
| 配置文件 | `~/.minimax/config.yaml`（YAML） |
| 模型键 | `defaultModel` = `custom_provider:<供应商键>/<模型 id>`；`custom_provider.<键>.models` = `{ "<模型 id>": {} }` |
| 协议字段 | `custom_provider.<键>.api ∈ anthropic-messages / openai-completions / openai-responses` |
| 供应商键 | 键名去前缀后作为显示名；清理时**循环**删除所有受管前缀条目 |
| 上下文窗口 | 无 |
| 自身登录 | 仅清理，不写配置面板 |
| 生命周期白名单 | 该包的可选原生依赖需源码编译，必须配合生命周期白名单（见能力差距文档 P0-3） |

### 4.12 Gemini CLI（建议不引入）

外部形态保留该工具但已从面板退役。Yuna 已有 Antigravity 覆盖 Gemini 家族。仅需评估「flash 后缀改写」规避是否对 Antigravity 同样必要（C-13）。

---

## 5. 建议实施顺序（模型写入与版本兼容）

### 批次 A：写入正确性（无模型改动，纯修复）

1. **C-6** 长上下文标记去空格（`model[1M]`），并让角色名伴随键剥离标记
2. **C-3** 写盘路径改走严格地址格式化函数（供应商标识含冒号时报错）
3. **C-12** Hermes 网关模式改写密钥引用，真实密钥统一落 `.env`
4. **C-11** Pi / Hermes 补配置块过滤器
5. **C-9** 应用事实模型补齐「冲突」态可达性，或删除相关死分支与文案
6. **C-10** 合并两套依赖模型，删除空的死代码那份

### 批次 B：供应商键语义（需要改写数据流，影响面较大）

7. **C-4** 托管供应商键改为反映用户实际选中的供应商（需同步：构建器、连接对账、清理逻辑、界面展示、自身登录判定）
8. 供应商名清洗规则补齐（非 ASCII 回退到供应商标识）
9. Codex 增加 Responses 协议能力校验，不支持时明确拒绝

### 批次 C：角色模型与上下文

10. **C-5** 角色模型优先：检测到角色模型时移除主模型键
11. 新增「从角色模型反推上下文模型」的读取能力
12. **C-13** Gemini 系「flash 后缀改写」规避：哨兵后缀在写盘与启动链路产出，网关侧剥离

### 批次 D：版本能力基建（两侧共同空白，需单独立项，见第 7 节决策项 D-2）

13. `binarySemver.ts` 补大小比较（`compareVersions` / `satisfiesMinimum`）—— 当前只有归一化与精确相等
14. 预设增加版本能力描述（`minSupportedVersion` + `keyIntroducedIn`）
15. 配置构建上下文透传已安装版本（`installedVersion`），由既有 `BinaryManager.getInstalledVersion` 提供
16. 权限模式 / 推理强度按版本过滤（优先落地 `bypassPermissions` / `fullAccess` 两项高风险项）
17. 渲染层字段组件引入版本参数，隐藏高版本专属选项
18. **C-7** 「最新版本未知」独立界面态，不再误报「已是最新」
19. **C-8** 工具快照补齐最新版本字段
20. **C-2** 补二进制自报版本校验（与包装版本不一致时告警）

### 批次 E：OpenCode v1 / v2 双形态（依赖批次 D 的 13-15）

21. 预设增加 OpenCode 配置形态开关（`shape: 'v1' | 'v2'`、`omitSchema`）
22. 形态判定：主版本 ≥ 2 → v2 形态；主版本 < 2 或版本未知 → v1 形态（**不可统一升级形态**：v2 形态在 v1 下完全无法识别）
23. v2 形态构建器：`provider` → `providers`、`npm` → `package`（`aisdk:` 前缀或 `@opencode/ai/providers/*`）、`options` → `settings`、模型 `options.*` → `settings.*`、`models.<id>.id` → `modelID`、`reasoning` 键换位、`limit.output` 按需补齐
24. v2 形态 MCP 条目：去掉 `enabled: true`、改用 `disabled: false`；MCP 归一化器按形态分叉
25. v2 形态省略 `$schema` 行（线上 schema 仍为陈旧 V1 且 `additionalProperties: false`）
26. OpenCode 升级前置提示：v1 → v2 不可逆（安装器替换同名二进制），升级前在界面对比形态变更

### 批次 F：工具补齐

27. MiniMax Code 全链路（依赖批次 A 的生命周期白名单）
28. 端到端回归用例覆盖模型写入正确性（逐工具断言配置文件内容；OpenCode 需覆盖 v1 / v2 双形态各一组断言）

---

## 6. 验收要点

- 批次 A：全部有单测覆盖，且不改变既有可用行为
- 批次 B：切换供应商后配置文件内容随之变化；连接对账仍能正确识别磁盘连接
- 批次 C：配置角色模型后主模型键不再写入；上下文模型反推与面板展示一致
- 批次 D：安装旧版本 CLI 后，高版本专属选项不再写入；「最新版本未知」有独立提示
- 批次 E：OpenCode v1 安装 → 写 v1 形态；v2 安装 → 写 v2 形态；两形态下模型可选、凭据生效、MCP 条目被识别、推理开关生效
- 批次 F：MiniMax Code 可完整走「安装 → 配置 → 启动」；端到端用例逐工具断言配置内容

---

## 7. 待确认决策项

以下三项会影响实施范围与破坏性，需在开工前确认。

### D-1 供应商键语义变更（对应 C-4，批次 B 第 7 项）

变更托管供应商键会改变**已落盘配置文件的内容形态**（如 `yuna-codex` → `yuna-DeepSeek` 形式），属于破坏性变更。

| 方案 | 说明 | 代价 |
| --- | --- | --- |
| **A（推荐）** | 直接切换为供应商名形态，读侧兼容新旧两种键 | 旧配置文件的旧键在下次写盘时被清理；连接对账需同时识别两种键 |
| B | 双写（新旧键同时保留） | 配置文件冗余，清理逻辑复杂，第三方工具可能读到旧键 |
| C | 维持现状，仅在界面展示层区分供应商 | 文件内容仍无法区分供应商，连接对账只能靠 baseUrl + 模型比对 |

### D-2 版本兼容是否单独立项（对应批次 D）

批次 D 需要为每个 CLI 的每个受管键补「引入版本」元数据，工作量与长期维护成本都不小（CLI 每次发版都要复核）。

| 方案 | 说明 | 代价 |
| --- | --- | --- |
| **A（推荐）** | 单独立项，但**先只做权限模式按版本过滤**（`bypassPermissions` / `fullAccess` 两项高风险），其余键的引入版本后补 | 需要批次 E 的版本基建先落地（13-15 项） |
| B | 全量做完 | 工作量大，且需建立「CLI 发版 → 复核引入版本」的常态流程 |
| C | 不做，全部依赖 CLI 自身的容错 | 旧版本 CLI 收到不认识的键/枚举时行为未定义 |

### D-3 OpenCode v1 / v2 形态分流策略（对应批次 E）

| 方案 | 说明 | 代价 |
| --- | --- | --- |
| **A（推荐）** | 按已安装主版本分流：≥2 写 v2 形态，<2 或版本未知写 v1 形态 | 需先落地批次 D 的 13-15 项 |
| B | 统一升级到 v2 形态 | **不可行**：v2 形态在 v1 下完全无法识别，会直接打断仍装 v1 的用户 |
| C | 统一维持 v1 形态 | v2 下 `reasoning` 与 `mcp.enabled` 两个键确实失效，推理开关与 MCP 会静默失效 |
| D | 提供用户手动选择形态 | 增加界面复杂度，且与实际安装版本可能不一致 |

---
