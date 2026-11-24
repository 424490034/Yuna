# 第九期第三轮八路探索：Skills / MCP 载入与自主发现安装

> 上游：`D:\code\oh-my-pi` @ `6f3c2844b5`。
> 本仓：`D:\code\me\yuan-platform` @ `2b2381c11`。
> 时间：2026-11-23。
> 方式：8 路只读并行；代码结论附 `file:line`，市场结论附官方 URL 或标注未验证。
> 用途：补充 [57-第九期Skills与MCP载入与自主发现安装设计](../57-第九期Skills与MCP载入与自主发现安装设计.md)，修正第二轮市场扫描中的过时判断。

---

## 1. 八路任务与主结论

| 探索线 | 主结论 | 对设计的修订 |
|---|---|---|
| OMP MCP 载入 | OMP 是 provider 优先级 + capability 合并 + host 单栈；配置源 20+，支持 `${VAR:-default}`、`!command`、OAuth、`cwd`，但无 per-server 工具 allow/deny | 本仓需补配置归一、变量解析、cwd、host 接线；不能只做路径列表 |
| OMP Skills 载入 | `loadSkills` 先取全 provider 预去重超集，再做 realpath 去重与碰撞裁决；正文按需读，描述 preview+压缩 | 本仓双管线必须收敛；不能继续裸 slug + 200 截断 |
| MCP 客户端配置矩阵 | 主流客户端可归为 6 类输入形态，但 timeout 单位、type 缺省、command 字符串/数组不可全局统一 | 必须来源感知 adapter，不能“一套 JSON 解析所有” |
| Registry/安装生态 | Official Registry 仍只有 v0.1；MCPB 支持可选 PKCS#7；Smithery API 已停；Docker 非仅 WSL2 | 修正“v0.1 永久冻结”“MCPB 仅 sha256”“Smithery 可用”等旧判断 |
| 自主安装安全 | 需要 inspect→consent→fetch→verify→commit→health→rollback 状态机；stdio MCP 是可信代码边界 | 增加安装计划、信任分级、防降级、审计 |
| Skills 市场 | Agent Skills 为 strict 基线；Claude/OpenCode/Cursor 等为 lenient；skills.sh/ClawHub 有 API 但认证不同 | 修正“skills.sh 无公开 API”“ClawHub 仅识别”等判断 |
| 插件贡献 | Agent Plugins 1.0 形成 `plugin.json + skills/ + mcp.json`；VS Code/Claude 各自扩展 | 在 `extensions` 命名空间内统一 skills/mcp 扩展，插件技能只读虚拟来源 |
| 架构切片 | 本仓已有可复用内核，但 host、`mcpSourceDiscovery`、Skills 快照均未接线 | P0 先接唯一数据面/快照/信任底座，不另造第二套 |

---

## 2. OMP MCP 真实载入链路

### 2.1 来源与优先级

| 优先级 | provider | 说明 |
|---:|---|---|
| 100 | native | `.omp/mcp.json`、`~/.omp/agent/mcp.json` |
| 90 | omp-plugins | 插件/扩展根 |
| 80 | claude | Claude 项目/用户配置 |
| 75 | agent-plugins | Agent Plugins 闭合 schema |
| 70 | claude-plugins | Claude marketplace 缓存 |
| 70 | codex | Codex TOML |
| 60 | gemini | Gemini settings |
| 55 | opencode | OpenCode v2 |
| 50 | cursor / windsurf | 编辑器配置 |
| 30 | github | GitHub 配置 |
| 20 | vscode | VS Code 配置 |
| 5 | standalone | 根 `mcp.json` 回退 |

入口：`loadAllMCPConfigs` 并行加载 provider（`packages/coding-agent/src/mcp/config.ts:111,174`）；provider 按 priority 降序插序（`capability/index.ts:177-179`），首条胜出；同名与“连接等价”双去重，suppressed 仍占 key（`capability/index.ts:285-333`）。

### 2.2 配置 schema

- 传输：`stdio` / `http`（Streamable HTTP）/ `sse`（`mcp/types.ts:113-150`）。
- 通用字段：`enabled`、`timeout`、`requestIdFormat`、`instructions`、`auth`、`oauth`。
- stdio：`command`、`args`、`env`、`cwd`、`envPolicy`。
- remote：`url`、`headers`、`headerPolicy`。
- 名单：`disabledServers`、`enabledServers`（`mcp/types.ts:161-164`、`config.ts:122-137`）。
- 未找到 per-server 工具 allow/deny；只有会话级 tool scope 与 `tools.approval*`（`manager.ts:246,1291`）。

### 2.3 变量与凭据

- `${VAR}`、`${VAR:-default}`；未设置保持字面（`discovery/helpers.ts:562-592`）。
- `!command` 或裸 env 名经 `resolveConfigValue`，命令超时 10s（`config/resolve-config-value.ts:69,104-108`），连接前解析（`manager.ts:2284-2317`）。
- OAuth Bearer 覆盖同名配置头（`manager.ts:2261-2276`）；诊断脱敏 token/secret/api_key/Bearer（`mcp/errors.ts:46,120-124`）。
- 远程头：客户端生成头大小写不敏感优先；origin-locked 头不跨源转发（`host/header-policy.ts:29-38`）。

### 2.4 生命周期

1. 校验配置（`manager.ts:957`）。
2. 解析 OAuth/`!command`（`manager.ts:974,2226`）。
3. `buildServerSpec` / identity（`host/contract.ts:134-148`）。
4. 连接 host（`client.ts:447`），`server/discover`（`:407-422`）。
5. `tools/list`（`manager.ts:1010`）；启动窗口 250ms，超时后台继续（`manager.ts:1076-1080`）。
6. 调用失败按 retryable 重连一次，auth challenge 刷新一次（`tool-bridge.ts:880-950`）。
7. 默认 30s、工具 10min、进度续期上限 1h（`timeout.ts:3-9,63-79`）；取消发 `notifications/cancelled`（`link.ts:750-777`）。
8. host 崩溃保护 5 次/30s 封禁 30s（`host/endpoint.ts:70-73`）；`mcp.shared` 默认 true（`mcp/settings.ts:33-44`）。

### 2.5 工具暴露与安全

- 工具名 `mcp__<server>_<tool>`，消毒后 64 字符 hash 截断（`tool-bridge.ts:609,616`）。
- 跨 server 同名稳定胜出（`tool-bridge.ts:751-788`）。
- MCP 工具恒 `approval="write"`（`:811`），放行由用户审批策略决定。
- 结果走通用 50KB/3000 行截断（`tool-bridge.ts:278-282`）。
- 插件贡献：`.omp/mcp.json`（90）、Agent Plugins 根 `mcp.json`（75，`${PLUGIN_ROOT}`/`${PLUGIN_DATA}`）、Claude marketplace `.mcp.json`（70）。

### 2.6 本仓差距

| 能力 | OMP | 本仓 | 结论 |
|---|---|---|---|
| 多源发现 | 20+ 文件、JSON/JSONC/TOML | `workspaceDiscoveryCore` 仅五源；`mcpSourceDiscovery` 未接线 | P0 接线 |
| 优先级/等价去重 | priority + key/等价 + suppress 占 key | `capabilityShadowCore` 已有同语义 | 复用内核 |
| 变量解析 | `${VAR:-default}`、`!command` | 未找到 | 必须补 |
| `cwd` | stdio 支持 | 类型无 `cwd`；host bridge 用 `process.cwd()` | 必须补 |
| OAuth | `auth`/`oauth` 字段 | 按 baseUrl MD5 绑 token；safeStorage 加密 | 可用但不可移植 |
| 协议 | 2026-07-28 / MRTR / `server/discover` | SDK `Client` + 空 capabilities | 缺 |
| 超时 | 30s 握手 / 10min 工具 | 连接最低 120s / 工具 60s | 语义不同 |
| Host | 生产接线 | `host/*` 仅测试/daemon 引用 | 孤儿实现 |
| 工具过滤 | 会话 scope + 审批 | per-server `disabledTools` + `autoApproveTools` | 模型不同 |

必须复用：优先级/等价/suppress 语义、`${VAR:-default}` 与 `!command` 解析顺序、header origin-lock、identity 哈希、30s/10min 超时分层、错误脱敏、工具名碰撞稳定胜出、`server/discover`。

不可照搬：`omp/*` 方法名与 `OMP_*` 环境变量；daemon/进程共享模型；含外部项目名的注释；`!command` 默认自动执行。

---

## 3. OMP Skills 真实载入链路

### 3.1 发现与优先级

| 优先级 | provider | 位置 |
|---:|---|---|
| 100 | native | 祖先 `.omp/skills`、`~/.omp/agent/skills` |
| 95 | skillshare | `skills.lock.json` + store |
| 90 | omp-plugins | 插件根 `skills/` |
| 80 | claude | 祖先 `.claude/skills`、用户 opt-in |
| 75 | agent-plugins | 根 `plugin.json` + 严格 `skills/*/SKILL.md` |
| 70 | claude-plugins / agents / codex | 注册顺序决胜 |
| 55 | opencode | `.opencode/skills` |
| 30 | github | `.github/skills`，仅项目 |
| 5 | managed | auto-learn，最后入场 |
| 后置 | custom | `customDirectories`，压过同 provider 名 |

入口：`loadSkills()` 调 `loadCapability("skills")` 取**预去重超集**，再自行过滤、realpath 去重、碰撞裁决、custom/managed/include/manual（`packages/coding-agent/src/extensibility/skills.ts:304,352,386,452,486,558,611`）。祖先目录从 cwd→repoRoot→home 逐级，跳过 home 与 user 配置根（`discovery/builtin.ts:309-330`、`helpers.ts:101-108`）。

### 3.2 解析与碰撞

- 仅 `<root>/<name>/SKILL.md`；跳过 `.` 开头目录；接受符号链接子目录并跟随。
- frontmatter `name` 优先，否则目录名；含 `/` 或 `\` 直接跳过。
- 同 realpath 去重；body+frontmatter 全等静默合并。
- 有差异：作者技能胜 registry 安装，custom 胜 provider，否则先入者保裸名，其余 `<ns>/<name>`、占位加 `~N`（`skills.ts:155-213,89-108`）。
- `disabled`/`ignore` 对 raw 与最终名都生效；`include` 只看最终列表；`manualSkills` 转 `hide`。

### 3.3 注入与预算

- system prompt 直接遍历 `skills` 输出 `- name: description`，无显式条数/字节预算；仅当活动工具声明 `readsSkillUris` 且技能未 `hide` 时列出（`system-prompt.ts:1058-1075`）。
- 正文按需走 `skill://<name>[/path]`，拒绝绝对路径/`..`/逃逸；未知技能 2s 限频重发现，再回退 MCP 资源（`internal-urls/skill-protocol.ts:69-143,213-265`）。
- 描述压缩：≤100 原样；超长先 100 字符 preview，后台小模型压到 ≤160；SQLite 缓存、并发 4、超时 30s（`extensibility/skill-descriptions.ts:32-35,178-197,302-336,505-522`）。
- system prompt 准备统一 5s deadline；超时/异常退回 `providedSkills ?? []`（`system-prompt.ts:250,848-878`）。

### 3.4 安装与插件

- 仅 Skillshare registry：`skills.json` 范围 + `skills.lock.json` 精确版本/SRI/resolved；store `~/.omp/skillshare/@scope/name/<version>/`。
- 下载后先算 `sha512-<base64>`，不符中止；tar 拒绝绝对/非规范/重复/非普通条目；临时目录写完后原子 rename（`installer.ts:93-140`）。
- `hasScripts` 时列文件并要求确认，`--yes` 才跳过；未发现执行脚本。
- 无依赖图；无 Git/zip 直接安装；Git/local/direct 属 plugin marketplace。
- 插件技能：`omp-plugins` 扫插件根 `skills/`；Claude plugins 读 `plugin.json` 的 `skills`；Agent Plugins 严格六字段。

### 3.5 本仓差距

| 本仓 | 差距 |
|---|---|
| `prompt/skills.ts` | 已是碰撞/命名空间内核，但靠显式 `sources`，无 provider registry/优先级 |
| `ideChatService.loadWorkspaceDiskSkills` | 仅 `.yuna` + 根级 `.claude/.cursor/.opencode`；无祖先、`.agents/.codex/.github`、skillshare |
| `skillProviderAssemblyCore` | 按 slug 先到者遮蔽，不做全等合并/命名空间 |
| `ecosystemScanSources` | 来源少、跳过符号链接、隐藏目录处理不同 |
| `SkillService` / `SkillInstaller` | 有 Git/zip/ClawHub；无 registry SRI、版本锁、不可变 store、脚本确认 |
| `installedSkillsBridge` | 独立注入通道，描述截 200，无压缩/预算/命名空间 |

可直接复用：provider 优先级 + 预去重超集、realpath 去重、全等合并、作者>安装、custom>provider、裸名+命名空间+`~N`、raw/final 双匹配、`skill://` containment、100→160 描述压缩、2s 重发现。

---

## 4. 市面 MCP 客户端配置矩阵

> 口径：2026-11-23 实抓官方页；“部”为部分官方/间接证实；“未验证”为未取得原文。

| 客户端 | 位置/作用域 | 顶层与字段 | 关键差异 | 来源 |
|---|---|---|---|---|
| Claude Code | `.mcp.json`、`~/.claude.json`、managed | `mcpServers`；`type`=stdio/http/sse/ws/sdk；`command` 字符串+`args`；`env`/`headers`/`url`/`timeout` | `${VAR}`/`${VAR:-默认}`；`disabledMcpServers`/`enabledMcpServers`；url 无 type 报错 | 官 |
| Claude Desktop | `claude_desktop_config.json` | `mcpServers`；无 `type`；stdio | 远程走 Connectors/.mcpb；无 cwd/OAuth 文档 | 官 |
| VS Code | 工作区 `.mcp.json`、`$COPILOT_HOME/mcp-config.json`、旧 `.vscode/mcp.json` | `mcpServers`/旧 `servers`；`type`=stdio/http/sse；`command`+`args`/`cwd`/`envFile` | `${env:}`/`${input:}`；`tools:["*"]`；OAuth client | 官 |
| Cursor | `~/.cursor/mcp.json`、`<ws>/.cursor/mcp.json` | `mcpServers`；`command`+`args`+`env`；`url`+`headers` | 官方页抓取失败；字段未验证 | 部/未验证 |
| Windsurf | `~/.codeium/windsurf/mcp_config.json`；后继 Devin `.devin/mcp_config.json` | `mcpServers`；`command`/`args`/`env`/`url`/`transport`/`disabledTools` | 旧 schema 未验证 | 部 |
| JetBrains | Settings→AI Assistant→MCP | `mcpServers`；stdio `command`+`args`；http/sse `url` | env/headers/OAuth 未文档化 | 官 |
| Zed | `settings.json` | `context_servers`；`command` 字符串+`args`+`env`；`url`+`headers` | 无 `type`；无 Authorization 自动 OAuth；无 cwd/timeout | 官 |
| Goose | `~/.config/goose/config.yaml` | `extensions` map；`type`=stdio/streamable_http；`cmd`+`args`；`uri`+`headers` | 不支持 SSE；timeout 秒；`envs`/`env_keys` | 官 |
| Continue | `.continue/mcpServers/*.yaml`、`config.yaml` | `mcpServers` **数组**；`type`=stdio/sse/streamable-http；`command`+`args` | `${{ secrets.X }}`；仅 agent 模式 | 官 |
| Cline | `~/.cline/data/settings/cline_mcp_settings.json` | `mcpServers`；`command`+`args`+`env`；`type`=streamableHttp/sse；`url`+`headers` | 缺省 type=sse；`disabled`/`autoApprove` | 官 |
| Roo Code | 全局 `mcp_settings.json` + 项目 `.roo/mcp.json` | `mcpServers`；`command`+`args`+`cwd`+`env`；`type`=streamable-http/sse | 项目覆盖全局；`${env:VAR}`；timeout 秒 | 官 |
| Gemini CLI | `~/.gemini/settings.json`、`.gemini/settings.json` | `mcpServers`；`command`/`args`/`env`/`cwd`/`timeout`/`trust`；`url`=SSE、`httpUrl`=HTTP | `includeTools`/`excludeTools`；`$VAR`/`${VAR}`/`%VAR%` | 官 |
| Codex CLI | `~/.codex/config.toml` | `[mcp_servers.<n>]`；`command` 字符串+`args`/`env`/`env_vars`/`cwd`；`url`+`bearer_token_env_var`/`http_headers` | 官方页 403；字段据第三方适配 | 第三方 |
| OpenCode v2 | `opencode.jsonc` | `mcp.servers`；`type`=local/remote；local `command` **数组**+`cwd`+`environment`；remote `url`+`headers` | `{env:VAR}`；`disabled`；timeout 分段；`oauth:false` | 官 |
| Amazon Q | `~/.aws/amazonq/*` | `mcpServers`；`type`=stdio/http；`command`+`args`+`env`；`url`+`headers` | timeout 秒；浏览器 OAuth；工具权限 | 官 |
| Warp | UI/JSON | `mcpServers`；`command`+`args`+`env`+`working_directory`；`url`+`headers` | 无 `type`；`warp_id` | 官 |
| LM Studio | 应用内 `mcp.json` | `mcpServers`；url+headers | 称沿用 Cursor 记法；本地 command 未列 | 部 |
| LibreChat | `librechat.yaml` | `mcpServers`；`type`=stdio/websocket/streamable-http/sse；`command`+`args`+`env`+`cwd` | `timeout`/`requiresOAuth`/`customUserVars`/`proxy` | 官 |

### 4.1 归一化输入形态

1. `mcpServers` map：Claude、VS Code、Cursor、Cline、Roo、Gemini、Warp、Amazon Q、LM Studio、LibreChat、Devin。
2. 命名空间变体：`servers`、`context_servers`、`extensions`、`mcp.servers`、TOML `[mcp_servers.x]`。
3. `mcpServers` 数组：Continue，含 `name`。
4. 单 server 简写：Warp `{command|url}`。
5. CLI token 数组与 deeplink 查询串：Goose。
6. `command` 字符串与数组：OpenCode 为数组。
7. env 别名：`env` / `environment` / `envs` / `env_keys`。
8. `type` 全别名与无 type 推断。

### 4.2 转换规则

- transport：`command→stdio`；`ws/wss→ws`；`http|streamable-http|streamableHttp|streamable_http|httpUrl|remote→http`；`sse→sse`；`local→stdio`。
- command/args：数组原样；字符串按来源语义分词，**禁止数组拼回 shell 字符串**；无法安全分词时要求显式 `args`。
- timeout：Roo/Goose/Amazon Q 秒制 ×1000；Claude Code/Gemini/OpenCode/LibreChat 毫秒；未知留空告警。
- disabled：`enabled:false`、`disabled:true` 统一 `disabled`；禁用优先。
- 工具过滤：`includeTools|available_tools|tools(≠"*")→allow`；`excludeTools|disabledTools→deny`；`alwaysAllow|autoApprove→autoApprove`；deny 优先。
- 变量：`${VAR}`、`${VAR:-d}`、`${env:VAR}`、`$VAR`、`%VAR%`、`{env:VAR}`、`${{ secrets.X }}`、`{{SECRET}}` 统一内部占位；写回按目标语法重写。
- 名称：`[A-Za-z0-9_-]`，去重，≤64 字符。

### 4.3 不可完全兼容点

1. timeout 单位不可推断。
2. 字符串 `command` 与数组、Windows `cmd /c` 包装不可逆。
3. 仅 stdio 的 JSON 目标不能直接接收 `url`。
4. Goose 不支持 SSE。
5. OAuth 客户端注册/DCR/obo 多数不可配置。
6. Zed、Claude Desktop、Continue 无 `cwd`。
7. Cline 缺省 SSE 与多数缺省 stdio 冲突。
8. `autoApprove` / `alwaysAllow` / permissions 语义不等价。
9. `warp_id`、LibreChat `customUserVars/proxy/obo`、OpenCode `codemode/pool/protocol`、Goose `env_keys` 无 canonical 对应。
10. WebSocket 仅 Claude Code、LibreChat；URL 内嵌凭据不可移植。

---

## 5. Registry 与安装生态

| 来源 | API/认证 | 元数据 | 安装/运行时 | 决策 |
|---|---|---|---|---|
| Official MCP Registry | `/v0.1/*` 匿名；抓取时 `1.8.15`；无 `/v1` | 名称、描述、版本、packages/remotes、transport、仓库、env、`fileSha256`；无许可证字段 | 仅元数据；npm/PyPI/OCI/MCPB | **主发现源接入** |
| MCPB | 无搜索 API | manifest、`user_config`、`mcp_config`、compatibility；可选 PKCS#7 签名 | node/python/binary/uv；单文件 | **制品格式接入** |
| Smithery | API/Proxy/CLI 于 2026-10-31 下线；`registry.smithery.ai` 实测 500 | 仅目录页 | 原 proxy 不可用 | **仅导入链接** |
| Glama | `/api/mcp/v1/servers`，Bearer，100 rps | 名称、描述、仓库、SPDX、tools/env schema、质量分；无版本/摘要 | 不提供安装 | **仅导入/需署名** |
| Docker MCP | OCI 目录、Hub API | 镜像、版本、provenance、SBOM、签名 | `docker mcp`；需 Docker Desktop | **可选容器源** |
| mcp-get | 仓库 JSON，无服务 API | 名称、描述、vendor、license、runtime、env | npm/uvx；已归档 | **跳过** |
| PulseMCP | 未发现公开 API；robots 限制 | 网页目录 | 手工 | **仅导入/跳过** |
| MCP Market | 未发现公开 API；付费 Hub | 网页目录 | 手工/付费 | **跳过** |
| npm | 搜索/包文档匿名 | 版本、仓库、license、`dist.integrity`、可选签名/provenance | `npx -y pkg@ver` | **解析+校验** |
| PyPI | JSON/Simple 匿名 | 版本、license、hash、PEP 740 | `uvx pkg==ver` | **接入** |
| GitHub Releases | REST，匿名 60 次/时 | tag、资产、sha256 | 下载二进制 | **兜底接入** |
| Homebrew | 公开 JSON | 版本、license、bottle sha256 | `brew install`；仅 macOS/Linux | **仅导入** |

### 5.1 关键修正

- Official Registry v0.1 仍活跃，但“冻结一个月以上”已过；是否正式解冻未见公告。搜索**不强制** `version=latest`，但不加会混入被取代版本。
- MCPB 不是“仅 sha256”；格式支持可选 PKCS#7 `sign/verify`，Official Registry 的 `fileSha256` 对 MCPB 必填。
- Smithery API 已整体下线，不能作为运行时安装源。
- Docker MCP 依赖 Docker Desktop；Windows 支持 WSL2 / Hyper-V / Docker VMM(Beta)，不是仅 WSL2。
- Glama 强制署名与反链，禁 `nofollow/sponsored/ugc`；商用需授权。
- Official Registry 只验证命名空间所有权，不提供元数据或产物签名。

### 5.2 统一安装描述符

```json
{
  "id": "registry:io.github.x/y@1.2.3",
  "source": { "registry": "official|npm|pypi|github|mcpb|docker|glama", "url": "" },
  "name": "",
  "version": "1.2.3",
  "repo": { "url": "", "subfolder": "", "commit": "" },
  "transport": { "type": "stdio|streamable-http|sse", "url": "", "headers": [] },
  "package": { "registryType": "npm|pypi|oci|mcpb", "identifier": "", "runtimeHint": "npx|uvx|docker" },
  "artifact": { "url": "", "sha256": "", "signature": { "type": "pkcs7|npm|sigstore", "subject": "" } },
  "install": { "command": "", "args": [], "env": [], "requires": ["node>=18"] },
  "trust": { "namespaceVerified": true, "provenance": false, "status": "active" },
  "policy": { "attribution": "", "rateLimit": "", "redistributable": false }
}
```

---

## 6. 自主发现与安装状态机

### 6.1 状态机

```text
discovered → previewed ⇄ consent → approved → fetch(staging) → verify → staged
→ commit(rename + bak) → installed → enabled → healthcheck → healthy|degraded

update: check → preview-diff → fetch → verify(>ver) → swap → health → commit|rollback
uninstall: disabled → drain → remove(mirror/pkg/record) → tombstone
```

失败分支：

- fetch/verify 失败：删 staging，状态不变。
- commit 失败：恢复 `.bak` 或旧 `package.json`/lock。
- 健康失败：退避 N 次后回滚到 rollbackPoint；回滚失败标记 broken+禁用，不删文件。
- 降级/签名者变更：blocked，保留当前版。
- 卸载记录失败：重注册定义。

### 6.2 信任分级

| 级 | 来源 | 默认权限 |
|---|---|---|
| L0 | 官方 registry + 信任根签名 | 自动校验启用；网络仅清单白名单；禁脚本 |
| L1 | 已知发布者密钥签名 | 首次确认；权限确认；禁 install 脚本；更新仅通知 |
| L2 | 热门仓库（阈值 + 域名白名单） | 确认 + pin digest；禁脚本；手动更新 |
| L3 | 未知远程 | 默认拒装，或仅声明式沙箱；stdio 逐命令批准 |
| L4 | 本地路径 | 需 dev 模式；脚本逐次确认；不自动更新 |

本仓现有 stdio 仅 `isTrusted` 布尔门（`McpClientRuntime.ts:645`），粒度过粗。

### 6.3 供应链与权限

- 锁：name/version/resolvedRef/commit/SRI/signature keyId；禁可变 `main`。
- 校验：npm sigstore provenance、PyPI PEP 740、MCPB 包级 sha256、Git commit/tree、OCI digest。
- 防降级：semver 比较 + 显式 `allowDowngrade`；签名者连续。
- 脚本：默认 deny；仅 L0/L1 或 dev 显式授权；超时、只读、断网。
- 运行时：npx/uvx 固定版本+digest；docker `image@sha256`；禁 latest。
- env：白名单；`bridge.ts:32` 合并整个 `process.env` 是泄漏点。
- 凭据：safeStorage/keychain；不可用失败关闭；日志只留键名/头名。
- Windows：`\\?\` 长路径、realpath 大小写、`.cmd/.bat` 严格转义、Defender 锁文件 rename 重试、junction 代替 symlink。

### 6.4 审计

append-only JSONL：id/version/sourceUri/resolvedRef/digest/signatureStatus/keyId/publisher/trustLevel/approvedBy/time/consentSnapshot/previousVersion/rollbackPoint/health 结果/卸载 tombstone。

### 6.5 建议接口

- `InstallPlan{id,source,resolvedRef,digest,sig,trustLevel,requiredPermissions,scripts,rollbackPoint}`。
- 两段式 `inspect → apply`，Skill/MCP/plugin 共用。
- `InstallRecord` 含 rollback dir + journal；`InstallAuditLog.append()`。
- Skill：`checkForUpdate` 改远端 digest 比对，clone 记 commit。
- MCP：`mcpInstallService.plan/apply`，复用插件包摘要/签名/trustRoot。

---

## 7. Skills 生态与安装

| 生态 | 官方/状态 | 发现 | 校验 | 安装/版本 |
|---|---|---|---|---|
| Agent Skills | agentskills.io/specification；Apache-2.0 | 无约定，`<dir>/SKILL.md` | strict：name 1–64、正则、=目录名；description ≤1024 | 无安装器；`skills-ref validate` |
| Claude Code | code.claude.com/docs/en/skills | `~/.claude/skills`、`.claude/skills`、嵌套、`--add-dir`、plugin `skills/` | lenient；未知字段忽略；YAML 失败仍加载 | marketplace/git/zip/npm/command；可 pin ref/sha；**无 checksum/签名** |
| Codex | 官方页 403 | `$CODEX_HOME/skills`、`.agents/skills` | 未验证 | `gh skill` / `npx skills` 代装 |
| OpenCode | opencode.ai/docs/skills | `~/.config/opencode/skills`、`.opencode/skills`、兼容 `.claude/.agents` | 宽松；**ID=路径**；name 仅显示 | config `skills` 数组可挂 HTTP catalog；无锁/校验和 |
| Cursor | cursor.com/docs/skills、/rules | `.agents/skills`、`.cursor/skills`、`~/.cursor/skills`；兼容 `.claude/.codex` | name+description 必需；`paths`/`icon/color` | 须 `.cursor-plugin/marketplace.json`；rules 为 `.mdc` |
| GitHub Copilot | docs.github.com | `.github/skills`、`.claude/skills`、`.agents/skills`、`~/.copilot/skills` | 遵循 Agent Skills | `gh skill install --agent github-copilot` |
| OpenClaw | docs.openclaw.ai/tools/skills | `<ws>/skills` > `.agents/skills` > `~/.agents/skills` > state/workshop/bundled/extraDirs | YAML 优先；`metadata.openclaw.requires` 门控 | `openclaw skills install`；`.clawhub/lock.json`；`skills verify` |
| skillshare | github.com/runkids/skillshare | 源 `~/.config/skillshare/{skills,agents,extras}` → symlink/junction | 透传 + audit | `skillshare install` → `sync`；无 lock/签名；**不是远程 registry** |
| skills.sh / `npx skills` | skills.sh/docs；vercel-labs/skills | `.agents/skills/<name>` 再链接 | 不校验；按 `skills/*/SKILL.md` 发现 | `npx skills add owner/repo@tag`；`skills-lock.json` v2；`--frozen-lockfile` |
| ClawHub | docs.openclaw.ai/clawhub | OpenClaw 原生目录 | 发布 semver + 扫描 | `openclaw skills install`；公开只读 API；`.clawhub/lock.json` |
| `gh skill` | cli.github.com/manual/gh_skill | 安装到 `.agents/skills` 等 | publish 校验 name/目录/allowed-tools 字符串 | 默认 project+github-copilot；**无 lock**，注入 `metadata.github-*` |

### 7.1 关键修正

- skills.sh 有公开 API `/api/v1/*`，但需 Vercel OIDC Bearer，600 req/min，非匿名；详情返回 `hash` 与文件树。
- ClawHub 有公开 API `https://clawhub.ai/api/v1/*`，匿名读 3000/min，OpenAPI 在 `/api/v1/openapi.json`。
- `gh skill` 是 gh 内建 preview 命令组，不是扩展；`allowed-tools` 必须字符串，数组报错。
- `npx skills` 需 Node ≥22，默认 symlink，`--copy` 复制；`skills check` 有更新或本地改动 exit 1。
- skillshare 是“单一源 + 链接分发”，无远程 registry；Windows 用 junction。
- Agent Skills 严格字段仅 name/description/license/compatibility/metadata/allowed-tools；Claude 扩展最多。

### 7.2 统一 skill manifest

```yaml
name: pdf-processing
description: "…含触发词…"
version: 1.2.0
license: Apache-2.0
compatibility: "Claude Code, OpenCode; requires python3"
allowed-tools: "Read Grep"
metadata:
  source: {type: git|zip|registry|local, url, ref, commit, subpath}
  integrity: {sha256, files}
  requires: {bins: [], env: [], os: []}
  agent: {claude: {}, codex: {}, cursor: {paths: []}}
```

### 7.3 解析器规则

1. 仅 `SKILL.md` 且首行 `---` 才解析 frontmatter；否则整体当正文。
2. 缺 name/description 只告警、目录名兜底，不 fail。
3. 双模式：strict（发布/校验）、lenient（运行时）；strict 失败降级告警。
4. 未知字段保留原文，不丢弃。
5. `allowed-tools` 只收字符串；数组告警后 join。
6. `metadata` 值限标量；嵌套 mapping 扁平化为 JSON 字符串。
7. ID 可由相对路径派生；显示名用 name；冲突按项目>全局>内置。
8. 跳过 hidden/node_modules，深度 ≤6；显式配置优先。
9. 安装后写 lock：逐文件 `computedHash` + git commit；支持 frozen。
10. 默认不执行脚本；realpath 必须落在根内；下载/解压限制。

---

## 8. 插件贡献 Skills / MCP

### 8.1 生态对比

| 生态 | 包结构 | Skills | MCP | 依据 |
|---|---|---|---|---|
| OMP/ClawX | `package.json.omp｜pi`；OpenClaw `openclaw.plugin.json` | 不贡献，独立目录 | 不贡献，独立配置 | 仓库实现 |
| Claude Code | `.claude-plugin/plugin.json`；`skills/ commands/ agents/ hooks/ .mcp.json` | `skills` 默认目录 | `mcpServers` 与 `.mcp.json` 合并 | 官 |
| Claude 市场 | `.claude-plugin/marketplace.json`；source 支持 relative/github/git-subdir/npm/archive/command | 随插件 | 随插件 | 官 |
| VS Code 扩展 | `package.json` + `contributes` | `contributes.chatSkills` | `contributes.mcpServerDefinitionProviders` + 代码注册 | 官 |
| VS Code Agent Plugins | 根 `plugin.json` + `skills/` + `mcp.json` | 默认发现 | `mcp.json` 默认发现 | 官 |
| OpenCode | config `plugins[]` + `.opencode/plugins/*.ts` | 插件不贡献 | 独立 `mcp` 配置 | 官 |
| Codex | 未见官方插件市场；`~/.codex/config.toml` | `~/.codex/skills`、`.codex/skills` | config.toml | 未验证 |
| Cursor/Windsurf | VS Code 系扩展；无扩展贡献契约 | 独立目录 | `.cursor/mcp.json` 等 | 未验证 |

### 8.2 统一声明

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
  "name": "acme.deploy",
  "version": "1.2.0",
  "extensions": {
    "com.yuna": {
      "apiVersion": 3,
      "activation": ["onStartup", "onCommand:deploy.run"],
      "contributes": {
        "skills": [{ "id": "deploy", "path": "./skills/deploy", "when": "workspaceContains:deploy.yaml" }],
        "mcp": {
          "servers": {
            "deploy-api": {
              "type": "stdio",
              "command": "node",
              "args": ["${PLUGIN_ROOT}/server.js"],
              "cwd": "${WORKSPACE_FOLDER}",
              "env": { "TOKEN": "${USER_CONFIG.apiToken}" },
              "scope": "workspace",
              "autoStart": true
            }
          }
        }
      },
      "permissions": { "process": ["node"], "network": ["api.acme.com"] },
      "userConfig": { "apiToken": { "type": "string", "secret": true } }
    }
  }
}
```

> 注：`contributes`/`permissions`/`userConfig`/`activation` 位于 `extensions` 命名空间内，属本仓扩展；Agent Plugins 1.0 标准核心只有 `$schema/name/version/.../extensions` 与固定 `skills/`、`mcp.json`。`${WORKSPACE_FOLDER}`/`${USER_CONFIG.*}` 也非标准，标准仅 `${PLUGIN_ROOT}`/`${PLUGIN_DATA}`。

加载顺序：读清单 → 校验摘要/签名 → 依赖拓扑 → 激活门控 → 注册 skills/commands/agents → 解析 MCP（绑定密钥）→ 工具注册完成后 autoStart → project 覆盖 user → 冲突裁决 → 发布运行时状态。失败按插件隔离。

本仓可复用：`pluginFs` 多位置清单、`pluginContribution` 收集、`pluginContributionArbitration` 冲突裁决、插件摘要/签名/信任公钥。需补：根 `plugin.json` 一等公民、扩展命名空间内的 `contributes.mcp.servers`/`contributes.skills[]`、路径 containment、插件技能只读虚拟来源。

---

## 9. 对本仓的架构切片

### 9.1 现有可复用组件

| 组件 | 复用点 | 边界 |
|---|---|---|
| `McpClientRuntime` | connect/list/call、resources/prompts、OAuth、重连、trust | 成熟，作 legacy 数据面 |
| `McpToolAdapter` | ToolRegistry 注册/注销/同步 | 保持唯一工具出口 |
| `host/*` | modern/legacy era、unit attach、缓存、crash guard | store v1、无 OAuth、daemon 检测恒空 |
| `workspaceDiscoveryCore` | 五源路径、schema 变体、transport 推断 | 作 config adapter 基座 |
| `mcpSourceDiscovery` | 禁用/启用、等价、pending-trust | 死代码，P0 接线 |
| `capabilityShadowCore` | provider 优先级、shadow、等价去重 | CanonicalRegistry 内核 |
| `prompt/skills` | 碰撞、命名空间、managed、frontmatter | 快照唯一候选引擎 |
| `ideChatService.loadWorkspaceDiskSkills` | 现生产装配 | 降为快照消费方 |
| `SkillService` / `SkillInstaller` | 安装、镜像、哈希、锁、恢复 | 改 argv、补锁/回滚 |
| `installedSkillsBridge` | 索引渲染 | 仅留渲染，换描述压缩 |

### 9.2 新增模块

| 模块 | 职责 | 边界 |
|---|---|---|
| `mcp/dataPlane/McpDataPlane` | 唯一 `legacy|host|auto` 选择、单 server 回退 | 不解析配置 |
| `mcp/config/McpConfigNormalizer` | 客户端方言→CanonicalMcpServer | 不读写 DB |
| `packages/contract` | Package 纯类型 | 无 IO |
| `packages/discovery/SourceAdapter` | 只读发现 `PackageCandidate` | 不安装 |
| `packages/discovery/CanonicalRegistry` | 注册、优先级、去重、shadow | 不读文件 |
| `packages/store/PackageStore` | records/bindings/audit/lock | 不扫描 |
| `packages/install/InstallPlanner+Installer` | preflight/staging/verify/atomic/rollback | 不做信任判定 |
| `packages/trust/TrustPolicy` | T0–T3 / L0–L4、签名、权限 | 不联网 |
| `packages/health/HealthChecker` | 安装后健康、回滚信号 | 不复用运行时重连 |
| `packages/audit/AuditLog` | 追加式审计 | 不记 secret |
| `skills/capability/CapabilitySnapshot` | 单一快照 + 缓存失效 | 不扫描 |
| `nodeServer/server/ai/packages.ts` | 薄路由参数校验 | 不承载业务 |

### 9.3 实施切片

**P0 最小可用**

1. `McpDataPlane + McpConfigNormalizer`：五源+用户级、`.claude.json`、OpenCode v2 归一；disabled/未信任不 spawn。
2. Skills 单快照：`prompt/skills` 产出快照，`ideChatService` 仅消费；同名 ns、祖先、禁用不占键、`skill://` containment。
3. Package 安全底座：PackageStore/TrustPolicy/AuditLog；npx 精确版本 argv、MCPB sha256 持久目录；safeStorage 失败关闭。

**P1 兼容扩展**

- 完整来源矩阵 + walk-up + extensionRoots。
- host store v2 / era 恢复 / OAuth 主链路。
- 健康失败自动回滚；更新/镜像/managed 独立目录；描述压缩缓存。
- 插件扩展命名空间内的 `contributes.skills/mcp`。

**P2 市场接入**

- Official Registry/npm 详情/PyPI/GitHub/Glama/Docker。
- SBOM/签名、企业策略、离线 stale、署名合规。

---

## 10. 对前两轮文档的修正

| 旧判断 | 本轮修正 |
|---|---|
| Official Registry v0.1 仍处于冻结期 | v0.1 仍活跃，版本 1.8.15；“冻结一个月以上”已过，正式解冻未公告；搜索不强制 `version=latest` |
| MCPB 仅 sha256 | 支持可选 PKCS#7 签名；Registry 的 `fileSha256` 必填 |
| Smithery proxy 已下线但仍可能有 REST | API/Proxy/CLI 已于 2026-10-31 整体下线，仅剩目录 |
| Docker MCP 依赖 Docker Desktop/WSL2 | 依赖 Desktop，但支持 WSL2 / Hyper-V / Docker VMM，不是仅 WSL2 |
| skills.sh 契约未公开 | 有 `/api/v1/*`，需 Vercel OIDC Bearer；非匿名 |
| ClawHub 仅识别 | 有公开只读 API，可由 `openclaw skills install` 安装后识别 |
| OMP MCP 无 `cwd` | OMP 有 `cwd`；本仓才缺 |
| OMP Skills 安装支持 Git/zip | OMP 仅 Skillshare registry；Git/zip 属插件市场 |
| OMP 技能列表有预算 | OMP system prompt 无显式技能条数/字节预算，只有 5s 准备 deadline；本仓有 96KB/4KB/100 等预算 |
| MCP 优先级的 native 包含根 `.mcp.json` | 根 `mcp.json` 是 5 级回退；Claude `.mcp.json` 走 Claude provider |

---

## 11. 未验证与下一步

- Cursor MCP 官方字段、Windsurf 旧 schema、Codex 官方 MCP/Skills 正文、JetBrains env/headers/OAuth、LM Studio 本地 command 未取得原文。
- Official Registry 是否正式解冻、MCPB PKCS#7 的 CA 信任链、Glama 商用授权需产品/法务确认。
- OAuth issuer/DCR/PKCE/refresh、daemon 无 Electron safeStorage、真实 Streamable HTTP/SSE、双进程 store 迁移仍需实机验证。
- 插件 Agent Plugins 1.0 仍在演进；跨客户端实测前只承诺“识别 + 导入”，不承诺字段级实时兼容。

## 12. 官方来源

- OMP 源码：`D:\code\oh-my-pi` @ `6f3c2844b5`
- Official MCP Registry：https://registry.modelcontextprotocol.io/docs
- MCPB：https://github.com/modelcontextprotocol/mcpb
- Agent Skills：https://agentskills.io/specification
- Agent Plugins：https://agent-plugins.org/
- Claude Code MCP：https://code.claude.com/docs/en/mcp
- VS Code MCP：https://code.visualstudio.com/docs/agents/reference/mcp-configuration
- OpenCode MCP：https://opencode.ai/docs/mcp-servers/
- Goose：https://goose-docs.ai/docs/getting-started/using-extensions
- Continue：https://docs.continue.dev/customize/deep-dives/mcp
- Cline：https://docs.cline.bot/mcp/configuring-mcp-servers
- Roo：https://docs.roocode.com/features/mcp/using-mcp-in-roo
- Gemini CLI：https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md
- Zed：https://zed.dev/docs/ai/mcp
- Glama：https://glama.ai/mcp/reference
- Docker MCP：https://docs.docker.com/ai/mcp-catalog-and-toolkit/
- skills.sh：https://skills.sh/docs
- ClawHub：https://docs.openclaw.ai/clawhub/http-api
- OpenClaw Skills：https://docs.openclaw.ai/tools/skills
- VS Code Agent Plugins：https://code.visualstudio.com/docs/agents/reference/agent-plugin-reference
- Claude Plugins：https://code.claude.com/docs/en/plugins-reference
