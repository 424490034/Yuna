# 66 - 第十一期 OMP 同步清单（19.2.1 → 19.4.0，分析 HEAD 19.4.1）

> 上游：`D:\code\oh-my-pi`，基线 `0ba99d7b35`（19.2.1，第十期）→ HEAD `2c974c4c298004bdfd06ec43e153c5c7afabf1f8`（分析 HEAD，tag 19.4.1，2026-12-02；**交付目标 19.4.0**，19.4.1 未发版）。
> 区间：**3560 commits / 6446 files**（+621117 / −1069273）。
> 下游：`D:\code\me\yuan-platform`（Electron + React/TS，分支 `vite`）。
> 方法：11 路只读并行分析（10 路功能面 + 1 路 Rust 专轨），总证据索引见 §14。本轮**只分析未改业务代码**。
> 登记状态：**已完成分析并登记决策，暂不实施搬运**（2026-12-03，按 Sir 指令）。
> 口径：P0=协议/正确性/安全/交付破坏性；P1=高价值能力或性能；P2=次要/可灰度；P3=记录/延后；N/A=架构不适用或明确排除。

---

## 1. 总体结论

1. 上游 Rust 面显著扩张（workspace 19.4.1、edition 2024、rust-version 1.101），native 从「双变体」收敛为**单一 x86-64-v2 addon**（该单 addon 属未发版的 19.4.1，本轮不采用，保留双变体）；本机 stable 1.100.1 仅够 R1-R4，edition2024/1.101 项需 nightly 1.102。
2. 下游 worker 仍锁 **19.2.1**，因此工具执行语义、native 导出、catalog 全部落后；**worker 升级是本轮一切工具/native 类搬运的前置**。
3. 下游主聊天内核为自研 TS，多数会话/压缩/恢复行为**不会**随 worker 升级自动生效，需独立回灌。
4. 关键正确性缺口集中在：恢复重放、签名内容拒绝、工具循环、MCP 传输兼容、压缩阈值与摘要折叠、OAuth 生命周期。
5. Rust 工具链已在本机装好（stable 1.100.1 + nightly-2026-11-08），轻/中量 crate 实测可编译；推荐以 **diff** 作为首个 Rust 化 PoC。

---

## 2. P0 汇总（本轮必须处理）

| ID | 项 | 轨道 | 上游落点 | 下游现状 | 说明 |
|---|---|---|---|---|---|
| P0-01 | worker 19.2.1 → 19.4.0（npm 最新；19.4.1 未发布）+ 工具 catalog 重生成 | 02/09/10 | `packages/coding-agent`、`packages/natives` | `build/ide-tool-poc` 锁 19.2.1 | 前置；升级后 bash 去 `cwd`（`notify` 两版均有）；job slug 属 P0-11，延后 |
| P0-02 | native 单 x64 addon 打包与运行时加载 | 09/10 | `crates/natives`、`packages/natives` | vendor 仅 `*-baseline.node`，19.2.1 | **暂缓**：单 addon `25a1c0e12e` 仅属 19.4.1 且未发版；本轮保留双变体 |
| P0-03 | 恢复不重放已启动工具调用 / 子代理不重复 spawn | 01 | `session/turn-recovery.ts`、`restoreInterruptedTurn` | `restoreInterruptedTurnCore` 无该语义 | 防副作用重复与成本翻倍 |
| P0-04 | 签名内容拒绝短路 + 传输重试耗尽仍 fallback | 01/04 | `ai/error/flags.ts`、`turn-recovery.ts` | 无 `signedContentRejection` / `RetriesExhausted` | Anthropic 400 不可变 thinking 会反复烧钱 |
| P0-05 | 工具循环：未解析连击 + 参数漂移指纹 | 01/07 | `ToolCallLoopGuard`、`unresolvedToolCallIds` | `IdeToolCallLoopGuard` 仅查完全相同 args | 变名变参会漏检 |
| P0-06 | MCP legacy GET SSE 保活 + 415/422 回退 | 03 | `host/http-upstream.ts`、`host/peers.ts` | 流结束即判断开；仅 400/404/405 | 新版 rmcp 服务器直接连不上 |
| P0-07 | 默认压缩阈值 690K 封顶 | 04/07 | `DEFAULT_THRESHOLD_CEILING_TOKENS` | 0.85×窗口，1M≈850K | 1M 级窗口成本/稳定性 |
| P0-08 | OAuth 安全与生命周期 | 04 | `auth/oauth.ts`、`callback-server.ts` | 自研 PKCE/Device Code 缺细节 | 恒定时间 state、access_denied=取消、超时、signOut |
| P0-09 | 压缩摘要分窗折叠 + 预算对齐 | 07 | `agent/compaction/compaction.ts` | 60K 字符硬截断 + 固定 4000 | 长历史摘要丢窗 |
| P0-10 | provider 身份键 / thinking 阶梯 | 06 | `packages/catalog`、`omptype` | 封闭枚举 + 全局 ThinkingLevel | 与上游编译目录两套体系 |
| P0-11 | 异步 job id `bg_N` → slug 兼容 | 02 | `async/job-id.ts` | `proc://bg_N` 硬编码 | **降级**：19.4.0/19.4.1 均无 slug（提交 `1122fba3af` 未发版），下游保持 `bg_` 兼容即可 |
| P0-12 | SQLite 幂等 schema + stats 并发 init | 08 | `utils`、`stats` | 部分缺口 | 多进程/并发一致性 |
| P0-13 | LSP tsserver 退出被误判为「无诊断」 | 10 | `98ce7d5384` `lsp/client.ts` | `lspServerProcess.ts` 无退出解析 | 交付未验证代码；第二轮 D10 新增 |

---

## 3. P1 汇总（本轮优先，按轨道归并）

| 轨道 | P1 项 |
|---|---|
| 01 agent | 压缩回退可读性/跨 provider 切换先 handoff/摘要重试归属；空闲投递 1s 窗口 + `takeIdle`；snapcompact `retainedPrompts`；上下文笔记 journal 位置；`/schedule`；`summaryMaxTokens`/`handoffTimeoutSeconds`；推理拒绝跨 resume 持久化；失败尾连同合成 tool result 删除 |
| 02 tools | `write` 截断投影拒绝；glob `limit` 钳 200 + `requested`；edit `checkoutNotice`/`notice`；bash `access`/`changes`；`timeout`/`tools.maxTimeout`/`notify`；hashline 原语下沉 natives |
| 03 ext/MCP | MRTR/elicitation 闭环；运行时 mount/unmount；OAuth 会话所有权；媒体 blob/resource_link；scoped tool 授权 entry/issuer；市场插件依赖安装 |
| 04 provider | `summaryMaxTokens`/`handoffTimeoutSeconds`；reasoning 梯度对象发现；登录后默认模型采纳；限流按模型/overflow-by-code |
| 05 ai | Responses/Codex 缓存 usage；thinking duration；`onDiscardedAttempt`；overflow 按错误码；模型级限流；tool 参数增量验证 |
| 06 catalog | 价格/context 长上下文分级、serviceTierCost；能力标志族 |
| 07 agent/memory | split-turn 兄弟摘要取消；snapcompact 文本回退保留用户原文；记忆回溯预览居中/原文保全 |
| 08 infra | stats 审批+AI credits 数据面；live 稳健性；relay 重连退避；Retry-After 解析 |
| 09 peripheral | browser relay `pastSessions`/`resume`；新 native 能力（`analyzeBashApproval`/`ShellDeadline`/`ShellAccess`/`TouchSession`/`MessageCounter`/`ThinkingReplay`）；SDK wire 字段 |
| 10 delivery | native 升级前置核对；版本单一来源治理；token-counting 方法论归档 |

---

## 4. P2 / N/A / 明确排除

- **P2**：RPC 增量（`clear_context`/`aiu`/`noop`/`exited`）、cost/AIU 协议、advisor 单轮压缩、todo 推荐识别、Skills 全文描述、Hooks 共享事件、`/move`/`/wt`、插件 scope 消歧、skillshare integrity、tokenizer 新族、`tier.devin`、compat 字段、记忆嵌入隔离。
- **N/A**：`images.autoResize`→`noAutoResize`（下游无该设置）、prompt Handlebars→Jinja（下游自有 prompt 装配）、Bazel 平台改名、robomp/CI、`collab-web`、metaharness。
- **明确排除**：`packages/tui` 全部、CLI flag 面、上游安装/发布/CHANGELOG 脚本、依赖版本盲目跟随（Babel8/Otel3/React/Vite/puppeteer/TS7）。
- **冲突不照搬**：上游主动收缩 Skills/MCP 发现源（删 cursor/gemini/vscode 等）与下游第九期 57 号「广覆盖」方向相反，只吸收信任分级原则。

---

## 5. Rust 专轨结论

### 5.1 环境状态（已安装）

| 项 | 结果 |
|---|---|
| stable | `rustc/cargo 1.100.1`（rustup 1.29.3） |
| 上游钉版 nightly | `nightly-2026-11-08` = `rustc 1.102.0-nightly`，满足 `rust-version 1.101` |
| MSVC | VS 2022 BuildTools 已存在；cmake/ninja 自带但**不在 PATH** |
| 构建实测 | `omp-diff` check 10.1s / **test 12 passed**；`omp-vfs`/`omp-iso`/`omp-web`/`omp-xfs` OK；`omp-ast` 默认需 cmake，关 wasm 12.6s OK，补 PATH 后 24s OK |
| 原生加载 | `pi_natives.win32-x64-baseline.node`（19.2.1）导出 183 符号，`diffLines/diffWords/countTokens` 实测正确 |

### 5.2 Rust 化候选（收益/风险排序）

| 优先级 | 能力 | 对应 crate | 现状 | 建议 |
|---|---|---|---|---|
| R1 | diff | `omp-diff` | 主/渲染多处用 jsdiff | **本轮 PoC**，复用 pi-natives，nodeServer 封装 |
| R2 | tokenizer 计数 | napi `countTokens` | `gpt-tokenizer` 单编码 | 第二轮，建立模型→编码映射 |
| R3 | grep | `omp-xfs` | 主进程手写 readdir | 第三轮，契约对齐 |
| R4 | glob | `omp-xfs` | globby/手写 | 第三轮，gitignore 级联 |
| R5 | web reader | `omp-web` | readability+linkedom+turndown | 第四轮，质量对拍 |
| R6 | edit/AST | `omp-edit`/`omp-ast` | 自研 TS | 中期 |
| R7 | shell/builtins | `omp-shell`/`omp-builtins` | 自研派发 | 大工程，延后 |
| R8 | vcs/commit | `omp-vcs` | **已用** | 仅随 19.4.1 升级 |
| R9 | sqlite 锁 | napi `FileLock` | better-sqlite3 | 中期 |
| R10 | desktop/voice | `omp-natives` | 旧 C++ native | 大工程，延后 |

### 5.3 关键阻塞

1. pi-natives loader 依赖 `import.meta.dir`，本机 Node v24 为 `undefined`；Electron 需实测，失败则走 `createRequire(.node)` 兜底。
2. 本地 leaf 19.2.1 与上游 19.4.1 版本偏斜，新导出（`analyzeBashApproval`）缺失。
3. `omp-natives` 全量重编过重（webrtc/opus/tokenizers/resvg/pdf + 三平台 SDK），应复用发布产物。
4. cmake/ninja/bun 未入 PATH。

---

## 6. 决策登记（已确认，暂不实施）

| 决策 | 结论 | 备注 |
|---|---|---|
| D1 worker 升级 | **采用并行工作区进行本轮升级** | 19.2.1 → **19.4.0**（19.4.1 未发布），含 catalog 重生成 + 矩阵校验 + 13 步冒烟；单 addon 变更暂不采用 |
| D2 Rust 范围 | **diff + tokenizer + grep + glob** | R1 diff PoC + 加载兜底；R2 tokenizer；R3 grep；R4 glob |
| D3 搬运范围 | **P0 全部 + P1 全部** | P2 仅登记；不纳入项见 §4 |
| D4 工作区 | **新建 `D:\code\me\yuan-platform-wt11` 的 12 个 worktree** | 00 集成 + 01..11（11 路功能/Rust 轨） |

> **当前状态**：以上决策仅登记，**本轮不执行搬运**，不创建 worktree、不改业务代码。待 Sir 下达启动指令后，按 [67-第十一期并行搬运计划](./67-第十一期并行搬运计划.md) 执行。
>
> **版本修正（第二轮实测，2026-12-03）**：npm `@oh-my-pi/pi-coding-agent` 最新为 **19.4.0**，**19.4.1 尚未发布**（E404）；`pi-natives@19.4.1` 已发布但 darwin-x64/arm64 leaf 缺失。故 W0 实际目标改为 **19.4.0**（bash 去 `cwd`/加 `notify` 已在 19.4.0）；单 x64 addon 变更 `25a1c0e12e` 仅属 19.4.1，暂不采用。R1-R4 用现有 19.2.1 natives 即可（D11 实测足够）。
>
> **第三轮实证修正（R3-07，2026-12-03）**：19.4.0 六平台 leaf 齐全且自洽，可作 W0 落点；但 **job slug（P0-11）与 retainedPrompts 均不在 19.4.0/19.4.1**（相关提交在 v19.4.1 之后未发版），P0-02 单 addon 也只在未发版的 19.4.1。因此 P0-02/P0-11 降级/延后，retainedPrompts 从「搬运」改为「下游自研可选」。

---

## 7. 第二轮深挖补充（2026-12-03）

第二轮 11 路只读深挖（D01-D11）聚焦可实施性，证据见 §7.1。核心增量：

| ID | 结论 | 影响 |
|---|---|---|
| D01 | W0 目标降为 **19.4.0**；需改 5 处：`build/ide-tool-poc/package.json`、`bun.lock`、`ide-tool-catalog.json`、`piNativesVcs.ts:45`、`scripts/lib/worker-staging-core.ts:5`；bun 1.4.5 已在 `resources/binaries/win32-x64/bun.exe` | W0 可执行，但 19.4.1 单 addon 不可用 |
| D02 | diff 9 文件/11 处调用、tokenizer 4 文件/5 处；6 条 nodeServer 路由；19.2.1 addon 与 jsdiff@9/gpt-tokenizer 金样全等 | R1/R2 可先行，渲染侧异步化是最大回归面 |
| D03 | grep/glob 落点 `openclaw/{grep,glob}/tool.ts`；natives 多读 `.ignore/.git/info/exclude`、grep hidden 默认 true、glob 默认 false、大文件 4MiB 窗口 | R3/R4 需兼容层与对拍；`cargo test -p omp-xfs` **184 passed** |
| D04 | P0-03/04/05 精确落点与接口；约 47 条 TDD；`ideChatService` 为共享热点 | 建议 P0-04/05 先行，P0-03 随后 |
| D05 | 690K 仅 tier 分支封顶；摘要分窗 Core；下游摘要输入实为 **60K 字符**（非 200K）；约 36 条 TDD | 成本/延迟会变，需开关 |
| D06 | MCP 五项落点与 38 条 TDD；表单需与 ACP 合并队列；插件依赖用 pnpm `--prod --ignore-scripts` | 供应链与 parked 会话需拍板 |
| D07 | OAuth 下游为**未接线纯函数**，需新建 callbackServer/secureCompare；约 22 条 TDD | OAuth 是工程量最大项 |
| D08 | catalog 开放身份键 + ThinkingLadder；SQLite 幂等原语；aiu NULL≠0；约 30-34 条 TDD | 与封闭枚举并存需映射 |
| D09 | job slug 宽进（slug∪bg_∪job_）、edit notice/bash changes 围栏、版本单一来源 `engine-version.mjs`；browser relay 推荐方案 A | 渲染验收需明暗双主题 |
| D10 | **新增 P0-13** LSP tsserver 退出；P1 跨 checkout 解析/eval journal/computer act·expect | LSP/computer 为主进程自研，只能语义回灌 |
| D11 | `omp-xfs` 184 passed、`omp-diff` 12 passed；grep/glob/token/diff 与旧实现逐项一致；19.2.1 足够 R1-R4 | Rust 四项可立即启动，无需等 19.4.1 |

### 7.1 第二轮证据

| 轨道 | 证据 |
|---|---|
| D01 W0 跑批 | [phase11-deep-01-w0-runbook.md](./evidence/phase11-deep-01-w0-runbook.md) |
| D02 Rust diff/tokenizer | [phase11-deep-02-rust-diff-tokenizer.md](./evidence/phase11-deep-02-rust-diff-tokenizer.md) |
| D03 Rust grep/glob | [phase11-deep-03-rust-grep-glob.md](./evidence/phase11-deep-03-rust-grep-glob.md) |
| D04 agent 核心设计 | [phase11-deep-04-agent-core-design.md](./evidence/phase11-deep-04-agent-core-design.md) |
| D05 压缩链设计 | [phase11-deep-05-compaction-design.md](./evidence/phase11-deep-05-compaction-design.md) |
| D06 MCP 设计 | [phase11-deep-06-mcp-design.md](./evidence/phase11-deep-06-mcp-design.md) |
| D07 provider/OAuth | [phase11-deep-07-provider-oauth-design.md](./evidence/phase11-deep-07-provider-oauth-design.md) |
| D08 catalog/infra | [phase11-deep-08-catalog-infra-design.md](./evidence/phase11-deep-08-catalog-infra-design.md) |
| D09 RPC/UI/版本 | [phase11-deep-09-rpc-ui-design.md](./evidence/phase11-deep-09-rpc-ui-design.md) |
| D10 未覆盖域 | [phase11-deep-10-uncovered-domains.md](./evidence/phase11-deep-10-uncovered-domains.md) |
| D11 Rust 验证 | [phase11-deep-11-rust-validation.md](./evidence/phase11-deep-11-rust-validation.md) |

---

## 8. 第三轮深挖补充（2026-12-03，R3-01~R3-11）

第三轮聚焦测试参照、下游基线、跨轨冲突、W0 实证与性能。核心结论：

| ID | 结论 | 对计划的影响 |
|---|---|---|
| R3-01 | P0-03/04/05 上游测试：restore 约 30 例、retry-fallback 4 例、loop-guard 约 25+8 例；下游缺 `AgentTurnEndContext`/branch entry，需 `startedToolCallIds` + snapshot 替代 | TDD 可直接对齐上游用例名与断言 |
| R3-02 | 压缩上游测试约 55 it；合并后下游 60 条 TC；下游 `IdeChatHistoryItem` 缺 `attribution`，retainedPrompts 无法区分用户原文（硬阻塞） | retainedPrompts 需先补来源位；其余可先行 |
| R3-03 | MCP 上游约 60 例；下游 46 条 TC；确认 415/422 需先判 `-32022`、MRTR 8 轮上限、`__proto__` 安全、mount 语义、entry/issuer | MCP 设计细化完成 |
| R3-04 | provider/catalog/infra 上游用例多；下游约 52 条核心 TC；OAuth 无回调服务器，knex 无 query_only，JSONL 无 aiu | OAuth 工程量最大 |
| R3-05 | 下游 Jest 基线：157 套件 / 1584 用例，154 套件通过、1 套件失败（`secretsRestoreWiring` 既有断言漂移）、5 skip | 合并回归锚点已建立 |
| R3-06 | 冲突矩阵：`ideChatService.ts`（42 测试引用）为最高热点；`llmErrorClassifyCore` 四轨叠加；建议 13 个 PR、按 W0→core→wiring→UI 串并行 | 实施必须按此顺序 |
| R3-07 | **W0 19.4.0 实证**：六平台 leaf 齐全；bash schema 无 `cwd`、含 `notify`；`analyzeBashApproval` 存在；**job slug/retainedPrompts 未发版**；单 addon 仅 19.4.1 | P0-01 可做，P0-02/P0-11 延后，retained 改自研 |
| R3-08 | Rust 适配：精确签名、新增 `nativeAddonLoader/nativeDiffCore/nativeTokenCore/nativeFsCore`、8 条 nodeServer 路由、开关回退 | R1-R4 实现级设计就绪 |
| R3-09 | 交付/安全：worker `bun install --ignore-scripts`；SBOM 缺 worker/native 依赖；数据迁移均可选字段；单 addon 打包兼容 | W0 需补 SBOM 与签名核对 |
| R3-10 | 性能：diff 3.2–10x、token 1.5–3.4x、grep 4.8–5x、glob 9–17x；结果与旧实现一致 | Rust 四项收益确认 |
| R3-11 | R5 web reader 需 19.4.1 的 `renderHtml/Reader`（R6-11 复核修正：19.4.0 已具备，v19.2.1 缺失）；R6 edit/R7 AST 可做；R8 shell/R10 desktop/voice 延后 | R5 可在 W0 后评估；R6/R7 次轮 |

### 8.1 第三轮证据

| 轨道 | 证据 |
|---|---|
| R3-01 agent 测试参照 | [phase11-r3-01-tests-agent-core.md](./evidence/phase11-r3-01-tests-agent-core.md) |
| R3-02 压缩测试参照 | [phase11-r3-02-tests-compaction.md](./evidence/phase11-r3-02-tests-compaction.md) |
| R3-03 MCP 测试参照 | [phase11-r3-03-tests-mcp.md](./evidence/phase11-r3-03-tests-mcp.md) |
| R3-04 provider/infra 测试参照 | [phase11-r3-04-tests-provider-infra.md](./evidence/phase11-r3-04-tests-provider-infra.md) |
| R3-05 下游 Jest 基线 | [phase11-r3-05-downstream-jest-baseline.md](./evidence/phase11-r3-05-downstream-jest-baseline.md) |
| R3-06 冲突与合并 | [phase11-r3-06-conflict-merge-plan.md](./evidence/phase11-r3-06-conflict-merge-plan.md) |
| R3-07 W0 19.4.0 实证 | [phase11-r3-07-w0-1940-verification.md](./evidence/phase11-r3-07-w0-1940-verification.md) |
| R3-08 Rust 适配设计 | [phase11-r3-08-rust-adapter-design.md](./evidence/phase11-r3-08-rust-adapter-design.md) |
| R3-09 交付与安全 | [phase11-r3-09-cross-cutting-delivery-security.md](./evidence/phase11-r3-09-cross-cutting-delivery-security.md) |
| R3-10 性能基线 | [phase11-r3-10-perf-baseline.md](./evidence/phase11-r3-10-perf-baseline.md) |
| R3-11 Rust 扩展 | [phase11-r3-11-rust-expansion.md](./evidence/phase11-r3-11-rust-expansion.md) |

---

## 9. 第四轮深挖补充（2026-12-03，R4-01~R4-11）

第四轮聚焦可执行证明与完整性审计。核心结论：

| ID | 结论 | 影响 |
|---|---|---|
| R4-01 | **W0 19.4.0 临时目录真跑成功**：`bun install` 9.93s/61 包，`dump-tools` 2.3s，catalog 14 工具；bash 无 `cwd`、含 `notify`；`failed=2`（hub/github）为预期 | W0 可执行；修正 `maxTimeout` 断言与 `help://` 口径 |
| R4-02 | Rust 原型对拍全一致：diff 10/10、token 8/8、grep 5/5、glob 3/3；diff 3.2–12x、token 2.4x、grep 2.3x、glob 2.8x | R1-R4 可落地；`createRequire` 兜底有效 |
| R4-03 | 净新增测试 **25 文件 / 118 例** + 扩 79 例 ≈ **197 条**；缺假 MCP 服务器/OAuth 回调/真实 sqlite | 测试设施需先建 |
| R4-04 | CHANGELOG 审计 **22 项遗漏**（P1×7 / P2×15；R6 复核 R4-P1-3 降 P2） | 补录 P1 到 §9.1 |
| R4-05 | 影响面约 **150 源码/配置 + 55 测试 ≈ 220 文件**；`ideChatService`/`llmErrorClassifyCore` 最高 | 按 13 PR 实施 |
| R4-06 | **16 行为开关 + 4 数值设置**，默认全关 | 灰度/回滚就绪 |
| R4-07 | 安全：更新链未签名、构建期无 `--ignore-scripts`/lockfile、SBOM 失真、mac 公证跳过 | 发布前门禁必做 |
| R4-08 | 性能：CJK 计数比 native 快 1.5–2.3x（短文本），native 适合长文本；压缩折叠 24ms/5 窗 | 分场景选择，不盲目全切 |
| R4-09 | arm64 推荐 **fail-loud 删除 19.2.0 回退**；六平台 CI | W0 采纳 |
| R4-10 | W0 原子回滚；可观测域与阈值清单 | 上线/回滚清单 |
| R4-11 | R6 edit/R7 AST 在 19.2.1 可用，三版签名一致，可先行 | 次轮扩展 |

### 9.1 CHANGELOG 补录 P1（7 项；R6 复核 1 项降 P2）

| ID | 项 | 说明 |
|---|---|---|
| R4-P1-1 | `task.maxRecursionDepth` 默认 1 | 子代理默认不再嵌套 |
| R4-P1-2 | RPC stdin >64MiB / 非 UTF-8 拒绝 | 输入边界保护 |
| R4-P1-3 | thinking-loop 中日泰无空格文种检测 | 中日泰文本判定（R6 复核：落入 `v19.2.1..0ba99` 窗口，已含第十期基线，降为 P2） |
| R4-P1-4 | MCP 中途变更不重写 system prompt | 保 prompt cache |
| R4-P1-5 | ACP/RPC/SDK 忙碌改为排队提示 | 体验/协议一致性 |
| R4-P1-6 | Windows 8.3 短名路径归一 | 防会话分裂，win32 关键 |
| R4-P1-7 | 压缩覆盖 `/clear` 前保留尾 | 防丢上下文 |

> P2 遗漏 15 项（edit Insert Before/After、read socket/FIFO、`NODE_EXTRA_CA_CERTS`、`auth.accountPolicies.reservePct`、`reasoningSummaryDefault`、缺图文本占位、OpenAI-compatible 工具参数流式、分页 SQLite 行数上限、pgrep/pkill POSIX、扩展 API 等）仅登记不排期。

### 9.2 发布前安全门禁（R4-07）

- W0：staging `bun install --ignore-scripts` + 生成/冻结 lockfile；发布 job 用 `--frozen-lockfile`。
- SBOM：覆盖 `pi-coding-agent`/`pi-natives`/`puppeteer-core`；关键包存在性校验。
- 签名：更新清单 Ed25519 骨架 + Windows `publisherName`/`signAll` 校验；`signtool verify`/`codesign --verify`/`spctl`。
- 凭据：`safeStorage` 全量覆盖，无安全存储时拒绝而非明文。
- 脱敏：URL/PII/`sk-*`/Bearer/Cookie/`?token=`/内网 IP 统一脱敏。
- MCP：首次 `npx` 远程包需确认，不默认追加 `-y`；原型污染 `safeMerge` + fuzz。

### 9.3 测试设施（R4-03）

- 需新建：假 MCP 服务器（HTTP/SSE/stdio）、provider OAuth 回调服务器（`127.0.0.1`）、真实临时 SQLite、tokenizer mock、`@jest-environment node` 服务端用例。
- 净新增 25 文件/118 例；扩展现有 23 文件/79 例。

### 9.4 第四轮证据

| 轨道 | 证据 |
|---|---|
| R4-01 W0 跑批 | [phase11-r4-01-w0-dryrun.md](./evidence/phase11-r4-01-w0-dryrun.md) |
| R4-02 Rust 原型 | [phase11-r4-02-rust-prototype.md](./evidence/phase11-r4-02-rust-prototype.md) |
| R4-03 净新增测试 | [phase11-r4-03-net-new-tests.md](./evidence/phase11-r4-03-net-new-tests.md) |
| R4-04 CHANGELOG 审计 | [phase11-r4-04-changelog-audit.md](./evidence/phase11-r4-04-changelog-audit.md) |
| R4-05 影响面 | [phase11-r4-05-impact-map.md](./evidence/phase11-r4-05-impact-map.md) |
| R4-06 灰度开关 | [phase11-r4-06-rollout-flags.md](./evidence/phase11-r4-06-rollout-flags.md) |
| R4-07 安全 | [phase11-r4-07-security.md](./evidence/phase11-r4-07-security.md) |
| R4-08 性能 | [phase11-r4-08-perf-compression.md](./evidence/phase11-r4-08-perf-compression.md) |
| R4-09 跨平台 | [phase11-r4-09-cross-platform.md](./evidence/phase11-r4-09-cross-platform.md) |
| R4-10 回滚/可观测 | [phase11-r4-10-rollback-observability.md](./evidence/phase11-r4-10-rollback-observability.md) |
| R4-11 Rust edit/AST | [phase11-r4-11-rust-edit-ast.md](./evidence/phase11-r4-11-rust-edit-ast.md) |

---

## 10. 第五轮深挖补充（2026-12-03，R5-01~R5-11）

第五轮聚焦「实现前最后一公里」：工具 schema、提示词、目录/鉴权、依赖、公共 API、会话存储、MCP、循环语义、adapter 契约、测试夹具与 Go/No-Go。核心结论：

| ID | 结论 | 影响 |
|---|---|---|
| R5-01 | 工具 schema 唯一破坏：bash 删除 `cwd`（4 个变体）；`notify` 两版均有（非新增）；glob `limit` 去上界；browser/computer 新增 `act`/`expect`（门控） | 下游 4 个文件同步 |
| R5-02 | 提示模板引擎 Handlebars→Jinja2 子集，69 个 system 模板近乎等价改写；prompt 全量净 +137 行；下游 88 个自带文案运行时解耦 | 不直接吸收，按语义挑选 |
| R5-03 | 目录 84→86 provider / 6236→6304 model；`google-gemini-cli`→`google-interactions`；OAuth 增恒定时间 state/取消态/DPoP/signOut；凭据 schema v8→v9 加 `salt` | 6 项需迁移 |
| R5-04 | 依赖 zod 3→4、otel 2.9→3.1、babel 7→8、js-yaml 4→5、react 19.2.7→19.3.1；无 postinstall/trustedDependencies | 需复验依赖树脚本 |
| R5-05 | 上游 17 项 BREAKING，但下游实际引用约 45 个符号仍存在且签名不变 | 直连面零破坏 |
| R5-06 | 会话 JSONL 仍 v3，19.2.1↔19.4.0 双向可读；stats.db 增 `aiu_nano` 列与 `tool_approvals` 表，ROLLUP 3→4（派生库可重建） | 升级前整目录备份 |
| R5-07 | MCP 传输补 415/422、SSE 监听语义、OAuth 额外 CA、媒体落盘；工具命名区间无变化 | 5 处下游改动 |
| R5-08 | 循环/重试约 12 条实质差异：日/周配额、`isSignedContentRejection`、`RetriesExhausted`、子代理递归 3→1、中止五值分类 | 8 个必改点 |
| R5-09 | 25 条 adapter 契约（P0×13 + P1 主要项），14 条新 nodeServer URL，30 个新测试文件 | 实施契约就绪；CT-15 的 `ShellAccess` 属 19.4.1，需剥离 |
| R5-10 | 5 个夹具（MCP HTTP/SSE、MCP stdio、OAuth 回调、临时 SQLite、tokenizer mock）；Jest 配置 0 强制改动 | 测试设施可落地 |
| R5-11 | **Go（有条件启动 W0）**；P0-02/P0-11/retainedPrompts 仍 No-Go；风险 29 条（P0×5/P1×18）；文档一致性 12 处 | 先修文档再启动；R6-11 修正 web reader 口径 |

### 10.1 第五轮证据

| 轨道 | 证据 |
|---|---|
| R5-01 工具 schema | [phase11-r5-01-tool-schemas.md](./evidence/phase11-r5-01-tool-schemas.md) |
| R5-02 提示词 | [phase11-r5-02-prompts.md](./evidence/phase11-r5-02-prompts.md) |
| R5-03 目录/鉴权 | [phase11-r5-03-provider-catalog-auth.md](./evidence/phase11-r5-03-provider-catalog-auth.md) |
| R5-04 依赖/lockfile | [phase11-r5-04-deps-lockfile.md](./evidence/phase11-r5-04-deps-lockfile.md) |
| R5-05 公共 API | [phase11-r5-05-api-breaking.md](./evidence/phase11-r5-05-api-breaking.md) |
| R5-06 会话存储 | [phase11-r5-06-session-storage.md](./evidence/phase11-r5-06-session-storage.md) |
| R5-07 MCP | [phase11-r5-07-mcp.md](./evidence/phase11-r5-07-mcp.md) |
| R5-08 循环/重试 | [phase11-r5-08-agent-loop.md](./evidence/phase11-r5-08-agent-loop.md) |
| R5-09 adapter 契约 | [phase11-r5-09-adapter-contracts.md](./evidence/phase11-r5-09-adapter-contracts.md) |
| R5-10 测试夹具 | [phase11-r5-10-test-fixtures.md](./evidence/phase11-r5-10-test-fixtures.md) |
| R5-11 Go/No-Go | [phase11-r5-11-go-no-go.md](./evidence/phase11-r5-11-go-no-go.md) |

> R5-11 审计的 12 处口径问题已在本次收口修正：版本标题、bash `notify` 归属、60K 摘要输入、12 worktree、单 addon 归属、P3 口径、章节顺序、性能双口径；其中 1 处 P0（P0-01 误写 job slug）已删除。

---

## 11. 第六轮深挖补充（2026-12-03，R6-01~R6-11）

第六轮聚焦「可执行实施编排」：DAG/PR、两波 TDD 规格、类型迁移、错误分类、崩溃恢复、Rust ABI/构建、开关矩阵、包体启动、符合性收口。核心结论：

| ID | 结论 | 影响 |
|---|---|---|
| R6-01 | **16 个节点**（13 基础 PR + 新增 PR-13 LSP / PR-14 MCP 媒体 / PR-15 native 能力）；硬依赖 17 条、无环；关键路径 PR-00→02→03→{04\|05}→06→07→14 | 13 PR 扩展为 16 |
| R6-02 | Wave1 P0 7 项：**81 用例**（74 红测 + 7 护栏），新 12 文件/扩 12 文件；缺口 8（G1-G8） | TDD 可直接开写 |
| R6-03 | Wave2 P1 10 项：**86 用例**（新 60/扩 26）；纠偏 3 项已实现 | 测试就绪 |
| R6-04 | **33 个类型项** + 25 契约落位；影响约 400 调用点/70 文件、测试 200 处/40 文件；8 个类型先行 PR | 类型先行 |
| R6-05 | **19 个 kind**、28 行重试矩阵、9 项四轨冲突；签名拒绝/配额/传输耗尽优先 | 统一枚举 |
| R6-06 | **15 个故障场景、14 条不变量**；下游缺 `startedToolCallIds`、`salvage` 未接线 | 恢复语义补强 |
| R6-07 | addon 为 **napi10**；仅 **Bun 子进程**加载（Electron 主进程 `import.meta.dir` 不可用）；崩溃隔离保留进程级 | 加载架构确认 |
| R6-08 | 构建必须 **nightly-2026-11-08**（stable 1.100.1 < MSRV 1.101）；供应链 5 项风险 | 工具链固定 |
| R6-09 | **20 个可配置项**（16 开关 + 4 数值）、31 组 pairwise；native 消费目录尚不存在 | 开关落地清单 |
| R6-10 | **25 指标**、12 项缺基线、28 条阈值；19.4.0 addon **+8.4MB（+5.40%）** | 启动/包体门禁 |
| R6-11 | **86 行符合性矩阵**：已覆盖 62/待决 6/部分 3/未覆盖 8/N/A 7；缺口 12；就绪度 **80/100，Go（有条件）** | 最终收口 |

### 11.1 第六轮口径修正（R6-11）

- **web reader**：`renderHtml`/`Reader` 在 **v19.4.0** 的 `packages/natives/native/index.d.ts` 已存在（v19.2.1 才缺失）；「需等 19.4.1」不成立，改列 W0 后可选评估，非 No-Go。
- **基线口径**：R5 系列按 tag `v19.2.1=b55cd1bb` 比对；66/67/README 的 `0ba99` 为 `v19.2.1-174-g0ba99d7b35`（晚 174 提交）。R4-P1-3（thinking-loop CJK）落在该窗口，已含第十期基线，降为 P2。
- **R5-09 契约上界**：CT-15 的 `ShellAccess`/`ShellFilesystem.onAccess` 属 19.4.1，需从 W1 剥离并标注等发版。
- **native 加载**：现行架构仅 Bun 子进程加载 addon，Electron 主进程不直接加载；崩溃隔离为进程级，主进程可恢复重启 worker。

### 11.2 第六轮证据

| 轨道 | 证据 |
|---|---|
| R6-01 实施 DAG | [phase11-r6-01-implementation-dag.md](./evidence/phase11-r6-01-implementation-dag.md) |
| R6-02 Wave1 TDD | [phase11-r6-02-wave1-tdd-specs.md](./evidence/phase11-r6-02-wave1-tdd-specs.md) |
| R6-03 Wave2 TDD | [phase11-r6-03-wave2-tdd-specs.md](./evidence/phase11-r6-03-wave2-tdd-specs.md) |
| R6-04 类型迁移 | [phase11-r6-04-type-migration.md](./evidence/phase11-r6-04-type-migration.md) |
| R6-05 错误分类 | [phase11-r6-05-error-taxonomy.md](./evidence/phase11-r6-05-error-taxonomy.md) |
| R6-06 恢复/崩溃 | [phase11-r6-06-recovery-crash.md](./evidence/phase11-r6-06-recovery-crash.md) |
| R6-07 Rust ABI/安全 | [phase11-r6-07-rust-abi-safety.md](./evidence/phase11-r6-07-rust-abi-safety.md) |
| R6-08 Rust 可复现 | [phase11-r6-08-rust-reproducibility.md](./evidence/phase11-r6-08-rust-reproducibility.md) |
| R6-09 开关矩阵 | [phase11-r6-09-flag-matrix.md](./evidence/phase11-r6-09-flag-matrix.md) |
| R6-10 包体/启动 | [phase11-r6-10-bundle-startup-perf.md](./evidence/phase11-r6-10-bundle-startup-perf.md) |
| R6-11 符合性收口 | [phase11-r6-11-conformance-matrix.md](./evidence/phase11-r6-11-conformance-matrix.md) |

---

## 12. 第七轮：剩余可搬运功能再发现（R7-01~R7-11）

第七轮在 P0/P1 主链之外，专项调查「OMP 有、IDE 缺、逻辑可搬」的功能。汇总清单见 [68-第十一期剩余可搬运功能清单](./68-第十一期剩余可搬运功能清单.md)，证据见 §12.1。

| 轨道 | 候选数 | 建议立即 | 重点 |
|---|---:|---:|---|
| R7-01 MCP 自主安装（专项） | 1 能力 / 4 方案 | 0（W1 后） | 模型侧安装工具，推荐 builtin MCP server，新增 PR-16 |
| R7-02 插件/技能市场 | 10 | 4 | 技能脚本审批门禁、更新版本守卫、市场源分类、目录大小写冲突 |
| R7-03 Agent/命令 | 7 | 3 | 命令参数解析/校验、递归防护、墙钟超时 |
| R7-04 Hooks/自动化 | 10 | 4 | 定时提示纯核、任务驱逐墓碑、notify 批次化、端口预检 |
| R7-05 记忆/目标/上下文 | 14 | 3 | 目标续跑抑制、Fork 计费基线、上下文笔记注入 |
| R7-06 浏览器/电脑/语音/媒体 | 11 | 1 | axe 审计；act/expect 条件搬；Reader W0 后 |
| R7-07 LSP/DAP/编辑器 | 7 | 2 | 跨 checkout 解析、诊断严重度排序 |
| R7-08 协作/远程/SDK | 8 | 2 | relay 退避抖动、guest 自动重加入 |
| R7-09 统计/成本/观测 | 10 | 4 | AIU NULL≠0、fork 去重、缺价≠0、agentType |
| R7-10 工具链/交付/VCS | 14 | 3 | commit 归一化/校验、eval 有界探针 |
| R7-11 N/A 复核 | 18 复核 / 4 逻辑 | 3 | collab 协议、web 站点规则、shell 审批 AST |

> 合计约 **95 项候选**、建议立即约 **29 项**。关键修正：web reader 在 19.4.0 已可用；`omp mcp add` 不存在，模型可调用入口仅 `o2ctl mcp mount`（运行时段、不落配置）；collab/desktop/voice 存在可抽纯逻辑，非整体 N/A。

### 12.1 第七轮证据

| 轨道 | 证据 |
|---|---|
| R7-01 MCP 自主安装 | [phase11-r7-01-mcp-autonomous-install.md](./evidence/phase11-r7-01-mcp-autonomous-install.md) |
| R7-02 插件/技能市场 | [phase11-r7-02-plugin-skills-market.md](./evidence/phase11-r7-02-plugin-skills-market.md) |
| R7-03 Agent/命令 | [phase11-r7-03-agent-commands.md](./evidence/phase11-r7-03-agent-commands.md) |
| R7-04 Hooks/自动化 | [phase11-r7-04-hooks-automation.md](./evidence/phase11-r7-04-hooks-automation.md) |
| R7-05 记忆/目标/上下文 | [phase11-r7-05-memory-goals-context.md](./evidence/phase11-r7-05-memory-goals-context.md) |
| R7-06 浏览器/电脑/语音/媒体 | [phase11-r7-06-browser-computer-voice-media.md](./evidence/phase11-r7-06-browser-computer-voice-media.md) |
| R7-07 LSP/DAP/编辑器 | [phase11-r7-07-lsp-dap-editor.md](./evidence/phase11-r7-07-lsp-dap-editor.md) |
| R7-08 协作/远程/SDK | [phase11-r7-08-collab-remote-sdk.md](./evidence/phase11-r7-08-collab-remote-sdk.md) |
| R7-09 统计/成本/观测 | [phase11-r7-09-stats-cost-observability.md](./evidence/phase11-r7-09-stats-cost-observability.md) |
| R7-10 工具链/交付/VCS | [phase11-r7-10-toolchain-delivery-vcs.md](./evidence/phase11-r7-10-toolchain-delivery-vcs.md) |
| R7-11 N/A 复核 | [phase11-r7-11-na-recheck.md](./evidence/phase11-r7-11-na-recheck.md) |

---

## 13. 第八轮：排版/UI 搬运与剩余功能再扫描（R8-01~R8-11）

第八轮按“**结构按 OMP、视觉按 yuna**”调查排版/UI 搬运与剩余功能。汇总见 [69-第十一期排版与UI搬运设计](./69-第十一期排版与UI搬运设计.md)，证据见 §13.1。

| 轨道 | 映射 | 新候选 | 立即 | 重点 |
|---|---:|---:|---:|---|
| R8-01 工具结果渲染 | 26 | 11 | 3 | bash footer、diff 逐词、截断标准化 |
| R8-02 会话/Markdown | 20 | 12 | 6 | 代码复制、语言标签、表格滚动、thinking 噪声 |
| R8-03 计划/待办/进度 | 24 | 12 | 6 | 阶段窗口、子代理↔Todo、任务树、tally |
| R8-04 审批/错误/通知 | 22 | 8 | 4 | kind→文案、分段审批、作用域、额度 |
| R8-05 设置/配置 | 16 | 12 | 7 | provenance、默认恢复、已改计数、校验 |
| R8-06 MCP/浏览器/市场 | 14 | 10 | 3 | 徽标统一、空态、安装进度 |
| R8-07 会话/fork/压缩 | 18 | 10 | 4 | Current/Fork 徽标、搜索高亮、压缩对比 |
| R8-08 状态/主题/键位 | 24 | 9 | 4 | 键位冲突、平台键帽、上下文分级、token 单源 |
| R8-09 packages 再扫描 | — | 13 | 5 | PTY 应答、容错 JSON、图片 token 计费 |
| R8-10 crates 再扫描 | — | 17 | 4 | 进程树终止、hunk 校验、pdf→md |
| **合计** | **164** | **114（去重 111）** | **46** | Top20 见 69 §3 |

> 强制规则：新增 UI 只落 `features/yuna/**` + `styles/index.css`，只用 `--void-*` 与共享类；TS 侧走 `Color/FontSize/FontWeight/Spacing/Radius`；禁内联/硬编码；明暗双主题与 zh/en 同批。已列 **T1–T10** 令牌问题（状态色重复、开关/徽标/toast 硬编码、完成态语义错位、diff 私色、token 双实现等），须随 PR 收敛。

### 13.1 第八轮证据

| 轨道 | 证据 |
|---|---|
| R8-01 工具结果渲染 | [phase11-r8-01-tool-result-render.md](./evidence/phase11-r8-01-tool-result-render.md) |
| R8-02 会话/Markdown | [phase11-r8-02-session-markdown-render.md](./evidence/phase11-r8-02-session-markdown-render.md) |
| R8-03 计划/待办/进度 | [phase11-r8-03-plan-todo-progress.md](./evidence/phase11-r8-03-plan-todo-progress.md) |
| R8-04 审批/错误/通知 | [phase11-r8-04-approval-error-notice.md](./evidence/phase11-r8-04-approval-error-notice.md) |
| R8-05 设置/配置 | [phase11-r8-05-settings-layout.md](./evidence/phase11-r8-05-settings-layout.md) |
| R8-06 MCP/浏览器/市场 | [phase11-r8-06-mcp-browser-market-ui.md](./evidence/phase11-r8-06-mcp-browser-market-ui.md) |
| R8-07 会话/fork/压缩 | [phase11-r8-07-session-fork-compaction-ui.md](./evidence/phase11-r8-07-session-fork-compaction-ui.md) |
| R8-08 状态/主题/键位 | [phase11-r8-08-status-theme-keybindings.md](./evidence/phase11-r8-08-status-theme-keybindings.md) |
| R8-09 packages 再扫描 | [phase11-r8-09-packages-rescan.md](./evidence/phase11-r8-09-packages-rescan.md) |
| R8-10 crates 再扫描 | [phase11-r8-10-crates-rescan.md](./evidence/phase11-r8-10-crates-rescan.md) |
| R8-11 总映射/排序 | [phase11-r8-11-layout-backlog.md](./evidence/phase11-r8-11-layout-backlog.md) |

---

## 14. 总证据索引

| 轨道 | 证据 |
|---|---|
| 01 agent 核心 | [phase11-01-agent-core.md](./evidence/phase11-01-agent-core.md) |
| 02 工具/编辑 | [phase11-02-tools-edit.md](./evidence/phase11-02-tools-edit.md) |
| 03 扩展/MCP/Skills | [phase11-03-ext-mcp-skills.md](./evidence/phase11-03-ext-mcp-skills.md) |
| 04 provider/auth | [phase11-04-provider-auth.md](./evidence/phase11-04-provider-auth.md) |
| 05 packages/ai | [phase11-05-ai-package.md](./evidence/phase11-05-ai-package.md) |
| 06 catalog/omptype | [phase11-06-catalog-omptype.md](./evidence/phase11-06-catalog-omptype.md) |
| 07 agent/mnemopi/snapcompact | [phase11-07-agent-memory-compact.md](./evidence/phase11-07-agent-memory-compact.md) |
| 08 utils/stats/wire/collab | [phase11-08-infra-collab.md](./evidence/phase11-08-infra-collab.md) |
| 09 peripheral/sdk | [phase11-09-peripheral-sdk.md](./evidence/phase11-09-peripheral-sdk.md) |
| 10 tui/delivery | [phase11-10-tui-delivery.md](./evidence/phase11-10-tui-delivery.md) |
| 11 Rust | [phase11-11-rust-integration.md](./evidence/phase11-11-rust-integration.md) |
