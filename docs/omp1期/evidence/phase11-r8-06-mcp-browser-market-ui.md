# 第十一期 R8-06：MCP / 浏览器 / 技能市场 UI 排版搬运设计

> 角色：第十一轮 OMP 同步 · 第八轮（R8）探索代理 · R8-06
> 上游只读：`D:\code\oh-my-pi`（交付目标 `v19.4.0`，分析 HEAD `v19.4.1`；本文件只读，未改上游）
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，工作区有其它会话未提交改动；本文件只写本文档，未改业务代码）
> 性质：**只读盘点 + 只写本文件**；未提交、未安装、未构建、未实机。
> 输入：`66`（§3/§4）、`67`（§4/§6）、`68`（§2/§3/§4）、`evidence/phase11-r7-01-mcp-autonomous-install.md`、`phase11-r7-02-plugin-skills-market.md`、`phase11-r7-06-browser-computer-voice-media.md`；下游 `McpManager`、yuna 设置面板、市场、插件、浏览器面板源码。
> 日期：2026-12-03
> 证据边界：上游路径前缀 `packages/coding-agent/src/`；下游路径相对仓库根。下游被引用的 UI 文件在本轮 `git status` 中**均未修改**（仅 `settings/general/GeneralPetInstancesFields.tsx` 有改动），故工作树行号 = `git show HEAD:` 行号；`i18n/messages.*.ts` 有其它会话改动，本文只引组件内 `t('...')` 调用行，不引 i18n 行号。

---

## 1. 结论摘要

1. **"排版" 语义差异必须先说清**：上游 OMP 是 TUI（`@oh-my-pi/pi-tui` 的行/列/框/滚动条 painted look），下游是 React/yuna（`--void-*` 令牌 + `styles/index.css` 共享类）。上游可搬的是**信息结构、字段、状态语义、徽标/空态/错误态文案与视觉层级**，不是 row/col/spacer/scrollbar 这类终端原语。
2. **下游排版总体已领先上游**：市场网格卡、详情抽屉（README + 翻译 + 加载/失败态）、安装进度卡（阶段点）、来源/范围徽标、MCP 状态徽标、工具计数展开、relay 引导卡、浏览器指纹徽标等**均已存在且比上游 TUI 更完整**。因此本轮真正"缺"的是**少数上游独有的结构与文案**，不是重建市场/MCP 面板。
3. **上游唯一成体系的独有排版是 MCP「添加向导」**：阶段条（Name/Transport/Connection/Auth/Scope/Review 共 6 段）、异步状态行（busy/ok/warn/error 图标 + 色）、审查摘要（kv 行）、OAuth 授权块（完整 URL 主目标 + 复制 + 本地 launch 快捷 + headless 粘贴提示 + 5 分钟超时/中断）。下游 `SettingsMcpPanel` 只有抽屉表单 + 模板 + JSON 模式，**无阶段条、无审查摘要、无授权信息块**。
4. **下游完全缺失的一整块是「a11y 审计结果」排版**：上游 `formatA11ySummary` 有结构化严重度行 / 数量统计 / 节点目标 / incomplete 分区 / 节点截断提示；下游 `src/main` 零命中（R7-06 C-04）。这是本轮**最独立、价值最高的新增排版面**，但依赖 `axe-core` 依赖与浏览器后端注入（属条件搬运）。
5. **浏览器面板/动作在两端都不是"设置页排版"**：上游 `transcript/figures/browser.tsx` 是**通用转录浏览器**（frame/滚动条），非网页面板；act/expect、a11y 在上游 UI 层**无专门渲染器**（`ui/**` grep 零命中），以工具文本结果呈现。故"浏览器面板框架/滚动条"记为 **N/A**，只搬 a11y 结果排版。
6. **主题硬约束**：新增 UI 必须落 `features/yuna/**`，只加 `styles/index.css` 类、只用 `--void-*` 令牌；旧 `McpManager`（antd + `Color.*` + 内联/硬编码）与 yuna 主题不一致，**只作行为参考，不得作为版式落点**。
7. 结论：**排版映射 14 项**；**新可搬运候选 10 项**（A1–A10）；**建议立即 3 项**（A6 徽标统一、A8 空态分层、A9 进度/回滚文案对齐，均为纯 UI/文案/令牌，低风险）。A2（OAuth 授权块）、A3（a11y 结果卡）价值高但依赖后端/依赖项，列条件搬运。

---

## 2. 上游排版盘点（`packages/coding-agent/src/`，`文件:行号`）

### 2.1 MCP 添加向导（唯一成体系的独有排版）

| 排版面 | 上游证据 | 结构与字段 |
|---|---|---|
| 向导外壳（圆角框 + 标题 "Add MCP Server"） | `ui/styles/panels/mcp-add-wizard.ts:1-8,96-121` | `boxRows(theme,"Add MCP Server",content,width)`，8 行内边距；parts 之间空行 |
| 阶段条 n/6 | `ui/overlays/panels/mcp-add-wizard-model.ts:158-159`；`ui/overlays/panels/mcp-add-wizard.tsx:79-104` | `PHASES=["Name","Transport","Connection","Auth","Scope","Review"]`；当前=accent、已过=success（Auth 跳过=neutral）、未到=muted；标题右侧 `n/6` 用 dim |
| 状态行（busy/ok/warn/error） | `ui/overlays/panels/mcp-add-wizard.tsx:29-68` | `STATUS_ICON`：ok→check/success、warn→warn/warning、error→x-circle/error；busy→灰色 orbit spinner；`role="omp.mcpAdd.status"` |
| 输入步 | `ui/overlays/panels/mcp-add-wizard.tsx:106-129`；`ui/styles/panels/mcp-add-wizard.ts:29-53` | 标题 + lead + `e.g. placeholder` + secret 用 `?` 掩码 + 行内错误（error tone `? msg`）+ 按键提示 |
| 选择步 | `ui/styles/panels/mcp-add-wizard.ts:54-78` | 选中行 `nav.cursor` accent 前缀；未选中两空格；description 用 dim hangingWrap；footer 导航提示 |
| 异步步（连接测试/登录/健康检查） | `ui/overlays/panels/mcp-add-wizard.tsx:137-149`；`mcp-add-wizard-model.ts:213-259` | 标题 tone + lines（可带 spinner）+ statuses 列（`checks` 时成列）+ error well + footer `go back`/`cancel` |
| 审查摘要 | `ui/overlays/panels/mcp-add-wizard.tsx:150-153`；`ui/styles/panels/mcp-add-wizard.ts:79-97`；`mcp-add-wizard-model.ts:598-634` | `kv` 行：Name/Transport/Command/Arguments/URL/Auth/Saved in；`Save this configuration?` |
| 底部按钮 | `ui/overlays/panels/mcp-add-wizard.tsx:185-200` | Cancel（首步 ctrl+c）/ back / Continue|Save server；`role="omp.actions"` |
| 传输/范围选项 | `mcp-add-wizard-model.ts:182-189` | `TRANSPORTS=[stdio,http,sse]`；`SCOPE_LABELS={user:"Every project",project:"This project"}`；tag 显示 `stdio` |
| OAuth 凭据流 | `mcp-add-wizard-model.ts`: `#testConnection`（连接探测 → 判定 requiresAuth → discover → 登录）、`#signIn`（等待 host 浏览器，abort 取消）、`#healthCheck`（signed-in + health 两状态行） | 异步状态语义 |

### 2.2 MCP OAuth 授权块 / 连接提示

| 排版面 | 上游证据 | 结构 |
|---|---|---|
| 授权块外壳 | `modes/controllers/mcp-blocks.tsx:16-45` | 标题 `◆ OAuth Authorization Required ◆`（accent）+ Preparing / Waiting（含中断键、5 分钟超时）+ headless 粘贴提示 + 分隔线 + `Attempting to open browser...` |
| 授权链接（主目标 + 复制 + 本地快捷） | `ui/transcript/messages/mcp-auth.tsx:23-42`；`ui/styles/messages/mcp-auth.ts:38-63` | `Open authorization URL:`(success) → `Click here to authorize`(accent 链接) → `Copy URL:`(label+URL 同行放不下则 URL 硬折行) → `Local shortcut (this machine only):`(仅当 launchUrl 不同) |
| 连接中 | `modes/controllers/mcp-blocks.tsx:49-71` | `⠋ Connecting to "name"...`（muted spinner，每 80ms） |
| 测试提示 | `modes/controllers/mcp-blocks.tsx:73-83` | 上下 rule 夹一行 `text`（`/mcp test` 结果） |
| 手动登录提示 | `modes/controllers/mcp-blocks.tsx:8,27` | `Headless? Paste the redirect URL or code with /login <value>.` |

### 2.3 MCP 工具结果（聊天/转录域）

| 排版面 | 上游证据 | 结构 |
|---|---|---|
| 结果头 | `ui/tools/mcp.tsx:52-58,113-124` | `标题=server/tool`（无 details 则 "MCP"）+ args 摘要（`SUMMARY_CHARS=160`）分支 |
| 输出体 | `ui/styles/tools/mcp.ts:1-12,38-96` | JSON 成树；文本 muted 行或 Markdown；折叠 4 行 / 展开 12 行；溢出 `ellipsis N more lines`；空 `(no output)`；错误 error tone |
| args 折叠 | `ui/tools/mcp.tsx:60-66,145-150` | `Args` section 折叠，展开列 JSON |

### 2.4 插件 / 市场（TUI）

| 排版面 | 上游证据 | 结构 |
|---|---|---|
| 市场插件选择器 | `ui/overlays/plugins/selector.tsx:31-75`；`ui/styles/settings/plugin-selector.ts:1-65` | 圆角框标题 `Plugins`；badges=`version` + `installed`(success) + `scope`(accent)；marketplace 列 dim；空态 `No plugins available` + 提示（未配市场=Add a marketplace first / 配置无插件） |
| 插件列表项 | `ui/overlays/plugins/settings.tsx:139-176` | 状态符号 enabled/disabled(`status.enabled/disabled`) + 名称；`[npm]` / `[marketplace] [scope]` dim；`◆ v{ver}` + `n/n features`；shadowed 用 warning 符号 + `shadowed by X` |
| 插件详情 / 设置编辑 | `ui/overlays/plugins/settings.tsx:71-100,178+`；`ui/styles/settings/plugins.ts:1-166` | Detail 行（feature/config，缩进 2 格）+ 值；enum/boolean/input 编辑器；secret 值显示 `????????`；空态 `No settings available` / `No matching settings`；面板盒边框 |
| 技能调用卡 | `ui/transcript/messages/skill-message.tsx:1-11,37-89`；`ui/styles/messages/skill.ts:1-52` | 用户色 card / callout；chip 链接 SKILL.md + 行数；draft 常显；prompt 折叠披露 |

### 2.5 浏览器 / a11y

| 排版面 | 上游证据 | 结构 |
|---|---|---|
| 转录浏览器（通用 frame） | `ui/transcript/figures/browser.tsx:28-60,66,141-196`；`ui/styles/figures/browser.ts:1-8` | border rule + header + border + body(带比例滚动条) + footer + border；**这是终端转录浏览，不是网页面板** |
| a11y 审计结果（文本格式） | `tools/browser/a11y/audit.ts:187-200`（normalize）、`:246-276`（formatA11ySummary） | 头 `--- BROWSER A11Y AUDIT ---`；`url`；`axe-core: ver violations: n incomplete: n passes: n`；每条 `[impact] id: help (n nodes)` + `helpUrl` + 节点目标 `- selector`；节点超 10 截断 `… and N more nodes`；incomplete 单独分区 |
| act/expect | `tools/browser/act.ts`、`tools/computer/act.ts` | **UI 层无专门渲染器**（`ui/**` grep `a11y|actCandidates|ariaSnapshot|runA11yAudit` 零命中），以工具文本结果呈现 |

---

## 3. 下游现状（相对仓库根，`组件/类:行号`）

### 3.1 yuna MCP 设置面板（主落点）

- 文件：`src/renderer/packages/ide/src/features/yuna/components/settings/SettingsMcpPanel.tsx`（1403 行）
- 服务行：`McpServerRow` `:631-759`；行容器 `.ref-mcp-server-row` `:654`；来源徽标（builtin `:658`、pluginSourceName `:661`、workspace `:664`）；传输 chip `:667`；状态徽标 `StatusBadge` `:106-133`；动作按钮 start/stop/restart/edit/delete `:685-723`；授权入口插槽 `:1314-1325`；工具计数展开 `:733-755`。
- 状态派生：`deriveDisplayMcpStatus` `:600-629`（pending→connecting/stopped，!enabled→disabled，无 status→not_started，disconnected→stopped）。
- 面板骨架：启动窗口卡 `:1159-1180`；工具栏（新增/模板/刷新/可视化 vs JSON）`:1182-1218`；模板面板 `:1220-1238`；JSON 弹窗 `:1241-1255`；编辑抽屉 `:1258-1293`；server 区 `:1295-1331`；继承 server 区 `:1333+`。
- 授权按钮：`McpServerAuthActions.tsx:35-98`（`mcp:reauthServer`/`mcp:unauthorizeServer`，pending 文案，成功/失败 message）。
- 旧 AI 页参考（主题不一致，仅行为）：`src/renderer/src/features/ai/pages/McpManager/components/McpServerCard.tsx`（`STATUS_LABELS`/`STATUS_BADGE_MAP`）；`McpToolTable.tsx`（工具 名/描述/启用/自动批准 表 + inputSchema 展开）；`McpMarketModal.tsx`；`TrustConfirmModal.tsx`（stdio 首次信任确认）。

### 3.2 市场（MarketPanel + 四 tab）

- `MarketPanel.tsx:79-410`：页头（标题/副标题/本地安装/管理/翻译）、tab（skills/mcp/plugins/local）、页头搜索、拖拽遮罩、Suspense。
- `MarketGridCard.tsx:1-163`：卡（图标/首字符徽章 + 名称 + 描述两行截断 + badges + badgeWarn + action 插槽）、`MarketGrid` 三列响应式、`MarketGridSkeleton` 6 张、`MarketChips`、`MarketEmpty`。
- `McpMarketView.tsx:53-214`：npm MCP 搜索（300ms 防抖）、`SCOPE_OPTIONS` chips、安装按钮 per-item loading、已装禁用、`emptyText`（installed/noResults/hint）`:158-163`。
- `SkillMarketView.tsx:83-290`：三源合并去重、chips（all/installed/source）、`installedSet`、翻译注入、详情抽屉触发、空态 `:225-229`。
- `SkillDetailDrawer.tsx:133-425`：抽屉（source badge `:380`、author/version meta、描述、README Markdown + 分段翻译 + readmeStatus pending/failed、Skeleton、footer 关闭/外链/安装）。
- `MarketFeaturedSection.tsx:40-131`：精选大卡（头像/名称/描述/badges/打开按钮）。
- `MarketMcpTab.tsx:35-112`：MCP JSON 导入弹窗编排。
- `MarketPluginsTab.tsx:35-381`：marketplace 列表平铺、scope 选择、banner、`PluginInstallProgressCard`、网格卡（badges：marketplace / 版本 / 前 2 tag）、chips、空态 `:239-243`。
- `PluginInstallProgressCard.tsx:26-125`：`PHASE_ORDER=[queued,resolving,materializing,verifying,writing,done]`、阶段点 `is-done/is-active`、错误/取消/重试、`old-version-kept` 回滚提示。

### 3.3 插件服务器

- `SettingsPluginsPanel.tsx:84-1036`：`Badge` 组件 `:80-82`（default/success/warn）；root 卡（user/project scope）；市场源卡；市场列表卡（sourceKind/pluginCount/路径/错误）；插件卡（版本/描述/source tags/category/install 行 scope+enabled 徽标）；已装区（displayName/version/enabled/scope/marketplace/sourceKind + runtime skills/commands/mcp 计数）；toast。
- `PluginAutoUpdateCard.tsx`：模式 off/notify/auto、检查/全部升级、更新行（name + marketplace badge + `from → to`）、notice。

### 3.4 浏览器面板

- `SettingsBrowserPanel.tsx:26-425`：卡片布局；拦截开关（`ref-settings-toggle`）、User-Agent/Accept-Language、代理模式三分段（`ref-settings-segmented--3`）、自定义代理规则、extra headers textarea、指纹卡（`ref-browser-fp-badge` 覆盖计数 + 抽屉编辑）、错误行、自动保存状态 `:406`。
- `BrowserRelayGuideCard.tsx:32-199`：relay 状态点 `.ref-settings-relay-dot.is-on`、状态文本、needsUpdate/needsReload 警示、三步说明、v2 transport + hint、legacyMigration 警告块、v1/v2 动作按钮（安装/打开扩展/打开目录/刷新/装 v2/装 native host/回滚）、扩展路径、错误。

### 3.5 下游缺口（与上游对照）

- **无 MCP 添加向导**（无阶段条/审查摘要/授权信息块）。
- **无 a11y 审计结果面**（`src/main` 零命中）。
- **无浏览器 act/expect 语义动作排版**（动作枚举也无 `act/expect`，属 R7-06 C-02）。
- 工具启用/自动批准开关只在旧 `McpToolTable`，yuna 面板未做。
- 插件 feature 计数 / `shadowed by` 徽标、逐插件 config（enum/boolean/secret）未做。

---

## 4. 排版映射表

> "上游证据"= 结构/字段/状态语义来源；"下游落点"= 组件 + 共享类/令牌（`index.css:行`）；"差距"= 需要补的排版差；"搬运设计"= 落点与做法（全部只允许 `--void-*` + 共享类）。

| ID | OMP 排版面（结构/字段/状态/按钮/空态/错误态） | 上游证据 | 下游组件 / 类 / 令牌 | 差距 | 搬运设计 |
|---|---|---|---|---|---|
| **M1** | 向导外壳：圆角框 + 分步 + 阶段条 n/6 | `ui/styles/panels/mcp-add-wizard.ts:96-121`；`mcp-add-wizard-model.ts:158-159` | `SettingsMcpPanel.tsx:1258-1293`（`SettingsOverlayDrawer`）；`.ref-settings-agent-card` `index.css:25259`；`--void-radius-lg/--void-border-soft/--void-bg-1` | 无阶段条、无分步 | 在既有"添加 server"抽屉顶部加 `阶段条`（6 段，当前 accent/已完成 success/未到 muted），复用卡片令牌 |
| **M2** | 输入步：标题+lead+placeholder+secret 掩码+行内错误+键提示 | `ui/styles/panels/mcp-add-wizard.ts:29-53` | `McpServerEditForm` `SettingsMcpPanel.tsx:173-577`；`.ref-mcp-edit-*`；env 值 `type=password` `:448` | 有字段无"步进"与键提示 | 复用现有表单字段；标题/desc 用 `.ref-settings-agent-card-title/desc`；不引入新内联样式 |
| **M3** | 选择步：图标+标签+描述+tag+选中游标 | `ui/styles/panels/mcp-add-wizard.ts:54-78`；`mcp-add-wizard-model.ts:183-189` | transport 用 `VoidSelect` `SettingsMcpPanel.tsx:331-340` | 下拉无图标/描述列表 | 可保留下拉；如需卡片式选择，新增 `.ref-mcp-wizard-choice` 类（`--void-*`） |
| **M4** | 异步状态行：busy spinner / ok / warn / error 图标+色 | `mcp-add-wizard.tsx:29-68`；`WizardStatus` `mcp-add-wizard-model.ts:206-211` | `StatusBadge` `SettingsMcpPanel.tsx:106-133`；`.ref-mcp-status--connected/--connecting/--error/--disabled` `index.css:30793-30822` | 状态徽标已有；缺"检查清单"多行 | 复用 `.ref-mcp-status` 语义；多状态用列表 + 同色令牌 |
| **M5** | 审查摘要：kv 行（Name/Transport/Command/URL/Auth/Scope） | `mcp-add-wizard.tsx:150-153`；`mcp-add-wizard-model.ts:598-634` | 编辑表单无 review 段 | 缺确认摘要 | 保存前加 `review` 段，用 `.ref-settings-git-field/.ref-settings-git-label`（`index.css:25348/25356`）+ `--void-fg-2` |
| **M6** | OAuth 授权块：主 URL + click authorize + Copy URL + 本地 launch 快捷 + headless 提示 + 超时/中断 | `modes/controllers/mcp-blocks.tsx:16-45`；`ui/styles/messages/mcp-auth.ts:38-63` | `McpServerAuthActions.tsx:35-98`（仅 reauth/unauthorize 按钮 + message）；`.ref-mcp-auth-action` `index.css:30749` | 无 URL 展示/复制/提示 | 新增 `.ref-mcp-auth-block`（卡片内 `Open authorization URL` success、`Click here to authorize` accent 链接、`Copy URL` mono、`Local shortcut` muted、等待/超时 muted）；需后端回传 `authorizationUrl/launchUrl` |
| **M7** | MCP 工具结果：head + args 摘要 + JSON 树/文本 + 折叠 4/12 + `N more lines` + `(no output)` + error | `ui/tools/mcp.tsx:52-157`；`ui/styles/tools/mcp.ts:1-96` | 聊天域工具渲染（非设置面板） | 属聊天域，非本次设置排版 | 不纳入本次；如做，独立轨道按聊天工具卡令牌 |
| **M8** | 市场插件选择器：圆角框 + badges(version/installed/scope) + marketplace 列 + 空态 `No plugins available`+hint | `ui/overlays/plugins/selector.tsx:31-75`；`ui/styles/settings/plugin-selector.ts:1-65` | `MarketGridCard` `:1-163`；`.ref-market-card/.ref-market-badge` `index.css:36962/37048`；`MarketEmpty` `:161` | 下游已更丰富（网格/描述/操作） | 保留网格卡；把 `installed/scope/version` 统一走 `.ref-market-badge` |
| **M9** | 插件列表项：状态符号 + `[npm]/[marketplace] [scope]` + version + `n/n features` + shadowed | `ui/overlays/plugins/settings.tsx:139-176` | `SettingsPluginsPanel.tsx:927-1025`（已装卡：enabled/scope/marketplace/sourceKind/runtime counts）；`.ref-settings-plugins-badge` `index.css:23392` | 缺 feature 计数 / shadowed | 补 `Badge`：`features n/n`、`shielded/shadowed by X`（warn tone `--void-status-warning`） |
| **M10** | 插件详情/config：enum/boolean/input/secret 掩码 + 描述 + 空态 | `ui/overlays/plugins/settings.tsx:71-100,178+`；`ui/styles/settings/plugins.ts:1-166` | `SettingsPluginsPanel` 无逐插件设置编辑 | 缺 config 编辑器 | 视后端插件 settings schema 决定；表单类复用 `.ref-settings-*`、secret 用 password/掩码 |
| **M11** | 技能调用卡：chip 链接 SKILL.md + 行数 + draft + prompt 折叠 | `ui/transcript/messages/skill-message.tsx:1-89`；`ui/styles/messages/skill.ts:1-52` | 聊天域 skill 消息渲染 | 属聊天域 | N/A（不纳入设置排版）；如需，聊天域独立处理 |
| **M12** | 转录浏览器 frame / 比例滚动条 | `ui/transcript/figures/browser.tsx:141-198`；`ui/styles/figures/browser.ts:1-8` | React 聊天/转录域，非设置页 | 终端原语，React 无对应 | **N/A**（不搬；React 用原生滚动容器） |
| **M13** | a11y 审计结果：counts + 严重度行 `[impact] id: help (n nodes)` + helpUrl + 节点目标 + incomplete 分区 + 截断 | `tools/browser/a11y/audit.ts:187-200,246-276` | 下游零命中（`src/main` grep `axe-core\|a11y` 无） | 完全缺 | 新增 `.ref-mcp-a11y-*` 卡：counts 徽标（violations=error、incomplete=warning、passes=success）、严重度徽标复用 `.ref-mcp-status--error/--warning`、节点列表 max 10 + `+N more`、helpUrl 外链走 shell |
| **M14** | relay / 浏览器状态：状态灯 + 文案 + 步骤 + 版本/迁移 + 回滚 | `ui/overlays/plugins/settings.tsx` 之外无对应；由 R7-06 C-07 | `BrowserRelayGuideCard.tsx:32-199`；`.ref-settings-relay-*` `index.css:24386-24444` | 基本对齐（灯/状态/步骤/v2/回滚均有） | 仅文案对齐；不新增结构 |

---

## 5. 新可搬运候选（价值 / 工作量 / 风险 / 建议 / 落点 / 测试）

> 口径沿用 `68 §0`：价值 P0=正确/安全、P1=高、P2=次要、P3=记录；工作量 S≤1d、M≤4d、L≥1w；建议 = 立即 / 条件（W2）/ 延后（W3）/ N/A。

| 编号 | 能力（新排版/新逻辑） | 价值 | 工作量 | 风险 | 建议 | 落点 | 测试 |
|---|---|---|---|---|---|---|---|
| **A1** | MCP 添加**阶段条 + 审查摘要**（6 段进度 + 保存前 kv 复核） | P2 | M | 中：需把现有单抽屉表单拆步，防打断已填数据 | **条件 W2**（依赖后端 wizard 状态机） | `SettingsMcpPanel.tsx` 编辑抽屉；`index.css` 加 `.ref-mcp-wizard-*` | 组件测试：阶段切换保留输入；review 字段完整；Esc 不丢草稿 |
| **A2** | **OAuth 授权信息块**（完整 URL 主目标 + Click authorize + Copy URL + 本地 launch 快捷 + headless 粘贴提示 + 5min 超时/中断） | P1 | M | 中：需后端回传 `authorizationUrl`/`launchUrl`；否则块为空 | **条件 W2**（后端回传则升 W1） | 新 `McpServerAuthBlock.tsx` + `.ref-mcp-auth-block`；`McpServerAuthActions` 旁挂 | 纯函数/渲染：URL 折行不截断参数、launchUrl 相同则不显示、超时/取消文案 |
| **A3** | **a11y 审计结果卡**（counts + 严重度徽标 + 节点列表 + incomplete + 截断） | P2 | M | 中：需 `axe-core` 新依赖 + 浏览器注入（R7-06 C-04） | **条件 W2**（先做纯函数 `normalize/format` 单测） | 新 `SettingsBrowserA11yCard`（浏览器面板或调试区）+ `.ref-mcp-a11y-*` | Jest：normalize/format、节点 >10 截断、incomplete 分区、空结果 |
| **A4** | **MCP 工具 启用/自动批准 开关**入 yuna 面板（现在只在旧 `McpToolTable`） | P2 | M | 低：需后端工具开关 RPC；与旧页行为对齐 | **条件 W2** | `SettingsMcpPanel` 工具展开区 `:733`；新 `.ref-mcp-tool-toggle` | 开关幂等/防重复；disabled 集合落盘；工具数刷新 |
| **A5** | 插件**feature 计数 / shadowed-by / 冲突徽标** | P2 | S | 低-中：需后端暴露 `features`/`shadowedBy` | **条件 W2** | `SettingsPluginsPanel` 已装卡 `:927`；复用 `.ref-settings-plugins-badge` | 有/无 shadowed 渲染；feature 0/partial/full |
| **A6** | **来源/范围/冲突徽标统一**（`[npm]`/`[marketplace] [scope]`/`builtin`/`workspace`/`pluginSource`/`badgeWarn`） | P2 | S | 低：纯 UI 归一 | **立即** | `MarketGridCard`、`SettingsMcpPanel.tsx:658-666`、`SettingsPluginsPanel`；统一 `.ref-market-badge` / `.ref-settings-plugins-badge` + `--void-status-danger-text` | 视觉核对徽标不重复/不粘连；快照 |
| **A7** | 工具结果 **`(no output)` / `N more lines`** 折叠文案 | P3 | S | 低：聊天域 | **延后 W3** | 聊天工具卡（非设置页） | 文案与折叠边界 |
| **A8** | **市场空态分层文案**（仅已装空 / 搜索无结果 / 初始提示）对齐 | P2 | S | 低：纯文案 | **立即** | `McpMarketView.tsx:158-163`、`SkillMarketView.tsx:225-229`、`MarketPluginsTab.tsx:239-243` | 三态渲染；i18n key 覆盖 |
| **A9** | **安装进度阶段文案 + 回滚提示**对齐（queued→done 六段、`old-version-kept`） | P3 | S | 低：纯文案/令牌 | **立即**（下游已有结构，仅对齐措辞） | `PluginInstallProgressCard.tsx:101-124`；`.ref-settings-plugins-progress-*` `index.css:23457-23529` | 阶段/is-done/is-active；回滚提示显示 |
| **A10** | relay / 浏览器 **v2 transport 提示 + legacyMigration 步骤**文案对齐 | P3 | S | 低 | **延后 W3** | `BrowserRelayGuideCard.tsx:95-115` | 有/无 v2、迁移必需时渲染 |

> 说明：任务点名的"状态徽标、工具计数、安装进度、冲突提示、来源标签、空态文案"中，**状态徽标/工具计数/安装进度/来源标签下游已具备**，真正新增的是 **A1/A2/A3** 三块结构，以及 **A5/A6/A8/A9** 的徽标与文案收口。A6/A8/A9 为纯 UI/文案/令牌，故列立即。

---

## 6. 主题 / 组件落点

### 6.1 令牌与共享类（只允许这些）

| 用途 | 类 / 令牌 | 位置 |
|---|---|---|
| 卡片容器 | `.ref-settings-agent-card`；`--void-radius-lg`、`--void-border-soft`、`--void-bg-1` | `index.css:25259-25265` |
| 卡片标题 / 描述 | `.ref-settings-agent-card-title`（14px/600/fg-0）、`.ref-settings-agent-card-desc`（12px/fg-3） | `index.css:25334-25345` |
| 字段行 / 标签 | `.ref-settings-git-field`、`.ref-settings-git-label`（12px/fg-2） | `index.css:25348-25358` |
| 市场网格 / 卡 | `.ref-market-grid`（3/2/1 列）、`.ref-market-card`、`.ref-market-card-name`（13px/600）、`.ref-market-card-desc`（12px/1.5/fg-3、两行截断） | `index.css:36943-37073` |
| 徽标 | `.ref-market-badge`（pill/bg-2/fg-2/12px）、`.ref-market-badge--warn`（danger-text） | `index.css:37048-37062` |
| 主按钮 / 已装态 | `.ref-market-install-btn`、`.is-installed`（opacity .55） | `index.css:37017-37038` |
| 空态 | `.ref-market-empty`（居中/32px/fg-3/12px） | `index.css:37096-37101` |
| 错误 banner / 骨架 | `.ref-market-error-banner`、`.ref-market-skeleton-card` | `index.css:37104-37110`、`:37077-37093` |
| MCP 服务行 | `.ref-mcp-server-row`、`--void-border-soft`、`--void-bg-1` | `index.css:30642-30656` |
| MCP 状态徽标 | `.ref-mcp-status`、`--connected/--not-started/--connecting/--stopped/--error/--disabled`（success/warning/orange/error/soft） | `index.css:30778-30822` |
| MCP 工具区 | `.ref-mcp-server-tools`、`-tools-expand`、`-tools-list`、`-tool-item` | `index.css:30835-30878` |
| 插件徽标 | `.ref-settings-plugins-badge`、`--success`、`--warn` | `index.css:23392-23415` |
| 安装进度 | `.ref-settings-plugins-progress-card/-head/-track/-step`（`is-done`/`is-active` 用 `--void-accent`） | `index.css:23457-23529` |
| relay 卡 | `.ref-settings-relay-card/-dot(.is-on)/-status/-sep/-warn/-steps/-actions/-path` | `index.css:24386-24444` |

> 注意（既有技术债，非本轮目标）：`index.css` 中旧块仍有个别硬编码（如 `.ref-mcp-server-action--delete` `rgba(248,113,113)` `:30744`、`.ref-settings-plugins-badge--success` `#22c55e` `:23406`、`--warn` `#f59e0b` `:23412`）。**新增样式禁止再出现硬编码**，一律 `--void-*`。

### 6.2 组件落点

- 新增组件放 `features/yuna/components/settings/` 下的 `mcp/`、`market/`、`browser/` 子目录；按现有命名（`McpServerAuthBlock.tsx`、`SettingsBrowserA11yCard.tsx`）。
- 样式一律追加到 `features/yuna/styles/index.css`，只用 `--void-*`；**禁止 styled-components 内联主题对象、禁止 `style=` 内联、禁止硬编码颜色/字号/字重**（AGENTS yuna 主题一致性）。
- 弹层沿 `SettingsOverlayDrawer`/`SettingsOverlayModal`/`ThemeModal` 范式，`getContainer` 挂到设置浮层根（`.ref-settings-backdrop`），禁止 `document.body`。
- 交互防重复：所有触发后端请求的按钮必须 `disabled`/`loading`（沿用现有 `pendingAction`/`isSaving`/`installJob.running` 模式）。

---

## 7. 风险与待决

### 7.1 已确认风险

1. **终端 vs React 不可直搬**：上游 row/col/spacer/frame/scrollbar（`ui/transcript/figures/browser.tsx`、`styles/panels/mcp-add-wizard.ts` 的 `boxRows`）是终端绘制原语，React 下应使用语义 DOM + 共享类，只搬信息层级与状态语义。
2. **后端依赖**：A1/A2 依赖 R7-01 的 MCP 向导/授权后端（`validateServerName`/`analyzeAuthError`/`discoverOAuthEndpoints`/`onOAuth`/`onTestConnection` 对应下游尚未成型），A3 依赖 R7-06 C-04 的 `axe-core` 与浏览器注入，A4/A5 依赖工具/插件后端字段。**UI 先行会成孤儿功能**，须与后端同批。
3. **主题迁移**：旧 `McpManager`（`McpServerCard/McpToolTable/McpMarketModal/TrustConfirmModal`）用 antd + `Color.*` + `styled-components`，与 yuna 的 `--void-*` 不一致；**不得在旧页扩版式**，应以 yuna 面板为准。
4. **i18n 并行改动**：`features/yuna/i18n/messages.{zh-CN,en}.ts` 本轮被其它会话修改，新增文案 key 需协调，避免冲突。
5. **弹层遮挡**：新增抽屉/弹窗必须 `getContainer` 到设置浮层根，否则被其它窗口/裁剪遮挡（AGENTS Modal 挂载规则）。

### 7.2 未确认（本轮无实机/无后端验证，单列）

1. 上游是否存在**独立网页浏览器面板 / act·expect 结果专门渲染**：`ui/**` grep `a11y|actCandidates|ariaSnapshot|runA11yAudit` **零命中**，判断为工具文本呈现；未在 TUI 之外（`packages/tui` 应用）逐屏确认。
2. `McpServerAuthActions` 的 `mcp:reauthServer` 是否回传 `authorizationUrl`/`launchUrl`；若不回传，A2 的 URL/复制/launch 部分无法实现，应降为仅"等待/超时/headless 提示"文案。
3. 下游插件后端是否暴露 `features` 清单与 `shadowedBy`（A5 前提）；`pluginRuntimeTypes` 仅见 runtime 计数。
4. yuna MCP 面板是否需要"工具 启用/自动批准"开关（旧页有，yuna 面板产品口径未定，A4 待产品确认）。
5. 上游 `[impact]` 严重度（minor/moderate/serious/critical）到 `--void-status-*` 的映射是否产品认可（A3 视觉定级）。
6. a11y 卡落点：设置页「浏览器」面板 vs 调试/工具结果区，产品未定。

---

## 8. 结论

1. **本轮不是"重建 MCP/市场/浏览器 UI"**：下游 yuna 市场网格卡、详情抽屉、安装进度卡、来源/范围徽标、MCP 状态徽标/工具计数、relay 引导、浏览器指纹等**排版已完备甚至领先**上游 TUI。
2. 真正**独有可搬的排版结构仅 3 块**：MCP 添加向导（阶段条 + 审查摘要，M1/M5/A1）、OAuth 授权信息块（M6/A2）、a11y 审计结果卡（M13/A3）；其余是**徽标/空态/进度文案收口**（A5/A6/A8/A9）。
3. **建议立即搬 3 项**：A6（来源/范围/冲突徽标统一）、A8（市场空态分层文案）、A9（安装进度阶段/回滚文案对齐）——均纯 UI/文案/令牌，无后端依赖、风险低。
4. **条件搬运 4 项**：A1/A2（依赖 R7-01 后端）、A3（依赖 R7-06 C-04 `axe-core`）、A4/A5（依赖工具/插件后端字段），须与后端同批，避免孤儿。
5. **N/A 2 项**：转录浏览器 frame/滚动条（M12）、MCP/技能调用卡的聊天域排版（M7/M11）不属于设置页排版。
6. **落点纪律**：全部落 `features/yuna/**` + `styles/index.css`，只用 `--void-*` 与共享类，禁止内联/硬编码/主题对象；弹层 `getContainer` 到设置根；交互防重复。交付前须在明暗两套主题下实机核对无空白、无重复徽标/标题、字间距不粘连。

---

*证据边界：本文仅基于上游 `v19.4.0`/HEAD `v19.4.1` 只读源码与下游 `vite` 工作区只读源码、`GitHub 无需` 的本地检索；未运行 build/test/install，未修改业务代码、上游仓库或其它文档；下游工作区有其它会话改动，本文不触碰。*
