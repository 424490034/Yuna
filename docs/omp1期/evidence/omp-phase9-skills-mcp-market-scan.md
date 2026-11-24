# 第九期 Skills / MCP 市场扫描证据

> 日期：2026-11-23
> 上游：`D:\code\oh-my-pi` @ `6f3c2844b5`
> 本仓：`D:\code\me\yuan-platform` @ `2b2381c11`
> 状态：只读扫描；未改代码、未提交。

---

## 1. MCP 配置格式矩阵

| 客户端 | 用户级 | 项目级 | 格式 | 顶层键 | 传输写法 | 禁用 | 变量/认证 | 官方来源 |
|---|---|---|---|---|---|---|---|---|
| Claude Code | `~/.claude.json` | `.mcp.json` | JSON | `mcpServers` | `stdio/http/sse/ws/sdk`；缺 type=stdio | `disabledMcpServers` / 项目审批名单 | `${VAR}` / `${VAR:-default}` / 自动 OAuth / headersHelper | https://code.claude.com/docs/en/mcp |
| Claude Desktop | `%APPDATA%\Claude\claude_desktop_config.json`；mac/Linux 对应目录 | 无 | JSON | `mcpServers` | command/url 区分 | 未获取 | 未获取 | https://code.claude.com/docs/en/mcp |
| VS Code Copilot portable | `$COPILOT_HOME/mcp-config.json` | `.mcp.json` | JSON | `mcpServers` | `stdio/http/sse` | UI/CLI | `${NAME}` / `${NAME:-default}` / OAuth | https://code.visualstudio.com/docs/agents/reference/mcp-configuration |
| VS Code Local（弃用） | profile `mcp.json` | `.vscode/mcp.json` | JSON | `servers` + `inputs` | `stdio/http/sse` | UI/`chat.mcp.access` | `${input:}`/`envFile`/`${workspaceFolder}`/`${env:}` | 同上 |
| GitHub Copilot CLI | `~/.copilot/mcp-config.json` | `.mcp.json`、`.github/mcp.json` | JSON | `mcpServers` 或裸顶层 | `local/stdio/http/sse` | `/mcp disable` | 未获取 | https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers |
| Cline | `~/.cline/data/settings/cline_mcp_settings.json` | 未获取 | JSON | `mcpServers` | `streamableHttp/sse`；缺省 sse | per-entry `disabled` | OAuth 授权 | https://docs.cline.bot/mcp/configuring-mcp-servers |
| Roo Code | 全局 `mcp_settings.json` | `.roo/mcp.json` | JSON | `mcpServers` | `streamable-http/sse`；有 url 必须 type | `disabled` / `disabledTools` | `${env:VAR}` | https://docs.roocode.com/features/mcp/using-mcp-in-roo |
| Continue | — | `.continue/mcpServers/*.yaml`、`config.yaml` | YAML/JSON | `mcpServers`（YAML 数组） | `stdio/sse/streamable-http` | 未获取 | `${{ secrets.NAME }}` | https://docs.continue.dev/customize/deep-dives/mcp |
| OpenCode | 全局配置 | `opencode.json[c]` | JSONC | `mcp.servers` | `local/remote`；command string[] | `disabled` | `{env:}`；OAuth 默认开 | https://opencode.ai/docs/mcp-servers/ |
| Codex | `~/.codex/config.toml`（未验证） | 未获取 | TOML | 未获取官方页 | 未获取 | 未获取 | 未获取 | https://github.com/openai/codex/blob/main/docs/config.md |
| Gemini CLI | `~/.gemini/settings.json` | `.gemini/settings.json` | JSON/JSONC | `mcpServers`；全局 `mcp` | command→stdio、url→sse、httpUrl→http | `mcp.allowed/excluded` | `$VAR`/`${VAR}`/%VAR%；OAuth | https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md |
| JetBrains AI | IDE 存储 | IDE 存储 | JSON 片段 | `mcpServers` | command/url 区分 | 行复选框 | 未获取 | https://www.jetbrains.com/help/ai-assistant/mcp.html |
| Zed | `settings.json`（路径未获取） | 未获取 | JSON | `context_servers` | command/url 区分 | tool_permissions | 自动 OAuth | https://zed.dev/docs/ai/mcp |
| Goose | `~/.config/goose/config.yaml` | 未获取 | YAML | `extensions` | `stdio/streamable_http` | `enabled` | `$VAR`/`${VAR}`；OAuth | https://goose-docs.ai/docs/getting-started/using-extensions |
| Cursor | `~/.cursor/mcp.json` | `.cursor/mcp.json` | 未获取 | 未获取 | 未获取 | 未获取 | 未获取 | https://docs.cursor.com/context/model-context-protocol（抓取失败） |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` | 未获取 | 未获取 | 未获取 | 未获取 | 未获取 | 未获取 | 文档已并入 Devin |

归一化必须处理：

- `command` string / string[]；`args` 合并。
- `env` / `environment` / `envs`。
- `url` / `baseUrl` / `serverUrl` / `httpUrl`。
- `type` 别名；`url` 无 type 时 Claude/Roo 报错、Cline 默认 SSE。
- `disabled` / `enabled` / 名单式禁用。
- 秒/毫秒 timeout；Windows PATHEXT。

---

## 2. MCP registry / 安装生态

| 来源 | 发现接口 | 安装形态 | 认证/信任 | 结论 |
|---|---|---|---|---|
| Official MCP Registry | `GET /v0.1/servers?search=&version=latest&limit=&cursor=`；详情 `/v0.1/servers/{name}/versions/{version}` | 元数据含 npm/uvx/docker/mcpb 命令，客户端执行 | 命名空间 GitHub/DNS/HTTP 验证；OSV 扫描；无签名 | 必接（主源） |
| npm | `/-/v1/search` + packument | `npx -y pkg@ver` | provenance/trustedPublisher | 必接（补详情） |
| PyPI | `/pypi/{p}/json` | `uvx pkg==ver` | vulnerabilities/ownership/digest | P1 |
| MCPB（原 DXT） | 下载 URL + `fileSha256` | 下载 → 校验 → 解包 → manifest | 无签名，sha256 必填 | P0/P1 |
| Docker MCP Catalog | catalog/profile/gateway CLI | `docker mcp gateway run` / `docker run` | 镜像签名+SBOM+隔离 | P2，需 Docker Desktop |
| Glama | `GET /v1/servers` + OpenAPI | 仅元数据/connector URL | Bearer Key；强制署名+反链 | P2，需法务确认 |
| MCPM | `mcpm search/info/install` | npm/python/docker/cli/uvx/http | 社区自述，无签名 | 只做导入格式 |
| Smithery | CLI `smithery mcp search/add` | remote URL / `.mcpb` | Proxy 下线，REST 文档不可得 | 只做粘贴/导入 |
| mcp-get | 已归档 | npx | 已停更 | 不接 |
| PulseMCP | 未获取（403） | 未获取 | 未获取 | 不接 |
| MCP Market | 无公开 API | 未获取 | 赞助位 | 不接 |

Official Registry 关键约束：

- v0.1 API freeze；v1 演进需 adapter。
- `search` 是 name 子串；默认排序是版本字符串，不传 `version=latest` 会拿旧版。
- 只验证命名空间所有权，不验证 remote URL 所有权。
- 版本必须精确，不能 `latest`/range。
- 无签名；MCPB `fileSha256` 是唯一产物哈希。

---

## 3. Skills 生态矩阵

| 生态 | 目录 | frontmatter 特性 | 安装/更新 | 信任 |
|---|---|---|---|---|
| Agent Skills | `<root>/<name>/SKILL.md` | name 必须匹配目录；description 1–1024；license/allowed-tools/metadata/compatibility | git/zip/registry | 无统一签名 |
| Claude | `~/.claude/skills`、祖先 `.claude/skills`、marketplace | `when_to_use`、`disable-model-invocation`、`user-invocable`、`paths`、`context`、`hooks`、`shell` | marketplace/zip/git | managed settings/插件 |
| Codex | `~/.codex/skills`、`.codex/skills` | `agents/openai.yaml`、policy/dependencies | plugin/git | 来源信任 |
| OpenCode | `~/.config/opencode/skills`、`.opencode/skill[s]` | ID 由路径；`metadata.opencode/autoinvoke`；支持扁平 md | catalog version | 权限 allow/ask/deny |
| Cursor | `~/.cursor/skills`、祖先 | `paths`，旧 `globs`；团队市场 | 团队市场/导入 | 官方审核 |
| Copilot | `.github/skills` | `allowed-tools`；instructions 的 `applyTo` | `gh skill` | 官方警告未验证 |
| OpenClaw/OMP | workspace/user/state skills | `metadata.openclaw`、user-invocable、command-* | ClawHub/skills.sh/openclaw CLI | verify 封套/扫描 |
| Cursor Rules | `.cursor/rules/*.mdc` | `globs/alwaysApply` | 只导入 | — |
| Copilot Instructions | `.github/instructions/*.instructions.md` | `applyTo/excludeAgent` | 只导入 | — |
| AGENTS/CLAUDE/GEMINI.md | 根/祖先 | 纯 Markdown | 只导入 | — |

安装/发现来源：

- `gh skill install/search/preview/update`：50+ agent，可 pin。
- `npx skills add/find`：skills.sh 目录，symlink/copy，lock v2。
- Claude marketplace：`.claude-plugin/marketplace.json`。
- OpenCode catalog：`index.json` + `skills[].version`。
- ClawHub：`clawhub install`、lock/origin、verify。
- skills.sh / claude-plugins.dev：本仓已有 API，但契约未公开，按 provider 隔离。

安全：

- 默认不执行 `scripts/`、hooks、install specs。
- `allowed-tools` 只记录/提示，不自动授权。
- 归档限制大小/文件数，拒绝路径穿越/symlink。
- 未签名来源需确认；T0-T3 信任分级。
- 安装 lock：version/ref/commit/contentHash/integrity/source。

---

## 4. 本仓现状关键证据

| 项 | 现状 |
|---|---|
| Skills 双管线 | `prompt/skills.ts` 主要测试调用；生产走 `ideChatService.loadWorkspaceDiskSkills` |
| Skills 来源 | 仅 `.yuna`、`.claude/.cursor/.opencode`、插件/继承/已安装 |
| Skills 描述 | `installedSkillsBridge` 200 字符硬截断 |
| Skills 安装 | `SkillService` 支持 ClawHub/Claude/skills.sh/zip/dir；`execSync` 字符串命令；更新只比内容哈希 |
| MCP 主链路 | `McpClientRuntime`；host 仅 daemon module/测试 |
| MCP 发现 | 项目五源导入 SQLite；`mcpSourceDiscovery` 无生产调用 |
| MCP host | `detectMcpDaemon()` 恒空；era 用带凭据 identity；store v1；link 无 era 恢复 |
| MCP 市场 | npm search + `npx -y` 直装；无版本 pin/完整性/健康检查 |
| MCP 包 | DXT/MCPB 解压到临时目录，直接指向临时路径 |
| 凭据 | MCP env/headers 明文 SQLite；OAuth `safeStorage` 有明文回退 |

---

## 5. 官方来源

- Official MCP Registry：https://registry.modelcontextprotocol.io
- OpenAPI：https://raw.githubusercontent.com/modelcontextprotocol/registry/main/docs/reference/api/openapi.yaml
- server.json schema：https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json
- MCPB：https://github.com/modelcontextprotocol/mcpb
- Agent Skills：https://agentskills.io/specification
- Claude Code MCP：https://code.claude.com/docs/en/mcp
- Claude Code Skills：https://code.claude.com/docs/en/skills
- VS Code MCP：https://code.visualstudio.com/docs/agents/reference/mcp-configuration
- Copilot MCP：https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers
- Cline MCP：https://docs.cline.bot/mcp/configuring-mcp-servers
- Roo MCP：https://docs.roocode.com/features/mcp/using-mcp-in-roo
- Continue MCP：https://docs.continue.dev/customize/deep-dives/mcp
- OpenCode MCP：https://opencode.ai/docs/mcp-servers/
- OpenCode Skills：https://opencode.ai/docs/skills/
- Gemini CLI MCP：https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md
- Docker MCP：https://docs.docker.com/ai/mcp-catalog-and-toolkit/
- Glama API：https://glama.ai/mcp/reference
- OpenClaw Skills：https://docs.openclaw.ai/tools/skills
- GitHub CLI `gh skill`：https://cli.github.com/manual/gh_skill

未获取官方文档：Cursor（传输失败）、Codex MCP 页面（403）、Windsurf（文档并入 Devin）、PulseMCP（403）、Smithery REST API（404）。
