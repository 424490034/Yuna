# 第十一轮 R8-05：设置/配置/Profile 排版 OMP→IDE 搬运设计

> 性质：**只读探索，仅写本文件**。未改上游、未改下游业务代码、未安装、未构建、未提交、未运行 pnpm/jest/tsc。
> 上游：`D:\code\oh-my-pi`（分析 HEAD 19.4.1，交付目标 19.4.0）。下游：`D:\code\me\yuan-platform`，分支 `vite`；工作区有其它会话未提交改动，**所有下游行号一律取 `git show HEAD:`**，不取工作区。
> 必读对齐：`66`（P0/P1 同步清单）、`67`（并行搬运计划）、`68`（R7 剩余可搬运清单）、`phase11-r6-04`（类型迁移）、下游 `defaultSettingsCatalogCore.ts`、yuna 设置页与 `styles/index.css`。
> 证据：全部标注 `文件:行号`；无法确认的项集中列在 §7「未确认」，正文不臆测。

---

## 1. 结论摘要

1. **两套架构本质不同**：上游是「单一设置注册表 + schema 驱动自动生成 UI」——`667` 处 `register({...})`，设置面板由 `entries` 自动渲染成「10 个分页 Tab × 分区 heading × 字段行」，字段自带 label/description/warning/changed/defaultLabel/env 注记（`config/settings-defs.ts:14-72`、`ui/overlays/settings/settings.tsx:368-410`）。下游是「手写面板 + 独立目录」——一级导航 16 个（`components/settings/SettingsPageContent.tsx:64-84`），设置定义收敛在 `defaultSettingsCatalogCore.ts`（核心 71 条）+ lsp 9 + phase7 21 + disassembler 7 = **108 条**，但 UI 与目录**无数据绑定**，字段逐个人肉编写。
2. **排版骨架已对齐、横切能力缺失**：下游共享样式类（`ref-settings-panel`/`ref-settings-agent-card`/`ref-settings-section`/`ref-settings-subhead`/`ref-settings-field(-row/-title/-desc/-hint)`/`ref-settings-git-field`）已表达「区块标题 + 卡片 + 字段行（标题 + 描述 + 控件）」的上游骨架（`styles/index.css:22915-22920、24744-24808、25259-25345、25348-25354、25056-25063`）。真正缺的是上游的横切能力：**来源(provenance)/作用域(scope)/默认值恢复/已修改计数/风险 warning/实时校验/全局搜索**。
3. **下游主进程能力已就绪、渲染层未消费（最高性价比）**：`SettingLayer`/`PersistSettingLayer`（`layeredSettingsCore.ts:12-15`）、`SettingsValueSource`（`settingsScopeTypes.ts:5`）、`provenance()`（`layeredSettingsCore.ts:156`）、作用域存储与三条写入层 `user|project|path`（`settingsScopedStoreCore.ts:14、143`）、工作区级解析与写入服务（`settingsScopedService.ts:134、150`）、`settingsRpc` 的 `scope:'global'|'workspace'` + `paths`（`settingsRpc.ts:42-64、687-751`）、来源中文标签（`scopedSettingsResolveCore.ts:16-22`）、`PROVENANCE_LABELS`（`ideCfgRenderCore.ts:6-9`）**全部已存在**，但设置页 UI 只在关闭时整体保存，且失败仅 `console.error`（`useSettingsPersistence.ts:197-294、355-361`）。
4. 本文件产出 **16 项排版映射（M1–M16）**、**12 项新可搬运候选（C1–C12）**，其中**建议立即 7 项**（C1 provenance、C3 默认恢复、C4 已改计数、C6 校验提示、C7 风险 warning、C8 env 提示、C9 保存反馈），C2 scope 切换与 C5 搜索建议 W1，C10 profile 切换延后待决。
5. **主题硬约束**：新增一律并入 `features/yuna/styles/index.css` 且只用 `--void-*` 令牌；已发现既有令牌违规——`.ref-settings-toggle.is-on` 硬编码 `#22c55e`、`.ref-settings-toggle-knob` 硬编码 `#fff`（`styles/index.css:26416、26429`），搬运时一并整改。

---

## 2. 上游排版盘点

### 2.1 窗口、分页与导航

- 设置窗口是一个「prefs」页集合：一页一个 Tab，最后追加 `plugins` 页（`ui/overlays/settings/settings.tsx:60-81、232-240`）。
- Tab 顺序固定为 appearance → model → interaction → context → memory → files → shell → tools → tasks → providers（`config/settings-defs.ts:1-25`）。
- 每页有 `label` + 一句 `lead` 导语（`ui/overlays/settings/pages.ts:10-20`）。
- 左侧为分区侧边栏，宽度按最宽分区名收敛在 `22 + 4` 列内（`settings.tsx:219-226`）；Tab 间可用 `Tab/Shift+Tab` 循环（`settings.tsx:751-755、890-894`）。

### 2.2 分区（section）顺序

- 每个 Tab 的分区顺序由 `TAB_GROUPS` 显式声明，未分组项排在最前（`settings-defs.ts:27-72`）。完整分区表：
  - appearance：Theme、Composer、Status Line、Display、Images
  - model：Thinking、Sampling、Prompt、Retry & Fallback、Advisor、Prewalk、Vision
  - interaction：Input、Approvals、Notifications、Speech、Collab、Stream、Magic Keywords、Startup & Updates、Power、Agent、Git、Skills
  - context：General、Compaction、Rules (TTSR)、Experimental
  - memory：General、Auto-Learn、Mnemopi、Hindsight、Sharpshooter
  - files：Editing、Reading、Read Summaries、LSP
  - shell：Bash、Eval & Runtimes
  - tools：Available Tools、Todos、Grep & Browser、Find、Computer、Disassembler、IDA Pro、Ghidra、Binary Ninja、GitHub、Output Limits、Execution、Discovery & MCP、Extensions、Developer
  - tasks：Modes、Subagents、Isolation、Commands & Skills
  - providers：Services、Fireworks、Tiny Model、Protocol、Timeouts、Privacy
- 渲染时按 `TAB_GROUPS` 序号排序（`settings-defs.ts:282-291`），分区标题作为 heading 行插入列表（`settings.tsx:397-410`）。

### 2.3 字段密度与控件

- 一行 = `label` + 可选 `hint(description)` + 控件 +（已改时）`defaultLabel` +（有风险时）warning 行（`settings.tsx:1133-1146`）。
- 控件由设置类型自动选择：`switch`（boolean）、`choice`（enum/submenu，含 number steps 转数字步进）、`text`（string，secret 掩码、path/url/command/model/id 后缀走等宽字体）、`multi`（array 多选，ordered 支持重排）、`action`（providerLimits 打开专门编辑器）（`settings.tsx:1083-1131`）。
- 子菜单选项可带 `detail`（说明），number 型子菜单渲染为 `number` 步进（`settings.tsx:1088-1108`）。
- 文本设置空串提交即 `unset`（恢复默认）；失败显示行内 error（`settings.tsx:695-708`）。

### 2.4 说明、风险与来源文案

- `UiBase` 提供 `tab/group/label/description/warning/condition`（`settings-defs.ts:81-95`）。`warning` 用于「可能被限流/封号」的高危设置，渲染为警告字形，非普通高级选项（`settings-defs.ts:86-92`）。
- 环境变量命中时，向描述追加后缀：`$NAME overrides this setting while it is set.` 或 fallback 语（`config/settings-ui.ts:49-55、68-73`）。
- 全仓仅 1 处设置 `warning`：`session/settings.ts:331`（External Thinking：「At your own risk…」）。凭证设置 8 处（`blob-broker:62`、`hindsight:34`、`mnemopi:236/317`、`live:52`、`web:51/67`、`tools:1504`）。
- 已发现一处上游定义与面板主路径不完全一致（见 §7 未确认 U1）。

### 2.5 作用域、来源、默认与校验

- 读取优先级（高→低）：runtime override → 环境变量 → `--config` overlay → project → global → default（`config/registry.ts:510-514`）。
- `SettingProvenance = "env" | "runtime" | "overlay" | "project" | "global" | "default"`（`config/settings.ts:69-70`）；`getProvenance` 顺序 runtime → overlay → project → global → default，env 在 `Setting.provenance()` 先判（`config/settings.ts:1276-1284`、`registry.ts:862-865`）。
- 定义支持 `credential`、`protocolDefault`、`prepaint`、`validate`、`validateRaw`、`normalize`、`pathScoped`；数组支持 `merge: replace|prepend|append`、`items` 封闭词表（`registry.ts:90-187`）。
- 写操作：`set`（持久 global）/`override`（runtime）/`unset`（移除 global 键，其它层与 env 仍生效）/`setEntry`/`setMember`/`pinDefault`（`registry.ts:784-864`）。
- 非法值处理：读取时回退默认并警告一次；写前 `assertWritable` 校验；`checkConfigured` 对未知数组条目 warn-once（`registry.ts:698-782`）。
- 面板自身 `get` 用 `layered()`（忽略 env），env 只在描述里提示，避免把 env 凭证回填（`config/settings-ui.ts:57-61、85-92`）。

### 2.6 Profile / 环境变量 / 迁移

- **Profile**：`--profile` / `--alias` 在模块加载前预解析，必须先于 `getAgentDir()`（agent 目录随 profile 变化）（`cli/profile-bootstrap.ts:1-32、73-120`）；也支持 `OMP_PROFILE`/`PI_PROFILE`（`cli/cli.ts:470-496`）。
- **配置目录**：user 层 = `getAgentDir()`（profile/`PI_CONFIG_DIR`/`PI_CODING_AGENT_DIR` 感知）；project 层 = `<cwd>/.omp`（`config.ts:70-75、96-130`）。
- **Env**：`SettingEnv` 支持字符串、自定义 `parse`、`fallback: true|'blank'`（`registry.ts:67-85`）；每个设置可按类型解析 env（`registry.ts:574-599、688-696`）。
- **迁移**：(a) `settings.json(c)` → `config.yml` 一次性迁移（`config/config-file.ts:19-67`）；(b) 退役/改名设置迁移 `#migrateRawSettings`、`migrateRetiredSpeechSettings`、`migrateNestedLeafRename`（`settings.ts:476-560、929、2559`）；(c) 旧 `settings.json`/db 迁移（`settings.ts:3014-3043`）；(d) 第三方配置继承一次性询问（`modes/foreign-config-migration.ts:1-37`）。

### 2.7 规模统计（按 `ui.tab` 计）

| Tab | 设置数 | Tab | 设置数 |
|---|---:|---|---:|
| tools | 98 | model | 67 |
| interaction | 64 | appearance | 59 |
| providers | 49 | tasks | 45 |
| memory | 34 | context | 32 |
| files | 30 | shell | 20 |

- 注册总数 `667`；带 `ui.tab` 合计 `498`，其余为 config-file-only / 无 UI（数字无 options 会被有意隐藏，`settings-defs.ts:229-233`）。

---

## 3. 下游现状

### 3.1 设置目录与注册表（主进程）

- 核心目录 `defaultSettingsCatalogCore.ts`：`CORE_SETTINGS` 定义从 `:170` 起，注册入口 `registerCoreSettings`（`:434`）；示例：`agent.hooksEnabled`（`:196`）、`agent.subagentPerCallModel`（`:209`）、`agent.serviceTier`（`:227`）、`agent.compactionModelThresholds`（`:330`）、`agent.streamRules`（`:360`）、`agent.restrictedFolders`（`:368`）、`memory.backend`（`:370`）、`openAI.apiKey`（`:428`，`credential:true`）。
- 子目录：`lspSettings.ts`（9 条，`:8-114` 风格与上游同名同描述）、`phase7SettingsCatalog.ts`（21 条）、`disassemblerSettingsCatalog.ts`（7 条）。
- 注册表 `settingsRegistryCore.ts`：`SettingEnv`（`:16`）、`SettingDefinition`（`:26`，含 `type/default/enumValues/items/env/credential/validate/normalize`）、`SettingHandle`（`:50`）、`registerSetting`（`:135`）、`formatSettingValue`（`:176`，credential 非空 `<redacted>`）。
- 校验/归一：`prepareSettingValue`、`readSettingEnvValue`、`settingEnvYieldsToConfigured`（`settingsValueGuardCore.ts:76、184、213`）。
- 分层读取：`SettingLayer`（`layeredSettingsCore.ts:12`）、`PersistSettingLayer`（`:15`）、`provenance`（`:156`）、`set/unset/clearOverride`（`:167-200`）。
- 作用域：`SettingsValueSource`（`settingsScopeTypes.ts:5`）、`SettingsFileLayers`（`:18`）、`ResolvedScopedSetting.provenance`（`:28-34`）、`ScopedSettingsWriteLayer='user'|'project'|'path'`（`settingsScopedStoreCore.ts:14`）、`writePathScope`（`:97`）、`set(layer)`（`:143`）。
- 热重载与服务：`createSettingsHotReloadCore`（`settingsHotReloadCore.ts:66`）、`resolveScopedSettingEffect`（`settingsScopedService.ts:134`）、`writeScopedSetting`（`:150`）、`getScopedSettingsSnapshot`（`:184`）。
- 来源标签已存在：`SOURCE_LABELS`（`scopedSettingsResolveCore.ts:16-22`）、`PROVENANCE_LABELS`（`ideCfgRenderCore.ts:6-9、117`）——但两者只服务 agent 的 `cfg://` 审批/渲染，未进入设置页。
- 写入通道：`settingsRpc.ts` 请求含 `action:'get'|'set'`、`scope:'global'|'workspace'`、`paths?:string[]`（`:42-64`）；workspace 写入落项目/路径作用域文件（`:687-751`），global 写入合并后回写（`:753-818`）。

### 3.2 页面与导航结构（渲染层）

- 根：`SettingsPage`（域 store）→ `SettingsPageContent`（壳层）（`components/settings/SettingsPage.tsx`、`SettingsPageContent.tsx:347`）。
- 一级导航 16 项：general/knowledge/models/agents/scheduler/search/marketplace/ecosystem/externalCalls/tools/localModels/pet/persona/diagnostics/sessionTransfer/phase7（`types/settingsNav.ts:17-46`）；标题映射 `NAV_TITLE_KEY`（`SettingsPageContent.tsx:64-81`），导航项生成 `navItemsForT`（`:84-86`）。
- 左侧可拖拽侧栏（默认 260，200–480）渲染 `ref-settings-sidebar` + `ref-settings-nav-row`（`SettingsPageContent.tsx:436-470`），右侧 `ref-settings-main-head` + `ref-settings-title` + `ref-settings-nav-swap`（`:485-496`）。
- 聚合面板内子 Tab：`SettingsTabGroup`/`SettingsTabBody`（`settingsTabGroup.tsx:34、66`，首次激活惰性挂载、之后保挂载）。示例 general 子 Tab `preferences|appearance|editor|autoUpdate`（`general/GeneralSettingsPanel.tsx:32、110-163`）。

### 3.3 卡片与字段（共享类）

- 区块：`ref-settings-section`（`index.css:24744`）+ 小标题 `ref-settings-subhead`（`:25056-25063`，13px/600/大写）。
- 卡片：`ref-settings-agent-card`（`index.css:25259-25265`，`--void-radius-lg` + `1px solid var(--void-border-soft)` + `--void-bg-1` + `14px 16px` + `margin-bottom:28px`）、`ref-settings-agent-card-title`（14px/600）、`-desc`（12px、`--void-fg-3`、行高 1.45）（`:25334-25345`）。
- 字段：`ref-settings-field-row`（横向 label↔control）（`:24753-24759`）、`ref-settings-field`（纵向、margin-bottom 18px、12px、`--void-fg-2`）（`:24789-24796`）、`ref-settings-field-title`（14px/600/`--void-fg-0`）（`:24778`）、`ref-settings-field-desc`（12px/`--void-fg-3`）（`:24784`）、`ref-settings-field-hint`（11px/`--void-fg-2`）（`:24803-24808`）、`ref-settings-git-field`（横向 12px 行）（`:25348-25354`）。
- 示例卡片：`SettingsPreferencesSection` 复用 `ref-settings-section`/`ref-settings-agent-card`/`ref-settings-field`（`SettingsPreferencesSection.tsx:32-40`）。
- 控件：开关 `ref-settings-toggle`/`-knob`（`index.css:26402-26437`）；输入 `ref-settings-field input`（`:24833-24847`）；原生下拉 `select.ref-settings-native-select`（`:24864-24886`）。
- 复杂编辑器：抽屉式统一提交（快照初始化、取消丢弃、保存 loading），见 `SettingsCompactionThresholdsCard.tsx:50、61、127-144、190-261`。

### 3.4 校验、保存与反馈

- 校验归一在主进程目录层完成（`settingsValueGuardCore.ts`、`prepareSettingValue`），UI 侧仅局部钳制（如阈值卡 `min=1`）。
- 保存模型：多数面板只改 App 级 React state，**关闭设置页时** `persistSettings()` 一次性提交全量快照（`useSettingsPersistence.ts:194-318、347-362`）；部分域级 debounce（如语音 400ms，见 `external/DiscussionVoiceSection.tsx` 注释）。
- 失败反馈：仅 `console.error('Failed to persist settings:', e)`（`useSettingsPersistence.ts:355-361`），无用户可见 toast；个别卡片自带 `saving`/`loading`（`SettingsCompactionThresholdsCard.tsx:61`、`SettingsAccountPoolCard.tsx:76`、`SettingsAuxiliaryModelPolicyCard.tsx:53`）。
- **缺失**：设置页无 provenance/scope/默认恢复/已改计数/warning/全局搜索；`git grep` 在 settings UI 目录对 `provenance|defaultLabel|restoreDefault|resetToDefault|恢复默认|changedCount` 全部 0 命中。

### 3.5 已有但未接到设置 UI 的能力

| 能力 | 现有实现 | 是否进 UI |
|---|---|---|
| 分层来源判定 | `layeredSettingsCore.ts:156`、`settingsScopeTypes.ts:5` | 否 |
| 作用域写层 user/project/path | `settingsScopedStoreCore.ts:143`、`settingsScopedService.ts:150` | 否（RPC 支持 workspace，但 UI 只发 global 全量） |
| 默认值恢复 | `layeredSettingsCore.ts:187`（unset）、`settingsRpc` set 合并 | 否 |
| 非法值回退+告警 | `scopedSettingsResolveCore.ts:54`、`settingsValueGuardCore` | 否（仅主进程告警） |
| 环境变量说明 | catalog `env` 字段、`readSettingEnvValue` | 否 |
| 来源中文标签 | `scopedSettingsResolveCore.ts:16`、`ideCfgRenderCore.ts:6` | 否（仅 cfg 工具） |

---

## 4. 排版映射表

> 列：M# / OMP 设计 / 下游组件·类·令牌 / 差距 / 搬运设计。

| M# | OMP 设计（分区/密度/说明/危险） | 下游组件·类·令牌 | 差距 | 搬运设计 |
|---|---|---|---|---|
| M1 | 10 个分页 Tab + 末尾 plugins 页，页面有 label+lead（`settings-defs.ts:14-25`、`pages.ts:10-20`） | 16 个一级 nav + 每面板子 Tab（`SettingsPageContent.tsx:64-84`、`settingsTabGroup.tsx:34`） | 层级不同，无 lead 导语 | 保留 sidebar 一级导航；每个面板首行补 `ref-settings-lead`（新增类，12px/`--void-fg-3`）承载原 lead 语义 |
| M2 | `TAB_GROUPS` 显式分区顺序，heading 行插入（`settings-defs.ts:27-72`、`settings.tsx:397-410`） | `ref-settings-section` + `ref-settings-subhead` + `ref-settings-agent-card`（`index.css:24744、25056、25259`） | 有分区样式，无统一「分区顺序常量」，顺序靠人写 | 新增 `settingsSectionOrder.ts`（每面板有序分区常量），面板按常量渲染 `ref-settings-subhead` |
| M3 | 字段行 = label + hint + 控件（`settings.tsx:1133-1146`） | `ref-settings-field-row`/`field`/`field-title`/`field-desc`/`field-hint`（`index.css:24753-24808`） | 已有骨架；部分卡片用 `ref-settings-proxy-hint` 异体 | 抽 `<SettingsField label desc hint>` 统一字段组件，收敛异体 hint |
| M4 | 控件按类型自动选（switch/choice/number/text/multi/action）（`settings.tsx:1083-1131`） | 手写 `<button ref-settings-toggle>`、`VoidSelect`、原生 input（`SettingsPreferencesSection.tsx:38-46`、`index.css:26402`） | 无类型分发，控件各写各的 | 抽 `SettingsFieldControl`（bool→toggle、enum→VoidSelect、number→步进、string→input） |
| M5 | 已改标记 + 默认值标签 `changed/defaultLabel`（`settings.tsx:173-178、368-395`） | 无 | 完全缺失 | 字段行右侧加 `ref-settings-badge`「已改 · 默认 X」，由字段值与 `handle.default` 比较 |
| M6 | 每页已修改计数徽标（`settings.tsx:1064-1081`） | 无 | 完全缺失 | nav 行加计数徽标（复用 `ref-settings-nav-soon` 位置，改 `ref-settings-nav-badge`） |
| M7 | 高危设置 warning 字形 + 警告文案（`settings-defs.ts:86-92`、`session/settings.ts:331`） | 无专用类 | 完全缺失 | 新增 `ref-settings-field-warning`（`--void-danger`），字段上方显示 |
| M8 | env 覆盖说明后缀（`settings-ui.ts:49-55`） | catalog 有 `env`，UI 无 | 缺展示 | 字段 desc 后追加 `ref-settings-env-badge`（`$NAME`） |
| M9 | 来源层 provenance 展示（`settings.ts:69-70、1276-1284`） | 已有 `SettingLayer`/`SettingsValueSource`/`PROVENANCE_LABELS`（`layeredSettingsCore.ts:12`、`ideCfgRenderCore.ts:6`） | 后端有、UI 无 | 字段行加 `ref-settings-source`「来源：global/project/env…」，数据走新 RPC |
| M10 | 作用域写层（runtime/overlay/project/global），面板可 `unset` 回退（`registry.ts:784-864`） | `settingsRpc` scope=global/workspace + paths（`settingsRpc.ts:42-64、687-751`）；store `user/project/path`（`settingsScopedStoreCore.ts:143`） | 后端有，UI 固定 global 全量 | 字段级 scope 选择器 + 按 `writeScopedSetting` 写层 |
| M11 | 默认值恢复（空串/`unset` 即恢复）（`settings.tsx:995-1005`、`registry.ts:808-810`） | `unset` 能力有，UI 无 | 缺入口 | 字段行尾加「恢复默认」次级按钮，调 `settings:reset` 新 action |
| M12 | 实时校验：非法值回退默认并警告（`registry.ts:698-715`、`scopedSettingsResolveCore.ts:54`） | 已有 `is-error`/`--error` 样式（`index.css:34265、42305`） | UI 不接错误 | 保存/失焦时校验，错误写 `ref-settings-field-hint.is-error` |
| M13 | 保存即时写 + 面板状态真实（`settings.tsx:544-596`） | 关闭时全量快照 + 失败仅 console（`useSettingsPersistence.ts:194-318、355-361`） | 反馈弱、易误以为已存 | 增加保存状态条/toast，失败 `showTransientToast` |
| M14 | 全局设置搜索（fuzzy，按页分组，`settings.tsx:412-435、757-820`） | 无（`SettingsSearchPanel` 是搜索源配置，非设置搜索） | 完全缺失 | 新增 `ref-settings-search` 输入 + 跨面板 fuzzy 过滤 |
| M15 | 凭证掩码 `••••••••`（`settings.tsx:388-389`） | `credential` + `<redacted>`（`settingsRegistryCore.ts:176`），input 需 `type=password` 等效 | 基本对齐，缺统一 | 字段控件按 `credential` 渲染掩码 + 显示切换 |
| M16 | 多选 `ordered` 支持重排（`settings.tsx:1119-1129`） | 部分列表手写重排（如状态栏段未接入设置页） | 能力分散 | 抽 `SettingsMultiSelect`（ordered 时显示位置箭标） |

> 映射项合计 **16**。

---

## 5. 新可搬运候选

> 价值 P0/P1/P2/P3；工作量 S/M/L；风险 低/中/高；建议 立即/W1/次轮/延后/待决。

| C# | 能力 | 价值 | 工作量 | 风险 | 建议 | 落点 | 测试 |
|---|---|---|---|---|---|---|---|
| C1 | **provenance 来源展示**：字段显示「默认/用户/项目/路径/env」 | P1 | M | 低 | **立即** | 主进程新 `settings:resolveScoped` action（复用 `settingsScopedService.resolveScopedSettingEffect:134`）；渲染新 `ref-settings-source` | 解析默认/用户/项目/路径/env 五态；非法值回退 default；`settingsRpc.scoped` 既有测试不回归 |
| C2 | **scope 切换**：字段级写 user/project/path | P1 | M | 中 | W1 | 复用 `settingsScopedStoreCore.set:143`、`settingsScopedService.writeScopedSetting:150`；UI `ref-settings-scope` 选择器 | 写三层分别落盘；path 空 paths 报错；热重载生效；禁双写重复提交 |
| C3 | **默认值恢复** | P1 | S | 低 | **立即** | 新 `settings:reset` action 调 `layeredSettingsCore.unset:187`；字段尾「恢复默认」 | 恢复后回落默认/下层；env 仍生效时提示 |
| C4 | **已改计数 + 字段已改标记** | P2 | S | 低 | **立即** | 渲染侧比较 `handle.default`；nav `ref-settings-nav-badge` | 计数随保存更新；默认比较含数组/对象深比较 |
| C5 | **设置全局搜索**（fuzzy，按面板分组） | P2 | M | 低 | W1 | 新 `ref-settings-search` + 索引来自各面板字段元数据 | 命中/无命中/跨面板跳转；键盘上下 + Esc |
| C6 | **实时校验提示**（error + 回退说明） | P1 | M | 低 | **立即** | `settingsValueGuardCore` 复用；字段 `ref-settings-field-hint.is-error` | 非法 number/enum/array JSON 报错不落盘；合法即清错 |
| C7 | **风险 warning 提示** | P2 | S | 低 | **立即** | catalog 增可选 `warning` 字段；字段 `ref-settings-field-warning`（`--void-danger`） | 仅高危项显示；明暗双主题可读 |
| C8 | **env 覆盖提示** | P2 | S | 低 | **立即** | 目录 `env`/`readSettingEnvValue` 透传 RPC；字段 `ref-settings-env-badge` | 有 env 显示 `$NAME`；fallback 语义区分 |
| C9 | **保存反馈**（状态条/toast + loading 禁用） | P1 | S | 低 | **立即** | `useSettingsPersistence.persistSettings` 接入 `showTransientToast` + 保存中禁用关闭 | 成功/失败提示；连点不重复提交；卸载 flush 不丢 |
| C10 | **profile 切换**（多套 agent 目录） | P2 | L | 高 | 延后/待决 | 下游无 profile 概念，需新增配置根目录切换与重启语义 | profile 隔离读写；切 profile 不串数据；回退安全 |
| C11 | **分区顺序常量 + 目录驱动字段渲染** | P2 | L | 中 | 次轮 | 新 `settingsSectionOrder.ts` + `SettingsField` 组件族；逐步替换手写卡片 | 渲染顺序稳定；快照测试 |
| C12 | **多选有序重排组件** | P3 | M | 低 | 次轮 | `SettingsMultiSelect`（ordered） | 重排落库顺序；上下移动边界 |

> 新候选合计 **12**；建议立即 **7**（C1、C3、C4、C6、C7、C8、C9）。

---

## 6. 主题 / 组件落点

### 6.1 必须复用的共享类与令牌

- 面板/卡片/字段：`ref-settings-panel`（`index.css:22915`）、`ref-settings-section`（`:24744`）、`ref-settings-subhead`（`:25056`）、`ref-settings-agent-card`（`:25259`）、`ref-settings-agent-card-title/-desc`（`:25334-25345`）、`ref-settings-field`/`-row`/`-title`/`-desc`/`-hint`（`:24753-24808`）、`ref-settings-git-field`（`:25348`）。
- 令牌：颜色 `--void-bg-0/1/2`、`--void-fg-0/1/2/3`、`--void-border`/`--void-border-soft`（`index.css:83-99、153-169`）；圆角 `--void-radius-sm/md/lg/xl`（`:6-9`）；字号 `--void-font-size-xs/sm/md/lg`（`:12-15`）；字重 `--void-font-weight-*`（`:17-20`）。
- 间距沿用既有：卡片 `14px 16px`、`margin-bottom:28px`；字段 `gap:8px`、`margin-bottom:18px`；分区 `margin-top:32px`；标题间距不粘连（`index.css:24744-24808、25259-25265`）。

### 6.2 需新增（仅追加到 `features/yuna/styles/index.css`，全 `--void-*`）

| 新类 | 用途 | 令牌 |
|---|---|---|
| `ref-settings-lead` | 面板导语 | 12px `--void-fg-3`、行高 1.45 |
| `ref-settings-source` | 来源层徽标 | 11px `--void-fg-2` + `1px solid --void-border-soft` |
| `ref-settings-env-badge` | env 变量徽标 | 同上，等宽字体 |
| `ref-settings-nav-badge` | 已改计数 | 复用圆点/badge，`--void-accent` 类令牌 |
| `ref-settings-field-warning` | 风险提示 | `--void-danger`（若缺则先补令牌） |
| `ref-settings-badge` | 已改/default 标签 | 11px `--void-fg-3` |
| `ref-settings-search` | 设置搜索输入 | 复用 `ref-settings-native-select` 尺寸/边框令牌 |
| `ref-settings-field-hint.is-error` 复用 | 校验错误 | 已有 `is-error`/`--error`（`index.css:34265、42305`），统一到 `--void-danger` |

### 6.3 令牌违规整改（搬运时一并做）

- `.ref-settings-toggle.is-on { background: #22c55e }`（`index.css:26416`）→ 改 `var(--void-accent)` 或在 `Color.ts` 定义后引用。
- `.ref-settings-toggle-knob { background: #fff }`（`index.css:26429`）→ 改 `var(--void-bg-0)`/新增 knob 令牌。
- 发现更多硬编码时按同一规则收敛（`AGENTS.md`：禁止硬编码颜色）。

### 6.4 组件落点（每文件 ≤250 行，单职责）

- 主进程：`src/main/utils/aiRuntime/ide/settings/` 下新增 `settingsUiMetaCore.ts`（provenance/scope/env/reset 的 RPC 组装），复用 `settingsScopedService.ts`/`layeredSettingsCore.ts`，不新造分层逻辑。
- 渲染层：`components/settings/components/` 新增 `SettingsField.tsx`、`SettingsFieldControl.tsx`、`SettingsSourceBadge.tsx`、`SettingsScopeSelector.tsx`、`SettingsSearch.tsx`；`settings/` 下新增 `settingsSectionOrder.ts` 与 `useSettingsScopeMeta.ts`。
- 保存反馈：`hooks/useSettingsPersistence.ts` 接入 toast 与状态；不改变全量快照提交语义（避免域写分叉）。

---

## 7. 风险与待决

| # | 类型 | 说明 | 处置 |
|---|---|---|---|
| R1 | 风险（高） | 下游 UI 用「关闭时全量快照」保存，而 provenance/scope 需要按字段读写；若把全量快照与 scoped 写混用会造成层漂移 | C1/C2 只走 scoped service 写单字段，全量保存保留为兼容路径；两者互斥校验 |
| R2 | 风险（中） | `settingsRpc` 的 workspace 写入按 identity 身份键落覆盖层（`settingsRpc.ts:687-744`），editor 窗口无 identity 会被拒（`no-workspace`） | 字段级 scope 需先确认当前窗口有 workspace identity，否则禁用 project/path 选项 |
| R3 | 风险（中） | 字段级 save 直写会绕过现有域 debounce，可能触发多窗口广播抖动 | 复用 `broadcastSettingsDomainsChanged` 的域版本；前端做提交节流/进行中禁用 |
| R4 | 风险（中） | 现有开关样式硬编码颜色（`index.css:26416-26429`），新增主题一致性验收会红 | 搬运时先整改令牌，明暗双主题实机核对 |
| R5 | 风险（低） | 下游目录与 UI 无绑定，字段元数据（label/description/warning）散在 i18n 与手写 JSX | C7/C8 先在少数面板试点，再逐步抽字段组件（C11） |
| R6 | 待决 | profile 切换下游无对应架构，是否引入「配置根目录 profile」未定 | C10 延后；需 Sir 决策（是否连同重启语义） |
| R7 | 待决 | scope 默认写层（global vs project）产品口径未定；路径作用域 paths 选择交互未定 | C2 先做 user/project 两层，path 后置 |
| U1 | 未确认 | 上游对「数字型无 options」的设置有意隐藏（`settings-defs.ts:229-233`）；下游 108 条目录中哪些数字设置缺 options/步进而无法进入统一控件，尚未逐条核对 | 落地 C11 前盘点数字设置，缺 UI 的补步进定义或显式标注 config-only |
| U2 | 未确认 | 下游 `settingsScopedService` 与 `settingsRpc scope=workspace` 是否在运行期共享同一 workspace 运行态（`main.ts:1465` 有动态加载，未见二者直接互调证据） | 实现前加 trace 确认，避免双套内存快照 |
| U3 | 未确认 | 上游 `settings.tsx` 中 `getSettingsForTab` 的 `entries` 是否已含 env 注记（`settings-ui.ts:68-73` 追加，但 `settings.tsx:400` 读的是 `settings.entries`）——两种入口是否同源需复核 | 搬运 env 徽标时以运行期 entries 实测 |

---

## 8. 结论

1. 上游排版的可搬运核心不是「复制 667 个设置」，而是 **schema 驱动 UI 的六件横切能力**：来源(provenance)、作用域(scope)、默认恢复、已改计数、风险/校验提示、全局搜索；这些恰好是下游「主进程已有、UI 缺失」的部分。
2. 下游主进程（`layeredSettingsCore`/`settingsScopeTypes`/`settingsScopedStoreCore`/`settingsScopedService`/`settingsRpc`）已具备分层、作用域、校验、env、来源标签，**实现重点是接线与展示，不是重建分层体系**。
3. 排版落点应严格复用 `ref-settings-*` 共享类与 `--void-*` 令牌；新增类只追加到 `features/yuna/styles/index.css`；顺带整改既有开关硬编码颜色。
4. 建议先落 **7 项立即候选**（C1/C3/C4/C6/C7/C8/C9），再把 C2（scope 切换）与 C5（搜索）排入 W1；C10（profile）与 C11（目录驱动）延后，待 Sir 拍板产品口径。
5. 本次只读、只写本文件，未改任何业务代码、未提交、未触碰上游。
