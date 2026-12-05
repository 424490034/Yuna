# 第十一期 R7H/R8H：第八批 10 任务并行验收

> 集成分支：`dev/p14-sync`，基线 `2d2bf8730`，最终 HEAD `f5c8b5ab1`。
> 方式：10 个独立 worktree，5+5 两波派发；子代理只写代码/测试并 `git commit --no-verify`，主控统一合并、解冲突、跑门禁。
> 结果：5 个 R7 逻辑任务 + 5 个 R8 UI/展示任务全部合并；定向 Jest 31 套件 / 238 用例通过；typecheck、lint、rules、wiring、check:fast、build 通过。

---

## 1. 任务与提交

| # | 任务 | 分支 | 任务提交 | 结果 |
|---:|---|---|---|---|
| 1 | fork 会话记忆保留起点 | `p14/r7h-01-fork-memory-retain` | `91a322306` | 完成 |
| 2 | 项目级 extra 上下文来源门禁 | `p14/r7h-02-context-extra-provenance` | `4fb87e6f7` | 完成 |
| 3 | hooks 共享事件合并能力 | `p14/r7h-03-hook-shared-event-helpers` | `b5eb462a6` | 完成 |
| 4 | 浏览器 act/expect | `p14/r7h-04-browser-act-expect` | `ad579ea3a` | 完成 |
| 5 | 记忆一次性调用关闭提示缓存 | `p14/r7h-05-memory-cache-retention` | `c9a0a61f9` | 完成 |
| 6 | MCP 添加阶段条与审查摘要 | `p14/r8h-01-mcp-add-wizard` | `78e84ccd3` | 完成 |
| 7 | find 语义结果卡 | `p14/r8h-02-find-result-card` | `cda4bd03a` | 完成 |
| 8 | web_search 来源结果卡 | `p14/r8h-03-web-search-card` | `993a30978` | 完成 |
| 9 | 设置页全局搜索 | `p14/r8h-04-settings-global-search` | `709606f71` | 完成 |
| 10 | 成本徽标显示 fork 基线 | `p14/r8h-05-cost-fork-baseline` | `773dd511a` | 完成 |

合并/修正：
- `346d96bc6`：合并设置全局搜索样式。
- `9c02767b8`：合并 fork 基线与记忆保留导入。
- `8cceceb48`：修正 act 正则解析、设置搜索纯函数文件名大小写冲突。
- `f5c8b5ab1`：fork 时写入父会话花费基线，打通 UI 数据来源。

---

## 2. 关键实现

### 2.1 fork 会话记忆保留起点
- 新增 `forkMemoryRetentionCore`：从 fork header 的 `forkedFrom`/`inheritedThroughEntryId` 推导保留起点；顶层、旧 fork、边界失配安全回退。
- chatRpc fork 时按 header 初始化新会话 `memoryState`，父 transcript 视为已消费；轮次派发透传 `memoryRetentionStart`。
- 记忆抽取基线取「已抽取基线」与「fork 保留起点」较大者，fork 后只抽取锚点之后轮次。

### 2.2 项目级 extra 上下文来源门禁
- `workspaceAncestorContextCore` 增加 `extraProvenance`（复用 `SettingsValueSource`），`collectUserFiles` 对 project/path extra 跳过用户目录。
- user/env/default/缺省保持旧行为；固定 `AGENTS.md`/`RULES.md` 不受影响；depth/包含去重不回归。
- `agentMessagePrepCore` 透传该参数，为 opt-in 门禁。

### 2.3 hooks 共享事件合并
- 新增 `hookSharedEventCore`：`dropMalformedContextMessages`、`mergeToolResultPatches`。
- `HookResult` 增加 `details`/`isError`；脚本 stdout 解析扩展两字段。
- `toolHooksCore` post 分支按字段合并；失败态 `isError:true` 不被后置补丁改成成功；pre block 与审批门不变。

### 2.4 浏览器 act/expect
- 新增 `browserActExpect` 纯函数：visible/has_text/has_value/has_count/url_matches 解析、判定、轮询、超时/abort。
- `playwrightTool` 新增 `act` action：先执行 navigate/reload/click/click_at/mouse_move/hover/fill/press_key/scroll/wait_for，再按真实 DOM/URL 校验。
- 支持 `/pattern/flags` 形式 URL 正则；未知 expect、缺目标、动作失败均明确错误，不误报成功。
- 接入 `ideChatService` schema 枚举与工具描述。

### 2.5 记忆一次性调用关闭提示缓存
- 新增 `oneshotCacheRetentionCore`：支持的 provider 注入 `cacheRetention:'none'`，不支持时原样返回并记录原因。
- `findRelevantMemories` 与记忆抽取/巩固/子代理蒸馏走 helper；主会话调用不变。
- 当前真实开关覆盖 Morph 会话亲和与 Anthropic 不注入 `cache_control`；OpenAI/Google 自动缓存无关闭开关。

### 2.6 MCP 添加阶段条与审查摘要
- 新增服务器时启用 6 段向导：输入 → 传输/鉴权 → 审查 → 保存。
- 审查摘要显示真实 Name/Transport/Command/URL/Auth/Scope；secret 掩码；可返回上一步。
- 保存仍走原 `saveEdit`，保存中 loading/禁用，取消/上一步同步禁用。

### 2.7 find 语义结果卡
- 新增 `AgentFindCard` + 解析/格式化纯函数：score 排序、passages 折叠 3 条、τ/tokens/耗时/费用按真实字段显示。
- 缺字段隐藏；无 details 回退通用卡并保留原始输出；空结果明确空态。

### 2.8 web_search 来源结果卡
- 新增 `AgentWebSearchCard` + 真实 details 解析：provider/model、来源列表、usage、空态、5 条折叠。
- 来源 `target=_blank` + `noopener`；缺字段隐藏；不可解析时回退通用卡。
- 活动行、AgentToolCard、AgentResultCard 三处接入。

### 2.9 设置页全局搜索
- 新增 `settingsGlobalSearchCore`：基于真实 `ALL_SETTINGS_NAV_IDS` 与面板 tab 建索引，标题/描述/key 匹配，大小写不敏感子串 + 子序列模糊。
- 搜索框 140ms 防抖、按页面分组、选择跳转、1.8s 分区高亮、无结果空态、Esc/清除恢复。
- 纯函数文件改名 `settingsGlobalSearchCore.ts`，规避 Windows 下与组件文件名大小写冲突。

### 2.10 成本徽标显示 fork 基线
- chatRpc fork 时用父会话真实 usage 汇总写入 `forkBaseline`；`threadCost` 从 header 透传。
- `useThreadCost` 归一化基线；Composer 成本徽标显示 `费用 $本次 [$旧]`，tooltip 四位精度；缺基线的旧会话保持原展示。
- fork 后本次从零计算，旧花费在括号/明细中显示；负值/非正基线下钳制。

---

## 3. 验证证据

### 3.1 定向 Jest
命令：`pnpm exec jest --runInBand <31 test files>`。

结果：
- Test Suites: **31 passed / 31 total**
- Tests: **238 passed / 238 total**
- 覆盖：fork 记忆边界、extra provenance、hooks 合并、act/expect、一次性缓存、MCP 向导、find/web_search 卡、设置搜索、fork 成本基线。
- 补充：fork 基线生产写入后，`chatRpcForkSession` + `forkBaselineCore` 定向复跑 2 套件 / 13 用例通过。

### 3.2 门禁
| 检查 | 结果 |
|---|---|
| `pnpm run typecheck` | 通过 |
| `pnpm run lint` | 0 error / 16 warning（既有 hook 依赖） |
| `pnpm run rules:check` | 通过（注释脱敏、禁用标识、localhost、依赖位置） |
| `pnpm run check:wiring` | 通过 |
| `pnpm run check:fast` | 通过（docs:lint/lint:changed/rules:changed/i18n:check） |
| `pnpm run build` | 通过（既有 chunk/eval 警告） |
| `git diff --check` | 无空白错误 |

---

## 4. 风险与后续

1. **fork 记忆边界依赖 header 缓存**：旧 fork 无持久边界时回退 0，保持原行为；抽取基线仍是消息下标口径。
2. **extra provenance 为 opt-in**：生产侧 `extraNames` 来源尚未落库，调用方需把真实 provenance 传入；缺省行为不变。
3. **hooks 事件面未全量扩展**：本批先补共享 helper 与 tool_result 字段合并，context/session/turn 事件面仍需后续。
4. **act 动作复用注入执行器**：后续重构动作分发时需保持注入路径；URL 正则支持 `/pattern/flags`。
5. **记忆缓存关闭范围有限**：仅 Morph/Anthropic 有真实关闭路径；OpenAI/Google 自动缓存无法关闭，已显式标注不支持。
6. **MCP 向导仅新增服务器**：编辑既有服务器仍用平铺表单；Auth 步骤未做上游 neutral 跳过特例。
7. **find/web_search 依赖真实 details**：内核不产出对应字段时回退通用卡；字段别名不在表内会隐藏。
8. **设置搜索范围**：内部 tab（如 models.localGateway、tools.builtinTools）只以页面级命中，未逐项索引。
9. **fork 基线口径**：父会话汇总用 `aggregateThreadUsage.total` 写入 own，未拆 subagents/AIU；币种沿用统计汇总。
10. **UI 实机验收**：本批未启动 Electron；MCP 向导、find/web_search 卡、设置搜索、fork 成本徽标需明暗双主题与窄面板实机核对。

---

## 5. 下一批建议

- R7 剩余：hook 事件面扩展与失败策略、daemon 外部进程接管、guest 快捷键预置、R7-10 交付细节。
- R8 剩余：MCP 工具启用/自动批准、市场空态与安装阶段、会话 Info 增强、设置分区顺序/搜索扩展。
- 验收：在独立 worktree 启动 `pnpm start:debug:ide`，重点核对 MCP 向导、设置搜索、find/web_search 卡、fork 成本徽标。
