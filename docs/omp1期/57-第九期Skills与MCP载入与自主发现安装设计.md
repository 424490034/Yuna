# 57 - 第九期 Skills 与 MCP 载入及自主发现安装设计

> 前置：[56-第九期OMP同步清单](./56-第九期OMP同步清单.md)。
> 上游：`D:\code\oh-my-pi` @ `6f3c2844b5`。
> 本仓：`D:\code\me\yuan-platform` @ `2b2381c11`。
> 状态：**载入方式扫描 + 目标架构设计；第三/第四轮八路补充已并入 §11/§12；不表示已实现**。
> 详细市场资料与来源 URL 见 [omp-phase9-skills-mcp-market-scan.md](./evidence/omp-phase9-skills-mcp-market-scan.md)、[omp-phase9-third-eight-track-exploration.md](./evidence/omp-phase9-third-eight-track-exploration.md) 与 [omp-phase9-fourth-eight-track-exploration.md](./evidence/omp-phase9-fourth-eight-track-exploration.md)。

---

## 1. 结论

1. OMP Skills 是“capability provider 发现 → 碰撞裁决 → prompt 索引 → `skill://` 按需读取 → 重发现”的单栈流水线；OMP MCP 是“provider 发现 → canonical 归一 → 优先级/等价去重 → 信任 → host unit → 协议/缓存/重连”的单栈流水线。
2. 本仓不是空白：Skills 已有扫描/碰撞/managed/`skill://`/安装回滚；MCP 已有配置、OAuth、工具适配、host 骨架。问题是**生产回合仍走独立旧链路**：Skills 走 `ideChatService.loadWorkspaceDiskSkills`，MCP 走 `McpClientRuntime`，host 与 capability 快照没有成为唯一事实源。
3. “支持市面上所有兼容 MCP”不能靠硬编码路径；需要**来源 adapter + 统一 canonical 模型 + 显式优先级/冲突/信任规则**。首期覆盖 JSON `mcpServers`、VS Code `mcp.servers`、OpenCode v2、Codex TOML、Claude `.claude.json`、Continue YAML、Cline/Roo、Gemini、JetBrains/Zed/Goose；未验证来源只做“识别 + 导入”，不承诺实时 API。
4. 自主发现/安装应采用：**发现自动、安装确认、信任分级、脚本默认不执行、安装后健康检查、失败回滚、锁与审计**。默认不因“安装成功”就自动启用或自动信任。

---

## 2. OMP Skills 载入模型

### 2.1 流水线

| 阶段 | 行为 |
|---|---|
| 总开关 | `skills.enabled=false` 直接空集 |
| 发现 | capability provider 按 priority 并行；`disabledProviders` 整源过滤 |
| 预去重 | 按 name 首胜；保留被遮蔽全量供碰撞再裁决 |
| 来源过滤 | 去 managed、禁用名、provider×level 开关、`ignoredSkills` 按 raw 名 |
| 物理去重 | `realpath` 相同文件只收一次 |
| 碰撞 | authored > installed，custom > provider，其余先入场；同名不同内容命名空间化 |
| 最终过滤 | `includeSkills` 按最终名；`manualSkills` → `hide` |
| 排序 | 名称大小写不敏感 → 精确名 → 路径 |
| prompt | 读工具门控 + 去 hide + 描述压缩 + `<skills>` 列表 |
| 按需读取 | `skill://<name>` / `<ns>/<name>` / `<name>/<path>` + containment + 陈旧重指 |
| 重发现 | 插件升级改址、未知名限频、固定清单重指 |

### 2.2 来源与优先级

| 优先级 | provider | 用户级 | 项目/祖先 |
|---:|---|---|---|
| 100 | native | `~/.omp/agent/skills` | 祖先 `.omp/skills`，cwd→repoRoot |
| 95 | skillshare | `<agentDir>/skills.lock.json` + store | 祖先 `.omp/skills.lock.json` |
| 90 | omp-plugins | extension roots | extension roots |
| 80 | claude | `~/.claude/skills`（opt-in） | 祖先 `.claude/skills` |
| 75 | agent-plugins | Agent Plugins registry/extensions | 同左 |
| 70 | claude-plugins | Claude marketplace cache | 最近 `.omp/plugins/installed_plugins.json` |
| 70 | codex | `~/.codex/skills`（opt-in） | `<cwd>/.codex/skills`（不 walk-up） |
| 70 | agents | `~/.agent[s]/skills` | 祖先 `.agent[s]/skills` |
| 55 | opencode | `~/.config/opencode/skills`（opt-in） | `<cwd>/.opencode/skills` |
| 30 | github | — | `<cwd>/.github/skills` |
| 5 | managed | `<agentDir>/managed-skills` | — |
| 后置 | custom | `skills.customDirectories` | — |

### 2.3 关键语义

- 同名不同内容：保留裸名 + `<ns>/<name>`，不是静默丢弃。
- 命名空间优先 `pluginName`，避免插件版本目录导致命名空间漂移；命名空间必须单 token。
- `hide` / `disable-model-invocation` 只影响 prompt 索引，不影响 `skill://`。
- 描述压缩：≤100 原样；>100 先 preview，再模型压缩到 ≤160，SQLite 缓存、单飞、延迟压缩、失败记忆。
- `skill://` 目标必须在 baseDir；插件技能必须在 `containRoot` realpath 内；本地技能根仅在搜索/写入时包裹校验。
- managed 技能最后入场，仅未占名才收，名称/描述再清洗。

---

## 3. OMP MCP 载入模型

### 3.1 流水线

| 阶段 | 行为 |
|---|---|
| 绑定 | capability 绑定 Settings；用户外来 `~/` 默认 opt-in |
| 发现 | 多 provider 并发，priority 降序，同 priority 注册顺序 |
| 归一 | 统一 name/enabled/timeout/requestIdFormat/instructions/command/args/env/cwd/url/headers/auth/oauth/transport/source |
| 展开 | `${VAR:-default}`、插件 `${PLUGIN_ROOT}`、OpenCode `{env:}/{file:}`、Codex `env_vars`/`bearer_token_env_var`、连接期 `!command` |
| 校验 | name 必填；stdio 必须 command；remote 必须 url |
| scope | 项目源关闭时去重前整源剔除 |
| 名单 | `disabledServers` 最高；`enabledServers` 覆盖 `enabled:false` 与内置 drop，但不覆盖 denylist |
| 去重 | name first-wins；等价按连接事实；disabled/`enabled:false`/transform drop 占 key 不 shadow |
| 信任 | stdio 未信任 → `pending-trust`，不 spawn |
| host | era resolve → attach unit → 2026-07-28 link → tools/resources/prompts → store |
| 恢复 | 断链 re-attach、401 刷新凭据、32022 重探 era、crash guard、idle stop |
| 重发现 | 清 cache + extensionRoots + reconnect，不丢会话扩展根 |

### 3.2 OMP provider 优先级

| 优先级 | provider |
|---:|---|
| 100 | native `.omp/mcp.json`、`~/.omp/agent/mcp.json` |
| 90 | omp-plugins extension roots |
| 80 | claude 项目/用户（含 `.mcp.json`） |
| 75 | agent-plugins 闭合 schema |
| 70 | claude-plugins marketplace、codex TOML |
| 60 | gemini |
| 55 | opencode v2 |
| 50 | cursor/windsurf |
| 40 | cline |
| 30 | github |
| 20 | vscode |
| 5 | 根 `mcp.json` 回退 |

### 3.3 市面 MCP 配置兼容要点

必须支持：

- JSON `mcpServers` 对象：Claude Code/Desktop、VS Code Copilot、Cline、Roo、Gemini、JetBrains、Cursor、Warp、Amazon Q、LM Studio、LibreChat、Devin。
- 命名空间变体：VS Code `mcp.servers`/旧 `servers`、Zed `context_servers`、Goose `extensions`、OpenCode v2 `mcp.servers`、Codex `[mcp_servers.*]`。
- Continue `mcpServers` 数组；OpenCode `command: string[]`、`environment`、`{env:}`/`{file:}`、JSONC。
- Claude `.claude.json` + 项目 `.mcp.json`/`mcp.json`；根 `mcp.json` 作为 5 级回退。
- Codex `config.toml`（官方页未取到，先识别/导入，字段按仓库与第三方适配交叉验证）。
- Continue YAML、Cline/Roo `disabled`/`autoApprove`、Gemini `httpUrl`、Zed `context_servers`、Goose `extensions`、LibreChat `requiresOAuth`/`customUserVars`。
- 未取得官方文档的 Cursor 字段、Windsurf 旧 schema、Codex 正文：只做“识别 + 导入”，不承诺字段级实时兼容。

统一归一规则：

- `transport` 别名：`local/stdio → stdio`；`remote/http/streamable-http/streamableHttp/streamable_http/httpUrl → http`；`sse → sse`；`ws/wss → ws`。
- `command` 统一为 argv 数组；数组原样保留；字符串按来源语义分词，**禁止数组拼回 shell 字符串**，无法安全分词时要求显式 `args`。
- `env/environment/envs/env_keys` 合并；`url/baseUrl/serverUrl/httpUrl` 归一；headers 保留大小写原文用于写回，匹配时大小写不敏感。
- `timeout` 统一毫秒：Roo/Goose/Amazon Q 秒制 ×1000；Claude Code/Gemini/OpenCode/LibreChat 毫秒；未知留空并告警。
- `disabled:true`、`enabled:false` 与名单式禁用都转 `disabled`；禁用优先于启用。
- `url` 存在但无 `type` 时按来源处理：Claude Code 报配置错误；Cline 缺省 SSE；其余标记 `ambiguous`，不自动连接。
- 工具过滤：`includeTools/available_tools/tools(≠"*") → allow`；`excludeTools/disabledTools → deny`；`alwaysAllow/autoApprove → autoApprove`；deny 优先。
- 变量：`${VAR}`、`${VAR:-d}`、`${env:VAR}`、`$VAR`、`%VAR%`、`{env:VAR}`、`${{ secrets.X }}`、`{{SECRET}}` 统一内部占位，写回按目标语法重写。
- 未知字段保留 `passThrough`，不丢弃；编辑器专属字段（`inputs`/`envFile`/`sandbox`/`warp_id`/`codemode`）不跨客户端迁移。

冲突规则：

1. 本仓 UI/DB 显式保存优先（需 Sir 确认是否恒压项目文件）。
2. 项目级 > 用户级；目录越近越优先。
3. 同名整体替换，不做字段级合并（Gemini 扩展覆盖除外）。
4. 任何禁用压过启用；未信任 stdio 不自动挂载。
5. 内容等价才静默合并；同名不同内容保留 shadow 记录并提示。

---

## 4. 本仓差距

### 4.1 Skills

- 双管线：`prompt/skills.ts` 有完整碰撞/managed 语义，但生产回合走 `ideChatService.loadWorkspaceDiskSkills`。
- 缺祖先 walk-up、`.codex/.agents/.github`、Claude marketplace、skillshare、extensionRoots、customDirectories 装配。
- 同名不同内容被 provider 装配直接丢弃，未命名空间化；索引仍渲染裸 slug。
- 描述硬截断 200，缺 preview/模型压缩/缓存。
- managed 与 authored 混放 `.yuna/skills`，未独立最低优先级目录。
- 系统技能导入只登记 DB，未复制到托管库；更新只比内容哈希，无 semver/lock/回滚。
- 安装命令 `execSync("clawhub install ...")` 字符串拼接，需要改 `execFile` 参数数组。

### 4.2 MCP

- 主会话走 `McpClientRuntime`，host 只被 daemon module/测试使用；`detectMcpDaemon()` 恒空。
- 配置只扫项目五源并导入 SQLite；缺用户级、Codex、Claude JSON、OpenCode v2、插件 cwd、`mcp.json` 无点回退。
- era key 使用带凭据 identity；32022 一律当 modern；store schema v1；link 无 era 恢复。
- host 无 OAuth/header-policy；插件 MCP 默认 `isTrusted:true`；`mcpSourceDiscovery` 是死代码。
- host 未校 2026-07-28 的 `_meta.protocolVersion/clientCapabilities`；无 MRTR/`subscriptions/listen`；`-32022` 一律判 modern，不符合新协议回退。
- OAuth 存在 fail-open：safeStorage 不可用时明文返回 token；`clientInfo`（可能含 client_secret）明文；`state` 可跳过校验；key 仅 URL，无 profile/tenant。
- 缺 `${VAR:-default}` 与 `!command` 解析；stdio 类型无 `cwd`，host bridge 直接用 `process.cwd()`；配置解析仍是 strict `JSON.parse`，不支持 JSONC。
- 市场安装只有 npm search + `npx -y` 直装，无版本锁/完整性/健康检查/统一信任策略。
- DXT/MCPB 解压到临时目录后直接指向临时路径；无持久目录/哈希/大小上限。
- stdio MCP 未做 OS 级隔离，必须按“可信代码边界”设计；env 白名单、网络出口与脚本策略需在安装期明确展示。

---

## 5. 统一架构

### 5.1 Package 模型

新增 `src/main/utils/aiRuntime/packages/`：

- `PackageKind = 'skill' | 'mcp' | 'plugin'`
- `PackageIdentity`：kind/id/version/publisher。
- `PackageSource`：bundled/registry/npm/git/zip/directory/marketplace/workspace-config/plugin。
- `PackageIntegrity`：sha256-dir / sha512-sri / oci-digest。
- `PackageTrust`：verified/missing/untrusted/invalid/revoked/expired/error + signer + confirmedBy。
- `PackagePermissions`：required/optional/hostScopes/scripts/envKeys（只键名）。
- `PackageHealth`：healthy/failed/unchecked + toolCount/errorCode。
- `PackageInstallMethod`：registry-tarball/git-clone/zip/directory/npx-pinned/uvx-pinned/docker-digest/remote-http/package-bundle/bundled。

安装记录与锁：

- `package_records`、`package_bindings`、`package_audit` 新表，不破坏现有 `McpServerStore`/`SkillStore`。
- 全局 `~/.yuna/locks/packages.lock.json`，工作区 `<ws>/.yuna/locks/packages.lock.json`。
- 不可变版本目录：`~/.yuna/packages/{skills,mcp}/<id>/<version>/`；`current` 原子指针。
- 现有 `.openclaw/skills`、`.yuna/skills` 作为兼容导入源/镜像，不再作为唯一事实源。

### 5.2 来源 adapter

MCP：

- `OfficialRegistryAdapter`（P0；v0.1，仅命名空间所有权与 `fileSha256`，无签名）
- `NpmSearchAdapter`（已有，补详情、`dist.integrity`/provenance）
- `PyPiAdapter`（P1；hash/PEP 740）
- `GitHubReleaseAdapter`（P1；资产 sha256，兜底二进制）
- `McpbAdapter`（P0；可选 PKCS#7，Registry `fileSha256` 必填）
- `LocalImportAdapter`（JSON/TOML/YAML/`server.json`/MCPM manifest）
- `RemoteUrlAdapter`（P1）
- `GlamaAdapter`（P2，需署名/反链，Bearer API）
- `DockerAdapter`（P2，需 Docker Desktop；无 Docker 隐藏）
- `SmitheryImportAdapter`（仅链接导入；API 已于 2026-10-31 下线）
- MCP Market / PulseMCP：不接公开 API，仅人工导入。

Skills：

- 本地来源：`.yuna`、`.agents`、`.claude`、`.codex`、`.cursor`、`.opencode`、`.github`、插件根、managed。
- 远程来源：GitHub/`gh skill`、skills.sh、Claude marketplace、OpenCode catalog、ClawHub、claude-plugins.dev（契约未公开，按 provider 隔离）。

### 5.3 发现流程

1. 本地扫描：只读 frontmatter/manifest，计算内容摘要。
2. 远程搜索：adapter 并行，返回统一 `PackageCandidate`；单源失败降级，不拖垮。
3. 去重/冲突：内容等价合并；同名不同内容保留 shadow；项目/用户/插件/内置优先级。
4. 兼容性：OS/arch、app 版本、runtime、MCP era、必需工具。
5. 安全评估：签名、摘要、公告、权限升级、脚本、URL/证书；输出 `allow/confirm/block`。
6. 快照缓存：workspace + 来源开关 + registry 配置；离线返回 stale。

### 5.4 安装流程

1. Preflight：候选必须 allow 或用户确认 confirm；block 不可装。
2. 解析：精确版本/ref；禁止 `latest` 直接进入生产。
3. 暂存：同卷 staging；校验大小/文件数/深度/路径；拒绝 symlink/hardlink/设备文件。
4. 解包/复制：拒绝 zip-slip/zip-bomb；DXT/MCPB 解包到持久目录。
5. 校验：归档完整性 → 内容摘要 → 签名/发布者 → 清单 → 安全公告。
6. 运行时探测：Node/Bun/uv/Python/Docker；缺失则结构化失败，不自动联网安装。
7. 原子提交：不可变版本目录 + rename；同版本不同摘要拒绝。
8. 激活：写记录/绑定/锁；Skills 建镜像，MCP 写配置；健康检查通过才启用。
9. 失败：删除 staging/新版本，保留旧版本与锁，写审计。

安装方式：

| 方式 | 策略 |
|---|---|
| npx | 精确版本，解析 bin 后 `node <bin>` 直启，避免 `.cmd` + shell |
| uvx | 精确 `pkg==ver`；检测 `uv`；缺失不自动装 |
| docker | digest pin；检测 daemon；默认无特权 |
| remote | 只接受 HTTPS；OAuth/headers 走安全存储 |
| MCPB/DXT | 下载 → sha256 → 解包到持久目录 → `mcp_config` |
| git/zip/dir | 锁 commit/内容摘要；脚本默认不执行 |

### 5.5 更新/卸载

- 检查 registry/npm/PyPI/digest 最新；同版本摘要变化视为供应链异常，拒绝更新。
- 更新走同安装管线；旧版本保留；健康失败自动回滚。
- 签名者变化、权限升级、脚本变化、安全公告 → 重新确认或阻断。
- 卸载先注销工具/技能/钩子，再删记录/绑定/托管目录；不删全局 npm/uv 缓存；插件托管不可直接删。

### 5.6 安全边界

- 发现自动、安装确认；bundled 可自动启用，远程/stdio 不自动。
- 信任分级 T0 官方 / T1 验证发布者 / T2 社区 / T3 未知；T3 默认拒绝或只读导入。
- stdio MCP、含脚本 Skills、插件脚本首次运行必须确认；确认绑定版本+摘要+签名者+权限。
- 命令禁止 shell 字符串；`execFile`/argv；包名/版本/ref 正则；`.cmd` 仅 `cmd /d /s /c` 严格引用。
- 凭据 `safeStorage`/keychain；不可用则失败关闭；日志只留键名/头名。
- 归档/路径 realpath containment；大小写冲突在 Windows 拒绝。
- 审计只记动作/包/版本/摘要/签名者/评估/结果，不记 secrets。

---

## 6. Skills 兼容矩阵

| 生态 | 目录 | 读取 | 安装/更新 |
|---|---|---|---|
| Agent Skills | `<root>/<name>/SKILL.md` | strict，name 必须匹配目录 | Git/zip/registry；commit/hash |
| Claude | `~/.claude/skills`、祖先 `.claude/skills`、marketplace | lenient，user opt-in | marketplace/git/zip/npm/command；可 pin ref/sha，无 checksum/签名 |
| Codex | `~/.codex/skills`、`.codex/skills` | lenient，user opt-in | `gh skill` / `npx skills` 代装 |
| OpenCode | `~/.config/opencode/skills`、`.opencode/skills` | 宽松，ID=路径；兼容 `.claude/.agents` | catalog version / git；无锁/校验和 |
| Cursor | `.agents/skills`、`.cursor/skills`、`~/.cursor/skills` | `paths`/旧 `globs` 归一 | 插件市场；`.mdc` rules 不伪装 Skill |
| Copilot | `.github/skills`、`.claude/skills`、`.agents/skills`、`~/.copilot/skills` | `allowed-tools` 保留不授权 | `gh skill install --agent github-copilot` |
| OpenClaw | workspace/.agents/user/state/workshop/bundled/extraDirs | `metadata.openclaw.requires` gating | `openclaw skills install`；`.clawhub/lock.json` |
| skills.sh | `.agents/skills` 再链接 | 不校验；`skills/*/SKILL.md` 发现 | `npx skills add owner/repo@tag`；lock v2/frozen |
| ClawHub | OpenClaw 原生目录 | 发布 semver + 扫描 | `openclaw skills install`；公开只读 API |
| skillshare | `~/.config/skillshare/{skills,agents,extras}` → symlink/junction | 透传 + audit | `skillshare install` → `sync`；无远程 registry |
| Cursor Rules / Copilot instructions / AGENTS.md | 只读导入 | 规则语义，不伪装 Skill | 不安装 |
| ZIP/TAR | 含 SKILL.md 目录 | 大小/文件数/路径限制 | 导入安装 |

frontmatter 双档：

- strict（Agent Skills/可信 registry）：`name/description/license/allowed-tools/metadata/compatibility`；未知字段拒收；name 必须匹配目录。
- lenient（Claude/Codex/OpenCode/Cursor/Copilot/OpenClaw/自定义）：兼容 `disable-model-invocation`、`user-invocable`、`paths`、`version`、`author`、`inline_body`；未知字段保留 metadata 或忽略。

---

## 7. 实施分期

> `P9-M*` / `P9-S*` 是专项子任务编号，映射：M1/M2/M3 → 56 的 P9-01/02/03；S1/S2/S3/S4 → 56 的 P9-04/06 及本轮新增安装安全项。

### P0

| 编号 | 内容 | 关键路径 |
|---|---|---|
| P9-M1 | MCP 唯一数据面：`legacy|host|auto` 门面 + 单 server 回退 | 新增 `mcp/dataPlane/*`；`McpToolAdapter`、`resolveAssistantMcpTools`、`ideChatService` MCP 段、`McpService` |
| P9-M2 | 配置 adapter + canonical 归一 + 冲突/信任/名单一处收口 | `mcp/workspaceDiscoveryCore.ts`、`workspaceDiscovery.ts`、`mcpSourceDiscovery.ts`、`mcp/types.ts` |
| P9-M3 | 官方 Registry + npm + MCPB 安装闭环；安装前预览/信任；健康检查 | 新增 `packages/*`、`server/ai/packages.ts`、MCP 市场 UI |
| P9-S1 | Skills 单管线：生产回合只消费 capability 快照 | `prompt/skills.ts`、`ideChatService`、`skillProviderAssemblyCore` |
| P9-S2 | 来源矩阵 + 祖先 walk-up + 插件/extensionRoots | `ecosystemScanSources.ts`、新增 `skills/discovery/*` |
| P9-S3 | 同名命名空间 + Agent Skills strict/lenient + 描述压缩 | `skillCollision.ts`、`skillScan.ts`、`installedSkillsBridge.ts` |
| P9-S4 | 安装安全底座：去 shell 拼接、锁/摘要/审计、未信任不执行 | `SkillService.ts`、`SkillInstaller.ts`、`mcp/oauth/storage.ts` |

### P1

- MCP：uvx/PyPI、OAuth 主链路、插件 MCP cwd/containment、resources/prompts/instructions、store v2、设置面。
- Skills：managed 独立目录、`allowed-tools` 权限映射、版本/lock/更新/回滚、`.agents/.codex/.github`。
- 包：更新通道/灰度/回滚 UI、离线锁恢复、secret 迁 keychain、审计面板。

### P2

- Docker/Glama（按产品/法务）、MCPM manifest 导入、远程 skills 市场扩展、SBOM/签名工具、企业策略。

---

## 8. 验收

- Skills：同名跨来源、custom 覆盖、禁用不占键、祖先技能、插件升级重指、`skill://` containment、Agent Skills strict 拒收。
- MCP：10 类配置夹具归一；同名/禁用/未信任/等价去重；modern/legacy/32022；真实 stdio + remote + MCPB；重启/更新/回滚。
- 安全：未信任 stdio 不 spawn；MCPB 篡改摘要拒绝；npx 精确版本；日志无 token/header 值；safeStorage 不可用失败关闭。
- 静态：`typecheck`、`lint`、`rules:check`、`docs:lint`、`git diff --check`。
- 实机：明暗主题设置页、市场安装、健康检查、卸载；不可实测项标 `skipped`。

---

## 9. 待确认

1. 托管根：继续 `.yuna`，还是双读 `.yuna + .omp`，或迁移到 `.omp`。
2. 外来用户目录默认 opt-in 还是默认开。
3. 是否允许 npx/uvx/docker 自动安装；是否必须精确版本/摘要；是否允许自动安装运行时。
4. 是否接入公网 registry：Official Registry / npm / PyPI / skills.sh / ClawHub / Glama；Glama 署名反链是否接受。
5. 是否强制签名；未签名包是否允许 `allowUntrusted`；信任粒度是发布者还是版本+摘要。
6. 工作区 `.mcp.json`/技能是否允许自动导入启动，还是每次确认。
7. MCP `env/headers` 是否强制迁 keychain；打包环境是否允许明文回退。
8. 自动更新默认 `off/notify/auto`；保留几个旧版本。

---

## 10. 官方来源

- MCP 2026-07-28：https://modelcontextprotocol.io/specification/2026-07-28
- Official MCP Registry：https://registry.modelcontextprotocol.io；OpenAPI：https://raw.githubusercontent.com/modelcontextprotocol/registry/main/docs/reference/api/openapi.yaml
- MCPB：https://github.com/modelcontextprotocol/mcpb
- Agent Skills：https://agentskills.io/specification
- Agent Plugins 1.0：https://agent-plugins.org/specification；schema：https://agent-plugins.org/schemas/1.0.0/plugin.schema.json
- Claude Code MCP：https://code.claude.com/docs/en/mcp
- VS Code MCP：https://code.visualstudio.com/docs/agents/reference/mcp-configuration
- OpenCode MCP：https://opencode.ai/docs/mcp-servers/
- GitHub Copilot MCP：https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers
- Cline MCP：https://docs.cline.bot/mcp/configuring-mcp-servers
- Roo MCP：https://docs.roocode.com/features/mcp/using-mcp-in-roo
- Continue MCP：https://docs.continue.dev/customize/deep-dives/mcp
- Gemini CLI MCP：https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md
- Docker MCP：https://docs.docker.com/ai/mcp-catalog-and-toolkit/
- Glama API：https://glama.ai/mcp/reference
- OpenClaw Skills：https://docs.openclaw.ai/tools/skills

> 未获取官方文档的客户端：Cursor（传输失败）、Codex（403）、Windsurf（文档已并入 Devin）；只做“识别 + 导入”，不承诺字段级实时兼容。

---

## 11. 第三轮八路补充（2026-11-23）

> 详细证据见 [omp-phase9-third-eight-track-exploration.md](./evidence/omp-phase9-third-eight-track-exploration.md)。本节覆盖前文中的过时判断。

### 11.1 关键修正

| 旧判断 | 修正 |
|---|---|
| Official Registry v0.1 仍冻结 | v0.1 仍活跃（抓取时 1.8.15）；冻结一个月以上已过，正式解冻未公告；搜索不强制 `version=latest` |
| MCPB 仅 sha256 | 支持可选 PKCS#7 签名；Registry `fileSha256` 必填 |
| Smithery 仍可能有 REST | API/Proxy/CLI 已于 2026-10-31 下线，仅剩目录 |
| Docker 仅 WSL2 | 依赖 Docker Desktop，支持 WSL2 / Hyper-V / Docker VMM |
| skills.sh 无公开 API | `/api/v1/*` 需 Vercel OIDC Bearer，600 req/min |
| ClawHub 仅识别 | 公开只读 API，匿名 3000/min；`openclaw skills install` 安装 |
| OMP Skills 支持 Git/zip | OMP 仅 Skillshare registry；Git/zip 属插件市场 |
| OMP 技能列表有预算 | OMP 无显式技能列表预算，仅 5s 准备 deadline；本仓另有 96KB/4KB/100 等预算 |

### 11.2 MCP 适配增量

- 输入形态至少 6 类：`mcpServers` map、命名空间变体、Continue 数组、Warp 单 server 简写、CLI token 数组/deeplink、`command` 字符串/数组。
- 额外客户端：Amazon Q、Warp、LM Studio、LibreChat、Devin；Cursor/Codex/Windsurf 仍只做识别/导入。
- timeout 必须按来源换算：Roo/Goose/Amazon Q 秒制；其余多数毫秒。
- 无 `type` 不能全局统一：Claude Code 报错，Cline 缺省 SSE，其余标记 `ambiguous`。
- `command` 字符串禁止拼回 shell；无法安全分词时要求显式 `args`。
- 工具过滤统一为 allow/deny/autoApprove，deny 优先；`autoApprove` 不等于 `alwaysAllow`。

### 11.3 自主安装状态机与信任

```text
discovered → previewed ⇄ consent → approved → fetch/staging → verify
→ staged → commit(rename+bak) → installed → enabled → healthcheck
→ healthy|degraded；失败回滚到 rollbackPoint
```

- 信任 L0 官方签名 / L1 验证发布者 / L2 热门仓库 pin digest / L3 未知远程 / L4 本地开发。
- 安装记录必须含 resolvedRef、commit、SRI、签名 keyId、信任级、批准人、consent 快照、rollbackPoint。
- 防降级、防签名者变更、同版本摘要变化阻断；脚本默认 deny；npx/uvx/docker 精确版本/digest。
- `bridge.ts:32` 合并整个 `process.env` 需改白名单；safeStorage 不可用失败关闭。
- stdio MCP 无 OS 级隔离，UI 必须明示“可信代码边界”；网络出口只能做 allowlist/代理/DNS guard。

### 11.4 插件贡献与 Skills 增量

- Agent Plugins 1.0 采用根 `plugin.json` + `skills/` + `mcp.json`，标准变量仅 `${PLUGIN_ROOT}`/`${PLUGIN_DATA}`；核心 schema **没有标准 `contributes`/`permissions`/`userConfig`**，这些只能放 `extensions["com.yuna.ide"]`。
- VS Code 通过 `contributes.chatSkills` 与 `mcpServerDefinitionProviders`；Claude 用 `.claude-plugin` + `.mcp.json`；OpenCode 插件不贡献 Skills/MCP。
- 本仓插件可复用 `pluginFs`/`pluginContribution`/`pluginContributionArbitration`，补根清单、扩展命名空间内的 `contributes.mcp.servers`/`contributes.skills[]`、路径 containment。
- 插件技能只读虚拟来源，不写入 Skill 安装镜像；锁由插件版本+摘要承担。
- `gh skill` 无 lock，向 SKILL.md 注入 `metadata.github-*`；`npx skills` 有 `skills-lock.json` v2；skillshare 无远程 registry。

### 11.5 架构与分期修订

- P0 增加：`McpConfigNormalizer`、`McpDataPlane`、`CapabilitySnapshot`、`PackageStore`/`TrustPolicy`/`AuditLog`、MCPB 持久目录。
- P1 增加：host store v2/era 恢复、OAuth 主链路、健康失败自动回滚、插件扩展命名空间内的 `contributes.skills/mcp`。
- P2 增加：Official Registry/npm/PyPI/GitHub/Glama/Docker adapter、SBOM/签名、企业策略。
- 不新增第二套 MCP 运行时；`McpDataPlane` 是唯一选择器，`McpToolAdapter` 保持唯一工具出口。

---

## 12. 第四轮八路补充（2026-11-23）

> 详细证据见 [omp-phase9-fourth-eight-track-exploration.md](./evidence/omp-phase9-fourth-eight-track-exploration.md)。本节覆盖前文的协议、OAuth、安装与插件表述。

### 12.1 MCP 协议与 host

- 最新正式版为 2026-07-28：无 initialize、每请求 `_meta`、`server/discover` 必实现、MRTR、`subscriptions/listen`、`-32020/-32021/-32022`。
- 规范回退：`-32022` 按 `supported` 换版本重试，不回退 initialize；OMP 存在回退偏差，本仓不能照搬。
- host 回灌顺序：store/contract（public era key、7 天复探、schema v2）→ endpoint（`_meta` 校验、listen、cacheScope/supersede、restore）→ link（requestMeta、generation、auth/32022）→ 门面。
- 本仓 host 目前是简化 JSON store、无跨进程锁、无 public cache、无 generation 重连，不能直接作为生产数据面。

### 12.2 OAuth 安全 P0

| 问题 | 现状 | 目标 |
|---|---|---|
| safeStorage fail-open | 不可用时明文返回 token/codeVerifier（`storage.ts:31-50`） | 失败关闭或仅内存 |
| clientInfo 明文 | 可能含 DCR `client_secret`（`storage.ts:54-59`） | 加密或仅内存 |
| 多账号 | key=`md5(baseUrl)` | `profile + tenant + url` |
| state/iss | `expectedState=null` 可跳过；无 `iss` | 必校验 + RFC 9207 |
| resource/scope | `selectAuthResource` 未接线；scope 回退全量 | 最小 scope + resource |
| daemon | 无 auth provider/storage | fail-closed 或短时 token |

### 12.3 配置夹具

- 9 类形态、约 46 例：`mcpServers` map、`servers`、`context_servers`、`extensions`、`mcp.servers`、TOML、YAML 数组、单 server 简写、CLI/deeplink。
- 诊断码：`parse_error`、`ambiguous_transport`、`unsupported_field`、`disabled`、`shadowed`、`pending_trust`。
- 本仓 `workspaceDiscoveryCore` 仅三形态且 strict `JSON.parse`；需补 JSONC、数组、TOML/YAML、简写与 golden 测试。

### 12.4 Registry 实测

- Official Registry、npm、PyPI 匿名稳定；Official limit≤100；npm 有 `dist.integrity`/signatures；PyPI 有 sha256。
- GitHub 匿名 60/h，需 ETag/缓存；ClawHub 可读但游标不推进；skills.sh/Glama 匿名 401；Smithery 可读但 `q` 500、偶发超时。
- 接入优先级：Official/npm/PyPI 主源；GitHub 兜底；ClawHub 仅导入；skills.sh/Glama 需认证后评估；Smithery 仅导入。

### 12.5 Skills 安装修正

- OMP 有 SRI/tar 校验，但“先删旧目录再 rename”存在丢失窗口；无显式回滚；更新不比较 publisher。
- 本仓仅哈希 `SKILL.md`；`computeDirectoryHash` 未用；lock 是死代码；目标存在即拒装；无跨进程锁。
- 必须修：整目录哈希、`execFile` 替代 `execSync`、`mkdtemp` 替代固定临时目录、原子替换、publisher/provenance 比较、zip symlink/大小写。
- 测试重点：篡改 SRI、tar 路径、重复条目、yank/降级、rename 失败、脚本拒绝、大小写碰撞。

### 12.6 Agent Plugins 1.0 修正

- 标准核心只有 `$schema/name/version/description/author/homepage/repository/license/keywords/extensions` 与固定 `skills/`、`mcp.json`。
- 标准核心无 `contributes`/`permissions`/`userConfig`/`dependencies`/`activation`；这些只能放 `extensions["com.yuna.ide"]`。
- 标准变量仅 `${PLUGIN_ROOT}`/`${PLUGIN_DATA}`；`${WORKSPACE_FOLDER}`/`${USER_CONFIG.*}` 非标准。
- 本仓缺根 `mcp.json`、`$schema` 校验、realpath containment；LSP 的任意 `${VAR}` 递归展开需收紧。

### 12.7 分期修订

- P0 增加：OAuth fail-closed、clientInfo 加密、state 必校验、profile key。
- P0 增加：MCP 配置夹具与 `McpConfigNormalizer`；host 2026-07-28 `_meta` 校验。
- P0 增加：Skills 整目录哈希、`execFile`、`mkdtemp`、原子替换。
- P1 增加：host store v2/public cache/generation 重连、MRTR/roots、Agent Plugins 标准加载。

### 12.8 待确认

1. MCP host 默认 `legacy` 还是 `host`；`auto` 回退条件是否按本仓 daemon 能力。
2. OAuth 是否允许多 profile；daemon 模式是否直接禁用 OAuth 或由主进程代发短时 token。
3. Agent Plugins 标准核心与 `extensions["com.yuna.ide"]` 的边界；是否兼容 Claude `${user_config}`。
4. ClawHub/skills.sh/Glama 的认证与署名是否值得接入，还是只做导入。
5. Skills 安装是否强制签名/发布者校验；无签名 registry 是否只允许 L2 以下。
