# 第十一期第四轮 R4-04：上游 CHANGELOG 完整性审计

> 上游：`D:\code\oh-my-pi`（HEAD 19.4.1，基线 `0ba99d7b35` / 19.2.1）；下游：`D:\code\me\yuan-platform`（Electron + React/TS，分支 `vite`）。
> 性质：**只读审计**。不运行 build/test，不修改业务代码；本文件为唯一新增产物。
> 日期：2026-12-03。

---

## 1. 背景

66 号清单由「目录 diff + 11 路功能面分析」生成，存在一类系统性漏检风险：**CHANGELOG 记载但代码分散在多个目录、或夹在 19.4.0→19.4.1 重复条目中的 feature/fix，未被目录 diff 命中**。本轮以 11 个包 CHANGELOG 的 19.3.0 / 19.4.0 / 19.4.1 条目为**逆向索引**，反查 66 号 P0/P1/P2 与第二轮 D01-D11、第三轮 R3-01~R3-11 是否登记，找出遗漏。

审计对象包：`coding-agent, ai, catalog, agent, mnemopi, snapcompact, utils, stats, wire, natives, tui`。

---

## 2. 方法

1. 逐包截取 `## [Unreleased]` 至 `## [19.2.x]` 之前的内容（仅 19.3.0/19.4.0/19.4.1 及未发版），共约 **700 条 bullet**（19.4.1 与 19.4.0 大量并行重复，去重后约 450 条有效变更）。
2. 与 [66-第十一期OMP同步清单](../66-第十一期OMP同步清单.md) 的 §2 P0、§3 P1、§4 P2/N/A、§8 D 表、§9 R3 表逐条比对。
3. 对疑似遗漏项，用 `git log --grep`（上游）定位提交，用源码 grep 定位文件；并全量检索 `docs/omp1期/evidence/phase11-*` 与 `67-第十一期并行搬运计划.md`，区分「真遗漏」与「已深挖但未写进 66 表」。
4. 判定口径沿用 66：P0=协议/正确性/安全/交付破坏性；P1=高价值能力或性能；P2=次要；N/A=架构不适用。

判定结论分三类：**已覆盖**（66 表已登记，或 phase11 证据已深挖）、**新增遗漏**（CHANGELOG 有且 66 与 phase11 证据均未覆盖）、**明确无关**。

---

## 3. 三分类汇总

| 分类 | 数量（条） | 说明 |
|---|---|---|
| A. CHANGELOG 已覆盖 | 约 30 组 | 大部分 P0/P1 主体已在 66/证据登记；个别只在证据或 67 计划出现、66 表未列 |
| B. 新增遗漏 | **22**（P1×7 / P2×15） | 详见 §4，建议补录 R4-01..R4-22 |
| C. 明确无关 | 约 120 条 | tui/CLI/安装发布/语音/主题等，详见 §6 |

> 结论先行：**未发现会影响 66 号 P0 交付正确性的全新遗漏**；遗漏集中在 P1 的**子代理递归默认值、RPC 输入边界、CJK 死循环检测、MCP 系统提示稳定性、忙碌排队、Windows 8.3 路径、压缩 pre-/clear 尾**，以及一批 P2 工具/配置/UX 能力。

### 3.1 A 类：CHANGELOG 已覆盖（映射到 66/证据）

| CHANGELOG 主题 | 66/证据落点 |
|---|---|
| worker 19.4.0 / native 单 addon / job slug | P0-01/02/11、R3-07 |
| restore 不重放 / 子代理不重复 spawn | P0-03 |
| signed content 拒绝 + retries fallback + `compaction_content_mismatch` | P0-04（phase11-01/04） |
| tool loop 未解析连击 + 参数漂移 | P0-05 |
| MCP legacy SSE / 415/422 / elicitation / resource_link / mount | P0-06、P1-03 |
| 690K 阈值 | P0-07 |
| OAuth state/access_denied/超时/signOut/sign-out hook | P0-08（phase11-04） |
| 摘要分窗 + `summaryMaxTokens` | P0-09、P1-01 |
| provider 身份键 / thinking ladder / `neutralizeDeepseek` / compat | P0-10、P2 |
| SQLite 幂等 schema / stats 并发 / `tool_approvals` / `aiu` | P0-12、P1-08 |
| LSP tsserver 退出 / `lsp reload` / symlink checkout | P0-13、D10 |
| idle 投递 1s / `takeIdle` | P1-01 |
| snapcompact 单字体 / `silver16-bw`→`cjk16-bw` / `retainedPrompts` | P1-07 |
| glob limit / write 截断 / edit notice / bash access / timeout / find 预算 | P1-02 |
| MRTR / 市场插件依赖安装 | P1-03 |
| provider summary / 模型级限流 / overflow-by-code | P1-04 |
| ai cache usage / thinking duration / `onDiscardedAttempt` / 参数增量验证 | P1-05 |
| catalog 长上下文分级 / `serviceTierCost` | P1-06 |
| memory 回溯预览 / Hindsight 主体 | P1-07 |
| stats AI credits / Retry-After 解析 | P1-08 |
| browser relay / 新 native 能力 / wire `interrupted`/tape | P1-09（phase11-08） |
| `toolInterceptor` | **仅 67 §90 P2 + phase11-02 N-1**，66 表未列 |
| 凭据 OS vault 加密（`auth.encrypt`） | phase11-04、R3-09（下游 safeStorage 已对齐） |
| `/skills learned|forget` provenance | phase11-03（66 未列） |
| auto-QA PII / browser header 脱敏 | R3-09 |
| `inheritToolDescriptions`/`normalizedTools`、Codex 远程压缩 reasoning | phase11-07 |
| tokenizer 新族（Qwen2/MiniMax/Llama4/Gemini4） | P2、R2 |
| 分页 SQLite / 大会话临时副本 | P2（仅泛化登记） |

> A 类中「66 表未列但证据/67 已分析」的 `toolInterceptor`、`learned skills` 建议随本轮补录到 66，避免清单与证据失配。

---

## 4. 遗漏项明细表（B 类，建议补录 R4-01..R4-22）

| ID | CHANGELOG 原文（摘要） | 版本 | 上游落点（提交 / 文件） | 下游相关性 | 建议级别 |
|---|---|---|---|---|---|
| R4-01 | "Subagents no longer start their own subagents by default because `task.maxRecursionDepth` now defaults to `1`" | 19.4.0 Breaking | `eb71209b46`；`coding-agent/src/task/settings.ts:525`、`types.ts:280`、`executor.ts:5157` | 下游有 task/子代理；默认不嵌套会改变现有行为 | **P1** |
| R4-02 | "RPC stdin rejects commands over 64 MiB and commands that are not valid UTF-8" | 19.4.1 Fixed | `efbdaef3b3` / `328638dd63`；RPC stdin 入口 | IDE 走 RPC/SDK，超限与非法编码是健壮性/安全问题 | **P1** |
| R4-03 | "Thinking-loop detection now catches real loops in … Chinese, Japanese, and Thai … no longer interrupts valid reasoning that repeats English tool or metric names" | 19.4.0 Fixed | `ab906cf3d6`；`ai/src/utils/thinking-loop.ts` | 中文用户为主；下游 `thinkingLoopDetectorCore` 无 CJK 分段归一 | **P1** |
| R4-04 | "MCP servers that connect, reconnect … disconnect mid-conversation no longer rewrite the system prompt … so the prompt cache survives" | 19.4.0 Changed | `48736259d8`；`coding-agent/src/session/agent-session.ts`、`session-tools.ts` | MCP 动态变更频繁时反复击穿 prompt cache，成本/延迟显著 | **P1** |
| R4-05 | "Prompts sent through ACP/RPC/SDK while the agent is busy now queue instead of failing" | 19.4.0/19.4.1 Fixed | `453739b043`（AgentBusyError auto-retry） | IDE 侧并发发送提示，失败改为排队影响交互语义 | **P1** |
| R4-06 | "Fixed `resolveEquivalentPath` so it expands Windows 8.3 short-name aliases" / "sessions started in a temp folder with an 8.3 short path no longer split" | 19.4.1 Fixed | `12e84a97da`；`utils/src/dirs.ts:172`、`coding-agent/src/session/session-paths.ts` | 下游运行于 win32，短名路径会导致会话分裂/身份不一致 | **P1** |
| R4-07 | "Fixed compaction dropping turns the model could still see when an earlier compaction had kept turns from before `/clear`" | 19.4.0 Fixed | `586294f160`；`agent` compaction | 压缩正确性，长会话历史丢失 | **P1** |
| R4-08 | "`edit` accepts `*** Insert Before Block:` and `*** Insert After Block:`" / Replace Block 引用旧文本视为 Find/Replace | 19.4.1/19.4.0 Added | `2fac175c4d`；edit 语法 | 下游 edit 工具支持的语法面 | P2 |
| R4-09 | "`read` directory listings include sockets, FIFOs and device files, and show size, type and age for recently modified entries" | 19.4.1 Fixed | `b4319ac67c`；read 工具 | 目录读取完整性 | P2 |
| R4-10 | "`NODE_EXTRA_CA_CERTS` now extends the runtime's default trust store … including remote MCP requests" | 19.3.0 Fixed | `555222708a`；`utils`/catalog fetch | 企业自签 CA 场景下 MCP/发现请求 | P2 |
| R4-11 | "`auth.accountPolicies[].reservePct` now protects Anthropic Enterprise and Team usage-billed seats …" | 19.4.1 Fixed | `88dbe73a37`/`aa0a91939e`；`ai/src/auth/policy.ts`、`select.ts:662` | 多账号/团队额度路由 | P2 |
| R4-12 | "Added `reasoningSummaryDefault` (`reasoning-summary-default`) to set the reasoning summary level for Responses requests" | 19.3.0 Added | `catalog`（`reasoningSummaryDefault`） | Responses/Codex 推理摘要默认值 | P2 |
| R4-13 | "Image references that can't be resolved are now replaced with text placeholders instead of causing invalid image requests" | 19.4.0 Fixed | `8222377c47`/`8af6e5c98f` | 缺图会话不致整轮失败 | P2 |
| R4-14 | "Tool-call arguments on OpenAI-compatible chat completions hosts show as they stream, so tool cards fill in and speculative … start early" | 19.4.1 Fixed | `f18dab15f4` | IDE 工具卡片流式呈现/提前投机 | P2 |
| R4-15 | "Anthropic requests now use `HTTPS_PROXY`, `https_proxy`, and `ALL_PROXY` without requiring `PI_PROXY`" | 19.4.0 Fixed | `debd64e6ee` | 企业代理环境 | P2 |
| R4-16 | "Paged SQLite reads no longer stall on row counts" / "bound paged SQLite row counts with the listing's probe cap" | 19.4.0/19.4.1 Fixed | `49c8981184` | stats/DB 大表分页 | P2 |
| R4-17 | "Bash `pgrep`/`pkill`/`pidwait` use POSIX extended regex, and `pkill` refuses overly broad signals" | 19.4.1 Fixed | bash builtins | 命令安全（防误杀进程） | P2 |
| R4-18 | Extension API additions: `parentToolCallId`/`itemIndex`、`ctx.cancelAsyncJob(id)`、`agent_view_changed` | 19.3.0/19.4.1 Added | `977da56045`、`2b949222a9` | 扩展/后台 job 控制 | P2 |
| R4-19 | Hindsight：会话结束时保留未 retain 轮次；`hindsight.mentalModelMaxTokens`；recall query 截断；首轮 recall 10s 超时转关键词 | 19.4.0/19.4.1 Added/Fixed | `agent/mnemopi` | 仅当下游启用 Hindsight 后端 | P2（条件） |
| R4-20 | "`find` on a single named file searches the whole file … reports an error when too large" | 19.4.1 Fixed | find 工具 | 单文件搜索完整性 | P2 |
| R4-21 | "Resuming a session that continued in another file reliably opens the newer copy" | 19.4.1 Fixed | 会话恢复 | 会话正确性 | P2 |
| R4-22 | Tool-call loop guard: repeated idle `vibe_wait` now trips it; `tool_result` handlers no longer reset it | 19.4.1 Fixed | loop guard | 对 P0-05 的行为补强 | P2 |

> 说明：R4-01..R4-07 为**代码面从未在 phase11 证据出现、且 IDE 相关性明确**的真遗漏；R4-08..R4-22 为工具/配置/健壮性 P2，量小可批量登记。

---

## 5. 建议补录条目（可直接追加 66 号）

### 5.1 建议进入 P1（追加到 §3）

- **R4-01 子代理递归默认值**：`task.maxRecursionDepth` 默认 1，嵌套子代理需显式置 2 或 -1；核对下游 task 分发链路默认值并决定是否跟随。
- **R4-02 RPC 输入边界**：stdin 记录上限（~64 MiB）与 UTF-8 校验，超限/非法编码返回解析错误。
- **R4-03 thinking-loop CJK**：无空格文种（中/日/泰）循环检测 + 不误杀英文工具名重复；对齐下游 `thinkingLoopDetectorCore`。
- **R4-04 MCP 系统提示稳定**：MCP 连接/重连/断开改为隐藏 notice，不重写 system prompt，保 prompt cache。
- **R4-05 忙碌排队**：ACP/RPC/SDK 在 agent busy 时排队而非失败。
- **R4-06 Windows 8.3 路径**：`resolveEquivalentPath` 展开短名，会话/工作区身份按长名规范化。
- **R4-07 压缩 pre-/clear 尾**：上一次压缩保留的 `/clear` 前轮次，下次压缩不得丢弃。

### 5.2 建议进入 P2（追加到 §4）

- R4-08 edit Insert Before/After Block。
- R4-09 read 目录项类型/大小/时间（含 socket/FIFO/device）。
- R4-10 `NODE_EXTRA_CA_CERTS` 信任扩展。
- R4-11 `auth.accountPolicies[].reservePct`。
- R4-12 `reasoningSummaryDefault`。
- R4-13 未解析图片引用降级文本占位。
- R4-14 OpenAI-compatible 工具参数流式。
- R4-15 Anthropic 标准代理环境变量。
- R4-16 分页 SQLite 行数上限。
- R4-17 pgrep/pkill POSIX 正则与过宽信号防护。
- R4-18 扩展 API（parentToolCallId/itemIndex、cancelAsyncJob、agent_view_changed）。
- R4-19 Hindsight 细节（条件启用）。
- R4-20 find 单文件全量/过大报错。
- R4-21 resume 打开较新副本。
- R4-22 loop guard idle vibe_wait / tool_result 不重置。

### 5.3 建议回填 66 表（已在证据但未入清单）

- `toolInterceptor`（67 已列 P2，66 §4 缺）→ 补 P2。
- `/skills learned|forget` provenance（phase11-03）→ 补 P2（与「Skills 全文描述」并列）。
- 凭据 OS vault 加密（phase11-04/R3-09）→ 在 P0-08 备注「下游 safeStorage 已对齐，仅需核对无明文降级」。

---

## 6. 明确无关（C 类）

- **`packages/tui` 全部**：fullscreen、codeFrame、spinner、主题/符号、状态行、Tern 渲染、鼠标、SIGWINCH、图片协议等（66 §4 已声明排除）。
- **CLI/安装/发布**：`--preset`、`omp mv/toks/debug/gc/auth key`、`--uninstall/--purge`、OSC 7577 Program Resume、安装脚本。
- **语音/音频**：xAI STT、local parakeet/gigaam、speech.cloud、Codex live voice、`/live` 面板。
- **provider 增删**：kimi-code-global、Verda、ArkaneCloud、Refuseless、Antigravity 移除、auth-gateway `/v1/spotlight` / `response_format` 透传（下游非网关）。
- **prompt 引擎**：Handlebars→Jinja（下游自有装配，66 已 N/A）。
- **`images.autoResize`→`noAutoResize`**（下游无该设置，66 已 N/A）。
- **TSP/tape UI 协议、collab-web、metaharness、robomp/CI、Bazel 改名**（66 已排除）。
- **主题路径穿越防护**、`config.yml` 注释保留（下游配置非 YAML）。
- **依赖版本跟随**：Babel8/Otel3/React/Vite/puppeteer/TS7（66 已排除）。

---

## 7. 风险

1. **CHANGELOG 聚合失真**：单条 bullet 常对应多提交，`git log --grep` 仅能命中含关键词的提交；个别文件落点为推断（R4-12/R4-20/R4-21 未逐文件确认）。
2. **版本未发版条目**：`Unreleased` 段（如 `images.noAutoResize`、shell `ShellDeadline`、`TouchSession`、`resolveSnapcompactFont` async）不在 19.4.0/19.4.1 发布面，本轮按「未发版」不计入补录，需后续随发版复核。
3. **下游自研覆盖**：R4-04/05/07/13 等下游可能已用自研机制等价实现，补录前需按文件核对，避免重复建设。
4. **P2 体量膨胀**：22 条补录会使 P2 进一步膨胀；建议 P2 仅登记不排期，P1 七项进本轮 W0 之后的核对清单。
5. **只读边界**：本轮未运行 build/test，未验证 `task.maxRecursionDepth` 默认值对下游 worker 的实际影响，实施前需以 19.4.0 worker 实测确认。

---

## 8. 证据索引

- 上游 CHANGELOG：`packages/{coding-agent,ai,catalog,agent,mnemopi,snapcompact,utils,stats,wire,natives,tui}/CHANGELOG.md`（19.3.0/19.4.0/19.4.1 + Unreleased）。
- 提交定位：`eb71209b46`、`efbdaef3b3`、`ab906cf3d6`、`48736259d8`、`453739b043`、`12e84a97da`、`586294f160`、`2fac175c4d`、`b4319ac67c`、`555222708a`、`8222377c47`、`f18dab15f4`、`debd64e6ee`、`49c8981184`、`977da56045`、`2b949222a9`。
- 关联：66 号清单 §2/§3/§4/§8/§9；67 号计划 §90；`phase11-01..11`、`phase11-r3-*` 证据。
