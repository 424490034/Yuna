# 第十二期 OMP 同步 · G3 生态与协作 遗漏扫描

> 扫描智能体：G3（生态与协作）
> 上游：`D:\code\oh-my-pi`，区间 `2c974c4c29..HEAD`，HEAD `ec6b512c22`（v19.5.1+34）
> 下游：`D:\code\me\yuan-platform`，分支 `vite`
> 扫描范围：`coding-agent/src/{extensibility,mcp,slash-commands,commands,registry,autocomplete,irc,collab,daemon,async}/**`、`packages/{browser-relay,collab-web,wire,metaharness,utils}/**`
> 性质：只读扫描；已登记项见 `70-第十二期OMP同步清单.md` §2/§3，本文只列**新增候选**。
> 分级口径：P1=高价值能力/生态补齐；P2=需要/可灰度；P3=记录/延后；N-A=架构不适用或明确排除。

---

## 1. 概览

- G3 两路 git 变更规模：`coding-agent` 相关路径 **185 commits**，`packages` 相关路径 **146 commits**（含大量版本/changelog/合并提交，去噪后有效功能提交约 120 条）。
- 70 号清单已在 P0/P1/P2 覆盖：MCP legacy GET SSE 重开（P0-07）、双 era stdio 探测、MCP `allowedServers`/`--only-mcp`/`acpServers`、扩展工具审批（`resolveToolApproval`/`getPendingToolApprovals`/`ApprovalBroker`）（T03）、wire `SessionState` 三态、daemon start-failure、异步 observe-only、后台 CPU `/perf`（T08）、Windows Chromium 原生进程控制（T10）、`@int:`/`@mcp:` mention 迁移（§5.1-4）、`disabledExtensions` 更名说明（§5.1-5）。
- 本轮新增候选集中在五类：**扩展运行时新 API**、**skills/subagent 生态**、**协作(collab/irc)行为精修**、**browser-relay/daemon 等基础设施健壮性**、**slash/autocomplete/CLI 命令面**。
- 下游为 Electron IDE（自建 `src/main/utils/aiRuntime/ide/**` + `features/yuna/**` 面板），并非直接复用 OMP 的 TUI/registry 模块；因此多数候选是"下游需在自有实现上对齐语义"，而非源码搬运。
- 结论：新增候选 **18 项**（P1×3 / P2×8 / P3×5 / N-A×2，另含若干子项并入）。

---

## 2. 新增候选表

| ID | 候选 | 上游证据（commit / 文件） | 下游现状 | 级别 | 落点建议 |
|---|---|---|---|---|---|
| G3-01 | 扩展运行时新 API：`ctx.startAsyncJob`（扩展发起 agent 可见后台 job）、`ctx.startAgent`（扩展把外部运行的 agent 显示为子代理）、context breakdown 暴露给扩展 | `514a2a8271`、`fd17475016`、`100a4b5327`；`extensibility/extensions/{async-jobs.ts,agent-run.ts,types.ts,runner.ts}` | **部分/缺失**：下游 `features/yuna/extensions/extManifest.ts` 仅有 menus/walkthroughs 等清单点，无 asyncJob/agent 运行时 API；后台 job UI 存在（`asyncJobRpc.ts`）但非扩展入口 | P1 | `src/main/utils/aiRuntime/ide/extensions/**`、`extensionsRpc.ts`、`extManifest.ts` |
| G3-02 | skills/subagent 生态：agent 定义限制子代理可见 skills（`skills:` allowlist）、revival/plugin 升级保留 allowlist、可重复 `--skill <path>`、agent `mcp:` frontmatter 限定子代理 MCP servers | `9c318a1ea9`、`e440107609`、`91be0a8307`、`1541f0deef`；`extensibility/skills.ts`、`task/{types,executor,persisted-revive}.ts`、`mcp/server-scope.ts` | **部分**：下游 subagent 有 `mcpServers` allowlist（`agents/subagents/subagentPersistence`+`migrateAgentConfig`）；skills 级 allowlist/`--skill` 标志未验证到 | P1 | `src/main/utils/aiRuntime/agents/subagents/**`、`ide/extensions/skills*` |
| G3-03 | 协作增强：计划评审镜像到可写 guest、报告 host 等待的输入类型、打开时分类镜像请求、guest 中途离开结算 host run 状态、transcript 续读校验身份、guest compaction/retry 对账 | `c19a0ed6d4`、`49ed580fc3`、`b000b7ce29`、`9fb37e220c`、`6346c67964`、`062b210dac`；`collab/{host.ts,guest.ts,registry.ts}` | **部分**：下游 collab 有 stream/settings（`features/yuna/components/settings/collab/**`），仅处理 message/compaction entry，无 plan-review 镜像与 host waiting-kind | P1 | `src/main/utils/aiRuntime/ide/collab*`、`features/yuna/.../collab/**` |
| G3-04 | MCP 体验收敛：连接前发布工具 + 命名 idle 检查、连接横幅/spinner/wizard 健康检查在 abort/failure 收敛、SSE keep-alive comment 作为 connection ping | `7b87843257`、`3b2ef2abea`/`9869b815cb`、`e26b204663`；`mcp/manager.ts`、`packages/utils/src/stream.ts` | **部分**：下游有 MCP 面板/健康态（`McpServerMetricsBadges` 等），未见"连接前发布工具"与 keep-alive ping 语义 | P2 | `src/main/utils/aiRuntime/mcp/**`、`hooks/useMcpStatusEvents.ts` |
| G3-05 | browser-relay 能力扩展：`browser.relayBrowser` + Helium、chill 重启（无 debug infobar）、tab debugger attachment 跨 relay link 共享、relay 下载/Chrome 弹窗/detached PDF tab 修复、heartbeat watchdog 清孤儿 rpc 子进程 | `c93c2520e9`/`73e81443d6`、`9ca7ba7762`、`d1a0da6422`、`7ce9ffcfc7`、`2b48537209`/`2ffdc29189`；`packages/browser-relay/**`、`tools/browser/settings.ts` | **部分**：下游有 `apis/browserRelay.ts`、`browserRelayRpc.ts`、`BrowserRelayGuideCard.tsx`；无 Helium/relayBrowser/chill 配置键 | P2 | `src/main/utils/aiRuntime/ide/browser/**`、`browserRelayRpc.ts` |
| G3-06 | daemon 健壮性：旧 daemon 丢 welcome 后重连、忙时拒绝的升级重试、launch-claim 锁不可用也启动、socket 拒绝访问快速失败、经 daemon 协调 live project move、启动项目 dotenv 不进 daemon | `7c99f8fe38`、`d90dca78b5`、`10accf46ae`、`b77d0c383c`、`a7fd868d39`、`58f2c2501a`；`daemon/{client,server,launch,protocol}.ts` | **部分/不同构**：下游为 nodeServer+进程内运行时，无 OMP 式 daemon 重连/升级协议；如需对齐需自建等价语义 | P2 | `src/main/utils/nodeServer/**`、`utils/aiRuntime/ide/daemon*` |
| G3-07 | 扩展 hook 合并语义：`session.compacting` 多 handler 结果合并/上下文拼接/后续返回 undefined 保留前值 | `55eaa61e71`、`8ab92ed80d`、`6ca3cc1cb4`；`extensibility/extensions/runner.ts` | **部分**：下游自有压缩链路，无"多扩展 handler 合并"语义 | P2 | `src/main/utils/aiRuntime/ide/extensions/runner*`、压缩链路 |
| G3-08 | extensions 配置层级：`enabledExtensions` 项目重新启用全局禁用、`disabledExtensions` 跨层合并（非替换）、`/extensions` 项目配置下开关 | `31cebd1df4`、`0cd1160e2e`、`e0d5c841c1`；`extensibility/settings.ts`、`inventory/extension-dashboard.ts` | **缺失**：下游仅见 `disabledExtensions`（2 处），无 `enabledExtensions` 与跨层合并 | P2 | `features/yuna/.../extensions/**`、`src/main/.../ide/extensions/**` |
| G3-09 | slash/autocomplete 生态：内联斜杠命令与子命令、命令补全按 frecency 排序、`/model` `/switch` 补齐模型面板 + 速度后缀、`/slow` 裸切换对齐 `/fast` | `cc70b2496d`、`6e8a4ab1b7`、`85003b0165`、`eca5412f32`、`3a9f9bb8b6`；`autocomplete/**`、`slash-commands/builtin-modes.ts` | **部分**：下游有 `composerSubcommandCompletion.ts`/`ComposerSlashMenu`，但 frecency、模型面板补全、`/slow` 语义未验证对齐 | P2 | `features/yuna/utils/composerSlashCommands*`、`hooks/useComposerSlashCommand.ts` |
| G3-10 | wire/RPC JSON-lines 转义 U+0085/U+2028/U+2029，避免行分隔符破坏 JSONL/RPC 帧 | `a887bf01e9`；`modes/print-mode.ts`、`modes/rpc/rpc-frame.ts`、`rpc-messages.ts` | **缺失**：下游未检索到该转义 | P2 | `nodeServer/server/ideAsync/rpc*`、流式帧编码 |
| G3-11 | IRC 卡片折叠进 Tern work run（作为 notes），不再散列 | `d3e91d32ce`（#21508）；`ui/tools/irc.tsx`、`ui/transcript/messages/panel.tsx` | **部分**：下游 `utils/aiRuntime/ide/irc/meshHost.ts` 有 IRC 网格，未见"折叠进工作运行"渲染 | P2 | `features/yuna/.../panel/**`、`irc/**` |
| G3-12 | CLI 命令面：`omp spot`（spotlight 排序 + stdin）、`omp render-system`、`omp mv --virtual`、`omp import-claude`、Antigravity(agy) 会话导入、`--output-schema` 严格默认/exit4/json | `db5f6dab1b`、`72c608d70e`、`48b6621573`、`d8a75cd710`、`24249f543f`、`9400153605`/`b3513b52cb` | **部分/缺失**：下游有 Antigravity CLI 运行器，但无会话导入；spot/mv --virtual 属 OMP CLI 语义 | P3 | CLI/命令层 |
| G3-13 | slash 新命令：`/annotate` 引用 `path:line`、`/modelpreset` 打开当前预设并即时过滤、`/debug request`、`/dirs` 报告化、`/secrets rm #<n>` + not-a-secret | `5a42105510`、`0c0f19b591`、`33f7a57cdb`、`a52a3ae70f`、`2381a1cf98` | **部分/缺失**：下游有 slash 帮助与命令菜单，具体命令未验证 | P3 | `features/yuna/components/menus/**`、`SlashCommandsHelpPop.tsx` |
| G3-14 | subagent 生命周期/后台配置：限制内存中存活的已完成子代理、子代理后台 job 完成处理可配置、运行行显示子代理自动重试 | `3308f53110`、`b21bae3d38`、`62afaf9db8` | **部分**：下游有 subagent 持久化与运行时行，内存上限/完成处理配置未验证 | P3 | `aiRuntime/ide/chat` + `agents/subagents/**` |
| G3-15 | utils 公共能力：WAL-safe 共享 SQLite reader + 严格绑定、`runAsBun` 安装超时/部分缓存失效、EPROTO/TLS 瞬态、Chrome UA 统一、parseHTML 保留 svg camelCase、`${a}-${b}` 不按公式、oversized JSON 不等待取消、rate-limit 小时分钟计分钟、agent cache 走 `getAgentCacheDir` | `a5645d7dc6`、`16ca3b782a`、`fcb07b96b6` 等、`8c4e1d700c`、`c0cfe3f7b2`、`b3e9aa96b0`、`d56f2ebaa4`、`b9e05e3eb9`、`a3dfd3264a`、`ee7536c8c1` | **部分**：下游用自有 `sqlite3/knex`，能力方向不同；其余条目为通用修复 | P3 | `src/main/utils/**` |
| G3-16 | metaharness/tb：OpenRouter 退役模型替换 flash pool、`reward.json` 回退、host-defined providers 经 per-run loopback tunnel、sandbox 切 e2b SDK | `8c7359ebed`、`b4bfecc471`、`64ff67e9b0`、`ba4de05bdd` | **N-A**：70 §4 已定 metaharness 目录整体不适用（评测沙箱基础设施） | N-A | — |
| G3-17 | collab-web：为 web guest 标记预选 ask 选项 | `88177c339b` | **N-A**：70 §4 定 `packages/collab-web` 不适用 | N-A | — |
| G3-18 | ask 工具：表单答案可编辑图片 chips | `c33d59ada6` | **部分**：下游 ask 表单存在，图片 chip 能力未验证；归 T09 媒体族影子项 | P3 | `build-in tool ask` 前端表单 |

---

## 3. 重点项详述（Top 10）

### G3-01 扩展运行时新 API（P1）
- 上游新增三个扩展可调用能力：
  - `ctx.startAsyncJob`：扩展发起 agent 可见后台 job，结果以 follow-up 回到会话（`514a2a8271`，`extensibility/extensions/async-jobs.ts` 115 行 + `runner.ts`/`types.ts`）。
  - `ctx.startAgent`：扩展把外部正在运行的 agent 显示为子代理，贯通 `collab/host.ts`、`irc/bus.ts`、`rpc-subagents`、`interactive-mode`（`fd17475016`，新增 `agent-run.ts` 596 行）。
  - context breakdown 暴露给扩展（`100a4b5327`）。
- 下游：扩展清单仅声明菜单/walkthroughs 等 UI 点（`extManifest.ts`，检索项 `walkthroughs`/`menus`），后台 job UI 由 `asyncJobRpc.ts` 独立提供，**扩展无法作为一等公民发起/展示**。属于生态能力缺口，非简单修 bug。
- 建议：在 `extensionsRpc.ts`/`extManifest.ts` 侧评估是否引入等价 API；若短期不做，记 P1 待决。

### G3-02 skills/subagent 生态（P1）
- 四件事：`9c318a1ea9` agent 定义 `skills:` allowlist 限制子代理可见技能；`e440107609` 让 allowlist 跨重启/插件升级保留（`persisted-revive.ts`、`session-entries`）；`91be0a8307` 可重复 `--skill <path>`；`1541f0deef` agent `mcp:` frontmatter 用 `mcp/server-scope.ts`（171 行）限定子代理 MCP servers。
- 下游：`agents/subagents` 有 `mcpServers` allowlist（`migrateAgentConfig({mcpServers:['server-a'], mcpMode})`），说明子代理 MCP 限定已有雏形；skills 维度与 CLI `--skill` 未验证。
- 建议：先核对 skills allowlist/revival 保留，再决定是否补 `--skill`。

### G3-03 协作增强（P1）
- 6 个精修：计划评审镜像到可写 guest（`c19a0ed6d4`）、host 报告等待输入类型（`49ed580fc3`）、打开时分类镜像请求（`b000b7ce29`）、guest 中途离开结算 host run 状态（`9fb37e220c`）、transcript 续读校验身份并支持 rewrite 重开（`6346c67964`）、guest compaction/retry 对账（`062b210dac`）。
- 下游：`collabStreamModel.ts` 只处理 `entry-append`/`compaction`/`scope-update`，`CollabSharedSessionView` 无 plan-review 与 host waiting-kind 展示；属协作可写 guest 体验缺口。
- 建议：按下游 collab 协议（`collabTypes.ts`）逐项评估，优先 host waiting-kind 与 plan-review 镜像。

### G3-04 MCP 体验收敛（P2）
- `7b87843257` 连接前先发布工具并命名 idle 检查；`3b2ef2abea` 连接横幅/spinner/wizard 健康检查在 abort/failure 收敛；`e26b204663` 把 SSE keep-alive comment 暴露为 connection ping（`packages/utils/src/stream.ts` + 多 provider）。
- 与 P0-07（legacy GET SSE 重开）不同：此为"连接态可视化与工具发布时序"。
- 下游有 MCP 状态徽章与状态事件 hook，但未见"连接前发布工具"和 keep-alive ping 语义。

### G3-05 browser-relay 能力扩展（P2）
- `browser.relayBrowser` 设置项 + Helium 浏览器支持（`c93c2520e9`/`73e81443d6`）；`chill` 无 debug infobar 重启（`9ca7ba7762`）；每个 tab 的 debugger attachment 跨 relay link 共享（`d1a0da6422`，新增 `worker/attachments.ts` 166 行）；relay 下载/Chrome 弹窗/detached PDF tab 修复（`7ce9ffcfc7`）；heartbeat watchdog 清孤儿 rpc 子进程（`2b48537209`）。
- 下游有 `browserRelay.ts` API 与引导卡片，检索无 `relayBrowser`/`Helium`/`chill`。
- 与 T10（Windows Chromium 原生进程控制）互补，不重复。

### G3-06 daemon 健壮性（P2）
- 6 个修复/增强：旧 daemon 丢 welcome 后重连（`7c99f8fe38`）、忙时拒绝的升级重试（`d90dca78b5`）、launch-claim 锁不可用也启动（`10accf46ae`）、socket 拒绝访问快速失败（`b77d0c383c`）、经 daemon 协调 live project move（`a7fd868d39`）、启动项目 dotenv 不进 daemon（`58f2c2501a`）。
- 下游为 nodeServer 架构，无 OMP daemon 协议；仅 T08 覆盖 start-failure。若下游无对应 daemon 层则多为 N-A，建议按实际 daemon 存在性判定（列为 P2 待决）。

### G3-07 扩展 compacting hook 合并语义（P2）
- `55eaa61e71`/`8ab92ed80d`/`6ca3cc1cb4`：多扩展 handler 的 `session.compacting` 结果拼接、后续返回 `undefined` 保留前值。
- 下游压缩链路自有实现，未见多 handler 合并语义。

### G3-08 extensions 配置层级（P2）
- `enabledExtensions`（项目重新启用全局禁用，`0cd1160e2e`）、`disabledExtensions` 跨层合并而非替换（`31cebd1df4`）、`/extensions` 项目配置下开关修复（`e0d5c841c1`）。
- 70 号 §5.1-5 仅把 `disabledExtensions` 记为"更名 + merge append"的协议项，**未**覆盖 `enabledExtensions` 与跨层合并的完整语义，故作为新增候选，并在 §5 说明关系。

### G3-09 slash/autocomplete 生态（P2）
- 内联斜杠命令与子命令（`cc70b2496d`，`autocomplete.ts` +159、`builtin-registry.ts` 重构）、补全按 frecency 排序（`6e8a4ab1b7`，`agent-storage.ts`/`usage-counter.ts`）、`/model` `/switch` 模型面板补全 + 速度后缀（`85003b0165`/`eca5412f32`）、`/slow` 裸切换（`3a9f9bb8b6`）。
- 下游 `composerSubcommandCompletion.ts` 已有子命令补全雏形，frecency 与模型面板补全未对齐。

### G3-10 wire JSON-lines 转义（P2）
- `a887bf01e9` 在 print-mode 与 RPC 帧转义 U+0085/U+2028/U+2029，防止行/段分隔符破坏 JSONL 帧（含 `rpc-frame.ts`、`rpc-messages.ts` 与测试）。
- 下游未检索到等价转义；若下游 RPC 帧面向流式文本，存在同类风险。

---

## 4. N/A 与排除

- **metaharness/tb 全部（G3-16）**：70 §4 已定 `metaharness` 大部不适用（评测沙箱基础设施，e2b/loopback tunnel/reward.json 属 OMP 评测体系）。N-A。
- **collab-web（G3-17）**：70 §4 定 `packages/collab-web` 不适用（下游无 web guest 协作端）。N-A。
- **`packages/tui`、`site/**`、`docs/**`**：不在 G3 范围或为文档/站点，排除。
- **`@int:`/`@mcp:` mention 迁移**：已由 70 §5.1-4 登记，排除（仅提示其为协议破坏性变更）。
- **MCP legacy GET SSE 重开**：已由 70 P0-07 登记，排除。
- **双 era stdio 探测 / MCP `allowedServers`/`--only-mcp`/`acpServers` / 扩展工具审批（ApprovalBroker）**：已由 70 T03 登记，排除；注意 G3-01 的 `startAsyncJob`/`startAgent`/contextBreakdown 与 T03 的"审批应答"是不同子能力，仅 `ApprovalBroker` 部分重叠。
- **wire `SessionState` three-state / daemon start-failure / 异步 observe-only / 后台 CPU `/perf`**：已由 70 T08 登记，排除。
- **Windows Chromium 原生进程控制**：已由 70 T10 登记，排除（与 G3-05 互补）。
- **`sloppy @@:` 编辑默认 / bash `async` 移除 / `git://` 协议 / `read rev`**：属 G1/G2，不在 G3。
- **Codex `persistent` thinking、AI Ultra/CoralBricks plan-cap**：属 G2/T04/T06，不在 G3。

---

## 5. 与 70 号去重说明

1. **P0-07（MCP legacy GET SSE）** vs **G3-04（MCP 体验收敛）**：前者是"重开机制"，后者是"工具发布时序 + 连接态可视化 + keep-alive ping"，代码点不同（`manager.ts` 不同函数），不重复。
2. **T03（双 era stdio / MCP 白名单 / 扩展审批）** vs **G3-01（扩展 startAsyncJob/startAgent/contextBreakdown）**：T03 的"扩展工具审批（ApprovalBroker）"覆盖 `resolveToolApproval`/`getPendingToolApprovals`；G3-01 是"扩展能发起后台 job / 外部 agent / 读 context breakdown"，属新 API 面，只部分交叉，已在表中显式标注。
3. **§5.1-5（`disabledExtensions` 更名 + merge append）** vs **G3-08**：§5.1 只记录协议更名与合并方向，未覆盖 `enabledExtensions`（项目重新启用全局禁用）与 `/extensions` 项目配置开关修复，G3-08 为补充语义，不取代 §5.1。
4. **T08（wire 三态 / daemon start-failure）** vs **G3-06 / G3-10**：T08 只含 `SessionState` 三态与 daemon 启动失败；G3-06 是 daemon 重连/升级/锁/移动协调，G3-10 是 JSONL 转义，均为独立点。
5. **T10（Windows Chromium 原生进程控制）** vs **G3-05**：T10 偏"原生进程/设备控制"，G3-05 偏"relayBrowser/Helium/chill/attachment/watchdog 的 relay 行为"，互补。
6. **T01/T07（subagent/task 核心）** vs **G3-14**：G3-14 仅列"内存存活上限 / 后台 job 完成处理配置 / 重试行展示"，若 T01 已含则不重复，建议合入时与 T01 负责人对齐。

---

## 6. 建议摘要

- **优先落地（P1，3 项）**：G3-01 扩展运行时 API（决定下游扩展生态上限）、G3-02 skills/subagent allowlist 生态、G3-03 collab 可写 guest 体验。三项均属"能力面缺口"，非单纯 bug。
- **灰度跟进（P2，8 项）**：G3-04/05/06/07/08/09/10/11（含 IRC 折叠），按下游实际模块存在性择机；其中 **G3-10 JSONL 转义** 属低成本高收益，建议优先顺手补齐；**G3-06 daemon** 若下游无对应架构则转 N-A。
- **记录延后（P3，5 项）**：G3-12/13/14/15/18，多为 CLI/命令面与通用工具修复，可随版本基线吸纳。
- **N-A（3 项）**：G3-16 metaharness、G3-17 collab-web、以及 packages/tui/site/docs 排除项。
- **待决点**：
  1. G3-01 是否引入扩展 `startAsyncJob`/`startAgent`（需评估下游扩展运行时边界与安全审批链）。
  2. G3-06 下游是否存在 OMP 等价 daemon 层；若无则整项转 N-A。
  3. G3-02 skills allowlist 是否与现有 subagent `mcpServers` allowlist 合并成统一"子代理能力白名单"。
  4. G3-08 `enabledExtensions`/跨层合并是否并入 70 §5.1-5 的协议变更统一实现。
