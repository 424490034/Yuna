# 第十二期 G5 UI/提示词/交付/Rust 遗漏扫描（新增候选）

> 上游：`D:\code\oh-my-pi` HEAD `ec6b512c22`（v19.5.1+34），区间 `2c974c4c29..HEAD`；
> 下游：`D:\code\me\yuan-platform` 分支 `vite`（交付目标 v19.5.1，tag 后仅登记）。
> 职责：**只读**扫描；不重复 `70-第十二期OMP同步清单.md` §2/§3 已登记项，只找**新增候选**；唯一写入本文件。
> 扫描范围：`packages/tui/**`、`coding-agent/src/{ui,cli,prompts}/**`、`site/**`（参考）、`crates/natives/**` 及其余 crates、`packages/natives/**`、`scripts/**`、`sdk/**`、`python/**`、`bazel/infra/nix/patches/.github`。
> 下游 UI 只落 `src/renderer/packages/ide/src/features/yuna/**`；UI 候选一律标注「结构照上游 / 视觉照 yuna」。
> 证据口径：`up:` 指上游 `D:\code\oh-my-pi`，`down:` 指下游；状态 = 具备 / 部分 / 缺失 / N-A。
> 分级：P1 高级价值；P2 重要/可选；P3 记录/延后；N-A 架构/产品不适用。日期：2026-12-12。

---

## 1. 概览

- 上游范围量级（区间内，非 merge 亦计入）：`packages/tui` 121 提交、`coding-agent/src/ui` 239、`cli` 84、`prompts` 119、`crates/**` 249、`packages/natives` 180、`scripts` 14、`sdk` 18、`python` 3。
- 已读变更日志：`packages/tui/CHANGELOG.md`（19.4.2～19.5.1 + Unreleased）、`packages/natives/CHANGELOG.md`（同区间）、`packages/coding-agent/CHANGELOG.md`（取 UI/CLI/prompt 条目）。TUI 条目基本为终端渲染/输入/图像协议，整体 N-A；个别可作 UI 参考。
- 下游判定方式：`git` 变更面 + `grep` 下游对应文件/概念（rewind/tree、asyncJobs、usage、step summaries、composer mention、foreign session、composer slash、连接线/重试、ask 表单、状态栏、prompt 资源、install/update 签名等）。
- **统计：P1=1 / P2=9 / P3=7 / N-A=8**。Top10 详见 §3。
- 高价值缺口集中在四处：①会话分叉树与 rewind/resume 的**图形化 UI**（下游仅列表回退）；②Jobs 工作行/任务面板**未深化**（下游仅右侧任务面板）；③用量/计划视图与 step summaries 两套**信息呈现**缺失；④AGY 会话导入、内联 slash、模型提及速度后缀等**交互入口**缺失。

---

## 2. 新增候选表

| ID | 优先级 | 候选 | 关键提交 | 上游落点（up:） | 下游现状（down:） | 建议落点 |
|---|---|---|---|---|---|---|
| G5-01 | **P1** | **会话分叉树 / rewind / resume 图形化 UI**：lane graph、fork graph、分支计数、按项回退（消息/thinking/答复/工具调用）、分支并排比较、可点击地图、Alt+B 切换、打开时定位最新项 | `b818e438b8` `dbafb047bc` `31c194f115` `5994f3c3da` `3ecbec1816` `6d49659f2f` `ba90fc9fbe` | `up:packages/coding-agent/src/ui/overlays/pickers/{rewind-selector,tree-selector,session-selector,session-graph}.tsx`、`up:.../src/session/conversation-tree.ts`、`up:.../src/ui/styles/pickers/fork-graph.ts` | **部分**：`down:.../components/panel/RewindPanel.tsx` + `down:.../hooks/useRewindSession.ts` 仅文本列表回退；无树/分叉图/分支比较；`AgentChatPanel.tsx:3731` 挂载列表浮层 | `features/yuna/components/panel/`（新增会话图组件）＋ `utils/` 图布局；结构照上游，视觉照 yuna（`--void-*`） |
| G5-02 | **P2** | **Jobs 工作行/任务面板深化**：working row 下任务树、日志跟随（重定向文件/管道、pin/Follow live）、右键任务菜单（详情/单独取消）、当前执行 shell step、后台任务文件变更、`/jobs` | `89db7098c3` `14d0aa74c4` `70b843c766` `e22706dcb2` `4d979471d4` `c92e29ece1` | `up:.../src/ui/dock/jobs.tsx`、`up:.../src/ui/overlays/pickers/jobs-panel.tsx`、`up:.../src/ui/tools/wait.tsx`、`up:.../src/modes/tray.ts` | **部分**：`down:.../components/asyncJobs/AsyncJobsPanel.tsx`、`hooks/useAsyncJobs.ts`、`apis/asyncJobs.ts` 有列表/取消/输出尾，但无 working row 树、无日志跟随、无文件变更 | `features/yuna/components/asyncJobs/**` + 会话内工作行；结构照上游，视觉照 yuna |
| G5-03 | **P2** | **用量/计划视图**：Google AI Ultra 月度总配额 + 每模型份额、设置页显示 plan limit 并拒绝超限、max-in-flight 编辑器、模型中心 frontier 图、retry-after 计入 account usage、状态栏账户总量 | `7d68550689` `c8e1540739` `8c435cc0ec` `f4a34df992` `c625f6a744` `26142f6313` | `up:.../src/ui/overlays/panels/usage-dashboard.tsx`、`up:.../src/ui/overlays/settings/provider-limits.tsx`、`up:.../src/ui/overlays/pickers/model-hub.tsx`、`up:.../src/modes/view-model/overlays/model-frontier.ts` | **部分**：`down:.../components/settings/SettingsUsageStatsPanel.tsx`、`models/modelsPanel.helpers.ts`（OAuth remaining/credits）已有；无 plan limit 编辑器、无 per-model 份额、无 frontier 图 | `features/yuna/components/settings/**` + `menus/**`；结构照上游，视觉照 yuna |
| G5-04 | **P2** | **Step summaries**：`display.stepSummaries` 以 tiny 角色把每次工具步写成一行英文说明，置于 usage 行上方；跨视图/侧请求一致 | `fc4ec4b3cf` `7c8ee1e8fa` `624ed6ed6e` `0698c19819` | `up:.../src/ui/overlays/panels/usage-row.tsx`、`up:.../src/utils/caption.ts`、`up:.../src/session/usage-display.ts` | **缺失**：`down:.../components/panel/AgentChatUsageBar.tsx` 仅 token/用量；`agentChatSegments.ts` 无 caption 概念；grep `stepSummaries|caption` 无命中 | 段模型加 `caption` 字段 + usage 行渲染 + 侧请求（tiny 角色）；结构照上游，视觉照 yuna |
| G5-05 | **P2** | **模型提及速度后缀**：`@model[:effort][:speed]`（顺序可换），fast=priority / ultrafast / slow=flex / std=none；模型不支持的速度保持字面；补全在 effort 后提供 speed、反向亦然；tagged tier 优先于 task 覆盖 | `202325521c` | `up:.../src/session/model-mention-syntax.ts`、`up:.../src/autocomplete/model-mention.ts`、`up:.../src/config/service-tier.ts`、`up:.../src/prompts/agents/model-mention.md` | **部分/缺失**：`down:.../utils/composerAtMention.ts`、`utils/composerSegments.ts`、`hooks/useComposerAtMention.ts:1081` 仅 `@model:<selector>`；无 effort/speed 后缀 | composer 提及解析/chip/复制 wire；结构照上游，视觉照 yuna（注意与 T09 的 `/fast` 命令项去重，见 §5） |
| G5-06 | **P2** | **Antigravity（agy）会话导入**：`omp --from-agy` / `/resume @agy`，导入 prompt/reply/thinking/工具调用与结果/图片/压缩记录/模型与 effort；导入工具转 OMP 原生卡；导入计划转 todo | `24249f543f` `c155733867` | `up:.../src/session/agy-session-store.ts`（+829）、`up:.../src/session/foreign-session-import.ts`、`up:.../src/cli/args.ts` | **缺失**：`down:src/main/utils/aiRuntime/ide/session/foreignSessionImportCore.ts:50` 仅 `claude`/`codex`；`foreignSessionDiscoveryService.ts` 无 agy；UI `SettingsSessionTransferPanel.tsx` 只列 Claud/Codex | `src/main/.../session/foreignSessionAgy*` + 会话迁移面板来源项；源侧计划需确认持久化位置 |
| G5-07 | **P2** | **Composer 内联 slash / subcommand**：不发送草稿即可 Enter 执行选中命令、Tab 补全命令名或运行高亮子命令；命令 popup 与指示器无冗余 | `cc70b2496d` `581c521189` | `up:.../src/ui/composer/{composer.tsx,autocomplete.ts,atom-doc.ts}`、`up:.../src/autocomplete/autocomplete.ts`、`up:.../src/modes/controllers/input-controller.ts` | **部分**：`down:.../components/panel/AgentChatPanel.tsx:1165` 有 slash 菜单键位；`UserMessageRich.tsx:45` 仅有只读 inline slash chip；无「Enter 执行当前命令且不发送草稿」「Tab 运行子命令」 | composer 键位层 + slash overlay；结构照上游，视觉照 yuna |
| G5-08 | **P2** | **流式连接线 / 静默与重试状态**：pending 回复的连接线、20s 无进度状态说明（等待响应/重试倒计时/首事件）、orbit spinner、恢复后收起连接线、静默提示保留 | `ecb68eb148` `33f7a57cdb` `c776c5ba0b` `3c2c449fc7` `5089ee65d1` | `up:.../src/modes/controllers/event-controller.ts`、`up:.../src/ui/transcript`（连接线/计数）、`up:.../src/ui/composer`（状态指示） | **部分**：`down:.../components/panel/ComposerRetryStatusBar.tsx` 有重试倒计时；`AgentChatAcpStatusCard.tsx` 有连接状态卡；无连接线、无 20s 静默分级、无 orbit spinner | 流式状态层（沿用 IPC 事件，勿新增 SSE）；结构照上游，视觉照 yuna |
| G5-09 | **P2** | **Prompt 资产更新（工具说明/行为约束）**：browser 提示词精简重组（296→98 行）、computer secure-input 一次性提醒措辞、hashline 失败上下文可重试提示 | `cf08d309a5` `89fbe67ea2` `1da29c0d4f` `1c1d2f3ed8` `1f05c15806` | `up:packages/coding-agent/src/prompts/tools/browser.md`、`up:.../prompts/tools/computer-secure-input-held.md`、`up:.../src/edit/*` | **部分**：`down:resources/builtin-prompts/tool/browser.md`（v7、约 11KB）与 `tool/computer.md` 为旧版；无 secure-input 专门提示文件；hashline 告警已有但缺「失败上下文」 | `resources/builtin-prompts/**` + `prompt-source/**` 同步（脱敏改写，禁止溯源注释）；无 UI |
| G5-10 | **P2** | **交付签名链**：CI 签名 build manifest、update 前验签（大小/校验和取自清单，未签名拒绝）、install/WebKit 安装脚本验签 + 版本下限为首个签名版、Authenticode/云 KMS 签名流水 | `644feb5a4b` `6d4e1d183f` `8699fbb670` `1cf6618f45` `1bfb216e71` | `up:.../src/cli/build-manifest.ts`、`build-service.ts`、`update-cli.ts`、`up:scripts/{ci-build-upload,ci-update-brew-formula,codesign,esigner,release}.ts`、`up:scripts/install.{sh,ps1}` | **部分/架构不同**：下游 electron-builder + `electron-updater`（`src/main/utils/openclaw/updater/index.ts`），无 manifest 签名校验；`scripts/verify-desktop-install.ts` 仅安装后验 Authenticode；无 install.sh/ps1 | 更新服务增加「制品清单签名 + 校验和」校验；Electron 安装器签名沿用现有；需先取产品决策 |
| G5-11 | P3 | **Ask 表单增强**：模型写作时流式渲染到对话、图片 chip（可移动/删除）、卡片 note / skip / 回看上张、导航点 hover 预览与点击跳转、SVG 渐变/裁剪/滤镜 | `bd542d4521` `c33d59ada6` `7acf3fe434` `545f49d384` `5d5c7042f0` | `up:.../src/ui/forms/html-form/**`、`up:.../src/ui/tools/ask.tsx`、`up:.../src/ui/overlays/panels/ask-dialog.tsx` | **部分**：`down:.../components/panel/AskForm*.tsx` 有基础表单；无流式渲染、图片 chip、note/revisit、导航点预览 | `components/panel/AskForm*`；结构照上游，视觉照 yuna |
| G5-12 | P3 | **选择器/状态栏细节**：未定价 Cursor 模型显示「价格未知」而非 free；状态栏路径 `truncate:end`；`cache_hit` 仅主代理口径；`/modelpreset` 打开即定位活跃预设并随输入过滤；已打开设置菜单输入过滤 | `5de6928763` `ca7ef171f0` `502d0ae65c` `42af5c2d8f` `0c0f19b591` `856b5a8f97` | `up:.../src/ui/...`、`up:.../src/modes/controllers/**` | **部分**：`down:.../menus/ModelPickerDropdown.tsx` 无 pricing unknown；状态栏/菜单过滤部分具备 | `menus/**`、`utils/**`；结构照上游，视觉照 yuna |
| G5-13 | P3 | **Plan review 注释光标**：注释行固定在光标所在计划行，滚动/缩放/外部编辑/翻页/游标下移时正确复位，末行可达 | `bb5a1847c4` `caa3d06eaf` 等 9 提交 | `up:.../src/ui`（plan review 组件） | **部分**：`down:.../components/panel/PlanReviewPanel.tsx` 有审阅面板；注释游标细节未见 | `PlanReviewPanel.tsx`；结构照上游，视觉照 yuna |
| G5-14 | P3 | **图片与文件卡展示**：流式图片按最终尺寸出现、连续图片并排；多文件 edit/read 头部列出文件名；read 组行 hover 预览图片；file-change 卡按 bash/eval 调用限数量与大小 | `ec1b606acb` `83b073bb86` `0ed522c6df` `e9065cce22` | `up:.../src/ui/transcript/**` | **部分**：`down:.../components/panel/media/**`、`UserMessageRich.tsx` 支持附件；无流式定尺/并排、多文件头、hover 预览 | `transcript` 组件；结构照上游，视觉照 yuna |
| G5-15 | P3 | **会话导入选择器体验**：默认当前目录、Tab 切全项目；Codex `.jsonl.zst`；导入时的注入上下文/通知不显示为用户 prompt；Claude `!` 命令显示为 bash 卡 | `c155733867` `24249f543f` | `up:.../src/session/foreign-session-*`、`up:.../src/cli/session-picker.tsx` | **部分**：`down:.../SettingsSessionTransferPanel.tsx` + `foreignSession*Core.ts` 有导入；无默认目录/Tab 全项目/.zst | 会话迁移面板；结构照上游，视觉照 yuna |
| G5-16 | P3 | **Prompt 资产细节**：pragmatic 人设收紧（先给结论/报告简短/去情绪化）；custom SYSTEM.md 与追加段空行分隔；恢复 python 编辑规则并移除 `encourageEdits`；shipped prompt 事实纠错 | `5050b1d8a9` `3070a42c7b` `151440c550` `f169aa2e72` | `up:.../src/prompts/system/personalities/pragmatic.md`、`up:.../prompts/system/custom-system-prompt.md`、`up:.../src/prompts/**` | **部分**：`down:resources/builtin-prompts/persona/pragmatic.md`（v3 旧文）；`down:src/main/.../chat/ideChatService.ts:6240` 仅 `APPEND_SYSTEM.md`，无 custom SYSTEM.md 分隔语义；未见 `encourageEdits` | 资源与 prompt 组装；无 UI |
| G5-17 | P3 | **后台任务/工具卡收尾健壮性**：取消/历史/被驱逐任务停止 spinner 与 live 时钟；后台任务完成投递与通知；wait 结果不保存 live bash 控件 | `9869b815cb` `b2cb220842` `a0db9466f9` `bfe1f9749e` | `up:.../src/ui/transcript/**`、`up:.../src/tools/details/wait.ts` | **部分**：`down:.../components/asyncJobs/**` 有取消与状态；卡收尾细节未见 | 状态收尾层；结构照上游，视觉照 yuna |

> N-A 明细见 §4。表中 P3 均为记录项，不进入本轮实现。

---

## 3. 重点项详述（Top10）

### G5-01 会话分叉树 / rewind / resume 图形化 UI（P1）
- **上游行为**：`/tree`（条目列表 + Branches lane 图）、`/rewind`（按项分页、分支计数、分支并排比较、可点击地图、Esc Esc 打开定位最新项）、`/resume`（折叠 fork family 并显示分叉图，点击选中、双击恢复）；重写后分支在离开处闭合，超宽图以 `…` 展示选中附近的分支。结构核心在 `conversation-tree.ts`，样式在 `fork-graph.ts`。
- **下游现状**：`down:RewindPanel.tsx` 是单一文本列表，`useRewindSession.ts` 只发 `thread:rewind`；`agentChatSegments`/`AgentChatPanel` 无会话树/分叉投影。T01 已登记的是**行为语义**（in-place move、会话树数据结构、非 fork notice），不是本 UI。
- **落点与验收**：新增 `components/panel/sessionGraph/**`（lane/fork 布局与点击）+ `utils/sessionGraphLayout.ts`；重写/分支来源接现有线程数据；暗/亮主题与 1024 宽窄屏均核对节点不重叠、连线不粘连；键盘 Alt+B/方向键与鼠标行为对齐上游。**结构照上游 / 视觉照 yuna**。

### G5-02 Jobs 工作行/任务面板深化（P2）
- **上游行为**：运行中/排队 job 以树形线挂在 working row 下（按父代理嵌套、父已结束保留暗占位）；右键看详情/单独取消；jobs sheet 跟随重定向文件或管道日志（可 pin、Follow live 切回）；wait 控制台显示当前执行 shell step（或最后完成 step）；后台 bash/eval 的文件变更也显示在卡上。
- **下游现状**：`AsyncJobsPanel` 有运行/结算/输出尾/取消，但入口只在侧栏或抽屉；无工作行、无日志跟随、无 file-change；`chatRpc` 已有 job 快照/取消 RPC 可复用。
- **落点**：在现有 job 快照增加 `outputSource{kind,path}` 与 file-change 摘要；UI 侧新增 working row 子树与右键菜单；日志跟随走 IPC 推送/快照刷新，禁止新增常驻 HTTP 流。**结构照上游 / 视觉照 yuna**。

### G5-03 用量/计划视图（P2）
- **上游行为**：`omp usage`/`/usage` 显示一份 AI Ultra 月度总配额、下方列每模型份额，状态栏显示账户总量；Max In-Flight 设置编辑器显示 provider plan limit、拒绝超限、清空输入仍保留 plan limit；模型中心侧栏 frontier 散点（剔除 TEE/Vertex 重复路由）；retry-after 配额阻断计入账户用量。
- **下游现状**：`SettingsUsageStatsPanel` 与 `modelsPanel.helpers.ts` 已有 OAuth 剩余/credits 展示；无 plan limit、无 per-model 份额、无 frontier 图；provider 并发设置在 `SettingsAgentBehaviorPanel`，与 plan 上限未联动。
- **落点**：设置模型页增加 plan limit 只读展示与校验；usage 面板拆总额/份额；frontier 图若做需先接模型 intelligence/speed 数据（缺失则列表降级）。**结构照上游 / 视觉照 yuna**。

### G5-04 Step summaries（P2）
- **上游行为**：`display.stepSummaries` 开启后，每次工具调用步由 `tiny` 角色根据步文本/工具调用/结果生成一行英文摘要，置于 usage 行上方；跨视图与侧请求口径一致，避免重复生成。
- **下游现状**：`AgentChatUsageBar.tsx` 只有 token 用量；段模型无 caption；`grep stepSummaries|caption` 在 yuna 无命中。
- **落点**：在主进程消息准备阶段用 tiny 角色生成并随流式事件下发（缓存按 step 幂等）；UI 加一行描述与 loading/失败降级；侧请求不得阻塞主流。**结构照上游 / 视觉照 yuna**。

### G5-05 模型提及速度后缀（P2）
- **上游行为**：`^model[:effort][:speed]`（两种顺序均可），`fast=priority`、`ultrafast`、`slow=flex`、`std=none`；模型不支持的 speed 保持字面；补全在 effort 后提供 speed，反之亦然；tagged tier 优先于 `task.agentServiceTierOverrides`；子代理选择器丢弃 speed 后缀。
- **下游现状**：`@model:<selector>` 已是 composer chip/wire，但只到 selector；无 effort/speed 后缀解析与补全。
- **落点**：扩展 `composerAtMention`/`composerSegments`/`useComposerAtMention`；wire 归一化在主进程；不支持速度时保持字面并给 composer 提示。**与 T09 P2「/fast /ultrafast 档位提示」是并列关系**（命令 vs 提及语法），见 §5。**结构照上游 / 视觉照 yuna**。

### G5-06 Antigravity 会话导入（P2）
- **上游行为**：`--from-agy` 或 `/resume @agy` 导入 agy 对话：prompt/reply/thinking/带结果工具调用/图片/agy 压缩记录/模型与 effort；导入工具渲染为原生工具卡，计划变 todo；`.zst` Codex 会话也可导入。
- **下游现状**：`foreignSessionImportCore.ts` 仅 claude/codex；会话迁移面板只列这两类；下游已有 Antigravity CLI 启动/配置，但无会话目录解析。
- **落点**：新增 `foreignSessionAgy*Core.ts`（路径发现、JSON 解析、工具映射、标题/辅助会话过滤），接入 `foreignSessionDiscoveryService` 与迁移面板来源；注意脱敏与 `127.0.0.1` 规则。**无 UI 结构改造，仅来源项 + 导入卡**。

### G5-07 Composer 内联 slash / subcommand（P2）
- **上游行为**：不发送草稿即可 Enter 执行选中命令；Tab 补全命令名或运行高亮子命令；命令与子命令在 composer 内联（不再弹独立历史浮层）；取消键与输入优先于导航键。
- **下游现状**：`AgentChatPanel.tsx:1165` 有 `slashCommandKeyDown`，`UserMessageRich.tsx:45` 有只读 inline slash chip，但 composer 行为仍以“发送”为主，未实现“未发送草稿执行”。
- **落点**：composer 键位分流 + slash overlay API 扩展；执行后不清空草稿（或按上游语义恢复）；**结构照上游 / 视觉照 yuna**。

### G5-08 流式连接线 / 静默与重试状态（P2）
- **上游行为**：pending 回复出现连接线，恢复后收起；20s 无进度显示“等待响应/重试倒计时/等待首事件/多久无数据”，可展开诊断；使用 orbit spinner；切换代理时连接线跟随；静默提示在回复后仍保留。
- **下游现状**：`ComposerRetryStatusBar.tsx` 有重试倒计时，`AgentChatAcpStatusCard.tsx` 有 ACP 连接卡；无连接线/20s 分级/orbit spinner。T08 已登记的是 wire 状态与异步 observe-only，不是此 UI。
- **落点**：基于现有流式事件在会话区渲染连接线/状态条；事件走 IPC（禁止 SSE）；**结构照上游 / 视觉照 yuna**。

### G5-09 Prompt 资产更新（P2）
- **上游行为**：browser 提示词大幅精简重组（HTTP/等待/动作/错误处理分区更清晰）；computer secure-input 用一条自包含提醒、每次变化说一次；hashline 失败给可立即重试的上下文。
- **下游现状**：`resources/builtin-prompts/tool/browser.md` 为版本 7 旧文（约 11KB），`tool/computer.md` 亦旧；hashline 告警在 `hashlineEditWarningsCore.ts` 已有，但失败上下文未对齐。
- **落点**：按下游 frontmatter 资源格式重写同步（脱敏、去溯源、禁止厂商/内部标识）；不直搬内部命名。**无 UI**。

### G5-10 交付签名链（P2）
- **上游行为**：CI 为构建产物生成并签名 build manifest；`omp update`/自动更新只安装清单验签通过的构建，大小/校验和取自清单，无清单拒绝；`--force` 不降级；install.sh/ps1 与 WebKit 安装验签并使用清单校验和；版本下限设为首个签名版；发布产物 Authenticode 签名、签名服务迁到云 KMS。
- **下游现状**：Electron + `electron-updater`，`scripts/verify-desktop-install.ts` 安装后验 Authenticode/codesign；无更新前 manifest 验签，无 install 脚本。
- **落点**：为更新服务增加“清单签名 + sha512 + 版本下限”校验（复用现有 code signing 密钥体系）；属安全加固，涉及发布流程需 Sir 决策。**不影响 UI**。

---

## 4. N/A 与排除

| 范围 | 说明 | 结论 |
|---|---|---|
| `packages/tui/**` + `site/**` | 全量为终端 TUI（Tern/Rex 原生 surface、SIXEL/Kitty/iTerm2 图像、DEC 1007、Windows console 输入、fullscreen、visibleWidth、JSON 紧凑视图、`TERN_TSP=0`、`presentNow/coverInline`、native stylesheet）；`site` 为官方文档站 mdx/tape；下游为 Electron GUI | **N-A**；仅 JSON 紧凑视图可作未来 UI 参考，本轮不列候选（`site` T09 已登记） |
| `sdk/{rust,go,python}/omp-rpc` + `python/robomp` | 发布型 RPC SDK 与 PR 机器人；下游自有 nodeServer/IPC | **N-A**（T10 已定） |
| CLI `omp spot` / `render-system` / `wm-bench` / `size-bench` / `--skill` / `--session-id` / `--output-schema` | headless/TUI/终端工具；下游为 IDE GUI | **N-A**（`--output-schema` T09 已登记） |
| `nix/**`、`bazel/`、`infra/`、`patches/**`、`.github/ci.yml` | 下游非 Nix/Bazel；CI 平台不同 | **N-A**（T10 P3 已记录） |
| Homebrew 升级保留/清理 kegs | 下游无 Homebrew 分发 | **N-A** |
| native addon Authenticode 签名 + 缓存回收 | 下游 `.node` 随 Electron 包分发，无按用户解压缓存 | **N-A**；仅交付包签名（G5-10）相关 |
| Desktop computer natives（`OpenedApplication.inFrontOf`、macOS `focusedWindow`/`inFrontOf`、Wayland/WPF/X11 拖拽与滚动修复、`displayCount?`） | 下游 computer 为 `ide/computer/localToolRuntime` 自研实现（T10 P2-4），不经 worker natives desktop 面 | **N-A**（T10 已定；个别语义可作未来自研参考） |
| `crates/{shell,edit,web,ast,iso,vfs}` 内部逻辑 + `ShellRunResult.outputIncomplete` / `ShellDeadline` / `stageFiles` 锁等待 / `hasSeccompTracking` | worker 内嵌实现与内部 API 语义，下游不直接调用；随 natives 同步 | **N-A**（T10 已定；仅记录随 worker 版本带入） |

---

## 5. 与 70 号去重说明

- **G5-01 vs T01（rewind/branch/tree）**：T01 §3 登记的是“统一为 in-place move + 会话树 + 多级切片 + notice 非 fork”的**行为与数据语义**；本项是其**图形化呈现**（lane/fork 图、分支比较、按项回退、可点击地图），T09 未覆盖，属新增 UI 面。
- **G5-02 vs T02/T08**：70 号 T02 只登记 bash 移除 `async` 与后台 job 语义（P0-04），T08 登记异步 observe-only/retry step；本项是 **jobs 的 UI 呈现与日志跟随**，未在 §2/§3 出现。
- **G5-03 vs T04/T06**：T04 登记 plan-cap 凭证 lane（CoralBricks one-at-a-time、slot broker），T06 登记 catalog 的 plan-cap/分发档位；本项是 **usage/plan 的 UI 展示与编辑校验**（per-model 份额、plan limit、frontier 图），去重后保留。
- **G5-05 vs T09 P2（`/fast` `/ultrafast`）**：T09 是**命令档位提示**；本项是 **`@model` 提及语法中的 speed 后缀**（含补全与 task 覆盖优先级），两者互补。
- **G5-09 / G5-16 vs T09 4.2.2（prompt persistent/attachment）**：T09 只登记 persistent-thinking/audio/video attachment 模板；本项是 browser/computer/编辑规则的**提示词质量与行为约束**及人格/SYSTEM.md 细节，不重复。
- **G5-10 vs T10 P0-14/P3（staging/scripts）**：T10 是 natives 双构建与 staging 校验；本项是**发布制品签名/更新验签链**，T10 仅在 P3 泛提 codesign/release，未登记 manifest 验签。
- **G5-06 / G5-15 vs T01/T10**：T01 是 agent 核心；T10 N-A 仅 sdk/python；会话导入（尤其 AGY）未在两处登记。
- **已确认不重复并排除**：`@mcp:`→`@int:`（70 §5.1）、`disabledExtensions` 累积（§5.1）、bash async/reap（P0-04）、扩展 widget 会话作用域（§5.1）、thinking 合并/持久图标/媒体回放（T09）、`/tan`（T09）、figure 配色（T09）、`--output-schema`（T09）、vcs log/tree（T10）、Windows Chromium 进程（T10）、`applyBinaryPatch`/`killProcessFamily`/`PipeStreamInfo`/`editDiffPreview`（T10）、`display.stepSummaries` 的**设置项本身**未在 §2/§3 出现（T08 只登记 wire 状态）。
- **post-tag 边界**：`v19.5.1` 之后 34 提交按 70 号 §6 只登记；其中 `efd53c27ef`（shake 写回参数）已判 P0-09 不再复制、`70a428cdf5`/`54d82c8356`/`8c8946df74`/`16512f6629`/`648dff05c0` 归 T09，本轮不重复。

---

## 6. 建议摘要

- **优先（P1）**：G5-01 会话分叉树/rewind/resume 图形化 UI——下游最大体验缺口，且 T01 已完成数据语义，UI 投影可独立推进。
- **次优先（P2，按性价比）**：
  1. **G5-02 Jobs 深化**：复用现有 job RPC，收益直观（工作行、日志跟随、单独取消）。
  2. **G5-04 Step summaries**：一段侧请求 + 一行 UI，显著提升长工具链可读性。
  3. **G5-05 提及速度后缀**：composer 内小而完整，补齐 `@model` 与 `/fast` 的能力缝隙。
  4. **G5-06 AGY 导入**：补齐第三家会话导入，路径清晰但需 agy 存储实测。
  5. **G5-07 内联 slash**：交互收益高，需谨慎处理 draft 恢复与键位冲突。
  6. **G5-03 用量/计划视图**：产品价值高，frontier 图依赖模型评分数据，可分两步。
  7. **G5-08 连接线/静默状态**、**G5-09 Prompt 资产**：中低成本，可与近期 UI 迭代合并。
  8. **G5-10 交付签名链**：安全加固，需先决策是否调整更新链路。
- **记录（P3）**：G5-11～G5-17 待 UI 迭代窗口统一评估。
- **N-A**：TUI 全量、SDK/robomp、headless CLI、Nix/Bazel/CI、Homebrew、addon 签名/缓存、desktop computer natives、crate 内部逻辑。
- **待决（Sir）**：
  1. 会话分叉树是否直接替换现有 RewindPanel 列表，还是新增独立 `/tree` 面（避免双入口）。
  2. Step summaries 的 tiny 角色是否使用现有多模态/辅助角色配置，成本口径需确认。
  3. `@model` speed 后缀是否与 `serviceTier`/task 覆盖打通（影响 T04 语义）。
  4. 更新签名链是否纳入本期交付（涉及发布流水与密钥）。
  5. AGY 会话存储路径/格式是否需实测样本，若不可得则暂缓 G5-06。
