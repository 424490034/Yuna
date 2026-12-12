# 70 - 第十二期 OMP 同步清单（19.4.1 → 19.5.1，分析 HEAD 19.5.1+34）

> 上游：`D:\code\oh-my-pi`，基线 `2c974c4c29`（v19.4.1，第十一期分析 HEAD）→ HEAD `ec6b512c22`（`v19.5.1` + 34 commits，`v19.5.1-34-gec6b512c22`，2026-12-11）。
> 区间：**2802 commits / 3839 files**（+259415 / −63691；剔除 `site/**`、`docs/**`、`*.md` 后源码/配置 3492 files，+237316 / −61274）。跨越 14 个发版：19.4.2 … 19.4.11、19.5.0、19.5.1。
> 下游：`D:\code\me\yuan-platform`，分支 `vite`；第十一期（p14）已全部合入 `vite`（仅 `p14/verify-a/b` 验收草稿未合），worker 当前锁 `@oh-my-pi/pi-coding-agent@19.4.0`。
> 方法：**10 路只读并行分析**（T01~T10），逐轨证据见 §9。本轮**只分析、未改业务代码、未建 worktree**。
> 交付目标：**v19.5.1（已发版）**；`v19.5.1` tag 之后 34 个提交属「未发版」，仅登记、默认不搬（见 §6）。
> 口径：P0=协议/正确性/安全/交付破坏性；P1=高价值能力或性能；P2=次要/可灰度；P3=记录/延后；N/A=架构不适用或明确排除。

---

## 1. 总体结论

1. **版本与前置**：下游 worker 仍锁 19.4.0，本轮交付目标 19.5.1。`worker 升级 + natives 双变体重建 + catalog 重生成` 是工具/协议/native 类搬运的**统一前置**（T02/T05/T06/T10 均依赖）。
2. **工具面发生模型级破坏性变更**：bash 删除 `async`（后台改受跟踪 job）、编辑默认切到 `sloppy @@:` 语法、`read` 删除 `rev` 改 `git://show/<rev>:<path>`、新增 `git://status|log|diff` 协议族。这三类若不同步，worker 升级后旧调用会被拒。
3. **正确性缺口集中在**：同批多工具 effect 依赖排序、自动重试 saga 取消、reasoning 拒答有界重试、远端压缩前缀 kept 边界、MCP legacy SSE 关闭后自动重连。
4. **安全不变量**：外部托管 OAuth（`setSource`/借用凭据）的「不落盘 / 不发 broker / 失败仅临时 block / DPoP 私钥不外泄」，下游缺失。
5. **能力增量**：Google AI Ultra 登录与池化月度用量、CoralBricks plan-cap lane、命名密钥 + 粘贴检测重写、GPT-6.3 Astra（`persistent`/922K/长上下文阶梯价）、Qwen/Ollama 工具调用自愈、snapcompact 计费与帧布局、thinking timeline 合并。
6. **已具备/可规避**（核验项，不阻塞）：shake 改写工具参数（下游从不碰 `part.args`）、stats 符号链接死循环 OOM（下游 realpath 去重已规避）。

---

## 2. P0 汇总（本轮必须处理）

> 分为「版本前置 / 工具与协议 / 内核正确性 / 安全 / 核验」五组。状态列：缺失=需搬；部分=需补齐；已合规=核验守护。

| ID | 项 | 轨 | 上游落点/提交 | 下游现状 | 状态 |
|---|---|---|---|---|---|
| P0-12 | **worker 版本单一源 19.4.0 → 19.5.1** | T10 | `build/ide-tool-poc/package.json`（唯一源）+ `scripts/lib/engine-version.mjs`；`build/ide/package.json`、`build/ide/dist/engine-version.json` 由脚本派生 | 锁 19.4.0 | 缺失（前置） |
| P0-13 | **rust/ide 重导重版本抬升**：移除 `tty_writer`、新增 `chromium`/`nonce`、vendor 增 `candle-metal-kernels` | T10 | `rust/ide/Cargo.toml`（19.4.1）、`rust/ide/crates/natives/src/lib.rs`、`crates/vendor` | 19.4.1，含 `pub mod tty_writer`，缺 `chromium/nonce` | 缺失（前置） |
| P0-14 | **natives 双变体重建 19.5.1 + 双包版本一致 fail-loud** | T10 | `@yuna-platform/ide-natives` / `@oh-my-pi/pi-natives`；`scripts/bundle-ide-tool.mjs`、`scripts/natives-matrix.mjs`、`scripts/verify-worker-staging.ts` | 双包均 19.4.1 | 缺失（前置） |
| P0-04 | **bash 删除 `async`**、删 `bash.autoBackground.*`/`bash.reapBackground`，`&` 作业改受跟踪 job | T02 | `tools/bash/**`；changelog 19.4.x | 下游 catalog 仍含 `async`（`ide-tool-catalog.json:125`）；`ideNativeTools.ts`/`asyncAutoBackground.ts` 依赖 | 缺失 |
| P0-05 | **编辑默认改 `sloppy @@:open/@@:find/@@:rep(n)`**（模型面破坏性） | T02 | `edit/**`；19.5.0 默认 sloppy | 默认 `hashline`，无 `@@:` 解析 | 缺失 |
| P0-06 | **`git://status/log/diff/show` 协议族** + `read rev` 改 `git://show/<rev>:<path>` + >64KiB patch→`local://<N>.log` | T02/T10 | `internal-urls/**`、`tools/read`、`crates/vcs`；`#22495/#22497/#22496`、`de03322b35` | 无任何 `git://`；`read` 仍带 `rev` | 缺失（依赖 P0-12/13） |
| P0-07 | **MCP legacy GET SSE 关闭后自动重连**（`Last-Event-ID` 续传/无则新开/退避+上限/批消息） | T03 | `mcp/host/http-upstream.ts:345/391`，`MAX_IDLE_SSE_RECONNECTS`；`7de7408012` | `remoteHttp.ts:346 #listenLoop` 流结束即止、不重连 → 通知静默 | 缺失 |
| P0-01 | **同批多工具按 effect 依赖排序**（`ToolEffect`/`effectWaitsFor`/`earlierSettled`；删 finalized-call 投机通道） | T01 | `f972b51d69` | AI SDK 并发执行无 effect 元数据 → 读旧写/同文件写竞态 | 缺失 |
| P0-02 | **自动重试 saga 取消收口** | T01 | `fbce40a8bf` / `64a4a28e7c` | `retryRecoveryCore` 无 saga → 卡死指示器/`prompt()` | 缺失 |
| P0-03 | **`reasoning_extraction` 拒答有界重试 + 外模型 reasoning 不外泄** | T01 | `0425748b00` | 缺 | 缺失 |
| P0-10 | **远端压缩前缀按读取方形状截断**，kept 边界不断并行工具批次 | T07 | `13478e2796`（19.4.10） | `splitCompactionPrefix` 架构不同；kept 边界需实测 | 部分/需对拍 |
| P0-08 | **借用/外部托管 OAuth 安全不变量**（`CredentialSource`：不落盘、不发 broker、omp 不刷新、失败仅临时 block、DPoP/Kiro 私钥不外泄） | T04 | `0b14ebebad src/auth/sources.ts`、`auth/pool.ts` | 缺 `setSource`/`SourcedCredentialStore`/`lent` 全套 | 缺失 |
| P0-09 | **shake 不重写工具调用参数**（大工具输入随输出一起 drop，不留 `[shaken ~N]` 进 args） | T07 | `efd53c27ef`（**v19.5.1 之后**，无争议 fix） | `shakeHistoryForModelSend` 只改 `part.result`、不碰 `part.args` | **已合规**，补回归守护 |
| P0-11 | **stats 会话遍历符号链接死循环 OOM** | T08 | `#22253`（19.4.10） | `sessionStoreScanner.ts:70` 两级遍历 + realpath 去重 | **已规避**，核验 |

> **P0 计 14 项**：其中 3 项版本前置、4 项工具/协议、4 项内核正确性、1 项安全、2 项核验已合规。

---

## 3. P1 汇总（按轨归并，共 ≈53 项）

### T01 Agent 核心（13）
- rewind/branch/tree 统一为 in-place move + 会话树 + 项级切割 + notice 行 fork（`cdd6f0de72`/`5cab7d8349`/`3ecbec1816`）。
- yield 共享驱动 + 增量节替换完整结果 + 被动任务不顶替 + 明确停止零提醒（`f4eaaf626a`/`1f1145e4d4`/`86d5d7564c`）。
- TTSR 工具调用声明/散文去重/重试再交付（`3853670c5a` 等）。
- `continuesTurn` 工具循环中途回切 primary（`3bfd36fa84`）。
- 模型切换立即生效、下一轮前压缩（`fce529fb54`/`78f282f959`）**【未发版】**。
- `thinkingLevelCeiling` 改 `(model)=>Effort`、`task.maxEffort` 扩展为按模型；`AgentContinueOptions.firstRequestEffort`、`onTurnEnd.continuesTurn`、`prepareToolExecutionArguments/transformToolResult/sanitizeToolText`；RichText atom 协议、`secrets.enabled` auto/on/off、删 `relocateForeignReasoning`；会话写盘改 daemon 租约；`SessionModeState.plan` 去 `paused`；`AgentPauseGate.hold()`。其余 8 项见证据。

### T02 工具/编辑（9）
- `read` 外来范围参数翻译为内联选择器。
- judgment 缓存归一化 + 压缩 + 每问题 10000。
- commit `allowEmpty` + draft 32M 字符预算。
- web reader 兼容 `accept-encoding` 压缩；`history://current` 支持 `?detail/?budget/?turns`；`proc:// streams` 作为目录列出；同消息内工具调用 + edit 去 `concurrency:"exclusive"`；Windows 下 bash 别名 Git Bash 路径（`/usr/bin`、`/tmp`、`JAVA_HOME`、`java.exe`）。其余见证据。

### T03 扩展/MCP/技能（3）
- 双 era stdio「discover-first」重探（修复 TS SDK v2 被误判 handshake-era），`peers.ts:906 probeStdio`。
- MCP 会话放行清单 `mcp.allowedServers`/`--only-mcp` 与 `mcp.acpServers`。
- 扩展代答工具审批（`ctx.resolveToolApproval`/`getPendingToolApprovals` + `ApprovalBroker`，首答获胜）。

### T04 认证/凭据/密钥（4）
- Google AI Ultra 登录（device-held DPoP、7 天授权、Disconnect 撤销、plan 缺失不登出）+ 池化月度用量（`28d999a1b0`，tag 后 `7d68550689`）。
- plan-cap 逐凭证 lane（CoralBricks one-at-a-time、outbound bearer SHA256 分片、slot broker fail-open）（`31b472268f`/`1770de4e11`）。
- 命名密钥 `user_secrets`+`@s:` 会话授权 + 粘贴检测重写（移除 `KEY=value` 猜测，`secrets.enabled` 三态）（`ed93236f4a` + tag 后 3 修）。
- 用量配额可见性（retry-after 派生、per-model share、`onDemandOnly`、`setRefreshInterval`）。

### T05 packages/ai 传输（2）
- Qwen/Ollama 工具调用自愈（`<function=…><parameter=…>` 块、Hermes JSON、嵌入 HTML 不误触发）（`bf5aee1289`/`a728c545cf`/`79b564fc69`）。
- provider 错误分类补强（`EPROTO`/TLS、520–524、`MALFORMED_RESPONSE`、`read body failed→overflow`、HTML 摘要）（`8eeb445d0f`/`eeab1c4017`/`002ea62d73`）。

### T06 Catalog/omptype（3）
- snapcompact 图像计费 1089 tok/图 + 200 图/请求（按端点/模型作用域，下游 `imageTokensCore` 固定 1120）。
- GPT-6.3 Astra：`persistent` 思考档（映射 disabled）、`max-context-window 922000`、>272K 分层价（×2/×1.5）、service-tier。
- 按 provider 的服务档位/计划上限（Codex `service-tier-cost`、CoralBricks `max-in-flight 1`、AI Ultra quota）。

### T07 记忆/压缩/Snapcompact（6）
- 超大工具输入「整交换折叠」（大 input 随 output 一起 drop，不留占位）。
- `mnemopi.denseMinCosine` **N/A**（下游 mnemopiBackend 为 JSON+FTS，无向量）。
- snapcompact 2048px 溢出保留中间帧、读取方形状、Gemini 3.5 Flash-Lite 文本归档（依赖外部包升级）。
- OpenAI/Codex 远端压缩 shape/verbosity/Responses Lite 对齐。
- 空闲压缩 cache + spotlight/smolscan + 冷启门 + 统一 `methodOrder`。

### T08 基础设施/协作/统计（6）
- LSP Python `.venv` 激活注入（`VIRTUAL_ENV`/`PATH`，pyright 正确解释器）。
- wire `SessionState.{continueShortcuts,isCompacting,isRetrying}` 协作态。
- stats sloppy 方言解析（`@@:` 历史误计，需与编辑轨合流）。
- daemon `start-failure` 跨调用退避（防 spawn 风暴）。
- 异步 observe-only 不使子代理 `yield` 失效 + running 行 retry/shell step 对齐。
- 后台 CPU 采样 `perf.db` / `/perf` / daemon perf 模块（下游仅看门狗采样）。

### T09 TUI/UI（3，结构照上游、视觉照 yuna）
- Tern 连续 thinking 摘要合并为同一 timeline/计时器（下游 `AgentChatAcpStream.tsx:110` 逐块渲染、各块独立计时）。
- 用户气泡内播放已发送图片/视频/录音（下游 `MediaAttachmentView` 已支持 `<audio>/<video>`，但仅被助理/工具侧引用）。
- 持久化 thinking `∞` 图标 + 状态栏 auto/已解析思考双图标分离。

### T10 Rust/交付（4）
- vcs natives 新能力 `logCommits`/`readTreeDir`/`readTreeBlob`/`vcsGitDiscover(options)`/`VcsDiffOptions.maxInputBytes`（下游 `ideNativesVcs.ts` 扩 5 能力面，服务 `git://show`）。
- fs capability 原生 grep/glob 细节对齐（`nativeFsCore` 标签与回归）。
- addon 导出/加载器收敛（删 `TtyWriter`，`resolveTouchScope` 内部化，`import.meta.dir` 兜底）。
- Windows Chromium 原生进程控制（`chromiumProcesses/Exit/DeviceId`，browser-relay）。

---

## 4. P2 / P3 / N-A（登记，不排期）

- **P2（≈75 项）**：RPC 增量（`clear_context`/`aiu`/`noop`/`exited`/`session_switch`）、`/move` `/wt`、插件 scope 消歧、skillshare integrity、tokenizer 新族、`tier.devin`、compat 字段、记忆嵌入隔离、diff 视图细节、成本/AIU 协议扩展等（逐轨证据 §4 有表）。
- **P3**：文档/注释/站点、`site/tapes`、CHANGELOG 补录、局部命名统一等。
- **N/A（架构不适用/明确排除）**：
  - `packages/tui` 全部（下游为 Electron GUI，无 TUI 载体；仅吸收排班/文案语义）。
  - `packages/collab-web`、`metaharness` 大部分、`python/robomp`、Bazel/CI 平台改名。
  - 上游 catalog 模型行数据（下游自持模型目录，默认 N-A；仅吸收机制如 1089 计费/`persistent`/plan cap）。
  - `sloppy` 作为下游默认方言需产品拍板（在前后端统计口径一致前不落）。
  - 非公开词表、Codex WS 传输、语法约束解码（GBNF）等（沿用历期排除）。

---

## 5. 破坏性变更 / 协议 / 依赖

### 5.1 协议与工具 schema（模型面，必须整链同步）
1. bash wire schema 删 `async`（旧调用被拒），`&`/`nohup`/`setsid` 后台改受跟踪 job + `proc://` + `wait`。
2. 编辑默认方言改 `sloppy @@:open/find/rep`（模型面破坏性）。
3. `read` 删 `rev` 参数，改用 `git://show/<rev>:<path>`；新增 `git://status|log|diff`（`?stat=1&path=`）。
4. `@mcp:` → `@int:` 作用域与主题符号 `mention.mcp` → `mention.integration` 改名；审批事件新契约 `tool_approval_requested`/`tool_approval_resolved`（首答获胜）。
5. `disabledExtensions` 由「层替换」改 `merge:"append"`，新增 `enabledExtensions`。
6. `secrets.enabled` boolean → `auto|on|off` 三态；`DetectedSecretSpan.kind` 收窄（删 env-assignment）。

### 5.2 包/类型（编译面）
- `@oh-my-pi/pi-coding-agent` 与 `@oh-my-pi/pi-natives` **必须同版本升级**（vcs 新导出依赖）。
- natives TS 面：`applyBinaryPatch(+expectedSize)`、`killProcessFamily(去 options)`、移除 `TtyWriter`/`TouchScope`、`PipeStreamInfo.kind`、`displayCount?`。
- `thinkingLevelCeiling` 改 `(model)=>Effort`；`task.maxEffort` 扩展按模型；`AgentContinueOptions.firstRequestEffort`、`onTurnEnd.continuesTurn`。
- compat 轴 `prompt-cache-prewarm` → `prompt-cache-refresh("prewarm"|"replay")`（仅包级，下游未 import，编译面不受影响）。
- snapcompact 19.4.2 外部包同步 → Promise、`denseCompanion` 签名变化（下游 `.d.ts` 需同步）。
- `StreamOptions.relocateDemotedReasoning` 移除（下游从未有）；Audio/Video 内容类型为可选向后兼容。

### 5.3 运行时/依赖
- Rust：**无 edition/MSRV/toolchain 变化**（仍 2024 / 1.101 / nightly-2026-11-08），仅版本 19.4.1→19.5.1、新增 vendor `candle-metal-kernels`、`uuid 1.29.3`、`xutf 2.4.1`。
- `pi-natives` loader 仍 `import.meta.dir` 依赖（Electron 主进程需 `createRequire(.node)` 兜底，沿用历期结论）。

---

## 6. 未发版提交登记（`v19.5.1` 之后 34 commits，默认不搬）

| 提交 | 内容 | 处置 |
|---|---|---|
| `fce529fb54` / `78f282f959` | 模型切换立即生效 + 下一轮前压缩（同源修 bug） | 登记；若 W0 升级后出现问题可并入 |
| `b4245732f1` / `b5e15a9ea9` | Codex `persistent` thinking / ultrafast 回退提示 | 登记（`persistent` 数据面另见 T06） |
| `efd53c27ef` | shake 不重写工具参数（无争议 fix） | **纳入**（P0-09，仅补回归守护） |
| `70a428cdf5` | native audio 输入 + client `video_read` | 登记不搬（下游为转写+抽帧近似） |
| `54d82c8356` / `8c8946df74` | 用户气泡播放视频/录音 | 登记，与 T09 一起评估 |
| `7d68550689` / `8c435cc0ec` | AI Ultra 池化月度用量 / CoralBricks plan-cap lane 收尾 | 并入 T04 P1 评估 |
| `ec6b512c22` / `16512f6629` / `648dff05c0` / `581c521189` | thinking 合并 / ∞ 图标 / 六序列配色 / fast 速度处理 | 并入 T09 评估 |
| `de03322b35` | `git-protocol` 用 `git://show` 替换 `read rev` | 并入 P0-06 |

---

## 7. 版本升级前置（W0，必须先行）

| 步骤 | 落点 | 说明 |
|---|---|---|
| 1. worker 版本上抬 | `build/ide-tool-poc/package.json`（唯一源）→ `19.5.1` | 其余 `build/ide/package.json`、`engine-version.json`、`engineVersion.generated.ts` 由脚本派生，**禁止手改多处漂移** |
| 2. catalog 重生成 | `ide-tool-catalog.json`、`dump-tools` | 校验 bash 无 `async`、edit sloppy `@@:`、git:// 工具 |
| 3. rust/ide 重导 | `rust/ide/Cargo.toml`（19.5.1）、`crates/natives/src/lib.rs`（删 `tty_writer`、加 `chromium/nonce`）、`crates/vendor/candle-metal-kernels` | 走 `scripts/ide-rust/import-upstream.ts` + `rename-map.ts` |
| 4. natives 双变体重建 | `yuna_natives` / `pi_natives` 均 19.5.1 | 双包版本一致性 fail-loud（`bundle-ide-tool`/`natives-matrix`/`verify-worker-staging`） |
| 5. 冒烟 | 13 步冒烟 + 六平台 leaf 校验 | 升级出口判据 |

---

## 8. 风险与待决（已决策：一律按 OMP 设计搬运）

> **决策（Sir，2026-12-12）**：以下所有待决项**不再逐项拍板，直接按 OMP 上游设计与实现搬运**（参考实现优先，不做方案比较）。下表「建议」列保留为参考，实际执行以上游行为为准；遇到下游不可行/冲突时按上游语义就近适配并在证据中记录。

| ID | 事项 | 建议 |
|---|---|---|
| Q1 | 是否接受 `@mcp:`→`@int:` 破坏性改名（需同步 mention 模型与主题符号） | 建议接受并保留旧名过渡 |
| Q2 | 命名密钥（`user_secrets`/`@s:`）与下游 `.yuna/secrets.yml` 如何融合 | 建议先「粘贴检测重写 + 三态开关」再评估命名密钥 |
| Q3 | 是否纳入 AI Ultra / CoralBricks provider 与 plan-cap lane | 建议纳入（依赖 W0 与 catalog 机制） |
| Q4 | sloppy 是否作为下游默认编辑方言 | 建议在统计口径（T08）就绪后随 W0 一并切默认 |
| Q5 | `persistent` thinking 是否纳入（枚举/i18n/badge/主进程解析） | 随 T06/T09 评估，未发版部分仅登记 |
| Q6 | 后台 CPU profile（`perf.db`）是否与看门狗采样双轨 | 建议 P2，由产品取舍 |
| Q7 | 本轮「仅登记 W0 必改点」还是「直接执行升级」 | 视 Sir 启动指令 |
| Q8 | `v19.5.1` 后模型切换两提交是否纳入 | 建议先登记，实测有问题再并入 |

---

## 9. 十轨证据索引

| 轨 | 主题 | 证据 | 统计（P0/P1/P2/P3/N-A） |
|---|---|---|---|
| T01 | Agent 核心与会话运行时 | [phase12-01-agent-core.md](./evidence/phase12-01-agent-core.md) | 3 / 13 / 13 / 3 / 5 |
| T02 | 工具/编辑/执行/Web/审判/提交/内部URL | [phase12-02-tools-edit.md](./evidence/phase12-02-tools-edit.md) | 3 / 9 / 14 / 5 / 5 |
| T03 | 扩展/MCP/技能/钩子/插件/斜杠命令 | [phase12-03-ext-mcp.md](./evidence/phase12-03-ext-mcp.md) | 1 / 3 / 10 / 3 / 2 |
| T04 | 认证/凭据/密钥/用量/账户池 | [phase12-04-auth-provider.md](./evidence/phase12-04-auth-provider.md) | 1 / 4 / 5 / 3 / — |
| T05 | packages/ai 传输与 provider | [phase12-05-ai-transport.md](./evidence/phase12-05-ai-transport.md) | 0 / 2 / 5 / 3 / 3 |
| T06 | Catalog/omptype/模型元数据 | [phase12-06-catalog-omptype.md](./evidence/phase12-06-catalog-omptype.md) | 0 / 3 / 4 / 5 / — |
| T07 | 记忆/压缩/Snapcompact/Eval | [phase12-07-memory-compaction.md](./evidence/phase12-07-memory-compaction.md) | 2 / 6 / 4 / 1 / 2 |
| T08 | 基础设施/统计/wire/协作/中继/daemon/LSP | [phase12-08-infra-collab.md](./evidence/phase12-08-infra-collab.md) | 1 / 6 / 11 / 5 / 8 |
| T09 | TUI/UI/CLI/Prompt/Site | [phase12-09-tui-ui.md](./evidence/phase12-09-tui-ui.md) | 0 / 3 / 2 / 4 / 1 |
| T10 | Rust crates/natives/交付/SDK/python | [phase12-10-rust-delivery.md](./evidence/phase12-10-rust-delivery.md) | 3 / 4 / 7 / 4 / 5 |
| **合计** | — | — | **≈14 / ≈53 / ≈75 / ≈36 / ≈31** |

> 统计为各轨自报，P2/P3/N-A 存在跨轨合并口径差异；以逐轨证据 §2~§4 为准。

---

## 10. 剩余可搬运功能再扫描（并发 5 路，进行中）

> 目的：首轮 10 轨聚焦「正确性/协议/破坏性」；本节对同一区间 `2c974c4c29..HEAD` 再做一次**功能面遗漏扫描**，找出「OMP 有、IDE 缺、逻辑可搬」但未进入 §2/§3 的项，汇总到 [72-第十二期剩余可搬运功能清单](./72-第十二期剩余可搬运功能清单.md)。

| 路 | 主题 | 覆盖路径 |
|---|---|---|
| G1 | 执行内核与工具面 | `packages/agent`、`coding-agent/src/{session,tools,edit,exec,modes,task,thread,atoms,internal-urls,subprocess,web,judgment,commit}`、`crates/{edit,ast,builtins,shell}` |
| G2 | Provider/认证/模型/传输 | `packages/ai`、`packages/catalog`、`packages/omptype`、`coding-agent/src/{secrets,config}`、`crates/{predict,voice,web}` |
| G3 | 生态与协作 | `coding-agent/src/{extensibility,mcp,slash-commands,commands,registry,autocomplete,irc,collab,daemon,async}`、`packages/{browser-relay,collab-web,wire,metaharness,utils}` |
| G4 | 记忆/压缩/可观测/诊断 | `coding-agent/src/{mnemopi,eval,hindsight,autoresearch,perf,debug,lsp,spotlight,size-bench,wm-bench,auto-graph}`、`packages/{mnemopi,snapcompact,stats}`、`crates/{vfs,vcs,xfs,iso}` |
| G5 | UI/提示词/交付/Rust | `packages/tui`、`coding-agent/src/{ui,cli,prompts}`、`site`、`crates/natives` 及其余 crates、`packages/natives`、`scripts`、`sdk`、`python`、`bazel/infra/nix/patches/.github` |

> 状态（2026-12-12）：5 路只读扫描**已完成**，共发现新增候选 ≈74 项（P1 7 / P2 ≈40 / P3 ≈28 / N-A ≈27），汇总见 [72-第十二期剩余可搬运功能清单](./72-第十二期剩余可搬运功能清单.md)。未发版（`v19.5.1` 之后 34 提交）仍按 §6 口径仅登记。
