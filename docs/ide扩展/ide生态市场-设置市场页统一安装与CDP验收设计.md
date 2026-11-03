# IDE 生态市场 — 设置市场页统一安装与 CDP 验收设计

> 日期：2026-11-02
> 状态：调研完成，方案已与用户确认（四项结构性决策 + MCP 多格式解析），待排期实施
> 总定位：新增设置一级导航「市场」，把生态现有安装能力（技能三源市场 / MCP npm 市场 / 插件 marketplace）收拢为统一的发现-下载-安装入口；无外部市场的类型提供本地文件拖入安装，安装加载逻辑复刻现有 skills 导入功能
> 范围：技能 + MCP + 插件 三个 tab；生态页保留管理职责，移除安装类入口
> UI 基准：对齐 Trae 插件市场范式（用户截图）——页头+管理钮、tab 与搜索同行、筛选 chips、三列卡片网格、安装钮右置；视觉全部走 `--void-*` 令牌，明暗双主题（见 5.6–5.10）

---

## 一、背景与问题定位

IDE yuna 生态当前已有插件、技能、MCP 三类扩展体系，但「新增/安装」操作入口埋藏过深：

- **技能市场**：设置 → 生态 → 技能 tab → 点「市场」按钮 → 才展开内联面板（[SettingsSkillsSection.tsx](../../src/renderer/packages/ide/src/features/yuna/components/settings/SettingsSkillsSection.tsx) 内 `marketOpen` 切换）
- **技能本地导入**：同 tab 内「导入」按钮 → 弹窗（SkillImportDialog）
- **MCP 市场**：设置 → 生态 → MCP tab → 折叠区展开（[SettingsMcpPanel.tsx](../../src/renderer/packages/ide/src/features/yuna/components/settings/SettingsMcpPanel.tsx) 内 `marketOpen`）
- **插件安装**：设置 → 生态 → 插件 tab → marketplace 内部操作

用户感知：安装类功能「藏得太深」，发现成本高。三类能力的市场搜索与安装链路**其实均已实现**（详见调研结论），缺的是一个统一、显性的聚合入口。

## 二、调研结论（现成能力盘点）

### 2.1 三类生态的安装通道（全部已实现，可直接复用）

| 类型 | 在线市场 | 搜索通道 | 安装通道 | 本地安装现状 |
|---|---|---|---|---|
| 技能 | 已有三源：clawhub / claude-plugins / skills.sh | `shell.invoke('skills:marketSearch')` + `shell.invoke('skills:clawhubSearch')`（[SkillMarketView.tsx](../../src/renderer/packages/ide/src/features/yuna/components/settings/SkillMarketView.tsx)，双通道并发 + 按 name 去重 + 竞态守卫） | `shell.invoke('skills:marketInstall', { source, identifier })` → 宿主 SkillService.install → 落宿主全局库，IDE 继承自动生效 | 已有 ZIP/文件夹导入 + **拖拽预填**（SkillImportDialog：`settings:inspectSkillPackage` 扫描 → 勾选 → `settings:installSkillPackage`，scope 支持 global `~/.yuna/skills` / workspace `.yuna/skills`，冲突检测 + 覆盖确认） |
| MCP | npm registry MCP 包搜索 | `shell.invoke('mcp:marketSearch', { query, size })`（[McpMarketView.tsx](../../src/renderer/packages/ide/src/features/yuna/components/settings/McpMarketView.tsx)，scope 快捷标签） | `shell.invoke('mcp:marketInstall')` → 宿主 /mcp/add-server（stdio npx 直装，落宿主全局库） | 无（仅有 JSON 编辑器手动添加，无文件导入） |
| 插件 | marketplace 体系（可 `plugins:importCliMarketplaces` 导入 CLI 市场） | `shell.invoke('plugins:getState')`（含 marketplace 与 plugin 清单） | `shell.invoke('plugins:install', { marketplaceName, pluginName, scope })` / `plugins:refreshMarketplace` / `plugins:uninstall` | 已有 `plugins:pickUserDirectory` 本地目录安装 |

### 2.2 设置页导航结构（新增一级导航的落点）

[settingsNav.ts](../../src/renderer/packages/ide/src/features/yuna/types/settingsNav.ts) 定义 8 个一级导航：`general / models / agents / search / ecosystem / tools / pet / diagnostics`。新增导航需同步：

1. `SettingsNavId` 联合类型 + `ALL_SETTINGS_NAV_IDS` 白名单（顺序即侧栏顺序）
2. [SettingsPage.tsx](../../src/renderer/packages/ide/src/features/yuna/components/settings/SettingsPage.tsx) 的 `NAV_TITLE_KEY`、`navIcon()`、渲染分支（lazy + Suspense 范式，参照 EcosystemPanel）
3. i18n：`settings.nav.marketplace` / `settings.title.marketplace`

### 2.3 技能导入弹窗（被指定复刻的安装加载逻辑）

[SkillImportDialog.tsx](../../src/renderer/packages/ide/src/features/yuna/components/settings/SkillImportDialog.tsx) 完整流程，即「本地包安装」的目标范式：

```
选择 ZIP / 文件夹（term:pickPath）→ 支持拖拽预填（initialSource）
→ inspectSkillPackage（扫描包内技能清单，slug/name/description/relPath）
→ 用户勾选 + 选择 scope（global / workspace）
→ installSkillPackage（冲突检测：有冲突弹确认，可覆盖重装）
→ onImported 回调刷新（onRefreshDiskSkills + onRefreshGlobalSkills）
```

UI 范式：ThemeModal + antd Button/Checkbox/Radio + `ref-settings-*` 共享类 + `--void-*` 令牌。

### 2.4 MCP 配置数据模型（JSON 导入的目标形状）

[McpServerConfig](../../src/renderer/packages/ide/src/features/yuna/types/mcpTypes.ts)：`{ id, name, enabled, transport: 'stdio'|'sse'|'http', command?, args?, env?, url?, headers?, autoStart?, timeout?, ... }`。IDE 级 server 经 SettingsPage 的 `onChangeMcpServers` 写入；宿主继承 server 只读。

### 2.5 CDP 调试基础设施（验收方案的地基，均已就绪）

| 设施 | 说明 |
|---|---|
| `pnpm start:debug:ide` | IDE 专属调试会话：CDP **9223** / Inspector 9230，就绪后写 `ready-ide.json` |
| `pnpm start:debug` | 主窗口调试会话：CDP 9222 / Inspector 9229，写 `ready.json` |
| `debugReady.ts` | 就绪探测文件：外部 agent 轮询 `ready-ide.json` 获知端口实际值 |
| [scripts/cdp-driver.mjs](../../scripts/cdp-driver.mjs) | CDP 驱动工具：`list / analyze / snapshot / screenshot / click / dblclick / fill / eval / wheel / key / type / front / wait`，`--port` 或 `YUNA_DEBUG_CDP_PORT` 指定端口，JSON 输出 |

## 三、方案总览

```
┌────────────────────── 设置页（SettingsPage） ──────────────────────┐
│                                                                    │
│  侧栏一级导航（新增 marketplace，置于 ecosystem 之前）：              │
│    general / models / agents / search /                            │
│    ★ marketplace(市场) / ecosystem / tools / pet / diagnostics     │
│                                                                    │
│  ┌───────────────── 市场页 MarketPanel（新增） ─────────────────┐   │
│  │  TabBar：技能 │ MCP │ 插件（market tab 复用 settingsTabGroup │   │
│  │          或 ecosystem TabBar 范式）                          │   │
│  │                                                              │   │
│  │  ── 技能 tab ──                                              │   │
│  │  SkillMarketView（原样复用：三源搜索+安装）                    │   │
│  │  + 统一拖拽导入区（复刻 SkillImportDialog 流程）               │   │
│  │                                                              │   │
│  │  ── MCP tab ──                                               │   │
│  │  McpMarketView（原样复用：npm 搜索+安装）                      │   │
│  │  + JSON 文件导入（新逻辑：多格式解析 → 勾选 → 写入）           │   │
│  │                                                              │   │
│  │  ── 插件 tab ──                                              │   │
│  │  marketplace 列表 + plugins:install（原样复用）                │   │
│  │  + 本地目录安装（沿用 plugins:pickUserDirectory + 拖拽预填）    │   │
│  └──────────────────────────────────────────────────────────────┘   │
│                                                                    │
│  生态页（保留）：发现/技能/插件/MCP/规则/钩子                        │
│    → 各 tab 移除「市场/导入」按钮（收拢到市场页）                    │
│    → 保留启停/编辑/删除/刷新等管理能力                               │
└────────────────────────────────────────────────────────────────────┘
```

**核心原则：市场页 = 纯「发现 + 安装」聚合面；管理能力留在生态页。** 三条在线安装通道与本地导入逻辑全部复用既有实现，仅 MCP JSON 文件导入为新逻辑。

## 四、核心决策记录（已与用户确认）

### 决策 1：独立市场页，而非重组生态页

- 新增一级导航「市场」，专注发现与安装；生态页保留做管理（启停/编辑/删除/发现清单）。职责分离，互不干扰。

### 决策 2：市场页含技能 + MCP + 插件三个 tab

- 三类均有现成安装通道，一期纯复用；规则/命令等本地类型不纳入（无外部市场且打包格式未定义，列为二期候选）。

### 决策 3：本地导入全类型对齐，统一拖拽区范式

- 技能：复刻 SkillImportDialog（ZIP/文件夹 + 拖拽预填）。
- 插件：沿用 `plugins:pickUserDirectory`，市场页补拖拽预填入口。
- MCP：**新增 JSON 文件导入**——多格式解析（兼容 Claude Desktop / Cursor / 通用 mcpServers 结构），解析出 server 列表供勾选后写入 IDE MCP 配置，同名冲突提示覆盖。

### 决策 4：生态页旧入口收拢

- 生态页各 tab 移除市场/导入按钮（SettingsSkillsSection 的「市场」「导入」按钮、SettingsMcpPanel 的市场折叠区），安装类操作统一到市场页；需同步调整受影响测试（如 themeConformanceB1a.test.ts 的组件清单）。

### 决策 5：MCP JSON 导入兼容范围

- 兼容主流 `mcpServers` JSON：Claude Desktop（`{ mcpServers: { name: { command/url/args/env } } }`）、Cursor（同构）、通用数组形式、单 server 对象。归一为 `McpServerConfig[]` 后勾选写入。

## 五、详细设计

### 5.1 目录结构与组件划分

```
src/renderer/packages/ide/src/features/yuna/components/settings/market/
├── MarketPanel.tsx              市场页壳：TabBar + 三 tab 容器（懒加载各 tab）
├── MarketSkillsTab.tsx          技能 tab：SkillMarketView + SkillDropZone（复用导入逻辑）
├── MarketMcpTab.tsx             MCP tab：McpMarketView + McpJsonImportCard（新）
├── MarketPluginsTab.tsx         插件 tab：marketplace 列表（从 SettingsPluginsPanel 抽取安装域）+ 插件拖拽入口
├── McpJsonImportDialog.tsx      MCP JSON 导入弹窗（ThemeModal 范式，复刻 SkillImportDialog 结构）
└── __tests__/                   组件与解析器单测
```

- **SkillMarketView / McpMarketView 原样迁移引用**：组件本身不动（已符合主题规范），市场页直接复用；原 SettingsSkillsSection / SettingsMcpPanel 内的挂载点随「收拢」决策移除。
- **SkillImportDialog** 保留原位（技能市场导入复用该弹窗），市场页通过同一组件挂载，拖拽预填通道（`initialSource`）保持一致。
- **SettingsPluginsPanel** 较重（约 800+ 行，含管理能力），市场页**不整块复用**：抽取 marketplace 浏览/安装域（列表 + 刷新 + 安装 + 本地目录导入）为 `MarketPluginsTab`；管理域（卸载/启停/路径 reveal）留生态页。抽取时需确认组件复用影响面（涉及多处复用，实施前与用户确认拆分边界）。

### 5.2 导航注册改动清单

| 文件 | 改动 |
|---|---|
| `types/settingsNav.ts` | `SettingsNavId` 增加 `'marketplace'`；`ALL_SETTINGS_NAV_IDS` 在 `ecosystem` 前插入；`SettingsPageProps` 增补市场页所需 props（复用现有 mcp/skills 回调，不新增数据源） |
| `SettingsPage.tsx` | `NAV_TITLE_KEY` 增 `marketplace`；`navIcon` 增市场图标（购物袋/店铺线稿，沿用现有 SVG 风格）；渲染分支 `nav === 'marketplace'` → lazy `MarketPanel` |
| i18n 资源 | `settings.nav.marketplace` / `settings.title.marketplace` + 市场页全部文案（`market.*` 命名空间） |
| 深链 | `resolveSettingsNavRequest` 无需改（新 id 直落一级导航）；如需「市场 → 技能 tab」深链，参照 `SettingsNavTabId` 追加 `marketSkills / marketMcp / marketPlugins` |

### 5.3 MCP JSON 多格式解析（新逻辑）

```
输入：JSON 文件（term:pickPath 读取 or 拖拽 File → text()）
解析优先级（宽松识别，逐层回退）：
  1) { mcpServers: { <name>: { command, args, env, url, headers, ... } } }   ← Claude Desktop / Cursor
  2) { mcpServers: [ { name, transport, ... }, ... ] }                        ← 数组形式
  3) { <name>: { command/url, ... } }（顶层即 server 表，无 mcpServers 包裹）
  4) { name, transport, ... }（单 server 对象）
归一规则：
  - command 存在 → transport 'stdio'（command/args/env）
  - url 存在 → 'sse' 或 'http'（含 EventSource 提示则 sse）
  - id 生成：slug(name)；enabled: true；autoStart 默认 true
  - 非法条目（既无 command 也无 url）→ 丢弃并计入解析警告
UI：解析结果列表（勾选，默认全选，冲突项标红提示「已存在同名 server，导入将覆盖」）
写入：确认后经 onChangeMcpServers 合并（同名覆盖需用户在弹窗内显式确认）
```

### 5.4 本地导入入口与全页投放遮罩

**修订说明**（对齐 5.6 的市场页 UI 范式）：市场页是「浏览-发现」型界面，tab 顶部常驻拖拽区会破坏卡片流观感，故拖拽不做成常驻区块，改为「本地安装按钮 + 全页投放遮罩」双通道：

- **按钮通道**：页头操作区放「本地安装」按钮，按当前 tab 弹对应导入弹窗（技能 → SkillImportDialog；插件 → 目录选择；MCP → JSON 导入弹窗）。
- **拖拽通道**：任意位置拖入文件时市场页整体显示「释放以安装」全页遮罩（drop overlay，dragenter 出现 / dragleave 消失 / drop 收尾），松手后按文件类型路由：
  - 技能：drop → `initialSource` 预填 → SkillImportDialog 自动扫描
  - 插件：drop（目录）→ 直接走 `plugins:importLocalDirectory` 等价通道（与 pickUserDirectory 拿到 path 后的后续流程一致）
  - MCP：drop（.json 文件）→ `File.text()` → 解析弹窗
  - 类型不符（如技能 tab 拖入 .json）→ 提示并取消，不误装

### 5.5 生态页收拢清单

| 位置 | 改动 |
|---|---|
| `SettingsSkillsSection.tsx` | 移除「市场」「导入」按钮及 `marketOpen` 状态；SkillMarketView / SkillImportDialog 挂载迁出（SkillImportDialog 是否保留工作区拖拽入口待实施时评估——工作区拖入属于编辑场景，可保留） |
| `SettingsMcpPanel.tsx` | 移除市场折叠区（`marketOpen` + McpMarketView 挂载） |
| `SettingsPluginsPanel.tsx` | 保留本地目录安装（属管理场景），marketplace 浏览/安装域迁至市场页 |
| 测试 | `themeConformanceB1a.test.ts` 组件清单更新；SkillsSection/McpPanel 相关用例同步裁剪 |

### 5.6 UI 设计：布局范式（对照 Trae 插件市场截图逐区对齐）

> 参照基准：用户提供的 Trae 插件市场截图。对齐其成熟操作习惯（tab+搜索同行、卡片网格、安装钮右置），映射到 yuna 主题令牌体系。

```
┌──────────────────────────────────────────────────────────────┐
│ 市场页大标题 + 一句话副标题（「发现并安装技能、MCP 与插件」）      │ 页头区
│                                        [本地安装] [管理 ↗]     │
├──────────────────────────────────────────────────────────────┤
│ 技能 | MCP | 插件                          [🔍 搜索当前页____]  │ tab 行 + 搜索同行
├──────────────────────────────────────────────────────────────┤
│ (全部)(已安装)(clawhub)(claude-plugins)(skills.sh)  ← 单选chips │ 筛选行
├──────────────────────────────────────────────────────────────┤
│ ┌──────────┐  ┌──────────┐  ┌──────────┐                     │
│ │ ◎ 名称    │  │ ◎ 名称    │  │ ◎ 名称    │                     │
│ │ 描述两行… │  │ 描述两行… │  │ 描述两行… │                     │ 三列响应式网格
│ │ 来源徽标  │+安装│ 来源徽标 │+安装│ 来源徽标 │+安装                │ 卡片流
│ └──────────┘  └──────────┘  └──────────┘                     │
│ （已安装条目 → 右侧按钮转「管理」跳生态页对应 tab）               │
└──────────────────────────────────────────────────────────────┘
```

操作习惯对齐点（截图范式的核心交互）：

1. **搜索框固定右上、与 tab 同行** —— 用户进入市场的第一动线是「选类型 → 搜索」，替代现有 MarketView 把搜索框埋在面板内部的做法
2. **安装按钮固定卡片右侧纵向居中**，描边胶囊「+ 安装」样式；点击后 loading → 完成
3. **筛选 chips 紧贴卡片流上方**，单选即时过滤（无「查询」按钮）
4. **页头右侧「管理」按钮**跳生态页对应 tab，承接「装完去管理」动线
5. **「本地安装」按钮与「管理」同排** —— 导入能力显性化但不占用卡片流空间（配合 5.4 全页遮罩）
6. 空态/加载态用**三列骨架卡**占位，不裸转圈

### 5.7 主题令牌映射（强制，禁硬编码）

新增样式一律追加 `features/yuna/styles/index.css`，只用 `--void-*` 令牌；实施前先核对现有令牌清单，缺失令牌在体系内补充，禁止引用其他模块私有主题对象：

| 截图元素 | yuna 令牌映射 |
|---|---|
| 页面背景 | `var(--void-bg-0)` |
| 卡片 | `var(--void-bg-1)` + `1px solid var(--void-border-soft)`，hover 边框加深一档 |
| 页头大标题 | 20px/600（新增市场页头类）；副标题 12px/`var(--void-fg-3)` |
| 条目名 | 13px/600；描述 12px/`var(--void-fg-3)`，两行截断（`-webkit-line-clamp: 2`） |
| 来源/分类徽标 | 12px/`var(--void-fg-2)`，底 `var(--void-bg-2)` 胶囊 |
| chips 激活态 | `var(--void-bg-2)` 反白；非激活透明底 + `var(--void-fg-2)` |
| 安装按钮（描边） | 边框 `var(--void-border-soft)`、文字 `var(--void-fg-1)`；hover 边框/文字提亮一档 |
| 投放遮罩 | 半透明遮罩用 `var(--void-bg-0)` + opacity，虚线内框 `var(--void-border-soft)`，文案 14px/600 |
| 圆角 | 卡片 `var(--void-radius-lg)`、按钮/胶囊 `var(--void-radius-sm)`（以现有令牌实际命名为准） |
| 双主题 | 交付前明暗两套实机核对字距/行距（AGENTS.md 强制项） |

### 5.8 展示层升级策略（数据链不动，只换皮）

- SkillMarketView / McpMarketView 的搜索/安装通道原样保留，**仅重构展示层**：列表式 → 卡片网格
- 提取通用 `MarketGridCard`（图标徽章 + 名称 + 描述 + 来源徽标 + 操作按钮插槽），三处复用
- 响应式：视口 ≥1200px 三列 / 800–1200px 两列 / <800px 单列
- 图标：一期市场源无图标字段，用类型首字符圆形徽章（`var(--void-bg-2)` 底）兜底，二期接源图标 URL

### 5.9 分类与精选的一期边界（防过度设计）

- 截图的「精选分类大卡 + 业务分类 chips」依赖运营索引数据；现有源（clawhub / claude-plugins / skills.sh / npm）无分类字段
- **一期 chips**：全部 / 已安装 + 按 source 筛选（MCP tab 沿用现有 npm scope 快捷标签）
- **精选大卡区一期不做**，二期若接运营索引再补；UI 预留页头与 chips 之间的插槽位

### 5.10 安装按钮状态机（三态 + 守卫）

```
idle「+ 安装」（描边）
  → click → installing「安装中…」（按钮 loading，其余点击被 installingId 守卫吞掉）
  → 成功 → installed「已安装」（禁用）；技能/MCP 已装态同时提供「管理」跳生态页
  → 失败 → 回 idle + 错误横幅（可重试）
```

## 六、验收方案（真实 CDP，模拟用户操作）

> 原则：全部用例通过 `pnpm start:debug:ide`（CDP 9223）启动真实 IDE 实例，用 [scripts/cdp-driver.mjs](../../scripts/cdp-driver.mjs) 驱动真实窗口，模拟用户点击/输入/拖拽/滚动，禁止直接调用内部 API 代替 UI 操作（`eval` 仅用于断言与无法通过 DOM 触达的场景，如 DataTransfer 注入）。

### 6.0 环境准备

```powershell
pnpm start:debug:ide          # 轮询 node_modules/.cache/yuna-debug-userdata-ide/ready-ide.json 就绪
node scripts/cdp-driver.mjs --port 9223 list          # 确认 target 在线
node scripts/cdp-driver.mjs --port 9223 screenshot node_modules/.cache/yuna-debug/mkt-00.png   # 基线截图
```

### 6.1 用例组 A：市场页导航与布局（冒烟）

| # | 用户操作（CDP 模拟） | 断言 |
|---|---|---|
| A1 | `click "button:text 设置"`（或既有设置入口选择器）→ 设置页打开 | `eval` 断言 `.ref-settings-root` 存在 |
| A2 | 侧栏应出现「市场」导航项（ecosystem 之前）| `eval` 断言导航行文本与顺序；`screenshot` 存档 |
| A3 | `click "市场"` → 市场页渲染，默认技能 tab | `.ref-settings-nav-swap` 内出现技能 tab 激活态；无 React 报错（`eval` 检查 console error 计数） |
| A4 | 依次 `click` 三个 tab | 每次切换对应面板出现且骨架屏不残留 |
| A5 | `key Escape` 关闭设置 → 重新打开 → 默认落回市场页？ | 按产品预期断言（默认 general；深链 `app:requestOpenSettings` marketplace 时落市场页——用 eval 触发深链验证） |
| A6 | 明暗主题各截图一次 | `eval` 切换 colorMode 后 screenshot，人工核对 `--void-*` 令牌渲染、无硬编码色残留 |

### 6.2 用例组 B：技能市场（在线安装，模拟真实操作链）

| # | 用户操作 | 断言 |
|---|---|---|
| B1 | 技能 tab 搜索框 `fill` "git" → 等待 800ms（防抖 300ms + 网络） | 出现结果列表；每项含 source 徽标；`analyze` 无布局溢出告警 |
| B2 | `click` 首个未安装条目的「安装」按钮 | 按钮进入 loading（per-item），其余按钮不受影响 |
| B3 | 安装完成 | 按钮变「已安装」态；生态页技能 tab 刷新后出现新技能（跨页面联动验证） |
| B4 | 再次 `click` 已安装条目 | 按钮 disabled，不重复安装 |
| B5 | `fill` 乱码关键词 `zzzz不存在源zzzz` | 空态文案出现，无卡死、无未捕获 rejection |

### 6.3 用例组 C：本地导入（拖拽模拟 — DataTransfer 注入）

> 原生文件选择对话框（`term:pickPath`）不受 CDP 控制，**拖拽路径用 `eval` 注入 `DragEvent + DataTransfer` 真实模拟**；`term:pickPath` 通道改为注入 `initialSource` 等价预填（利用 SkillImportDialog 既有入口），二者共同覆盖导入全链路。

| # | 用户操作 | 断言 |
|---|---|---|
| C1 | 预置测试包 `node_modules/.cache/yuna-debug/mkt-fixtures/demo-skill.zip`（含 1-2 个 SKILL.md） | — |
| C2 | 技能 tab 任意位置：`eval` 构造 `new DataTransfer()` + `File`（读取 zip buffer）→ `dispatchEvent(new DragEvent('dragenter',…))` 后 `dispatchEvent(new DragEvent('drop', {dataTransfer}))` | 全页投放遮罩随 dragenter 出现；drop 后 SkillImportDialog 打开且 source=zip、path 已预填 |
| C3 | 等待自动扫描（inspect） | 弹窗列出技能清单（slug/描述），默认全选 |
| C4 | `click` 安装 → 若同名冲突 `click` 覆盖确认 Modal 的「确定」 | Modal 关闭；生态页技能列表出现该技能 |
| C5 | 重复 C2-C4（不删旧包） | 冲突确认弹窗出现（覆盖流程回归） |
| C6 | MCP tab：`eval` 注入 `.json` File（内容 = Claude Desktop 格式样例，含 2 servers） | 解析弹窗列出 2 条、transport 归一正确（stdio/http） |
| C7 | 勾选确认导入 → 打开 MCP tab 列表 | server 出现且可启停；同名再导入 → 冲突提示 |
| C8 | 注入畸形 JSON（缺 command/url / 非法 JSON 文本） | 解析警告列出丢弃条目；非法文本给出错误态，不崩溃 |
| C9 | 插件 tab：目录拖拽注入（本地插件目录） | 走本地目录安装链，安装成功后 runtime 状态可见 |

### 6.4 用例组 D：插件市场

| # | 用户操作 | 断言 |
|---|---|---|
| D1 | 插件 tab 打开 → marketplace 列表渲染 | `plugins:getState` 数据上屏，marketplace 徽标正确 |
| D2 | `click` 刷新市场按钮 | loading 态 → 列表更新 |
| D3 | `click` 安装某插件（scope=user） | per-item loading → 安装成功横幅 |

### 6.5 用例组 E：UI 布局与主题（对照截图范式）

| # | 用户操作 | 断言 |
|---|---|---|
| E1 | 打开市场页 `screenshot` | 布局对照截图范式：页头（标题+副标题+本地安装+管理）/ tab 与搜索同行 / chips 行 / 三列卡片网格 |
| E2 | CDP 缩放窗口宽度 1400 → 900 → 700 | 网格 3 → 2 → 1 列重排，无横向滚动、无卡片截断 |
| E3 | `eval` 切暗/明主题各 `screenshot` | 全部 `--void-*` 令牌渲染正确：无白底黑字残留、无硬编码色、明暗下文字对比度可读 |
| E4 | `dispatchMouseEvent` mousemove hover 卡片与安装按钮 | hover 态可感知（边框/背景变化），无布局跳动 |
| E5 | 任意位置 dragenter 注入（zip / 目录 / .json 三种） | 全页投放遮罩出现且文案正确；drop 后路由到对应导入弹窗 |
| E6 | `click` 页头「管理」 | 跳生态页对应 tab（技能/MCP/插件联动） |
| E7 | 依次 `click` chips | 即时过滤生效、激活态唯一、结果集与筛选条件一致 |
| E8 | 清空搜索 / 无结果关键词 | 三列骨架卡（加载中）/ 空态插画式文案，不裸转圈 |

### 6.6 通过标准（验收门槛）

- A/B/C/D/E 全部用例 PASS，无未捕获异常（console error 为 0 或均为既有无关项）
- 全程 `screenshot` 存档于 `node_modules/.cache/yuna-debug/`，明暗主题各一套
- `pnpm run lint`、`pnpm run typecheck`、`pnpm run rules:check` 通过（仅限改动文件范围核对）

## 七、压测测试（CDP 驱动，模拟用户极端操作）

> 目标：验证竞态守卫、防重复提交、渲染稳定性与内存健康。全部以真实窗口 + CDP 高频注入实现。

### 7.1 搜索竞态压测（P1 — 验证 requestIdRef 守卫）

```
for i in 1..10（间隔 80ms，短于防抖 300ms，制造过期请求）：
    node scripts/cdp-driver.mjs --port 9223 fill "搜索框" "kw-$i"
等待 2s → eval 断言：结果列表与最后一次关键词一致；searching 状态为 false；
    无 "Cannot update state on unmounted" 类告警
```

### 7.2 安装并发压测（P1 — 验证 per-item loading 防重复）

```
同一未安装条目连续 click ×5（间隔 50ms）
断言：安装请求仅发出 1 次（eval 计数 shell.invoke 包装层或观察宿主日志）；
    按钮其余点击被 installingId 守卫吞掉；最终状态一致
```

### 7.3 tab 快速切换压测（P2 — 渲染稳定性）

```
for i in 1..30：交替 click 技能/MCP/插件 tab（间隔 60ms）
断言：最终停留 tab 面板渲染完整；eval 检查 document.querySelectorAll('*').length 无异常膨胀；
    React 未报 act/hook 顺序错误
```

### 7.4 投放遮罩状态机压测（P2 — dragenter/dragleave 抖动）

```
for i in 1..50：eval 交替 dispatchEvent dragenter / dragleave（不 drop）
断言：遮罩显隐随事件正确切换（快速抖动允许闪烁，最终状态收敛：dragleave 后遮罩消失）；
    drop 后遮罩必关；无监听器泄漏
```

### 7.5 弱网/离线注入（P2 — 网络异常降级）

```
eval 注入 fetch 拦截（window.fetch 短路 reject）或断网后：
    触发技能搜索 / MCP 搜索 / 安装
断言：错误文案上屏（skillsMarketSearchFailed 等）、按钮 loading 复位、可重试
恢复网络后重试成功
```

### 7.6 内存健康观测（P3 — 泄漏排查）

```
循环 20 次：打开设置 → 进入市场页 → 切换 3 tab → Escape 关闭
每 5 轮 eval 读取 performance.memory.usedJSHeapSize（或 CDP Performance.getMetrics 的 Nodes/JSEventListeners）
通过标准：heap 无单调上涨趋势（末 5 轮均值 ≤ 首 5 轮均值 × 1.2）；
    Nodes / JSEventListeners 收敛不增长（监听器泄漏哨兵）
```

### 7.7 压测通过标准

| 项 | 标准 |
|---|---|
| 竞态 | 结果与最后一次请求一致，无过期结果回写 |
| 防重 | 并发点击不产生重复安装请求 |
| 稳定 | 30 次快速切换无 React 错误、DOM 数收敛 |
| 降级 | 离线/弱网有明确错误态，恢复后可用 |
| 内存 | 20 轮开关后 heap/Nodes/Listeners 无泄漏趋势 |

## 八、实施任务清单（供排期拆分）

1. **导航注册**：settingsNav + SettingsPage + i18n + 市场图标
2. **市场页壳**：MarketPanel（页头 + TabBar/搜索同行 + 懒加载三 tab）
3. **展示层升级**：MarketGridCard 通用卡 + 三列响应式网格 + chips 筛选 + 骨架/空态（数据链不动）
4. **技能 tab**：SkillMarketView 展示层接入网格 + 全页投放遮罩 + SkillImportDialog 接入
5. **MCP tab**：McpMarketView 展示层接入网格 + McpJsonImportDialog（解析器 + 勾选 + 写入 + 单测）
6. **插件 tab**：marketplace 安装域抽取 + 本地目录/拖拽安装
7. **生态页收拢**：移除旧入口 + 受影响测试修正
8. **单测**：MCP JSON 解析器全格式用例、归一规则、冲突检测（jest 强制）
9. **CDP 验收 + 压测**：按第六/七章脚本执行并存档证据（A~E 全组 + 压测七项）
10. **收尾**：lint / typecheck / rules:check + 明暗主题实机核对
