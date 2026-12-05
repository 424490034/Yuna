# 第十一轮 R8-08：状态栏 / 主题令牌 / 快捷键 / 布局框架 搬运设计（只读）

> 角色：第十一轮 OMP 同步第八轮（R8）探索代理 R8-08。
> 上游只读：`D:\code\oh-my-pi`，基线 `v19.2.1`，分析 HEAD `2c974c4c29`（tag 19.4.1），交付目标 `v19.4.0`（`v19.4.1` 未发版）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，工作区有其他会话改动）。本文只读 `HEAD:`，未改业务代码、未提交、未改上游、未安装/构建/跑测试。
> 输入：`66`/`67`/`68` 第十一轮清单、`phase11-10-tui-delivery.md`、`phase11-r7-11-na-recheck.md`；下游现存源码。
> 证据口径：`up:` 指上游 `D:\code\oh-my-pi`，`down:` 指下游；行号以上游 HEAD（19.4.1）与下游 `git show HEAD:` 为准。**文末 §7.3 单列未确认项**。
> 日期：2026-12-03。

---

## 1. 结论摘要

1. **上游状态栏是一套「数据模型 + 段目录 + 预设/自定义 + 宽度降级 + 订阅/计费/上下文语义」**：`StatusFacts` 快照（`up:packages/coding-agent/src/ui/status/facts.ts:102`）承载 29 个段位（`up:packages/coding-agent/src/config/status-line-schema.ts:2`），`statusSegs` 生成段视图（`up:packages/coding-agent/src/ui/status/status-line.tsx:63`），`fitStatus`/`yieldsBefore` 做宽度降级（`up:packages/tui/src/term/painters/status.ts:65`、`:111`）。
2. **上游主题是「语义键表 + 可回退可选键 + 色彩深度降级」**：前景/背景/状态栏/思考/语法/差异共数十键（`up:packages/tui/src/theme/schema.ts:11`、`:84`），`thinkingColor` 做等级映射（`:272`），`ColorDepth` 做真彩→256→16 降级（`up:packages/tui/src/theme/color.ts:10`、`:69`）。
3. **上游快捷键是「动作目录 + 规范化 + 冲突检测 + 平台感知提示」**：`canonicalKeyId` 归一化和弦（`up:packages/coding-agent/src/config/keybindings/key-id.ts:165`），`KeybindingsManager.#rebuild` 建立 claims 并产出 `KeybindingConflict`（`up:packages/coding-agent/src/config/keybindings/keybindings.ts:128`、`:185`），`formatKey` 产出 macOS/Windows 键帽（`up:packages/tui/src/theme/keys.ts:95`）。
4. **下游并不缺「状态簇」**：已有模型 pill、上下文环、成本 pill、git 分支行、Goal/Loop 状态条、VS Code 原生状态栏挂载（见 §3）。真正的缺口是**段目录/预设、订阅/分叉/AIU 计费、上下文绝对档语义、键位规范化与冲突检测、平台感知键帽、token 格式单源化**。
5. **本轮产出**：令牌/布局映射 **24 项**（21 项有差距、3 项已一致）；新可搬运候选 **9 项**；建议立即 **4 项**（键位规范化+冲突检测、平台感知键帽、上下文分级语义、token 格式单源化）。
6. **TUI 渲染层整体不搬**（状态绘制、layout painter、theme JSON、SGR、符号预设、fullscreen transcript）；只搬**纯逻辑与令牌语义**（状态计算、宽度降级、计费组合、键位解析/冲突、键帽格式化、空间刻度映射）。

---

## 2. 上游盘点

### 2.1 状态栏：数据模型与段目录

| 关注点 | 上游落点 | 要点 |
|---|---|---|
| 快照类型 | `up:packages/coding-agent/src/ui/status/facts.ts:102`（`StatusFacts`） | 模型/思考/顾问/会话名/用量/上下文/分支/PR/goal/loop/vim/collab/subagents/jobs/时间等 |
| 模型 | `facts.ts:26`（`StatusModel`） | `id/name/provider/thinking/contextWindow` |
| 用量 | `facts.ts:49`（`StatusUsage`） | `input/output/cacheRead/cacheWrite/premiumRequests/cost/subagentCost/aiu` |
| 上下文 | `facts.ts:66`（`StatusContext`） | `tokens/window/percent(nullable)/compactions` |
| 放置 | `facts.ts:204`（`StatusPlacement`） | `bar: full/left/none`、`gap`、`autocomplete` |
| 段目录 | `up:packages/coding-agent/src/config/status-line-schema.ts:2` | 29 段：`pi/status/model/mode/path/git/pr/subagents/token_in/token_out/token_total/token_rate/cost/context_pct/context_total/time_spent/time/session/hostname/cache_read/cache_write/cache_hit/cache/usage/collab/stream/vim/tree` |
| 自定义默认 | `status-line-schema.ts:38` | `left: vim/model/mode/path/git/pr`，`right: session_name/token_total/cost/context_pct` |
| 预设 | `status-line-schema.ts:50` | `default/minimal/compact/full/nerd/ascii/custom` |
| 分隔符 | `status-line-schema.ts:54` | `powerline/powerline-thin/slash/pipe/block/none/ascii` |
| 预设段表 | `up:packages/coding-agent/src/modes/view-model/status-line/presets.ts:5` | 每个预设的左右段、分隔符、段选项 |

### 2.2 状态栏：段生成与宽度降级

| 关注点 | 上游落点 | 要点 |
|---|---|---|
| 段生成 | `up:packages/coding-agent/src/ui/status/status-line.tsx:63`（`statusSegs`） | 左右段 + `subagents`/`jobs` 徽标置右；`path`/`session_name` 弹性 |
| 弹性最小宽 | `status-line.tsx:49`（`ELASTIC_MIN=8`） | 路径/会话名先截断再整段丢弃 |
| 模型段 | `up:packages/coding-agent/src/ui/status/segments.ts:190` | 思考等级合并展示、provider 前缀、`maxLength` |
| git 段 | `segments.ts:406` | 分支 + `*unstaged/+staged/?untracked` 三计数 |
| 统计段 | `segments.ts:453`（`statSeg`） | `formatNumber` 千分位 |
| 成本段 | `segments.ts:490`（`costSeg`） | `billingSummary` + 订阅 + 子代理 + 分叉基线 + AIU |
| 上下文段 | `segments.ts:511`（`contextSeg`） | `contextLevel`→`contextColor`，`?%`/窗口，压缩标记 |
| token_total | `segments.ts:713` | `input+output+cacheWrite+orchestration*` |
| token_rate | `segments.ts:722` | `x.x tok/s`（终端缓动） |
| cache_hit | `segments.ts:788` | `cacheRead/(cacheRead+cacheWrite+input)` 百分比 |
| 段入口 | `segments.ts:679`（`segmentView`） | id → 段视图或 null |
| 宽度指定受害者 | `up:packages/tui/src/term/painters/status.ts:65`（`yieldsBefore`） | 低优先级先让、近中者先让、右侧先让 |
| 适配 | `status.ts:111`（`fitStatus`） | 先压缩弹性段至 `min`，再整段丢弃 |
| 单行绘制 | `status.ts:174`（`statusRow`） | 左右组贴边、分隔符、命中区 |

### 2.3 状态栏：格式化与数据源节奏

| 关注点 | 上游落点 | 要点 |
|---|---|---|
| 上下文分级 | `up:packages/coding-agent/src/ui/status/format.ts:19`、`:25` | `error≥90%或500K`、`purple≥70%或270K`、`warning≥50%或150K`，取先到 |
| 上下文颜色 | `format.ts:35`（`contextColor`） | error→`error`、purple→`thinkingHigh`、warning→`warning`、normal→`statusLineContext` |
| 上下文文本 | `format.ts:55`（`formatContextUsage`） | `25.0%/200K`、窗口未知 `tokens/?` |
| 压缩标记 | `format.ts:61`（`compactionMark`） | ` ×N` |
| 计费汇总 | `format.ts:87`（`billingSummary`） | `$ / S` 单位、子代理 `(+…)`、时段 `↑/↓`、`★ premium`、AIU `cr`、分叉 `[…]`、顾问 |
| 路径显示 | `format.ts:157`（`displayCwd`） | scratch 根识别、项目根相对、`~` 缩短 |
| 快照状态机 | `up:packages/coding-agent/src/modes/interactive/status-line.ts:123`（`SessionStatusLine`） | 事件驱动 revision、上下文/速率采样 |
| VCS 读节奏 | `.../interactive/status-line.ts:46` | `VCS_READ_INTERVAL_MS=5000` |
| 流式刷新 | `.../status-line.ts:53` | `STREAM_REFRESH_MS=100` |
| 上下文读取 | `.../status-line.ts:579`（`#readContext`） | 权威 usage 优先、collab 覆盖、压缩计数 |
| 事实构建 | `.../status-line.ts:607`（`#buildSessionFacts`） | 模型/用量/额度/分支/goal/loop 汇总 |
| 额度解析 | `up:packages/coding-agent/src/modes/interactive/status-quota.ts:98`（`quotaFromReports`） | 5h/日/7d/月窗 + reset credits + 作用域优先级 |
| 启动预测 | `up:packages/coding-agent/src/modes/interactive/status-prediction.ts` | 首帧预测（会话无关事实） |

### 2.4 主题：语义键表、色板与深度降级

| 关注点 | 上游落点 | 要点 |
|---|---|---|
| 主题契约 | `up:packages/tui/src/theme/contract.ts:58`（`Theme`） | `dark/depth/style/fg/bg/palette/hex/symbols` |
| 前景键 | `up:packages/tui/src/theme/schema.ts:11` | 核心文本/边框/状态/思考/语法/md/diff/状态栏/子代理 |
| 状态栏键 | `schema.ts:63`–`:74` | `statusLineSep/SepModel/Path/GitClean/GitDirty/Context/Spend/Staged/Dirty/Untracked/Output/Cost/Subagents` |
| 背景键 | `schema.ts:84` | `selectedBg/userMessageBg/customMessageBg/toolPendingBg/toolSuccessBg/toolErrorBg/statusLineBg` |
| 可选键回退 | `schema.ts:115`（`OPTIONAL_KEYS`） | `thinkingMax→thinkingXhigh`、`btwMode→accent`、`mdExtensionLink` 派生、`subagentN` 自动配色 |
| 思考映射 | `schema.ts:272`（`thinkingColor`） | off…max → `thinking*` 键 |
| 深度降级 | `up:packages/tui/src/theme/color.ts:10`、`:69` | truecolor/256/16；16 色按 OKLCH 色相+亮度就近 |
| 内置色板 | `up:packages/tui/src/theme/data/dark.json:74` | `statusLineBg #121212`、`statusLineModel #d787af`、`statusLinePath #00afaf`、`statusLineContext #9896da`、`statusLineCost/Output 205` |
| 键位显示 | `up:packages/tui/src/theme/keys.ts:95`（`formatKey`） | macOS `⌃⌥⇧⌘`、其他 `Ctrl/Alt/Super`，修饰键 canonical 顺序 |

### 2.5 快捷键：动作目录、规范化、冲突检测

| 关注点 | 上游落点 | 要点 |
|---|---|---|
| 控件动作默认键 | `up:packages/tui/src/term/keymap.ts:17`（`DEFAULT_WIDGET_KEYMAP`） | `select.*`/`editor.*` 动作 → 键 id 列表 |
| 动作目录 | `up:packages/coding-agent/src/config/keybindings/app-keybindings.ts`（373 行） | `app.*` 应用动作 + `tui.*` 编辑器/选择器动作 |
| 规范化 | `up:packages/coding-agent/src/config/keybindings/key-id.ts:165`（`canonicalKeyId`） | 修饰键 `ctrl+alt+shift+super` 顺序、`esc→escape`、`return→enter`、`pageUp` camel、Shift 仅符号归一 |
| 冲突类型 | `up:packages/coding-agent/src/config/keybindings/keybindings.ts:20`（`KeybindingConflict`） | 同一和弦被绑定到多个动作 |
| 让位默认 | `keybindings.ts:32`（`YIELDING_DEFAULTS`） | 用户重绑时默认键让位（`ctrl+q`、`shift+up`） |
| 归一化列表 | `keybindings.ts:38`（`normalizeKeys`） | 小写去重、保序 |
| claims/冲突构建 | `keybindings.ts:128`（`#rebuild`） | 统计每个键的 claimants，>1 记为冲突 |
| 冲突查询 | `keybindings.ts:185`（`conflicts`） | 返回用户绑定冲突（默认键不算冲突） |
| 迁移 | `up:packages/coding-agent/src/config/keybindings/config-file.ts:27`（`NAME_MIGRATIONS`） | 旧无命名空间动作名 → `app.*`/`tui.*` |
| 快捷键文档 | `up:docs/keybindings.md` | `/hotkeys`、`keybindings.yml` 覆盖、空数组禁用 |

### 2.6 布局与密度（TUI）

| 关注点 | 上游落点 | 要点 |
|---|---|---|
| 空间步进 | `up:packages/tui/src/term/painters/layout.ts:15`（`spaceRows`） | `xs/sm→1 行`、`md→2`、`lg→3` |
| 纵向堆叠 | `layout.ts:51`（`stack`） | 非空块间插 gap 行，透传 stable/cursor/hits |
| 行 flex | `layout.ts:100`（`paintRow`） | `basis/grow/shrink/justify` |
| 列 | `layout.ts:83`（`paintCol`） | 子块纵向堆叠 |

> 结论：上游「密度」不是一等设置，只是终端**行数刻度**（`spaceRows`）；它是 TUI 专属，不是可用于 IDE 的密度预设。

---

## 3. 下游现状（`git show HEAD:`）

### 3.1 主题与设计令牌

| 关注点 | 下游落点 | 现状 |
|---|---|---|
| 主题切换容器 | `down:src/renderer/packages/ide/src/features/yuna/styles/tokens.css:5`、`:9`、`:10` | `--app-frame-padding 14px`、`--radius-panel 22px`、`--radius-control 14px` |
| 语义别名 | `tokens.css:13`、`:24` | `--color-bg-app: var(--void-bg-0)`、`--surface-panel-bg` 基于色混 |
| 深色 `--void-*` | `down:.../styles/theme-dark.css:4`、`:8`、`:12`、`:21`–`:23`、`:27`、`:29`、`:31`–`:34` | bg/fg/accent/status/git/border/ring |
| 浅色 `--void-*` | `down:.../styles/theme-light.css:3`、`:7`、`:11`、`:18`–`:20`、`:24`、`:26`、`:29`–`:32` | 同上 |
| 颜色令牌导出 | `down:src/renderer/packages/ide/src/styles/Color.ts:*` | `WhiteColor/DarkColor` + `Color` CSS 变量引用 |
| 字号 | `down:src/renderer/packages/ide/src/styles/FontSize.ts:*` | 10–40px 共 13 级 |
| 字重 | `down:src/renderer/packages/ide/src/styles/FontWeight.ts:*` | 400/500/600/700 |
| 间距 | `down:src/renderer/packages/ide/src/styles/Spacing.ts:*` | XS4/XSM6/SM8/SMD10/MD12/MDL14/LG16/XL24/XXL28 |
| 圆角 | `down:src/renderer/packages/ide/src/styles/Radius.ts:*` | 6/8/10/12/9999 |

> **发现**：`theme-dark.css` 中 `--void-status-success` 与 `--void-status-warning` 各定义两次（`:21`/`:36`、`:22`/`:38`），后者覆盖前者；迁移映射前需先收敛（见 §7）。

### 3.2 状态簇（模型 / 上下文 / 成本 / 分支 / 目标 / 循环）

| 关注点 | 下游落点 | 现状 |
|---|---|---|
| 模型 pill | `down:.../components/panel/ChatComposer.tsx:521` | 模型名按钮，无思考等级色带 |
| 上下文环 | `down:.../components/panel/ComposerContextMeter.tsx:28` | SVG 环，阈值色 `:43`（≥0.95 deleted / ≥0.8 modified / accent），tooltip 多行 |
| 成本 pill | `down:.../components/panel/ComposerCostPill.tsx:7`、`:29`、`:35` | `sessionCost/turnCost/currency/buckets/tokens/saved`；`fmt` 保留 2 位、`<0.01` |
| git 分支行 | `down:.../components/panel/ComposerGitBranchRow.tsx:50` | 权限下拉 + 上下文环 + 成本 pill + 分支触发器 |
| 目标状态条 | `down:.../components/panel/GoalStatusBar.tsx:35` | 目标原文 + `tokensBudget` + `progress` + stop |
| 循环状态条 | `down:.../components/panel/ComposerLoopStatusBar.tsx:83` | 轮次 + 脉冲点 + stop |
| 扩展状态栏 | `down:.../extensions/extStatusBarRuntime.ts:50`、`:72` | 挂载 VS Code 原生 `.part.statusbar` |
| 费用数据源 | `down:.../hooks/useThreadCost.ts:11`、`:39`、`:58`、`:92` | 事件驱动 + 30s 兜底；四桶 |
| 状态栏 CSS | `down:.../styles/index.css:9535`（分支行）、`:9551`（成本 pill）、`:9621`（上下文环）、`:41726`（目标条） | 均走 `--void-*` |

### 3.3 快捷键

| 关注点 | 下游落点 | 现状 |
|---|---|---|
| 编辑器键位表 | `down:.../components/editor/grid/editorCommands.ts:288`（`KeybindingTable`） | 描述字符串 → 命令 id |
| 默认键位 | `editorCommands.ts:291`（`P0_KEYBINDINGS`） | `ctrl+\\`、`ctrl+1..8`、`ctrl+k …` chord 等 |
| 事件规范化 | `editorCommands.ts:344`（`normalizeKeyEvent`） | `ctrl/alt/shift/meta` + `e.key.toLowerCase()` |
| chord 两段式 | `editorCommands.ts:369`（`createChordKeybindingHandler`） | 前导段 + 第二段状态机 |
| 装配 | `down:.../components/AppMainWorkspace.tsx:357`、`:9934` | `useEditorKeybindings` |
| 终端热键 id | `down:.../components/editor/terminalShared/terminalHotkeyDefaults.ts:3` | 28 个动作（copy/paste/zoom/scroll/…） |
| 平台默认表 | `terminalHotkeyDefaults.ts:35`、`:65`、`:125` | MAC/WIN/LINUX 表 + `defaultPlatformHotkeysTable` |
| 按键名/和弦名 | `down:.../components/editor/terminalShared/terminalHotkeyUtil.ts:18`、`:61` | `getKeyName`/`getKeystrokeName`（严格顺序 Ctrl/Meta/Alt/Shift） |
| 标题菜单键帽 | `AppMainWorkspace.tsx:9097`、`:9098` | 硬编码 `Ctrl+K W`、`Ctrl+K U` |

### 3.4 布局框架

| 关注点 | 下游落点 | 现状 |
|---|---|---|
| 编辑器网格 | `down:.../components/editor/grid/{GridView,gridModel,applyLayout,useGridLayout}.ts(x)` | 分组/拆分/预设布局/序列化 |
| 工作区列 | `down:.../components/shell/{ShellWorkspaceGrid,ShellWorkspaceColumns,shellLayoutStorage}.tsx` | 列布局与持久化 |
| 行高 | `down:.../explorer/ExplorerTree.tsx:49`（`ROW_HEIGHT=22`） | 树/列表 22px |

---

## 4. 令牌/布局映射表

> 口径：`OMP 语义` = 上游键/函数；`yuna 令牌` = 可直接落地的 `--void-*` / `Color` / `FontSize` / `FontWeight` / `Radius` / `Spacing`；`差距` = 现状差异；`搬运设计` = 建议落地方式（不新增私有主题对象、只用令牌）。
> 共 **24 项**：颜色 13（M1–M13）、排版/密度/圆角 4（M14–M17）、状态数值 3（M18–M20）、键位 4（M21–M24）。其中 **3 项已一致**（M2、M6、M13）。

### 4.1 颜色语义（M1–M13）

| # | OMP 语义（上游证据） | yuna 令牌（下游证据） | 差距 | 搬运设计 |
|---|---|---|---|---|
| M1 | `statusLineBg #121212`（`up:.../theme/data/dark.json:74`） | `--void-bg-0`（`theme-dark.css:4`）/ `--surface-panel-bg`（`tokens.css:24`） | 下游无独立状态条底色，composer 行贴卡片/气泡 | 状态条/底栏用 `--surface-panel-bg-soft` + `--void-border-soft`，不新增专用底色 |
| M2 | `accent`（`schema.ts:12`；`statusLineSubagents→accent`） | `--void-accent-cool`/`--void-ring`（`theme-dark.css:12`/`:29`）、`Color.Primary` | **一致** | 主强调统一 `--void-ring`，悬停 `--void-accent-cool` |
| M3 | `statusLineModel #d787af`（`dark.json:76`） | `--void-accent-assist`（`theme-dark.css:16`） | 无模型专属色相 | 模型 pill 用 `--void-accent-assist`，不新增专用键 |
| M4 | `statusLinePath #00afaf`（`dark.json:77`） | `--void-fg-1`/`--void-accent-cool` | path 无专用色 | 路径段用 `--void-fg-1`，悬停提亮到 `--void-fg-0` |
| M5 | `statusLineGitClean #5faf5f`（`dark.json:78`） | `--void-git-added #70d89d`（`theme-dark.css:33`） | 语义吻合、色值略偏绿 | 干净态用 `--void-git-added` |
| M6 | `statusLineGitDirty #d7af5f`（`dark.json:79`） | `--void-git-modified #ffb05b`（`theme-dark.css:32`） | **一致** | 脏态用 `--void-git-modified` |
| M7 | `statusLineStaged/Dirty/Untracked`（`dark.json:82`–`:84`） | `--void-status-success` / `--void-git-modified` / `--void-git-untracked`（`theme-dark.css:36`/`:32`/`:31`） | 计数三色未落地为独立段 | staged→success、unstaged→modified、untracked→untracked |
| M8 | `statusLineContext #9896da`（`dark.json:80`） | 上下文环 stroke 阈值色（`ComposerContextMeter.tsx:43`） | 无 context 专属色，环用阈值渐变 | 沿用环阈值色，不新增；文案色用 `--void-fg-2` |
| M9 | `statusLineSpend #49b8b8` / `Output 205` / `Cost 205`（`dark.json:81`/`:85`/`:86`） | `--void-fg-2` / `--void-status-orange`（`theme-dark.css:42`）/ `--void-accent-warm`（`theme-dark.css:14`） | 成本/输出无区分色 | cost→`--void-status-orange`、token→`--void-fg-2` |
| M10 | `statusLineSubagents→accent`（`dark.json:87`） | `--void-accent-assist` | 一致语义 | 子代理徽标用 `--void-accent-assist` |
| M11 | `success/error/warning`（`schema.ts:16`–`:18`） | `--void-status-success/warning/danger`（`theme-dark.css:21`–`:23`） | error 键名下移为 danger；**dark 重复定义** | 先收敛重复令牌，再映射：error→danger |
| M12 | `thinking*` 8 级 + `thinkingColor`（`schema.ts:52`–`:58`、`:272`） | `--void-thought-meta/body/detail` + `--void-accent-assist`（`theme-dark.css:24`–`:26`） | 下游无 8 级思考色 | 思考等级用 thought 三色 + accent-assist，不新增 8 色 |
| M13 | `toolDiffAdded/Removed/Context`（`schema.ts` 前景键） | `--void-git-added/deleted` + `--void-fg-2`（`theme-dark.css:33`/`:34`） | **一致** | 直接复用 git 三色 |

### 4.2 排版 / 密度 / 圆角（M14–M17）

| # | OMP 语义（上游证据） | yuna 令牌（下游证据） | 差距 | 搬运设计 |
|---|---|---|---|---|
| M14 | `spaceRows`：`xs/sm→1`、`md→2`、`lg→3`（`up:.../term/painters/layout.ts:15`） | `Spacing`（`down:.../styles/Spacing.ts`：XS4/SM8/MD12/LG16） | 单位不同（终端行 vs px），非直接可换 | 提供文档级映射：1 行≈XS/SM、2 行≈MD、3 行≈LG；仅记录，不改 UI |
| M15 | 终端 cell 字号（无 px 概念） | `FontSize`（`down:.../styles/FontSize.ts`：10–40px） | 无对应；下游 13 级 | 状态条/标签沿用 `Small(12)`/`SmallMedium(13)`/`Medium(14)` |
| M16 | SGR `strong/faint`（`contract.ts:69`–`:70`） | `FontWeight` 400/500/600/700（`down:.../styles/FontWeight.ts`） | 语义近似、非一一对应 | 标题 SemiBold、正文 Regular；弱化用色（fg-3）而非降字重 |
| M17 | box glyph / 边框（`contract.ts:8`） | `Radius` 6/8/10/12/9999（`down:.../styles/Radius.ts`）+ `--radius-*`（`tokens.css:9`–`:10`） | 终端方框 vs CSS 圆角 | 卡片 XLarge(12)、面板 Large(10)、控件 Small(6)、胶囊 Full |

### 4.3 状态数值语义（M18–M20）

| # | OMP 语义（上游证据） | 下游落点 | 差距 | 搬运设计 |
|---|---|---|---|---|
| M18 | `contextLevel`：error≥90%或500K、purple≥70%或270K、warning≥50%或150K，取先到（`up:.../ui/status/format.ts:19`、`:25`） | `ComposerContextMeter` 仅用比例 0.8/0.95，且以压缩阈值为满格（`ComposerContextMeter.tsx:43`） | 上游双口径（百分比 + token 绝对档），下游仅比例 | 引入 token 绝对档与百分比「取先到」，保留压缩阈值满格；`window` 未知时退化为比例 |
| M19 | `billingSummary`：订阅单位/子代理 `(+…)`/时段 `↑↓`/`★ premium`/AIU `cr`/分叉 `[…]`/顾问（`format.ts:87`） | `ComposerCostPill` 2 位小树 + 四桶（`ComposerCostPill.tsx:29`、`:35`）；`useThreadCost.ts:58` | 无订阅/分叉/AIU/premium/时段；无 `unknown≠0` 语义 | 先补 `unknown≠0` 与 session/turn 组合；订阅/AIU 依赖 R7-09 计费数据面，条件搬 |
| M20 | token/速率格式：`formatNumber` K/M（`segments.ts:455`、`:725`） | 两套：`formatTokenCountShort`（`contextMeterFormat.ts:102`）与 `formatTokenCount`（`acpUsage.ts:40`） | 下游重复实现、`locale`/`hideZeroDecimals` 行为不同 | 单源化到一个 `tokenFormat`（K/M、可选去 `.0`），rate 用 `tok/s` |

### 4.4 键位语义（M21–M24）

| # | OMP 语义（上游证据） | 下游落点 | 差距 | 搬运设计 |
|---|---|---|---|---|
| M21 | 统一动作目录 `app.*`/`tui.*`（`app-keybindings.ts` 373 行；`term/keymap.ts:17`） | `P0_KEYBINDINGS`（`editorCommands.ts:291`）+ `TERMINAL_HOTKEY_IDS`（`terminalHotkeyDefaults.ts:3`） | 下游分散为编辑器命令与终端热键两套，无统一目录 | 可选：抽统一动作 id 目录，编辑器/终端各持键表 |
| M22 | `canonicalKeyId`：顺序 `ctrl+alt+shift+super`、`esc→escape`、`return→enter`、Shift 符号归一（`key-id.ts:165`、`:116`、`:119`） | `normalizeKeyEvent`：`ctrl+alt+shift+meta`、顺序不同、仅 `e.key.toLowerCase()`（`editorCommands.ts:344`） | `meta` vs `super`、大小写/符号/别名未归一 | 统一 canonical 函数，保留 `meta`→`super` 别名映射，避免破坏既有键位 |
| M23 | 冲突检测 `KeybindingConflict` + claims（`keybindings.ts:20`、`:128`、`:185`） | 无 | 无冲突检测 | 新增 claims map + `conflicts()`，用于终端热键设置页与编辑器命令 |
| M24 | 平台感知键帽 `formatKey`/`formatKeys`（`keys.ts:95`、`:124`） | 硬编码 `'Ctrl+K W'`（`AppMainWorkspace.tsx:9097`）；`getKeystrokeName`（`terminalHotkeyUtil.ts:61`） | 无 macOS `⌃⌥⇧⌘`、无 canonical 顺序、无空绑定处理 | 新增 `formatKeyHint(key, platform)`，标题菜单/设置页统一调用 |

---

## 5. 新可搬运候选

> 均为纯逻辑/令牌语义；未进入 66/67 主链。价值：P0 正确性/安全、P1 高价值、P2 次要、P3 记录。工作量：S≤1 人日、M 2–4 人日。

| ID | 候选 | 类型 | 价值 | 工作量 | 风险 | 建议 | 落点 | 测试 |
|---|---|---|---|---|---|---|---|---|
| N1 | 状态段宽度自适应降级（`fitStatus`/`yieldsBefore`，弹性段先缩后丢） | 纯算法 | P2 | S–M | 低：DOM 需测量 | 后续（依赖多段状态条） | `features/yuna/utils/statusFit.ts` | Jest：优先级/近中/右侧先让、`min` 弹性、越界 |
| N2 | 键位规范化 + 冲突检测（`canonicalKeyId` + claims + `conflicts`） | 纯逻辑 | P1 | S | 中：`meta`/`super` 与既有用户数据兼容 | **立即** | `features/yuna/utils/keybindingCore.ts`、终端热键设置页 | Jest：大小写/符号/`esc-return`/`meta-super`/冲突/让位默认 |
| N3 | 平台感知键帽提示（`formatKey`/`formatKeys`/`formatKeyTwice`） | 纯逻辑 | P2 | S | 低 | **立即** | `features/yuna/utils/keyHint.ts`；标题菜单、设置页 | Jest：mac/win/linux、`ctrl+shift` 顺序、空绑定、符号键 |
| N4 | 上下文分级语义（百分比 + token 绝对档取先到，`contextLevel`） | 纯逻辑 | P2 | S | 低 | **立即** | `ComposerContextMeter.tsx` + `contextMeterFormat.ts` | Jest：50/70/90%、150K/270K/500K、window 未知 |
| N5 | 计费汇总组合（订阅/子代理/分叉/AIU/premium/时段/`unknown≠0`） | 纯逻辑 | P2 | M | 中：依赖 provider 计费数据 | 后续（先做 `unknown≠0` 子集） | `ComposerCostPill.tsx` + `useThreadCost.ts` | Jest：订阅/分叉/子代理/AIU/缺价 |
| N6 | 状态段目录 + 预设/自定义（29 段 + 7 预设 + 左右自定义） | 配置模型 | P2 | M | 中：需产品 UI 决策 | 后续 | 设置页 + composer 状态条 | Jest：预设展开、custom 覆盖、段注册/去重 |
| N7 | token/速率格式单源化（合并 `formatTokenCount`/`formatTokenCountShort`） | 纯逻辑 | P2 | S | 中：两处调用面 | **立即** | `features/yuna/utils/tokenFormat.ts` | Jest：K/M/0/负/去 `.0`/locale/`tok/s` |
| N8 | 状态事实去抖节奏（stream 100ms、VCS 5s、usage TTL） | 纯逻辑 | P1 | M | 中：与既有事件刷新叠加 | 后续 | `useThreadCost.ts` + 分支/git 数据源 | Jest：合帧、限频、迟到答案丢弃 |
| N9 | 密度刻度映射（`TspSpace` → `Spacing`） | 令牌映射 | P3 | S | 低 | 仅记录 | `features/yuna/styles/densityMap.ts` | Jest：表映射 |

> 计数：新候选 **9**；建议立即 **4**（N2、N3、N4、N7）。

---

## 6. TUI-only vs 逻辑可搬

| 上游面 | 判定 | 说明 |
|---|---|---|
| `packages/tui/src/term/painters/status.ts`（状态绘制） | **TUI-only，不搬** | 终端单元格绘制，IDE 用 React/DOM |
| `packages/tui/src/term/painters/layout.ts`（col/row/stack/painter） | **TUI-only，不搬** | 渲染原语；仅 `spaceRows` 映射可参考 |
| `packages/tui/src/theme/data/*.json`（dark/light/defaults/symbols） | **TUI-only，不搬** | 终端调色板与符号表；只借语义分类 |
| `packages/tui/src/theme/color.ts`（SGR/深度/ANSI 就近） | **TUI-only，不搬** | 终端 SGR；IDE 用 CSS 色 |
| symbol preset / fullscreen transcript / picker / prefs painters | **TUI-only，不搬** | 终端专属交互与字形 |
| `packages/coding-agent/src/config/keybindings/config-file.ts`（写 `keybindings.yml`/迁移落盘） | **条件搬** | 仅当采纳 YAML 配置；否则取其迁移映射思想 |
| `ui/status/facts.ts`（`StatusFacts`/`StatusContext`/`StatusUsage`/`StatusModel`） | **逻辑可搬** | 作为下游状态聚合的数据模型/字段口径 |
| `ui/status/status-line.tsx:63`（`statusSegs` 优先级/左右分组） | **逻辑可搬** | 段排序/弹性/丢弃优先级可转 React 纯函数 |
| `term/painters/status.ts:65/111`（`yieldsBefore`/`fitStatus`） | **逻辑可搬** | 宽度降级纯算法（N1） |
| `ui/status/format.ts`（`contextLevel`/`billingSummary`/`formatContextUsage`/`compactionMark`） | **逻辑可搬** | 上下文分级、计费组合、上下文文本（N4/N5） |
| `ui/status/segments.ts`（`modelSeg`/`gitSeg`/`statSeg`/`costSeg`/`contextSeg`） | **逻辑可搬** | 各段取值/格式化语义 |
| `modes/interactive/status-line.ts`（事件节奏、VCS 限频、上下文读取） | **逻辑可搬** | 去抖/限频/权威覆盖（N8） |
| `modes/interactive/status-quota.ts:98`（额度窗口归类） | **逻辑可搬（弱）** | 订阅额度窗口优先级；依赖上游 usage 报告形状 |
| `config/status-line-schema.ts`（29 段/预设/分隔符） | **逻辑可搬** | 段目录与预设（N6） |
| `config/keybindings/key-id.ts:165`（`canonicalKeyId`） | **逻辑可搬** | 键位归一（N2） |
| `config/keybindings/keybindings.ts:128/185`（claims/conflicts） | **逻辑可搬** | 冲突检测（N2） |
| `theme/keys.ts:95`（`formatKey`） | **逻辑可搬** | 平台感知键帽（N3） |
| `config/status-line-schema.ts` 的 `displayCwd`（`format.ts:157`） | **条件搬（弱）** | IDE 直接显示仓库/分支，`cwd` 缩短价值低 |

---

## 7. 风险与待决

### 7.1 风险

| # | 风险 | 说明 | 缓解 |
|---|---|---|---|
| R1 | 下游主题令牌重复定义 | `theme-dark.css:21/36`（success）、`:22/38`（warning）重复，后者覆盖 | 令牌收敛后再做映射，测试断言取实际生效值 |
| R2 | token 格式双实现 | `acpUsage.ts:40` 与 `contextMeterFormat.ts:102` 行为不同，单源化触点多 | 先加对拍 Jest，再迁移调用面；涉及复用函数先向 Sir 确认 |
| R3 | 键位模型分歧 | 下游 `meta`/顺序 `ctrl-alt-shift-meta`，上游 `super`/`ctrl-alt-shift-super` | canonical 函数保留 `meta↔super` 别名与旧串兼容，不改变既有匹配结果 |
| R4 | 既有用户终端热键数据 | 终端热键可配置（`terminalHotkeyDefaults.ts:3`、`terminalHotkeyUtil.ts:61`），改规范化可能影响设置页展示 | 先只读校验 + 双写兼容；冲突仅提示不静默改绑 |
| R5 | 行号口径 | 引用为 HEAD（19.4.1），交付目标 19.4.0；`segments.ts` 在窗口内变更 87 行 | 已核 `costSeg/contextSeg/segmentView/billingSummary/canonicalKeyId/formatKey/STATUS_LINE_SEGMENT_IDS` 在 `v19.4.0` 均存在（行号略差：如 `costSeg` 490→489） |
| R6 | 未实机验证 | 本文只读，未跑应用 | 交付前在独立 worktree + debug 实例做明暗双主题实机核对 |
| R7 | 19.4.1 未发版 | `theme/keys.ts` 为窗口内新增（`v19.4.0` 已存在），单 addon 等 19.4.1-only 不纳入 | 仅采用 19.4.0 已有语义 |

### 7.2 待决

1. **D1 专用令牌**：是否新增 yuna 专用 `statusLine*`（模型/上下文/成本）令牌，还是复用通用 `--void-*`（本文默认后者）。
2. **D2 状态段可配置**：是否引入可配置段目录/预设（N6）与对应设置页 UI。
3. **D3 计费数据面**：订阅/分叉/AIU/premium 是否搬，依赖 R7-09 统计/成本数据面与 provider 计费字段。
4. **D4 快捷键统一**：是否把编辑器命令与终端热键收敛为单一 `app.*`/`tui.*` 动作目录（N21）。
5. **D5 token formatter 主源**：`acpUsage` 还是 `contextMeterFormat` 作为唯一 formatter（N7）。

### 7.3 未确认（禁止臆测，单列）

- 未实机核对映射后明暗主题的对比度与文字间距（未运行应用）。
- 未确认下游 git 状态三计数（staged/unstaged/untracked）是否与上游 `gitSeg` 同口径；下游仅见 `gitLines`/`gitBranch`（`ComposerGitBranchRow.tsx:50`）。
- 未确认 `ComposerContextMeter` 是否所有入口都用同一 `maxTokens` 刻度（仅读主路径）。
- 未逐一比对 `v19.4.0` 与 HEAD 在 `segments.ts`/`format.ts` 的行号偏移，仅核符号存在性。
- 未验证上游 `status-quota.ts` 的额度窗口归类对下游 provider 集合的适用度。
- 上游 19.4.1 未发版，相关行号与单 addon 结论不作交付依据。

---

## 8. 结论

1. **状态栏**：下游已具备「模型/上下文/成本/分支/目标/循环」状态簇，但缺**段目录/预设**与**订阅/分叉/AIU/时段**计费语义；可搬 `StatusFacts` 数据模型、`statusSegs` 优先级、`fitStatus` 降级、`contextLevel`/`billingSummary` 纯逻辑。
2. **主题令牌**：上游 `statusLine*`/`thinking*`/`diff` 语义可映射到 yuna `--void-*`（24 项，3 项已一致）；**不建议新增专用主题对象**，先收敛下游重复令牌（R1）。
3. **快捷键**：下游已有 chord 键位与终端热键平台表，但缺**规范化、冲突检测、平台感知键帽**；这三项与上下文分级、token 格式单源化共 **4 项建议立即搬运**。
4. **布局/密度**：上游只有终端行数刻度（`spaceRows`），布局原语为 TUI-only；仅记录 `TspSpace→Spacing` 映射，不搬渲染。
5. **交付建议**：按 N2→N3→N4→N7 先落地纯逻辑 + Jest（下游强制 Jest）；段目录/预设（N6）与计费扩展（N5）待产品与 R7-09 数据面确认后再进 W1。

---

*证据边界：本文仅只读比对上游 `v19.2.1..HEAD(19.4.1)`（核验 `v19.4.0` 符号存在性）与下游 `git show HEAD:`；未运行应用、测试、安装或构建，未修改业务代码、上游仓库或 66/67/68。所有 `文件:行号` 来自本次 `git show/git grep/git diff` 或下游 `HEAD:`；「未确认」项已在 §7.3 单列。*
