# 第十二轮 OMP 同步 · T09：TUI / UI / CLI / Prompt / Site（只读）

> 角色：第十二轮 OMP 代码同步只读分析智能体 T09（TUI / UI / CLI / Prompt / Site 轨）。
> 上游只读：`D:\code\oh-my-pi`，分析 HEAD `ec6b512c22`（`v19.5.1` 之后的 Unreleased 提交）。
> 区间：`2c974c4c29..HEAD`；交付目标 `v19.5.1`；`tag 后提交仅无争议才登记`（本轮多数主题落在 `v19.5.1` 之后的 Unreleased，已标版本来源）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`），UI 只落到 `src/renderer/packages/ide/src/features/yuna/**`。本文只读，未改业务代码、未改上游、未建 worktree、未 build/test。
> 证据口径：`up:` 指上游 `D:\code\oh-my-pi`，`down:` 指下游；行号以上游 HEAD / 下游工作区为准。
> 核心取向：**结构照上游、视觉照 yuna**（`--void-*` 令牌 + 共享类 `ref-*`，明暗双主题核对）。
> 日期：2026-12-12。

---

## 1. 变更概览

### 1.1 版本来源（`git merge-base --is-ancestor <c> v19.5.1` 实测）

| 主题 | 提交 | 是否已在 `v19.5.1` | 上游落点 |
|---|---|---|---|
| Tern 连续 thinking 摘要合并到同一 timeline/计时器 | `ec6b512c22` | 否（Unreleased） | `up:packages/coding-agent/src/ui/transcript/messages/assistant-message.tsx` |
| `/tan` 卡片即时展示 | `520b7560a8` / `30655f50af` | 是（19.5.0/19.5.1） | `up:packages/coding-agent/src/ui/fleet/tangent.tsx`、`ui/dock/tangents.tsx` |
| 用户气泡内播放已发送的图片/视频/录音 | `54d82c8356`（视频）/ `8c8946df74`（录音） | 否（Unreleased） | `up:.../transcript/messages/user-message.tsx` |
| 持久化 thinking 的 infinity 图标 | `16512f6629` | 否（Unreleased） | `up:packages/tui/src/theme/data/symbols.json`、`ui/status/segments.ts` |
| 状态栏自动/已解析思考图标分离 | `b22782fc08` / `904abe1320` | 是（19.5.1） | `up:packages/coding-agent/src/ui/status/segments.ts` |
| `/fast` `/ultrafast` 无匹配档提示 | `581c521189` / `b5e15a9ea9` / `6ef085418f` | 否（Unreleased） | `up:.../slash-commands/builtin-modes.ts`、`helpers/spec-handlers.ts` |
| 隐藏 thinking 时流式也不显示 | `4f07ead4e0` | 是（19.5.1） | `up:.../transcript/messages/assistant-message.tsx` |
| 图表六序列颜色各主题可区分 | `648dff05c0` | 否（Unreleased） | `up:.../ui/transcript/figures/svg.ts`、`ui/theme/accent-hue.ts` |
| prompt 模板变化（persistent/attachment） | 多个 | 混合（19.5.1/Unreleased） | `up:packages/coding-agent/src/prompts/system/*.md` |
| CLI `--output-schema` / `-p` | `#22397` 系列 | 是（19.5.1） | `up:packages/coding-agent/src/cli/output-schema.ts`、`args.ts` |
| `site/**` | 多 | 参照 | `up:site/**`（N/A） |

### 1.2 下游 yuna 视觉落点约定

- 颜色/字号/字重只用 `src/renderer/.../features/yuna/styles/index.css` 的 `--void-*` 与既有共享类（`ref-settings-*`、`ref-mcp-*` 等）。
- 操作按钮 icon + `title` + `aria-label`；异步交互加 loading/禁用；Modal 挂 `getContainer`。
- 需求实现须明暗双主题实机核对，字/行/区块间距不得粘连。

### 1.3 汇总计数

| 分级 | 数量 | 主题 |
|---|---|---|
| P0 | 0 | 本轨无阻断级 |
| P1 | 3 | thinking 合并 timeline/计时器；用户气泡已发送媒体回放；持久化 thinking ∞ 图标 + 状态栏图标分离 |
| P2 | 2 | fast/ultrafast 无匹配档提示；隐藏 thinking 流式同步隐藏 |
| P3 | 4 | 图表六序列同主题区分；prompt 模板；`/tan` 卡片；site 参照 |
| N/A | 1 | CLI `--output-schema` / `-p`（IDE 无 headless CLI 面） |

---

## 2. P0（阻断级）

本轨 **无 P0**。所有条目均为体验/语义对齐，不阻断功能可用性。下游 yuna 是 IDE GUI，不承载 Tern 原生终端 surface，故上游终端渲染/驱动层修复（SIXEL、Windows 控制台、DEC 1007 等）整体 N/A。

---

## 3. P1（高优先）

### 3.1 Tern 连续 thinking 摘要合并到同一 timeline / 计时器

- **上游行为**：相邻多个 reasoning 项在展示层合并为**一个** `thinking` section，共享同一个 timeline 起点与计时器；存储的 reply 不变。`ThinkingRun` 结构承载 `first/last/text/took/tokens/extensions`，在遇到 answer/tool/image 时 `finishThinking()` 收束（`up:.../transcript/messages/assistant-message.tsx` `interface ThinkingRun` 与 `finishThinking`，`ec6b512c22`）。计时取各块时长之和，流式期间只挂最早的那一块。
- **下游现状（部分）**：`down:src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatAcpStream.tsx:110` 对 `case 'thinking'` **逐块**渲染 `ComposerThoughtBlock`，计时为单块 `(endedAt ?? now - startedAt)/1000`；相邻 thinking 各自成卡、各自计时，未合并。
  - 段落模型：`down:.../utils/agentChatSegments.ts:399`（`{ type:'thinking'; id; text; startedAt?; endedAt? }`）。
  - 计时文案：`down:.../i18n/messages.zh-CN.ts:5459-5460`（`thought.thinking`=“思考中…”、`thought.for`=“思考了耗时 {{sec}}s”）。
  - 展示组件：`down:.../components/panel/ComposerThoughtBlock.tsx`、`ThinkingProseToggle.tsx`、`useThinkingProseView.ts`。
- **落点建议**：在 `agentChatSegments` 产段处或 `AgentChatAcpStream` 消费处引入“相邻 thinking 合并为 run”的投影（保留首块 id/key、累计 `startedAt`/`elapsed`、以非 thinking 段为界收束），视觉沿用 ComposerThoughtBlock 现有 head+timer 样式，**不新增外观**。
- **验收**：连续两段 reasoning 只出现 1 个思考卡，计时连续累加；被 answer/tool/图片打断时正确切分；明暗双主题 head 间距一致。

### 3.2 用户气泡内播放已发送的图片/视频/录音

- **上游行为**：在支持 `media` 的宿主上，用户消息中带链接的视频以 `media` 节点（role `omp.user.video`）替代其 contact-sheet 缩略图，图片/录音同理（`omp.user.audio`），置于气泡图片行；终端气泡保留缩略图/音频 chip（`up:.../transcript/messages/user-message.tsx` `54d82c8356`、`8c8946df74`）。
- **下游现状（部分）**：
  - 已有可播放组件：`down:.../components/panel/media/MediaAttachmentView.tsx:149-152`（`<audio controls>` / `<video controls>`），并有 `mediaAttachmentView.audioVideo.test.tsx`。
  - 但该组件仅被 `down:.../components/panel/media/AgentMediaAttachments.tsx:9` 引用（助理/工具侧媒体面板），**未接入已发送用户气泡**。
  - 已发送气泡 `down:.../components/conversation-shared/UserMessageBubble.tsx` → `down:.../components/panel/UserMessageRich.tsx` 仅渲染文本 + 文件 chip + 光栅图片 chip（`isRasterImageRelPath`），无视频/录音回放。
- **落点建议**：在 `UserMessageRich`/`UserMessageBubble` 的 parts 渲染里，对带 link 的 `video`/`audio` part 复用 `MediaAttachmentView`（或抽出通用媒体节点），保持气泡 `ref-msg-user` 布局与明暗双主题；未带 link 者降级为缩略图/音频 chip。
- **验收**：用户发送的图片可预览、视频/录音可在气泡内 `<video controls>`/`<audio controls>` 播放；无链接时降级不报错；明暗双主题控件对比度正常。

### 3.3 持久化 thinking 的 ∞ 图标 + 状态栏自动/已解析思考图标分离

- **上游行为**：
  - 持久化思考档 `thinking.persistent` 由文本（如“◆ persistent”）改为**单个 infinity 符号**：Unicode 预设为紧凑 `∞`，Nerd Font 预设为 `󰛤`（`up:packages/tui/src/theme/data/symbols.json`，`16512f6629`）。
  - 状态栏：把“自动思考标记（`thinking.autoPending`/`autoResolvedLevel`）↔ 已解析等级图标”从粘连改为**显式分隔**（`space:"after"`），修复 `◔Opus` 粘连（`up:.../ui/status/segments.ts:198-215`，`b22782fc08`/`904abe1320`，19.5.1）。
- **下游现状（缺失）**：
  - 思考档枚举只有 `auto/off/low/medium/high/max`，**无 `persistent`**，也无 ∞ 图标（`down:.../i18n/messages.zh-CN.ts:1676-1694` `thinking.badge.*` / `thinking.effort.*`；`ModelPickerOptionsPanel.tsx`、`ModelPickerDropdown.tsx`、`PreflightThinkingItem.tsx` 消费）。
  - 状态栏侧无“自动↔已解析”双图标，yuna 仅在 composer/badge 显示等级。
- **落点建议**：若引入 `persistent` effort，图标用 `∞`，颜色 `--void-*`，与既有 badge 同尺寸；状态栏若要展示“自动待定/已解析”需两个独立 glyph 并显式间距（6px 级），不粘连。
- **验收**：出现 persistent 档时显示 `∞`；auto 与已解析等级图标在明暗主题下均不粘连、可区分。

---

## 4. P2 / P3 / N-A

### 4.1 P2

#### 4.1.1 `/fast` `/ultrafast` 无匹配档提示

- **上游行为**：自动补全对当前模型无该速度档时提示“不可用”；`/ultrafast` 在仅有 priority 档的模型上回退到 Fast 并**报告回退**（不谎报已启用）；被拒绝的 `/fast`/`/ultrafast` 作为 warning 失败而非报告成功；`/fast`/`/ultrafast` 更新模型指示器不再弹冗余 popup，不支持时给 warning 并建议 `/fast on`（`up:.../slash-commands/builtin-modes.ts`、`helpers/spec-handlers.ts`，`581c521189`/`b5e15a9ea9`/`6ef085418f`；`up:.../ui/composer/autocomplete.ts`）。
- **下游现状（缺失）**：yuna 无 `fast/ultrafast`、无 service tier 概念（`priority` 命中项为 blob-broker 上传优先级，非速度档）。仅在有速度档需求时才需落地；否则记为“延后”。
- **落点建议**：若后续接入速度档，补“无匹配档”的补全提示与失败态 warning，复用现有 composer overlay 与 toast。

#### 4.1.2 隐藏 thinking 时流式也不显示

- **上游行为**：`hideThinkingBlock` 开启时，流式阶段的 live tail thinking 也一并不显示（去掉 `hide && !thinkingLive` 的实时例外，改 `if (hide) continue`），避免“Thinking…” head 行整个流式期闪现（`up:.../transcript/messages/assistant-message.tsx` `4f07ead4e0`，19.5.1）。
- **下游现状（缺失/N-A）**：yuna 无 `hideThinking` 开关（grep `hideThinking|showThinking|hideReasoning` 无命中），仅 `ThinkingProseToggle`（prose/full 视图切换，非隐藏）。若不做“隐藏思考”能力则 N-A；若做，需保证流式期 head 一并隐藏。
- **落点建议**：若新增“隐藏思考”，流式与非流式统一走隐藏判定，不在 live 段破例。

### 4.2 P3

#### 4.2.1 图表六序列颜色在各主题下可区分

- **上游行为**：`figurePalette` 跳过与已选色 OKLab 距离 <0.1 的重复源键，从更多主题键补位，再以 accent 换色相兜底；按主题缓存解析色板；对全部内置主题加回归测试（`up:.../ui/transcript/figures/svg.ts`、`ui/theme/accent-hue.ts`，`648dff05c0`；CHANGELOG：`--c1..--c6` 在 mahogany/onyx 等主题下不再同色）。
- **下游现状（参考/N-A）**：yuna 图表为 recharts（`down:.../components/settings/cost/CostTrendChart.tsx`），非上游 SVG figure 渲染器，无 `--c1..--c6` 六序列概念。若未来渲染助理内联图（figure/sankey/treemap），需照搬“OKLab 去重 + 分主题缓存”的取色逻辑，视觉仍用 `--void-*`。
- **落点建议**：暂参照，不主动改成本图。

#### 4.2.2 prompt 模板变化（persistent / attachment 系）

- **上游行为**：新增 `system/persistent-thinking.md`（持久模式引导 + 截止时间）、`system/audio-attachment.md`；`video-attachment.md` 增加 `videoId` 与 `video_read` 指引；`image-attachment.md` 已有；`thinking-loop-redirect.md` 等有调整（`up:packages/coding-agent/src/prompts/**`）。
- **下游现状（N-A / 参考）**：下游 prompt 位于主进程 `down:src/main/utils/aiRuntime/agents/*/prompts/*.md`（`system_prompt.md`、`claude_prompt.md` 等），yuna UI 层不涉及；未见 `persistent-thinking`/`audio-attachment` 对应文件。属主进程 prompt 层事项，本轨仅登记。
- **落点建议**：如引入 persistent 模式或音频附件，需在对应 agent prompt 目录补模板；视觉无关。

#### 4.2.3 `/tan` 即时卡片

- **上游行为**：发送 `/tan` 即刻在 Tern 出现 live 卡片（命名前显示动画点），命中 agent id 后成为 fleet receipt，可点卡片头直接对话（`up:.../ui/fleet/tangent.tsx`、`ui/dock/tangents.tsx`，`520b7560a8`/`30655f50af`，19.5.0/19.5.1）。
- **下游现状（缺失）**：yuna 无 tangent/tan（grep `tangent|/tan` 无命中）。属新能力，暂不落地。

#### 4.2.4 `site/**`

- **现状**：`up:site/**` 为官方文档站（mdx/tape/公布页），与运行时 UI 无关。本轨仅作**参照**，不搬。

### 4.3 N-A

#### 4.3.1 CLI `--output-schema` / `-p`

- **上游行为**：`omp -p --output-schema <json|path>` headless 返回 schema 合法结果；文本模式只打印结果 JSON；默认严格校验，`--output-schema-mode permissive` 放宽；无有效结果退出码 4（`up:packages/coding-agent/src/cli/output-schema.ts`：`OUTPUT_SCHEMA_NO_RESULT_EXIT_CODE = 4`，`resolveOutputSchema`；`args.ts`；19.5.1）。
- **下游现状（N-A）**：yuna 为 IDE GUI，经 nodeServer/IPC 调用，无 headless CLI/print 入口（`src/main` grep 无 `output-schema`）。整段 N-A；仅当引入 CLI 宿主时参照。

---

## 5. 破坏性 / 协议 / 依赖

| 项 | 上游来源 | 对下游影响 |
|---|---|---|
| `TerminalIdentity.glyphs` → `TerminalCapabilities.glyphs`（19.4.2） | `up:packages/tui` | yuna 不消费 TUI driver，N-A |
| 主题符号 `mention.mcp` → `mention.integration`；`@mcp:` → `@int:`（19.5.0 Breaking） | `up:.../prompts/agents/model-mention.md`、theme | 若 yuna composer 有 `@mcp:` 提及或 `mention.mcp` 符号，需同步改名；`@int:` 语义（Computer/Browser/MCP）扩展 |
| `disabledExtensions` 项目层改为**累加**而非替换；SDK `cfgDisabledExtensions` 只读（19.4.11 Breaking） | `up:...` | 若 yuna 设置页/扩展管理读写该字段需对齐累加语义 |
| Bash 去除 `async`、`bash.reapBackground`、`async.enabled` 等（19.4.10 Breaking） | `up:...` | 若 yuna 工具卡/设置暴露这些字段需移除 |
| 扩展 widget/hook 按会话作用域，需在 `session_switch` 重整（19.4.10 Breaking） | `up:...` | 与 yuna 扩展槽激活相关，需核对 `session_switch` 处理 |
| 无新增运行时依赖 | — | 下游无需加包 |

协议面：`--output-schema` 输出/退出码 4、`session/prompt` 错误信息透传、RPC `select` 加 `approval:true` 属 CLI/ACP 协议，yuna 若走 ACP 需对齐字段，但不在本轨 UI 视觉范围。

---

## 6. 测试与验收

### 6.1 自动化（下游须补）

- thinking run 合并：新增 `agentChatSegments`/消费端单测，覆盖“连续 thinking 合并为一个卡 + 计时累加 + 被 answer/tool/image 打断切分”。
- 用户气泡媒体：`UserMessageRich` 在带 link 的 video/audio part 上渲染 `<video>/<audio>`（复用 `MediaAttachmentView`），无 link 降级不报错。
- persistent effort：出现 `persistent` 档显示 `∞`；auto/已解析双图标不粘连。
- 明暗双主题快照/断言：`.ref-*`/`--void-*` 覆盖，禁止新增硬编码色值。

### 6.2 实机验收（yuna）

- 用 `pnpm run start:debug:ide`（长时调试按 worktree 隔离规则）；单实例、端口隔离。
- 明暗双主题分别核对：思考卡 head/timer 间距、用户气泡媒体控件对比度、persistent ∞ 与状态图标间距；字/行/区块不得粘连。
- 覆盖反向场景：隐藏 thinking 流式（若实现）、无链接媒体降级、打断切分、重复点击播放不重复建窗/请求。
- 交付前核对无空白区块/重复标题卡片字段/消息。

---

## 7. 风险与待决

1. **thinking run 合并时机**：在下游产段（`agentChatSegments`）合并还是在渲染（`AgentChatAcpStream`）合并，需定一处，避免双重合并与历史回放错位。
2. **用户气泡媒体来源**：`UserMessageRich` 的 parts 是否已携带 video/audio 的 `link`（file 路径）——需确认 IPC/IPC 消息 parts 是否透传 link，否则需补数据侧。
3. **persistent effort 是否纳入**：yuna 当前无 persistent 档；引入需同时改枚举/i18n/badge/发送参数，且与主进程 effort 解析联通。
4. **fast/ultrafast 是否纳入**：yuna 无速度档体系，属延后；若纳入需先建 service tier 数据面。
5. **`@mcp:` → `@int:` 改名**：需确认 yuna composer 提及与符号是否使用旧名，避免破坏既有 `@mcp:` 习惯（可保留别名过渡）。
6. **prompt 模板归属**：persistent/attachment prompt 属主进程，需与 prompt 轨对齐，本轨不擅自改。

---

## 8. 建议摘要

- **立即（P1）**：① 相邻 thinking 合并为单 timeline/计时器（结构照上游 `ThinkingRun`，视觉照 yuna `ComposerThoughtBlock`）；② 已发送用户气泡接入 `MediaAttachmentView` 播放视频/录音；③ 引入 `persistent` 档并以 `∞` 表示，状态栏 auto/已解析双图标显式分隔。
- **延后/条件（P2）**：fast/ultrafast 无匹配档提示、隐藏 thinking 流式同步隐藏——均依赖 yuna 是否引入对应能力。
- **参照（P3）**：图表六序列 OKLab 去重取色、prompt 模板（主进程层）、`/tan` 卡片（无 tangent 能力）、site 站。
- **N/A**：CLI `--output-schema`/`-p`（IDE 无 headless 面）。
- **破坏性留意**：`@mcp:`→`@int:` 改名、`disabledExtensions` 累加语义、Bash `async`/`reapBackground` 移除、扩展 widget 会话作用域——即便本轨不直接改，也需在对应设置/工具卡/扩展槽核对。
