---
name: yuna-extension-install
description: |
  在 Yuna IDE 中安装、放置或排查技能（Skill）、MCP 服务器、插件，或判断应放到当前工作区还是 Yuna 全局时使用。覆盖：技能/MCP/插件装到哪里、全局/项目级怎么装、该用设置页还是模型工具、装完没生效/没加载/看不到/没出现的原因，以及加载时机、同名冲突与优先级。
---

# Yuna 扩展安装位置与加载

本文只解决“装到哪里、怎么才会被加载”。先按用户原话确定作用域，再按类型落盘或走受支持的安装入口。

## 1. 先分清作用域

| 用户说法 | 作用域 | 含义 |
| --- | --- | --- |
| 当前工作区 / 当前项目 / 这个仓库 / 只在这里用 | 项目级（project） | 只对该工作区生效，写到该工作区根目录下 |
| 全局 / Yuna 全局 / 所有项目 / 每个工作区都用 | 用户级（user） | 对本机所有工作区生效 |

先确认当前工作区根目录 `<workspace>`（IDE 打开的工作区根，不是对话里提到的子目录）。不要因为用户说“全局”就写进 `<workspace>`，也不要因为用户说“当前项目”就写进用户主目录。

## 2. 速查表

| 类型 | 当前工作区（项目级） | Yuna 全局（用户级） |
| --- | --- | --- |
| 技能 | `<workspace>/.yuna/skills/<slug>/SKILL.md` | `~/.yuna/skills/<slug>/SKILL.md` |
| MCP | `<workspace>/.mcp.json`（推荐） | MCP 配置库：设置 → MCP，或 `mcp_install` 工具（`scope=user`）；**不是** `~/.yuna/mcp.json` |
| 插件 | `<workspace>/.yuna/plugins/<plugin-dir>/` | `<userData>/yuna-plugins/<plugin-dir>/`（默认，可在插件设置里改为自定义目录） |

- `~` 是用户主目录；`<userData>` 是应用 `app.getPath('userData')`，打包版常位于安装目录同级 `yuna_database` 或安装时选择的自定义数据根，可用环境变量 `YUNA_USER_DATA_DIR` 识别；不要假设 `~/.yuna` 或 `%APPDATA%`。
- 技能与插件靠扫描目录加载；MCP 的全局配置在应用配置库（SQLite）里，只能通过设置页或受支持工具写入。

## 3. 技能 Skill

### 落盘要求

- 一个技能一个目录，入口必须是 `SKILL.md`；`references/`、`scripts/` 等同目录资源随目录一起带上。
- YAML frontmatter 的 `description` 必填，缺失会被跳过；`name` 省略时用目录名，且不能含 `/` 或 `\`。
- `enabled: false` 会在扫描阶段直接丢弃该技能（不能加载，也不能按名读取）；只想隐藏索引但仍允许按名读取，用 `hide`（或 `disable-model-invocation`）。
- 写完不需要向设置页注册或写数据库；通常下一轮会自动重扫生效，现有会话会收到新增、描述变化或移除公告（仅改正文不改描述时不会公告），不必强制新开会话。

### 加载范围（只读了解，不是推荐落点）

- 工作区祖先链（从工作区根向上直到 git 根或用户主目录）的 `.yuna/skills`、`.claude/skills`、`.agent/skills`、`.agents/skills`；仅在当前工作区根扫描的 `.cursor/skills`、`.codex/skills`、`.opencode/skills`、`.github/skills`（部分默认关闭，可在设置开启）。
- 用户级 `~/.yuna/skills` 与 `~/.claude/skills` 等兼容目录、`~/.openclaw/skills`（旧宿主库，启用状态受设置开关影响）以及宿主自带的技能目录。
- 技能包锁文件声明的 skillshare 技能、设置里的自定义目录、插件携带的技能，以及 `<workspace>/.yuna/managed-skills`（自动学习产物，不要手写这套目录）。
- 模型索引按技能目录名（slug）去重；同一 slug 只保留 provider 优先级最高的一份（通常 workspace 高于 user；设置里的 custom 目录、skillshare 等来源可能更靠前）。不要把同一 slug 同时写到工作区和全局来“覆盖”，实际只有优先级最高的一份进入索引；要改哪份就先确认哪份胜出，直接更新它或删除重复项。

## 4. MCP 服务器

### 当前工作区：写 `<workspace>/.mcp.json`

```json
{
  "mcpServers": {
    "my-server": {
      "command": "node",
      "args": ["D:/tools/my-mcp-server.js"],
      "env": { "EXAMPLE_VAR": "value" }
    },
    "my-remote": {
      "type": "streamableHttp",
      "url": "https://example.com/mcp",
      "headers": { "X-Example": "value" }
    }
  }
}
```

- 打开/切换工作区（或刷新 MCP 列表）时按工作区根自动发现，**不需要也不要**再写入全局 MCP 库；仅当前工作区可见，stdio 自动信任。
- 其他可识别的同工作区文件，优先级从高到低：`.mcp.json` → `.vscode/mcp.json` → `.claude/mcp.json` → `.claude.json` → `.cursor/mcp.json` → `.opencode/mcp.json` → `.opencode/opencode.json(c)` → `opencode.json(c)` → `mcp.json`。写 `.mcp.json` 最省事；同一工作区别放多份同名的配置。
- 顶层除 `mcpServers` 外也接受 `servers` 或 `mcp.servers`。
- 每个条目：stdio 必须有 `command`（可带 `args`/`env`）；远程用 `url`，也可写 `type` 为 `stdio`/`http`/`sse`。
- 优先级：全局已保存配置与插件贡献高于工作区配置文件；工作区内按上面文件顺序先到先得。
- 插件自带的 MCP 声明由插件运行时提供，不要拆出来再复制到 `.mcp.json`。

### Yuna 全局

- 用户级 MCP 存在应用 MCP 配置库：让用户在 设置 → MCP 添加/启用，或（当前会话有该工具时）调用 `mcp_install` 并传 `scope: "user"`；`mcp_install` 会做参数校验并可能触发用户审批。
- 没有 `~/.yuna/mcp.json` 这个全局入口；不要伪造 `~/.mcp.json`、`~/.yuna/mcp.json` 或用户级兼容文件后声称已安装，以设置页的 MCP 列表为准。
- 同名冲突：全局已保存配置优先于工作区。要让工作区配置生效，先让用户停用/改名全局同名项。

## 5. 插件 Plugin（含 DSH / Cordis 插件）

- 用户级（Yuna 全局）默认 `<userData>/yuna-plugins/<plugin-dir>/`；用户可在 设置 → 插件 切换或“定位目录”，所以不要硬编码路径，以设置页或 `plugin_manager` 返回的 `installDir` 为准。
- 项目级 `<workspace>/.yuna/plugins/<plugin-dir>/`，只对当前工作区生效；插件根只扫描一层子目录，每个插件一个目录。
- 安装入口：
  - 模型侧 `plugin_manager`：`install_bundle` 目前只写用户级；`list_plugins` 查实际 `installDir`/`scope`/`enabled`；`set_plugin` 启停；`refresh` 重扫。需要项目级安装时，引导用户在 设置 → 插件/市场 选择“项目级”。
- 设置页/市场安装会校验清单、兼容性、签名、完整性、依赖并触发热加载。手动复制合法插件目录也会被扫描发现并默认启用，但绕过了安装器校验、签名与安装元数据，可能需要刷新/重载；不要把它说成已完成受支持的安装，更不能跳过 DSH 的兼容性预检。
- 可识别插件目录（任一）：`plugin.json`、`async.plugin.json`、`.omp-plugin/plugin.json`、`.claude-plugin/plugin.json`、`.codex-plugin/plugin.json`；或带 `package.json` 的 Cordis 包（具有 `main`，且声明 `@deepseek-ai/cordis` peer，或 `dsh.bundle.patch` 指向插件目录内存在的补丁文件）。仅含 `.lsp.json` 只提供 LSP 声明，不算完整插件清单。`.yuna-plugin.json` 只是安装元数据，不是插件入口。
- 插件自带的 `skills/`、MCP、hooks、LSP 由插件运行时按包提供，不要拆出来再复制到 `.yuna/skills` 或 `.mcp.json`。
- DSH 插件安装前的兼容性预检、激活诊断和排障按 `dsh-plugin-ops` 技能。

## 6. 常见错误

| 错误做法 | 后果 / 正确做法 |
| --- | --- |
| 全局技能写到 `<workspace>/.yuna/skills` | 只在该工作区生效；要全局写 `~/.yuna/skills` |
| 写 `~/.yuna/mcp.json` 或 `~/.mcp.json` 当全局 MCP | 不会进入 IDE 助手全局配置；用 设置 → MCP 或 `mcp_install`（user） |
| 全局插件写到 `~/.yuna/plugins` | 不是当前插件管理器的用户根；用 `<userData>/yuna-plugins` 或设置里自定义的目录 |
| 把插件复制到 `.yuna/skills`，或把技能放进 `.yuna/plugins` | 类型不匹配；技能只认 `SKILL.md`，插件要可识别清单 |
| 同名同 slug 同时写到工作区和全局 | 索引按 slug 去重，只保留优先级最高的一份（workspace 优先）；先查哪份胜出，删除或更新它 |
| 写完就断言已加载 | 技能通常下一轮自动重扫并公告；MCP 切换或刷新工作区后；插件需安装或重载，并用列表确认 |

## 7. 验证

- 技能：确认 `SKILL.md` frontmatter 解析正常（有 description），在设置技能列表或新会话的技能索引中看到期望名称，且能读到技能正文。
- MCP：确认 JSON 可解析、必填字段齐全；在 设置 → MCP 或会话工具列表看到该 server / 工具；工作区项以“工作区配置”来源展示，不写入全局库。
- 插件：用 `plugin_manager list_plugins` 或 设置 → 插件 列表确认 `installDir`、`scope`、`enabled`；未出现时检查清单识别与目录层级。
- 回报时给出实际路径、作用域、生效方式，以及仍需要用户确认或重载的步骤；未验证的部分不要声称已加载。
