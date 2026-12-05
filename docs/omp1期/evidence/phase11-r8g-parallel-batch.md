# 第十一期 R8G：第七批 10 任务并行验收

> 集成分支：`dev/p14-sync`，基线 `6dde5d2d0`，最终 HEAD `a36883e15`。
> 方式：10 个独立 worktree，5+5 两波派发；子代理只写代码/测试并 `git commit --no-verify`，主控统一合并、解冲突、跑门禁。
> 结果：10 个 UI/交互任务全部合并；定向 Jest 24 套件 / 193 用例通过；typecheck、lint、rules、wiring、check:fast、build 通过。
> 说明：本批原计划的 5 个 R7 后端 worktree 未使用，已清理，不进入交付。

---

## 1. 任务与提交

| # | 任务 | 分支 | 任务提交 | 结果 |
|---:|---|---|---|---|
| 1 | 失败轮错误横幅 | `p14/r8g-01-error-banner` | `1fc4e1634` | 完成 |
| 2 | 自动重试进行态 | `p14/r8g-02-retry-progress` | `926da855f` | 完成 |
| 3 | 通知合并与风暴控制 | `p14/r8g-03-toast-storm` | `1acc85382` | 完成 |
| 4 | 会话搜索命中片段高亮 | `p14/r8g-04-session-search-highlight` | `52649b144` | 完成 |
| 5 | MCP OAuth 授权信息块 | `p14/r8g-05-mcp-oauth-block` | `fe7c35bf4` | 完成 |
| 6 | write 工具专用卡 | `p14/r8g-06-write-tool-card` | `7f799988b` | 完成 |
| 7 | 分支摘要卡 | `p14/r8g-07-branch-summary-card` | `220514b47` | 完成 |
| 8 | 工具结果诊断区 | `p14/r8g-08-diagnostics-section` | `a629a0b22` | 完成 |
| 9 | 插件能力/遮蔽徽标 | `p14/r8g-09-mcp-feature-badges` | `389836ebd` | 完成 |
| 10 | 会话状态徽标 | `p14/r8g-10-session-status-badges` | `e33e890af` | 完成 |

合并修正：
- `806b2a9bb`：合并 write 工具卡与错误横幅样式。
- `20afac3e3`：合并诊断区样式与工具卡导入。
- `a25c9837f`：合并会话状态徽标与搜索片段。
- `6fc756eb1`：修正通知图标导入路径。
- `a36883e15`：补自动重试状态依赖，消除 hook 依赖警告。

---

## 2. 关键实现

### 2.1 失败轮错误横幅
- 新增 `AgentErrorBanner`：红色规则线、类别标题、最多 4 行正文、`+N more`、Dismiss、Retry、Retry turn。
- transcript 错误仍 8 行；横幅与 transcript 按场景拆常量/纯函数。
- 接最近失败轮，Dismiss 按消息键；重试按钮 loading/禁用，复用已有失败重试与 turn 重试回调。

### 2.2 自动重试进行态
- 后端补最小 `auto_retry` 事件：`retrying/cleared` + `attempt/maxAttempts/reason/delayMs/deadlineEpochMs`。
- 渲染层 per-thread store 仅保留一条；composer 上方显示 `Retrying (a/max)`、原因、剩余秒数。
- 无 deadline 只显示次数/原因；成功/失败/中止/清除结束态；同一线程单条覆盖。

### 2.3 通知合并与风暴控制
- `statusToastStore` 增加 200ms 合并窗口、dedupeKey、展示队列上限 30、单批缓冲上限 50、单条 400 字符截断。
- `StatusToastHost` 增加 info/success/warning/error tone 图标、可选副文案、动作单次触发保护。
- TTL/Undo 保持；动作色仍 `--void-accent`，tone 色走 `--void-status-*`。

### 2.4 会话搜索命中片段高亮
- 新增 `threadSearchPreview` 纯函数：分词、字面量安全匹配、片段/标题/首条回退。
- 新增 `ThreadSearchSnippet`：分段渲染 + accent 高亮。
- ThreadItem/AgentSidebarThreadItem 在搜索态显示 1-2 行命中片段；复用既有 300ms 防抖。
- 特殊字符按字面量处理，不执行 HTML/正则注入；窄栏使用 clamp。

### 2.5 MCP OAuth 授权信息块
- 后端授权治理结果补 `authorizationUrl` 与 `pending-auth`；OAuth provider 在真实 `redirectToAuthorization` 时回传地址。
- `reauthorizeMcpServer` 地址先到即返回 pending-auth，授权流程后台继续。
- 设置页新增授权块：URL 截断 + title、复制 2s 复位、本地打开、headless 提示、等待/超时/失败态。
- URL 来自真实授权流程；mock 只透传，不自造。

### 2.6 write 工具专用卡
- 新增 `AgentWriteCard`：文件路径、`N lines`、行号源码、真实可执行徽标。
- 图元 fence 识别 svg/mermaid/3D，默认折叠 26 行；空/二进制/失败态有文案。
- 接入 write/write_to_file 工具调用；普通文件编辑仍走既有 `AgentEditCard`，避免破坏 diff/回退/评审链路。

### 2.7 分支摘要卡
- 新增 `BranchSummaryCard`：默认折叠，头显示 `Branch summarized` + 来源，展开安全摘要/详情。
- sessionContext/sessionEntries 投影补 `fromId/summary/details`；无摘要不生成卡。
- AgentChatPanel 中 branch_summary 优先于压缩卡渲染，避免重复。

### 2.8 工具结果诊断区
- 新增 `toolDiagnostics` 真实 details 解析与 `diagnosticsFormat` 纯函数：严重度排序、去重、5 行上限、最高严重度、`+N more`。
- 新增 `DiagnosticsSection`：头部数量/最高严重度徽标、5 行 + 展开、打开文件节流。
- 接入 read/write/edit 与通用 tool_call；无诊断不占位。

### 2.9 插件能力/遮蔽徽标
- 新增 `pluginFeatureSummary`：统计 skills/commands/mcp/tools/settings 贡献总数与 available、shadowedBy。
- `SettingsPluginsPanel` 已装卡增加 `features n/n` 与 `shadowed by X`；缺数据不显示假 0。
- 遮蔽来源去重；其他插件冲突不计入本卡。

### 2.10 会话状态徽标
- 新增 `threadRowBadgeModel`：Current / Fork / Error / Aborted / Interrupted / Pinned 优先级与裁剪。
- 新增 `threadTurnStatusCore`：真实消息终态映射中断/错误/中止；chatRpc 透传 `turnStatus`。
- ThreadItem/AgentSidebarThreadItem 显示状态徽标，Fork 有父会话标题 tooltip；同排最多 3 枚。

---

## 3. 验证证据

### 3.1 定向 Jest
命令：`pnpm exec jest --runInBand <24 test files>`。

结果：
- Test Suites: **24 passed / 24 total**
- Tests: **193 passed / 193 total**
- 覆盖：错误横幅、重试状态、通知合并、搜索片段、MCP 授权、write 卡、分支摘要、诊断区、插件徽标、会话状态徽标。
- 备注：`statusToastHost` 与 `agentToolCardWrite` 存在 React `act(...)` 警告；首次全量运行曾提示 Jest 未自动退出，随后单独 `--detectOpenHandles` 子集未复现；用例均通过。

### 3.2 门禁
| 检查 | 结果 |
|---|---|
| `pnpm run typecheck` | 通过 |
| `pnpm run lint` | 0 error / 16 warning（既有 hook 依赖；本批新增一处已修） |
| `pnpm run rules:check` | 通过（注释脱敏、禁用标识、localhost、依赖位置） |
| `pnpm run check:wiring` | 通过 |
| `pnpm run check:fast` | 通过（docs:lint/lint:changed/rules:changed/i18n:check） |
| `pnpm run build` | 通过（既有 chunk/eval 警告） |
| `git diff --check` | 无空白错误 |

---

## 4. 风险与后续

1. **错误横幅与 transcript 气泡并存**：同一失败轮可能同时出现摘要横幅和明细气泡；需实机确认是否重复。
2. **重试原因推断**：`reason` 依赖错误码/状态码映射，未知错误回落 `transient`；重试按钮忙碌态仍沿用既有 1200ms 窗口。
3. **通知合并副作用**：200ms 合并窗口使 toast 延迟出现；默认 dedupeKey 可能合并文案相同但动作不同的提示，调用方需显式 dedupeKey。
4. **搜索片段范围**：标题命中时片段与标题可能重复；Agent 侧栏仅高亮标题/副标题，正文命中片段未并入。
5. **MCP 授权后台继续**：地址先到返回 pending-auth，后台授权成功后信息块不会自动关闭；超时/失败态需用户手动关闭或刷新。
6. **write 卡覆盖范围**：仅覆盖 write/write_to_file 工具调用；普通文件编辑仍走 diff 卡。可执行徽标依赖结果文本中的真实通知。
7. **诊断区数据依赖**：依赖内核 details 提供 diagnostics 或 messages；字段缺失时不渲染。原生 LSP 工具暂未扩展。
8. **插件 available 口径**：基于插件间 contributionConflicts；宿主覆盖插件技能的场景不在该口径内。
9. **Interrupted 状态**：依赖启动期中断恢复集合，进程重启或超出窗口后可能降级为 Error。
10. **UI 实机验收**：本批未启动 Electron；错误横幅、重试态、toast、搜索片段、MCP 授权块、write/分支/诊断卡、插件徽标、会话徽标均需明暗双主题与窄面板实机核对。

---

## 5. 下一批建议

- R7 剩余 P1/P2：fork 记忆起点、上下文 extra 来源门禁、hook 失败策略、浏览器 act/expect、guest 快捷键预置。
- R8 剩余：MCP 添加向导/审查摘要、工具 find/web_search 卡、会话 Info 增强、设置搜索、`/clear` 保留尾展示。
- 验收：在独立 worktree 启动 `pnpm start:debug:ide`，对本批 10 个 UI 入口做明暗主题、窄面板、交互节流和空态核对。
