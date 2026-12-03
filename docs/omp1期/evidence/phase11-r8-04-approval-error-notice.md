# 第十一轮 R8-04：审批 / 权限 / 错误 / 通知 排版 OMP→IDE 搬运设计

> 性质：**只读探索，仅写本文件**。未运行 pnpm / jest / tsc / 构建，未改上游，未改下游业务代码，未提交。
> 上游：`D:\code\oh-my-pi`，交付目标 **v19.4.0**；仓库 HEAD 为 `2c974c4c29`（`v19.4.1-636`），仅作比对。
> 下游：`D:\code\me\yuan-platform`，分支 `vite`；工作区存在其他会话改动，本文只引用**未改动文件**，其工作区内容等同 `git show HEAD:`。
> 必读引用：`66` §11/§12、`67` §9/§10、`68` §3、`phase11-r5-08-agent-loop.md`、`phase11-r6-05-error-taxonomy.md`。
> 行号口径：上游 19.4.0 与 HEAD 有 diff 的 4 个文件（`bash.ts` / `event-controller.ts` / `async-cards.tsx` / `notices.tsx`）按 **v19.4.0** 校准，其余文件两版同一，按当前只读快照引用；下游均为未改动文件的 HEAD 行号。
> 边界：本文不臆测未确认行为；未能静态证实的内容统一放入 §7「未确认」，不进正文结论。

---

## 1. 结论摘要

- 上游的「审批 / 错误 / 通知」是一套**终端 TUI 语义设计**，不是可直接复用的视觉：审批卡 = 「标题（调用首行 + 倒计时）+ ≤8 行可滚动明细（命令分段按 ✓/? 着色）+ 选项列表（记住/目录/目标/一次/本会话/拒绝）+ 分隔线 + 动作行（Details/Deny/Approve）」；错误 = 「红规则线包裹的横幅（首行标题 + ≤4 行正文 + `… +N more` + Dismiss + 可选恢复按钮）」；通知 = 「按 info/success/warning/error 着色的行级 Notice + 2400ms 状态 toast（可带 Undo）+ 可折叠的 severity 卡片」。
- 下游 yuna 已有**等价骨架但形态不同**：内联审批卡（`ToolApprovalCard` + `ToolApprovalDraft`）已具备会话范围、拒绝并发送、空闲自动拒绝、500ms 键位保护窗；错误气泡（`AgentErrorBubble`）只做 8 行折叠，失败轮重试是独立图标行；通知是「单槽瞬时 toast（`showTransientToast`）+ 队列型 `statusToastStore`」两套并存。**视觉令牌已基本走 `--void-*`，但存在硬编码 rgba（sub-agent/update/save toast）与语义缺口**。
- 最大可搬价值不在像素，而在 **4 个纯逻辑切面**：① 审批明细的「分段 ✓/? + 原因」渲染；② 审批作用域文案（目录授权/目标授权/跨会话记住/本会话）；③ 错误 `kind`→文案键与重试入口（复用 R6-05 的 19 kind，不另起词表）；④ 通知去重/合并/突发上限。
- 已对齐、无需搬运：审批键位保护窗 `APPROVE_ARM_MS=500` ↔ `APPROVAL_SHORTCUT_ARM_MS=500`；状态 toast TTL `2400ms`；审批串行化/超时拒绝/中止拒绝语义。
- 建议立即落地 4 项（C1–C4，见 §5），次批 3 项（C5–C7），后续 1 项（C8）。所有落点均在 yuna 共享类 / `--void-*` / `FontSize|FontWeight|Spacing|Radius` 令牌内，禁止内联样式与硬编码颜色。

---

## 2. 上游排版盘点

### 2.1 工具审批卡（approval-dialog）

| 维度 | 上游设计 | 证据 |
|---|---|---|
| 面板结构 | `col` 主容器（role `omp.editor.ask.approval`，gap=md）→ 标题 text → 明细 list（滚动态）→ 选项 list → 动作 row（中间 spacer，右侧按钮） | `packages/coding-agent/src/ui/overlays/panels/approval-dialog.tsx:200-326` |
| 标题 | 取调用提示的**首行**；配置了超时时在标题末尾追加 ` (Ns)` | `approval-dialog.tsx:118-119,205` |
| 正文层级 | 其余行作为明细，最多 `DETAIL_ROWS=8` 行后出现滚动条；`Details` 可切换完整 prompt（首行之外） | `approval-dialog.tsx:112,120,164-177,272-289`；`ui/styles/panels/approval-dialog.ts:17,39-55` |
| 正文色语义 | 普通行 accent；分段行：`✓`=success + 余下 dim；`?`=warning + 原因段 warning、命令段 accent strong | `approval-dialog.tsx:93-109` |
| 分段原因文案 | `  ✓ cmd (allowed: <rule>)`、`  ? cmd (requires approval)`、`  ? cmd (critical pattern)`、`  ? cmd (prompt: <rule>)` | `packages/coding-agent/src/tools/bash.ts:1062-1074`（v19.4.0） |
| 选项顺序 | `remember across sessions`（若提供 grants）→ 每个 grant（folder/target）→ `Approve Once`/`Approve` → `session`（若提供）→ `Deny` | `approval-dialog.tsx:125-149`；`tools/approval.ts:854-877,941-959` |
| 选项色语义 | Deny = error tone；其余 = accent tone；选中行加 `nav.cursor` 并加粗 | `approval-dialog.tsx:291-300`；`ui/styles/panels/approval-dialog.ts:56-71` |
| 动作行 | 左 `elapsed` 倒计时 + spacer + `Details/Less` + `Deny`(error) + `Approve`(accent)；按键盘位提示在底部 dim 行 | `approval-dialog.tsx:301-326`；`ui/styles/panels/approval-dialog.ts:72-99` |
| 键位 | 打开后 `APPROVE_ARM_MS=500` 内忽略 Enter/Approve；任意键重置倒计时；Esc/取消 = Deny；有草稿时输入即“拒绝并转向” | `modes/view-model/overlays/approval-dialog.ts:2`；`approval-dialog.tsx:150,179-199,212-263` |
| 超时 | 对话框 timeout 到点直接 Deny；标题显示剩余秒 | `approval-dialog.tsx:179-199,205` |
| 头信息 | `Allow tool: <name>`、MCP 工具追加 `Origin: MCP server tool`、有 reason 追加 `Reason: …` | `tools/approval.ts:734-745` |
| 明细 | 工具自报 `formatApprovalDetails`（命令/路径/内容），空行丢弃；未知参数按 JSON 2 空格 | `tools/approval.ts:748-757,716-731` |
| 摘要 | 面板放不下时每项取首行、` · ` 连接、超长补 `…`；复合命令保留分段行并省略前导 allow 段 | `tools/approval.ts:789-811,764-787` |
| 目录授权 | 目录授权预览：`Folder: <label> — N entries (F folders, M files)`，列出最多 24 项（紧凑 4 项），其余计数 | `tools/approval.ts:813-846`；`prompts/tools/approval-folder.md:1-4` |
| 授权作用域 | tier `read/write/exec`；mode `always-ask / always-ask-cached / write / yolo`；grant 支持目录/精确目标 × 本会话/跨会话 | `tools/approval.ts:46-50,161-191,268-330,854-877` |
| 中止 | 调用 abort signal 关闭审批卡，避免无人可答时挂死 | `tools/approval.ts:879-938` |

### 2.2 危险操作确认

| 维度 | 上游设计 | 证据 |
|---|---|---|
| 语义 | 危险模式**提权为 prompt**（不是直接 deny），保留用户兜底 | `tools/approval.ts:186-191`；`tools/bash.ts:957-963`（v19.4.0） |
| 文案 | 命中后 reason=`Critical pattern detected`；分段行显示 `(critical pattern)` | `tools/bash.ts:957-963,1069`（v19.4.0） |
| 展示 | 与普通审批同一张卡，仅 reason/分段色不同 | `ui/overlays/panels/approval-dialog.tsx:93-109` |

### 2.3 错误

| 维度 | 上游设计 | 证据 |
|---|---|---|
| 错误横幅结构 | `row`（role `omp.errorBanner`, tone=error）→ 首行标题（strong error + error 图标）→ 展开后整段 wrap；`Details/Less`（无动作且内容更长时）+ `Dismiss`；有恢复动作时下方按钮组 | `packages/coding-agent/src/ui/overlays/panels/error-banner.tsx:26-83` |
| 色语义 | 上下各一条 error 规则线；标题 strong；正文 error；`… +N more`/Dismiss 说明 dim | `ui/styles/panels/error-banner.ts:28-52` |
| 折叠 | 正文最多 `MAX_ROWS=4` 行，超出提示 `… +N more lines (ctrl+o to expand)` | `ui/styles/panels/error-banner.ts:7-8,43-47` |
| 关闭语义 | `Dismissed when you send your next message.`（随下一条消息消失） | `ui/styles/panels/error-banner.ts:48-50`；`modes/interactive-mode.ts:6750-6758` |
| 恢复动作 | `ErrorBannerAction { label, run }`，显式按钮选择、不自动重试 | `ui/overlays/panels/error-banner.tsx:12-16,59-82` |
| 用量/额度文案 | `"<Provider> account usage limit reached; resets in <duration>"`（原始文本仍留在 transcript/日志） | `modes/controllers/event-controller.ts:257-261`（v19.4.0） |
| 重试进行态 | 失败轮被替换为 working 行：`Retrying (a/max)` + 原因（额度用上面的 label）+ `delayMs` 倒计时 | `event-controller.ts:2890-2908`（v19.4.0） |
| 重试终态 | 自动重试耗尽：恢复 pinned error；文案 `Retry failed after N attempts: <final>` | `event-controller.ts:2964-2974`（v19.4.0） |
| 轮次重试入口 | 长按菜单 `Retry turn`（含 Rewind/Fork/Edit&resend） | `ui/transcript/messages/turn-actions.ts:8-29` |

### 2.4 通知

| 维度 | 上游设计 | 证据 |
|---|---|---|
| 行级 Notice | `row`：tone 图标 + 消息（可带 body）；文本终端 warning/error 前缀 `Warning:` / `Error:`；info/success/warning/error 四 tone | `ui/transcript/messages/notices.tsx:28-34,60-111`；`ui/styles/messages/notice.ts:35-46` |
| StatusBlock | 多条状态行按 tone/icon 分组，body 行并入上一条 | `notices.tsx:113-151` |
| 状态 toast | 默认 `STATUS_TOAST_TTL=2400ms`；可带 `action`（Undo）；单行 | `notices.tsx:153-184`；`packages/tui/src/term/painters/toast.ts:11-30` |
| 卡片 Notice | severity tone（默认 warning）反色块，header + 空行 + body；可折叠、preview 截断、`… +N more` | `notices.tsx:277-383`；`ui/styles/messages/notice.ts:86-119` |
| Recap | `※ recap: …` dim 斜体（离开期间的会话回顾） | `notices.tsx:186-194`；`ui/styles/messages/notice.ts:72-77` |
| 后台任务结算 | 每 job 一行：`✔ Background job completed|failed|cancelled [type] id (duration)`，失败/取消换 error/warning tone；附 artifact/minimized 备注 | `ui/transcript/messages/async-cards.tsx:77-118`（v19.4.0） |
| 后台输出通知 | `Background job output|Supervised process output <id> (N lines)` + 前若干行 + `… N more`；超频时追加 `Matched too often: notify is off for it`（warning） | `async-cards.tsx:231-273`（v19.4.0） |
| 通知风暴控制 | 同一进程：批窗 `NOTIFY_BATCH_MS=200`、突发上限 `NOTIFY_BURST=30`、回补 `NOTIFY_REFILL_MS=20000`、单批最多 `NOTIFY_MAX_LINES=50`、单行 `400` 字符；耗尽后发最后一批标记 `stopped` | `packages/coding-agent/src/async/notify.ts:29-37,152-175` |
| 会话合并 | 两次注入之间的多批按 `type:id` 合并，超出 50 行计入 omitted | `packages/coding-agent/src/session/async-notify.ts:44-101` |

---

## 3. 下游现状

### 3.1 审批 / 权限

| 能力 | 下游位置（HEAD） | 现状 |
|---|---|---|
| 内联审批卡 | `src/renderer/packages/ide/src/features/yuna/components/panel/ToolApprovalCard.tsx:16-31,188-264` | 标题由调用方传固定文案；正文 `pre` 原样；会话范围勾选；拒绝说明；空闲倒计时；降级/恢复/回写失败提示 |
| 审批卡标题映射 | `.../components/panel/AgentChatPanel.tsx:3623-3654` | shell/debug/mcp/写文件四类固定标题；子任务副标题 |
| 操作文案与顺序 | `.../components/panel/ToolApprovalDraft.tsx:143-197` | 始终允许（可选）→ 拒绝/拒绝并发送 → 允许；无目录/目标授权、无“跨会话记住” |
| 审批视觉 | `.../styles/index.css:3742-3895` | `--void-radius-lg`、`--void-border-soft`、`--void-bg-1`、左侧 `--void-ring` 强调线；按钮绿/红/危险色 mix；无分段着色 |
| 审批载荷 | `src/main/utils/aiRuntime/ide/chat/agentInteractionCore.ts:34-41` | 仅 `approvalId/toolName/command/path/detail`，**无 reason / origin / segments / scope** |
| 审批记录 | `agentInteractionCore.ts:44-68,693-723` | 终态 approved/denied/cancelled/timeout，已带 reason |
| 审批会话记忆 | `agentInteractionCore.ts:519-530,695-723` | `scope=session` 记录同类操作免审批 |
| 审批决策超时 | `agentInteractionCore.ts:510-512,558-581` | `decisionTimeoutMs` 到点拒绝 |
| 空闲超时 | `.../hooks/useToolApprovalIdleTimeout.ts:50-85`；`.../utils/toolApprovalInteraction.ts:4,51-60` | 默认关闭；高风险工具/恢复态/回写失败不参与 |
| 键位保护窗 | `.../utils/toolApprovalInteraction.ts:4`；`.../hooks/useToolApprovalKeyboard.ts:53-81`；`ToolApprovalCard.tsx:128` | `APPROVAL_SHORTCUT_ARM_MS=500`，且增加 IME 组合门控 |
| 权限档位 | `src/main/utils/aiRuntime/ide/chat/agentApprovalCore.ts:147-172,181-211` | shell/write 三档 always/rules/ask_every_time；受限目录升级 |
| 规则引擎 | `.../chat/toolPermissionRuleEngine.ts`；`agentApprovalCore.ts:25-38` | deny > ask > allow；名称/内容匹配 |
| 危险命令守卫 | `.../chat/commandCriticalGuard.ts:11-63,80-90` | 22+ 危险模式，命中返回 reason；`shellSegmentCore.ts:122-176` 产出 critical/risky/分段/审批范围 |
| 危险守卫展示 | `ToolApprovalCard.tsx:171-186` | 只展示 command 正文字符串；**criticalReason 未下发给渲染层** |
| cfg 写审批 | `.../components/panel/CfgApprovalCard.tsx:29-140` | 三键（拒绝/本会话允许/允许一次）+ 持久化徽标 + 高优先级层提示；`--void-*` 令牌 |
| 恢复/降级门 | `ToolApprovalCard.tsx:73-74,202-214`；`i18n` `agent.gateInterrupted/gateRestored` | 恢复态/降级态提示与禁用；下游已强于上游 |
| 申请卡实例归属 | `agentInteractionCore.ts:118-127,450-494` | 每线程审批串行化 + 排队 + 中止全清 |

### 3.2 错误

| 能力 | 下游位置（HEAD） | 现状 |
|---|---|---|
| 错误气泡 | `.../components/panel/AgentErrorBubble.tsx:19-36`；`errorBubbleLines.ts:8-40` | 超过 8 行折叠，`… +N more lines` 点击展开；无标题/图标/规则线/Dismiss |
| 错误气泡宿主 | `.../components/panel/ChatMarkdown.tsx:936-948,971-975` | `ref-md-root--chat-error` 仅改色，不处理结构 |
| 错误视觉 | `.../styles/index.css:5797-5820` | pre-wrap 正文 + dim 小字折叠按钮 |
| 失败轮重试 | `.../components/panel/AgentChatPanel.tsx:2472-2499` | 失败气泡下方：`HTTP <status> · <code>` 元信息 + 图标重试按钮 |
| 中止标记 | `AgentChatPanel.tsx:2500-2502`；`index.css:5383-5387` | `app.msgAbortedTag` 轻量行 |
| 错误结构 | `.../types/threadTypes.ts:116-127` | `ChatMessageErrorInfo` 仅 `statusCode/code/retryable/detail`，**无 kind/copyKey** |
| 错误分类（主进程） | `src/main/utils/aiRuntime/core/llmErrorClassifyCore.ts:335-342,354-422` | `RateLimitReason` + `decideTransportRetry`；R6-05 已列出 19 kind 缺口 |
| 错误文案映射 | `.../i18n/translateChatError.ts:10-37` | 仅 2 条固定串 + 3 条尾部片段；无 kind 文案 |
| 用量上限文案 | `.../i18n/messages.zh-CN.ts`（`agentSettings.retryFallback*` 等） | 无“额度已用尽 / 重置倒计时”横幅文案 |
| 模型回退提示 | `.../hooks/useStreamingChat.ts:1440-1452` | 瞬时 toast `agent.modelFallback` |
| 重试进行态 | `useStreamingChat.ts`（无独立 retry 状态行） | 无 `Retrying (a/max)`/退避倒计时展示 |

### 3.3 通知

| 能力 | 下游位置（HEAD） | 现状 |
|---|---|---|
| 单槽瞬时 toast | `.../hooks/useStreamingChat.ts:84-92,440-457` | 仅 ok/text/duration=4200ms/threadId/agentId/jobId；**新 toast 直接替换旧 toast** |
| 瞬时 toast 渲染 | `.../components/shell/AppShellOverlays.tsx:651-663`；`index.css:32428-32457` | `ref-sub-agent-bg-toast`；成功/失败两态硬编码 rgba |
| 队列型状态 toast | `.../utils/statusToastStore.ts:96-110`；`.../components/panel/StatusToastHost.tsx:27-45` | 可带 action；TTL 2400ms；队列无去重/无上限 |
| 状态 toast 视觉 | `index.css:39069-39119` | 已走 `--void-border-soft/--void-bg-2/--void-accent/--void-pill` |
| 后台任务结算 toast | `useStreamingChat.ts:1226-1260` | 三态：完成/失败/取消，可点击跳转 |
| 子任务完成 toast | `useStreamingChat.ts:1292-1308` | 完成/失败，可点击跳转 |
| 通用轻提示 | `useStreamingChat.ts:1372-1379`（`agent_ui_hint`） | 仅当前线程 |
| 语音回退提示 | `useStreamingChat.ts:1380-1387` | 6000ms |
| 后台任务卡 | `.../components/panel/AsyncJobAsideCard.tsx:81-119` | 单卡折叠：标题 + 状态徽标 + 摘要 + 展开正文 |
| 后台任务面板 | `.../components/asyncJobs/AsyncJobsPanel.tsx:18-52,87-142` | 运行/完成/失败/取消 + 投递态 + 输出尾 + 取消 |
| 保存/更新 toast | `index.css:32382-32399,32460-32511` | 硬编码 indigo rgba，未走状态令牌 |
| 压缩通知卡 | `.../components/panel/CompactionNoticeCard.tsx:41-91` | 折叠锚线 + 徽标 + 死路告警；`--void-*` |
| 系统事件来源标注 | `AsyncJobAsideCard.tsx:99-101`；`AgentChatPanel.tsx:2503-2506` | `system-notice` 标签，避免误读为用户发言 |
| 通知去重/节流 | `statusToastStore.ts:96-110`；`useStreamingChat.ts:440-457` | 队列无 dedupe key；单槽替换但无合并/突发上限 |

---

## 4. 排版映射表

> 列含义：OMP 设计 = 标题/正文/按钮/顺序/层级/颜色语义；下游 = 组件/类/令牌；差距 = 现状与目标的差；搬运设计 = 仅语义搬运，视觉一律用 yuna 共享类 + `--void-*` + token 文件。

### 4.1 审批 / 权限

| # | 场景 | OMP 设计 | 上游证据 | 下游组件/类/令牌 | 差距 | 搬运设计 |
|---|---|---|---|---|---|---|
| M1 | 审批卡骨架 | 标题 → 明细（≤8 行滚动）→ 选项 → 分隔线 → 动作行 | `approval-dialog.tsx:200-326`；`styles/panels/approval-dialog.ts:28-100` | `ToolApprovalCard.tsx:188-264`；`.ref-tool-approval-inline*` `index.css:3742-3799` | 下游正文按 `max-height:min(28vh,220px)` 滚动，不是按行；无分隔线；标题为固定文案 | 保留卡片骨架；正文改「行数上限 + 溢出提示」；补一条 `--void-border-soft` 分隔线；标题改用「调用首行 + 可选秒数」 |
| M2 | 命令分段明细 | `✓ cmd (allowed: rule)` success/dim；`? cmd (reason)` warning/accent | `approval-dialog.tsx:93-109`；`tools/bash.ts:1062-1074`（v19.4.0） | `agentInteractionCore.ts:34-41` 载荷无 segments；`ToolApprovalCard.tsx:215` 纯 `pre` | 主进程 `shellSegmentCore` 已算出 critical/risky，但**未下发**，UI 无法着色 | 载荷新增只读 `segments[]`（text/mark/reason）；`pre` 改行级 `span`，✓ 用 `--void-status-success`，? 用 `--void-status-warning` + `--void-fg-2` |
| M3 | 审批选项顺序 | remember → grant(folder/target) → once → session → deny；deny=error、approve=accent | `approval-dialog.tsx:125-149,291-326`；`tools/approval.ts:941-959` | `ToolApprovalCard.tsx:236-261`；`ToolApprovalDraft.tsx:143-197` | 只有「会话范围勾选 + 始终允许 + 拒绝 + 允许」；无目录/目标 grant、无跨会话记住 | 先对齐语义顺序与文案；grant 列表用 `--void-fg-2` 次按钮；`always` 与 `session` 用不同徽标/文案，防混淆 |
| M4 | 键位保护窗 | 打开后 500ms 内忽略 Enter/Approve；任意键重置 | `view-model/overlays/approval-dialog.ts:2`；`approval-dialog.tsx:150,179-199` | `toolApprovalInteraction.ts:4`；`ToolApprovalCard.tsx:128`；`useToolApprovalKeyboard.ts:53-81` | **已一致（500ms）**，下游额外有 IME 门控 | 无需搬运；补一条跨实现对照测试即可 |
| M5 | 超时/倒计时 | 标题 ` (Ns)`；到点 Deny；任意键重启 | `approval-dialog.tsx:179-199,205` | `useToolApprovalIdleTimeout.ts:50-85`；`ToolApprovalDraft.tsx:63-110` | 下游倒计时是独立提示行且默认关闭、高风险排除；语义更严 | 保留下游更严语义；可选把剩余秒数并入标题，提示行保留给超时态 |
| M6 | 审批头信息 | `Allow tool: X` / `Origin: MCP server tool` / `Reason: …` | `tools/approval.ts:734-745` | `agentInteractionCore.ts:34-41` 无 reason/origin；`ToolApprovalCard.tsx:196-201` | 无来源/原因层，只有标题+子任务副标题 | 载荷加可选 `reason`/`origin`；渲染为标题下 `--void-fg-2` 副行（复用 `.ref-tool-approval-inline-subtitle`） |
| M7 | 目录授权预览 | `Folder: label — N entries (F folders, M files)` + 列表 + `… more` | `tools/approval.ts:813-846`；`prompts/tools/approval-folder.md:1-4` | `agentApprovalCore.ts:105-139` 有受限目录；无授权预览 UI | 无「这次会授权到什么范围」的可视化 | 新增预览块（`--void-bg-2` + `--void-border-soft`），仅在目录 grant 时出现；列表上限与计数文案走 i18n |
| M8 | 危险操作确认 | 提权为 prompt；reason=`Critical pattern detected`；分段显示 `(critical pattern)` | `tools/bash.ts:957-963,1069`（v19.4.0）；`tools/approval.ts:186-191` | `commandCriticalGuard.ts:11-63,80-90`；`shellSegmentCore.ts:122-176`；UI 无 reason | 判定有、展示无；用户看不到“为什么危险” | 载荷下发 `criticalReason`；卡片正文上方加 warning notice（`--void-status-warning` 边框/浅底），不改变 pass→ask 语义 |
| M9 | 权限档位词表 | tier read/write/exec；mode always-ask/always-ask-cached/write/yolo；tool allow/deny/prompt | `tools/approval.ts:46-50,161-191` | `agentApprovalCore.ts:147-211`（always/rules/ask_every_time）；`toolPermissionRuleEngine`（deny>ask>allow） | 两套词表并存，设置页/文案易混 | 只做「展示词表映射表 + i18n」，不改内部枚举与存储键 |
| M10 | 恢复/降级门 | 上游仅 abort 关闭；无降级态 | `tools/approval.ts:879-938` | `ToolApprovalCard.tsx:73-74,202-214`（interrupted/interruptedReason/submitError） | 下游已领先 | 不搬；保留现状，补测试防回归 |

### 4.2 错误

| # | 场景 | OMP 设计 | 上游证据 | 下游组件/类/令牌 | 差距 | 搬运设计 |
|---|---|---|---|---|---|---|
| M11 | 错误横幅结构 | 红规则线包裹；strong error 标题+图标；≤4 行正文；`… +N more`；Dismiss；可选恢复按钮 | `error-banner.tsx:26-83`；`styles/panels/error-banner.ts:28-52` | `AgentErrorBubble.tsx:19-36`；`index.css:5797-5820`；`AgentChatPanel.tsx:2472-2499` | 无标题/图标/规则线/Dismiss/恢复按钮；折叠与重试分离 | 新增「错误横幅」共享组件（标题+正文+动作），复用 `.ref-error-body/.ref-error-more` 与 `--void-status-danger*`；transcript 仍可保留内联气泡 |
| M12 | 出错正文折叠阈值 | 横幅 4 行；transcript 不限 | `styles/panels/error-banner.ts:7-8` | `errorBubbleLines.ts:8`（8 行） | 两个场景共用 8 行 | 按场景拆分常量：横幅 4、气泡 8；导出纯函数便于单测 |
| M13 | 额度上限文案 | `<Provider> account usage limit reached; resets in <dur>` | `event-controller.ts:257-261`（v19.4.0） | `translateChatError.ts:10-37`；`messages.zh-CN.ts` 仅见 `retryFallback` 描述，未见额度专用横幅文案 | 无额度/重置提示 | 主进程按 kind/retry-after 生成结构化提示；渲染层用 i18n 模板（含分钟/小时档） |
| M14 | 重试进行态 | working 行 `Retrying (a/max)` + 原因 + `delayMs` 倒计时，替换失败轮 | `event-controller.ts:2890-2908`（v19.4.0） | `useStreamingChat.ts:1440-1452` 仅 model_fallback toast | 无次数/退避/原因的可视化 | 主进程补 `retry_started {attempt,max,delayMs,reason}` 事件；渲染层在 composer 上方渲染单行状态（`--void-fg-2`，进度点用 `--void-accent`） |
| M15 | 失败轮重试入口 | `Retry turn`（菜单）+ 终态文案保留 provider 原文 | `turn-actions.ts:8-29`；`event-controller.ts:2964-2974` | `AgentChatPanel.tsx:2472-2499`（图标按钮 + `HTTP/code`） | 下游已有更直接入口；差异在元信息格式与终态文案 | 仅对齐「HTTP status · code」格式与终态文案；不引入长按菜单 |
| M16 | kind→文案/重试 | 位标志 + 细分原因 + 跨层耗尽；单一 kind 驱动重试/文案 | `phase11-r6-05-error-taxonomy.md:75-127,264-293` | `llmErrorClassifyCore.ts:335-422`；`threadTypes.ts:116-127` | 无 kind/copyKey 贯穿主→渲染；渲染只读 raw | 按 R6-05 落地 `LlmErrorKind`+`LlmErrorCopyKey`；`ChatMessageErrorInfo` 增只读 `kind`；渲染用 `kind` 选标题/色调/重试按钮（详见 §6） |

### 4.3 通知

| # | 场景 | OMP 设计 | 上游证据 | 下游组件/类/令牌 | 差距 | 搬运设计 |
|---|---|---|---|---|---|---|
| M17 | 通知行四 tone | info/success/warning/error，图标 + 文案；warning/error 有可读前缀 | `notices.tsx:28-34,60-111`；`styles/messages/notice.ts:35-46` | `useStreamingChat.ts:84-92,440-457` 仅 ok 布尔；`index.css:32447-32457` is-ok/is-err | 无 info/warning，无图标/可读标签 | `StatusToastItem` 增 `tone` 枚举 + 可选 `icon`；保留 ok 入参兼容；颜色映射 `--void-status-*` |
| M18 | 状态 toast 行为 | TTL 2400ms；可带 Undo；单行；动作 accent strong | `notices.tsx:153-184`；`toast.ts:11-30` | `statusToastStore.ts:96-110`；`StatusToastHost.tsx:27-45`；`index.css:39069-39119` | TTL/动作已对齐；无 `sub` 次文案、无 tone | 补 tone/sub；动作按钮沿用 `.ref-status-toast__action` |
| M19 | 通知风暴控制 | 批窗 200ms、突发 30、回补 20s、单批 50 行、单行 400 字 | `async/notify.ts:29-37,152-175` | `useStreamingChat.ts:440-457`（替换）；`statusToastStore.ts:96-110`（无上限） | 无 dedupe key、无合并、无突发上限 | toast 层加 `dedupeKey`+合并窗口（同 key 更新而非叠加）+队列上限；与 R7-04「daemon notify 批次化」分层，避免重复实现 |
| M20 | 后台任务/输出卡 | 每 job 一行 compact；输出通知 `Background job output id (N lines)` + `… N more` + `Matched too often` | `async-cards.tsx:77-118,231-273`（v19.4.0） | `AsyncJobAsideCard.tsx:81-119`；`AsyncJobsPanel.tsx:87-142`；`index.css:4662-4780,41832-41973` | 无 compact 多 job 行；无“匹配过频已关闭”文案；输出卡缺失 | 复用 `.ref-msg-aside`/`.ref-async-job-*`；新增 `notifyStopped` 警告行（--void-status-warning）与“N lines”计数 |
| M21 | 通知来源标注 | system notice 与用户消息区分 | `notices.tsx:15-16,336-383` | `AsyncJobAsideCard.tsx:99-101`；`AgentChatPanel.tsx:2503-2506` | 已对齐 | 不搬；保留并补测试 |
| M22 | 离开回顾 | `※ recap: …` dim 斜体 | `notices.tsx:186-194`；`styles/messages/notice.ts:72-77` | 无对应 | 缺失（未确认是否有产品需求） | P2 可选：`.ref-status-toast` 变体 + dim 行，不新增视觉体系 |

> 映射项合计 **22 项**（审批 10 + 错误 6 + 通知 6）。

---

## 5. 新可搬运候选

> 价值：P0=正确性/安全，P1=高价值，P2=次要。工作量：S≤1 人日 / M=2–4 人日 / L≥1 周。建议 = 是否立即（相对 R8 后续波次）。

| ID | 候选 | 价值 | 工作量 | 风险 | 建议 | 落点 | 测试 |
|---|---|---|---|---|---|---|---|
| C1 | **错误 kind→文案/重试映射**（复用 R6-05 的 19 kind 与 copyKey，禁止新词表） | P0 | M | 中：需主→渲染透传 `kind`，且不能回退为“只按 HTTP 码猜” | **立即** | `core/llmErrorTaxonomyCore.ts`（新）+ `threadTypes.ts:118-127` + `translateChatError.ts` + `AgentErrorBubble/AgentChatPanel` | Jest：19 kind 表驱动 copyKey、`ChatMessageErrorInfo` 透传、未知 kind 兜底 1 次重试；`it.each` |
| C2 | **bash 分段审批明细**（✓/? + 原因 + criticalReason 下发） | P1 | M | 中：`InteractionApprovalRequest` 扩字段影响快照/持久化；需兼容旧记录 | **立即** | `agentInteractionCore.ts:34-41` + `shellSegmentCore.ts:122-176` + `ToolApprovalCard.tsx:171-215` + `index.css:3777-3791,3860-3884` | Jest：复合命令分段标记、critical reason 展示、旧载荷无 segments 降级为纯文本；主进程纯核已有测试 |
| C3 | **审批作用域文案/顺序对齐**（目录/目标/跨会话/本会话；Deny=error/Approve=accent） | P1 | S | 低：纯文案+顺序，不动决策 | **立即** | `ToolApprovalDraft.tsx:143-197` + `AgentChatPanel.tsx:3623-3654` + i18n | Jest：按钮顺序/文案断言、session 勾选与 always 不混用、禁用态 |
| C4 | **额度/限流文案 + 重置提示**（`usage limit reached; resets in …`） | P1 | S | 低-中：reset 时间解析需复用 `retryAfterCore`（R6-05 U7） | **立即** | `llmErrorClassifyCore.ts:243-310` + 新渲染 i18n 模板 + `AgentErrorBubble` | Jest：429/402 日/周/月额度、Retry-After 秒/HTTP-date、中文额度文案 |
| C5 | **重试进行态退避提示**（`Retrying (a/max)` + reason + countdown） | P1 | M | 中：需新增主→渲染事件与多线程门控；避免与 model_fallback 重复 | 次批 | 主进程 retry 事件（参考 `event-controller.ts:2890-2908` 语义）+ `useStreamingChat.ts` + composer 状态行 | Jest：attempt/max、delay 倒计时、中止清行、多线程隔离 |
| C6 | **通知 tone/图标 + 去重/合并/突发上限** | P1 | S-M | 中：单槽替换改合并需防丢关键错误；与 R7-04 daemon notify 分层 | 次批 | `statusToastStore.ts:96-110` + `StatusToastHost.tsx:27-45` + `useStreamingChat.ts:440-457` + `index.css:39069-39119` | Jest：同 dedupeKey 合并、TTL、队列上限、错误不合并、动作只触发一次 |
| C7 | **错误横幅恢复动作 + 随下条消息 Dismiss** | P1 | M | 中：改变错误持久化语义（transcript vs banner）需产品确认 | 次批 | `AgentErrorBubble.tsx` + 新 `ErrorBanner` 共享组件 + `AgentChatPanel` | RTL：Details/Less 展开、Dismiss 清理、动作只执行一次、发送消息后消失 |
| C8 | **后台任务 compact 行 + 输出通知卡** | P2 | M | 中：与现有 `AsyncJobAsideCard`/`AsyncJobsPanel` 信息重复，需去重 | 后续 | `AsyncJobAsideCard.tsx` + `AsyncJobsPanel.tsx` + `index.css:4662-4780,41832-41973` | Jest：completed/failed/cancelled tone、`N lines`、`Matched too often`、展开记忆 |

> 候选合计 **8 项**；建议立即 **4 项（C1–C4）**。C1 是唯一 P0（正确性/安全），其余为体验/一致性。

---

## 6. 与错误 kind 对齐（R6-05 的 19 kind，不另起词表）

> 统一事实源：`phase11-r6-05-error-taxonomy.md:75-127`（19 kind）+ `:264-293`（28 行矩阵）+ `:342-374`（接线点）。
> 下游现状：`llmErrorClassifyCore.ts:335-342` 只有 `TransportRetryDecision{retryable,delayMs,reason}`，`threadTypes.ts:116-127` 无 `kind`。本节只把 **kind → 展示层** 补齐，不重定义词表、不新增同义词。

| kind | 文案键（沿用 R6-05） | 展示位置 | 色调/层级 | 动作 | 重试语义 |
|---|---|---|---|---|---|
| `quota_billing` | `llm.error.quota_billing` | 错误横幅标题 + 气泡正文 | danger / 标题 | 「去充值/查看用量」（可选） | 不重试，可 fallback |
| `quota_window` | `llm.error.quota_window.daily|weekly|monthly` | 横幅标题（含重置时间）+ 气泡 | error banner 前缀 `Warning` 或 error | 无 | 不重试，可 fallback |
| `rate_limit` | `llm.error.rate_limit` | 状态行/横幅 | warning | 无 | 同模型重试（30s） |
| `concurrency_limit` | `llm.error.concurrency_limit` | 状态行 | warning | 无 | 同模型重试（5s） |
| `capacity_exhausted` | `llm.error.capacity` | 状态行 | warning | 可选「切换模型」 | 同模型/fallback |
| `server_error` | `llm.error.server_error` | 状态行 | warning | 无 | 同模型/fallback |
| `auth_failed` | `llm.error.auth` | 横幅标题 + 气泡 | danger | 「打开设置 / 重新登录」 | 不重试 |
| `policy_denied` | `llm.error.policy` | 横幅标题 + 气泡 | danger | 「查看账户策略」 | 不重试/不轮换 |
| `signed_content_rejected` | `llm.error.signed_content` | 横幅标题 + 气泡 | danger | 无（保留 provider 原文） | 不可重试/不可回退/不可压缩 |
| `context_overflow` | `llm.error.context_overflow` | 横幅 + 压缩提示 | warning | 「立即压缩」 | 交压缩，不重试 |
| `payload_rejected` | `llm.error.payload_rejected` | 横幅 | danger | 「检查附件/图片」 | 不重试 |
| `transport_transient` | `llm.error.transport` | 状态行 | warning | 无 | 同模型/fallback（400ms×2^n） |
| `retries_exhausted` | `llm.error.retries_exhausted` | 状态行 → 横幅终态 | warning→danger | 「切换模型」 | 禁止同模型，允许 fallback |
| `aborted` | `llm.error.aborted` / `aborted_timeout` | 中止标记行（非 error） | `--void-fg-2` | 无 | 从不重试 |
| `tool_unresolved` | `llm.error.tool_unresolved` | 工具循环提示卡 | warning | 无 | 交 loop guard，不重试 |
| `malformed_function_call` | `llm.error.malformed_function_call` | 状态行 | warning | 无 | 可重放（500ms×2^n） |
| `content_blocked` | `llm.error.content_blocked` | 横幅 + 气泡 | danger | 无 | 终态 |
| `empty_response` | `llm.error.empty_response` | 状态行 | warning | 无 | 预算内重试 |
| `unknown` | `llm.error.unknown` | 横幅 + 气泡 | danger | 「重试」 | 最多 1 次 |

对齐约束：

1. **单一分类**：`classifyLlmError` 只在 L1 出口生成一次，L2/L3/L4 与渲染层都消费同一 `kind`，禁止渲染层再按正则猜（R6-05 §5.1）。
2. **文案优先级**：`signed_content_rejected` > `quota_*` > `context_overflow/payload_rejected` > 其余；这是 R6-05 §3.3 的硬顺序，展示层不得因“文案里带了额度字样”改标题。
3. **终态文案**：`retries_exhausted` 的正文保留 provider 原文（R6-05 C7），标题用统一 copyKey，禁止把原文吞掉。
4. **中止不报错**：`aborted`/`aborted_timeout` 用中止标记行（`app.msgAbortedTag` 同类），不走 danger 横幅，避免用户误判为失败。
5. **字段最小扩展**：`ChatMessageErrorInfo` 只加 `kind?: LlmErrorKind`、`copyKey?: LlmErrorCopyKey`、`resetAtMs?: number` 三个只读可选字段；不改变现有 `statusCode/code/retryable/detail`。

---

## 7. 风险与待决

### 7.1 风险

| # | 类型 | 内容 | 缓解 |
|---|---|---|---|
| R1 | 架构 | 上游是 TUI（`packages/tui`/`ui/overlays`），下游是 React + yuna；**只能搬语义，不能搬 DOM/ANSI** | 所有落点限定 yuna 共享类 + `--void-*`；禁止引入 TUI 组件 |
| R2 | 主题 | 下游 `ref-save-toast`/`ref-update-ready-toast`/`ref-sub-agent-bg-toast` 使用硬编码 `rgba(34,197,94…)`/`rgba(129,140,248…)`，违反「禁止硬编码颜色」 | 改为 `--void-status-success/danger/accent` + `--void-status-*-soft`（候选 C6/附加修复） |
| R3 | 载荷兼容 | C2 给 `InteractionApprovalRequest` 扩 `segments/reason/criticalReason`，持久化快照/跨窗口恢复需兼容旧记录 | 全部可选字段；缺省走纯文本；先补旧快照反序列化测试 |
| R4 | 线程/门控 | C5 新增重试事件要过 `inFlight/nonce` 门控，多线程并行时易串线程 | 复用现有 `threadId` 路由与 nonce 核对，先写多线程隔离测试 |
| R5 | 重复实现 | C6 与 R7-04「daemon notify 批次化」、C8 与现有 `AsyncJobsPanel` 有重叠 | 明确分层：daemon=进程事件、渲染=UI 呈现；C8 只补 compact 行不重建面板 |
| R6 | 错误语义 | 把 `retries_exhausted` 做成终态横幅可能让用户以为不可恢复（实际仍可 fallback） | 按 R6-05 保留 fallback 动作；文案写“已重试 N 次”，不写“失败” |
| R7 | 无障碍 | 上游 `Warning:`/`Error:` 前缀是给终端的可读标签；下游需 `role=alert`/`aria-live` 等价 | 通知宿主沿用 `aria-live="polite"`，错误横幅用 `role="alert"` |
| R8 | 字号/字重 | 下游审批标题 14/650、按钮 13/600 等是硬编码值，未走 `FontSize/FontWeight` 令牌 | 迁移到 `FontSize.Medium` / `FontWeight.SemiBold`（或新增 650 档），逐步替换 |

### 7.2 未确认（单列，不进正文结论）

| # | 未确认项 | 原因 |
|---|---|---|
| U1 | 上游 19.4.0 的 native `analyzeBashApproval` 是否能直接给出分段 `reason`（而非仅 `Critical pattern detected`） | 66 §3/§7 提到该导出存在，但本轮未运行 native 探测；C2 先按 TS `shellSegmentCore` 实现，native 作为可选加速 |
| U2 | 下游主进程是否已有 `error.kind` 写入 wire（当前类型只有 statusCode/code/retryable/detail） | 只做静态类型读取，未追踪全部 `error` 事件构造点；C1 需先确认接线（R6-05 §6.1 已列 `AiRuntimeError.kind?` 计划） |
| U3 | `agent.asyncJob.settled/settleFailed/settleCancelled` 与 `job_settled` 事件的完整投递链（是否全部路径都带 `label`） | 已确认渲染处理 `useStreamingChat.ts:1226-1260`，主进程侧未逐条核对 |
| U4 | 上游 `ErrorBannerAction` 在当前 19.4.0 调用方是否真的被填充 | 只读检索到 `showPinnedError(message)` 两个调用点均未传 actions（`event-controller.ts:2238,2973`），恢复按钮可能是**预留能力**；C7 需产品确认是否启用 |
| U5 | 下游是否需要 `Recap`（离开回顾） | 无对应产品需求证据，仅登记 P2 |
| U6 | 上游审批 `grants` 的 `remember across sessions` 是否在下游有等价持久层 | 下游只有 `approvalSessionMemory`（会话内）与 `approvalPolicyStore`（规则），跨会话授权存储未确认 |

### 7.3 主题/规范约束清单（强制）

- 共享类：优先 `.ref-tool-approval-*`、`.ref-error-*`、`.ref-status-toast*`、`.ref-msg-aside*`、`.ref-async-job*`；新增样式只追加到 `features/yuna/styles/index.css`。
- 颜色：只用 `--void-status-success|warning|danger|danger-text`、`--void-accent`、`--void-bg-1/2`、`--void-fg-0/1/2/3`、`--void-border-soft`；禁止 rgba/hex 内联。
- 字号/字重/间距/圆角：走 `FontSize.ts` / `FontWeight.ts` / `Spacing.ts` / `Radius.ts` 或 `--void-font-size-*` / `--void-radius-*`；禁止裸值。
- 组件：React 组件用 styled-components（`ToolApprovalDraft`/`CfgApprovalCard` 已是范式）；禁止内联样式（现有 `ChatMarkdown` 的少量 `style` 属既有例外，新代码不得沿用）。
- 明暗双主题：所有新增颜色必须同时在 `index.css` 暗色（:root 默认）与 `data-color-scheme='light'` 段可解析；交付前实机核对对比度。

---

## 8. 结论

- 本轮共梳理 **22 项排版映射**（审批 10 / 错误 6 / 通知 6），确认下游已有完整骨架，差距集中在「结构化语义未下发」与「展示层未接线」，而非视觉体系缺失。
- 上游可搬的核心是 4 类纯逻辑：**分段审批明细**、**审批作用域文案**、**kind→文案/重试入口**、**通知去重/合并/突发上限**；其中 kind 对齐必须复用 R6-05 的 19 kind 与 copyKey，禁止另起词表。
- 建议立即落地 **C1（kind→文案，P0）、C2（分段审批）、C3（审批作用域文案）、C4（额度/重置文案）**；C5–C7 次批，C8 后续。
- 所有设计均以 yuna 共享类 + `--void-*` + token 文件为边界；现存硬编码 toast 颜色（`index.css:32382-32511,32428-32457`）应在 C6 中一并收敛，避免新增样式继续漂移。
- 本文只读、未验证运行；落地前需按 AGENTS.md 先确认 U1/U2/U4，再以 Jest 先红后绿实现，并在明暗双主题下实机核对审批卡、错误横幅、通知三处的空白/重复/间距。

### 8.1 证据索引

| 域 | 上游（v19.4.0） | 下游（HEAD） |
|---|---|---|
| 审批卡 | `ui/overlays/panels/approval-dialog.tsx`、`ui/styles/panels/approval-dialog.ts`、`modes/view-model/overlays/approval-dialog.ts`、`tools/approval.ts`、`tools/bash.ts` | `ToolApprovalCard.tsx`、`ToolApprovalDraft.tsx`、`CfgApprovalCard.tsx`、`agentInteractionCore.ts`、`agentApprovalCore.ts`、`shellSegmentCore.ts`、`commandCriticalGuard.ts`、`index.css:3742-3895` |
| 错误 | `ui/overlays/panels/error-banner.tsx`、`ui/styles/panels/error-banner.ts`、`modes/controllers/event-controller.ts`、`ui/transcript/messages/turn-actions.ts` | `AgentErrorBubble.tsx`、`errorBubbleLines.ts`、`ChatMarkdown.tsx`、`AgentChatPanel.tsx`、`translateChatError.ts`、`llmErrorClassifyCore.ts`、`threadTypes.ts`、`index.css:5334-5387,5797-5820` |
| 通知 | `ui/transcript/messages/notices.tsx`、`ui/styles/messages/notice.ts`、`term/painters/toast.ts`、`async/notify.ts`、`session/async-notify.ts`、`ui/transcript/messages/async-cards.tsx` | `useStreamingChat.ts`、`statusToastStore.ts`、`StatusToastHost.tsx`、`AsyncJobAsideCard.tsx`、`AsyncJobsPanel.tsx`、`index.css:32428-32511,39069-39119,4662-4780,41832-41973` |
| 分类/设计 | `phase11-r5-08-agent-loop.md`、`phase11-r6-05-error-taxonomy.md` | `66`/`67`/`68` |

*证据边界：本文只做静态只读与文档写入；未运行 jest/tsc/lint/构建，未改上游，未改下游业务代码，未提交。*
