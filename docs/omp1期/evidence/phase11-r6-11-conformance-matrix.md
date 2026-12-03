# 第十一轮 R6-11：上游变更 → 下游处置的符合性矩阵与残余缺口收口

> 角色：第十一轮 OMP 同步第六轮（R6）探索代理 R6-11。
> 上游只读：`D:\code\oh-my-pi`，tag `v19.2.1`（`b55cd1bb`）→ `v19.4.0`（`b28a3d93`）；分析 HEAD `2c974c4c`（tag `v19.4.1`，未发版，不采用；`19.4.1` tag 存在但 npm 未发布）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，worker 锁 `19.2.1`）。
> 性质：**只读审计 + 只写本文件**。未改业务代码、未改上游、未提交、未运行 build/test/install。下游工作区存在其他会话改动（`git status` 显示 `src/main/**`、`src/renderer/**` 等多处 M 状态），本文件不触碰这些改动。
> 输入：`66`（§1-§10）、`67`（§0-§8）、`README` §12、`evidence/phase11-r3-06`、`phase11-r3-09`、`phase11-r4-04`、`phase11-r4-05`、`phase11-r4-07`、`phase11-r5-01`~`phase11-r5-11`；上游 11 个包的 `CHANGELOG.md` 与关键 `git diff`。
> 日期：2026-12-03。

---

## 1. 结论摘要（含就绪度 / Go-NoGo）

1. **矩阵共 86 行**：`已覆盖 62`、`待决 6`、`部分覆盖 3`、`未覆盖 8`、`N/A 7`；命中 P0 的 13 项（含延后的 P0-02/P0-11）全部有证据落点。分类计数见 §2 末尾。
2. **覆盖缺口清单 12 条**（§3）：其中**真正无独立证据 10 组**（G-01~G-10），另 2 条为发版存量（G-11，证据充分）与 CI 复核项（G-12）。集中在：`natives` 内建 shell/编辑行为、`agent` 的边缘修复、`ai` 的 provider 特例、`stats` 归因、`utils` 图片/损坏库恢复，以及 Rust `Cargo.toml` 的 `crates/web`/`cfg_aliases` 变化；无一属于 P0 正确性主链路。
3. **N/A 全部给出可验证依据**（§4）：上游 `.github/`、`Dockerfile`、`BUILD.bazel/.bazelrc/.bazelversion` 在 `v19.2.1..v19.4.0` **零变更**（`git diff --name-only` 为空）；`packages/tui`、CLI、网关、语音为下游无对应物。
4. **发现 4 处口径问题**（§7，只审计不改）：
   - **C1（P2）基线不一致**：66/67/README 的区间基线写 `0ba99d7b35`，但真实 tag `v19.2.1=b55cd1bb`；`0ba99 = v19.2.1-174-g0ba99d7b35`（晚于 tag 174 提交）。R5-01~R5-10 按 tag 比对，导致 R4-P1-3（thinking-loop CJK，提交 `ab906cf3d6`）实际落在 `v19.2.1..0ba99` 窗口、已含于第十期基线，却被记为第十一轮新增 P1。
   - **C2（P3）**：`67:225` 仍写「须先完成 66 §10 的文档口径修正」，但 `66:291` 已声明 R5-11 的 12 处口径问题已收口。
   - **C3（P1）R5 web reader 阻塞口径存疑**：`67:151`/`66` 称需等 `19.4.1` 的 `renderHtml/Reader`，但证据显示二者在 **`v19.4.0` 的 `packages/natives/native/index.d.ts:794`（`Reader`）与 `:4174`（`renderHtml`）已存在**（`0ba99` 为 `:4066`），`v19.2.1` 才没有；「等 19.4.1」缺乏依据，需复核后决定是否由 No-Go 改为 W0 后可行。
   - **C4（P2）R5-09 证据上界**：`R5-09:4` 声明用 `git diff v19.2.1..v19.4.1` 设计 25 条契约，与交付目标 19.4.0 不一致；`CT-15` 的 `ShellAccess`/`ShellFilesystem.onAccess` 属 19.4.1，可能被误纳入 W1。
5. **总评**：**Go（有条件启动 W0，总分 80/100）**；`P0-02`、`P0-11`、`retainedPrompts` 维持 No-Go/延后；**发版 No-Go**（签名/公证/SBOM/六平台门禁未就绪）。前置条件见 §5。

---

## 2. 符合性矩阵

> 口径：`P0`=协议/正确性/安全/交付破坏；`P1`=高价值能力或性能；`P2`=次要/可灰度；`P3`=记录/延后；`N/A`=架构不适用或明确排除；`已覆盖`=66/67/README 或 R1-R5 证据已登记；`待决`=证据存在但决策/发版未定。
> 证据列写 `文件:行`；上游版本行写格式 `包 CHANGELOG[版本]:行`。PR 归属取自 `phase11-r3-06-conflict-merge-plan.md:148-160`。
> 路径前缀：下游主进程默认 `src/main/utils/`；渲染层默认 `src/renderer/packages/ide/src/features/yuna/`。

### 2.1 W0 / worker / native / 版本（轨道 00·09·10）

| # | 变更（版本/来源） | 分类 | 证据（文件:行） | 下游动作 / PR |
|---|---|---|---|---|
| 1 | worker `19.2.1 → 19.4.0` + `ide-tool-catalog.json` 重生成（P0-01） | 已覆盖 P0 | `66:26`；`66:108`；`R4-01 §7-§8`；`R3-07 §7`；`R5-01 §4.1` | 改 poc `package.json`/`bun.lock`，`dump-tools` 重生成；PR-00 |
| 2 | 单 x86-64-v2 addon（P0-02，仅 19.4.1） | 待决（延后） | `66:27`；`66:117`；`natives CHANGELOG[19.4.1]:30` | 本轮保留双变体；PR-10（延后） |
| 3 | arm64 回退 `19.2.0` 删除、改同版 fail-loud | 已覆盖 P1 | `R4-09 §6-1`；`67:58`；`R5-11 R-03` | 删回退常量；PR-00 |
| 4 | worker staging `bun install --ignore-scripts` + lockfile 冻结 | 已覆盖 P0（安全） | `R3-09 §2.3`；`R4-07 S1/S2`；`R5-04 §4.5` | 两处安装命令加固；PR-00 |
| 5 | SBOM 覆盖 `pi-coding-agent`/`pi-natives`/`puppeteer-core` | 已覆盖 P0（安全） | `R3-09 §2.2`；`R4-07 S3`；`R5-11 G-REL-02` | `generate-sbom.mjs` 合并 worker 依赖；PR-00/PR-11 |
| 6 | 版本单一来源 `engine-version.mjs` | 已覆盖 P1 | `R4-05 10-P1-a`；`R3-06 §6`；`R5-04 §6.1` | 收敛脚本常量；PR-11 |
| 7 | 依赖主版本跃迁：Babel 7→8、OTel 2.9→3.1、zod 3→4、js-yaml 4→5、React 19.3.1、puppeteer 25.18.1 | N/A（宿主） | `R5-04 §3.3`；`R3-09 §2.1`；`66:63` | 不跟随宿主依赖；PR-00 只随 worker bundle |
| 8 | `Cargo.toml`：workspace 版本 19.4.0、新增 `crates/web`、删除 `crates/vendor/cfg_aliases`、jaq 3.1.2 | 待决（未覆盖） | `git diff v19.2.1 v19.4.0 -- Cargo.toml`；`crates/web` 在 `0ba99` 已存在 | Rust 轨登记，确认是否影响 loader/构建；PR-12 |
| 9 | `highlightCode` 支持约 220 语法、`ShellFilesystem.onAccess`、`HighlightStream.preview()`（19.4.1） | N/A（未发版） | `natives CHANGELOG[19.4.1]:34-39`；`66:117` | 不采用 19.4.1；PR-12（延后） |

### 2.2 01 agent-core（恢复 / 重试 / 循环 / 记忆编排）

| # | 变更（版本/来源） | 分类 | 证据（文件:行） | 下游动作 / PR |
|---|---|---|---|---|
| 10 | 恢复不重放已启动工具 / 子代理不重复 spawn（P0-03） | 已覆盖 P0 | `66:28`；`R3-01 §7-2`；`R5-09 CT-01`；`coding-agent CHANGELOG[19.4.0]:319` | `restoreInterruptedTurnCore`/`subSessionLifecycle`；PR-02+PR-05 |
| 11 | 签名内容拒绝短路 + `RetriesExhausted` 仍可 fallback（P0-04） | 已覆盖 P0 | `66:29`；`R5-08 §4.1/§4.2`；`R5-09 CT-02`；`ai CHANGELOG[19.4.0]:47` | `llmErrorClassifyCore`/`turn-recovery` 语义回灌；PR-02+PR-05 |
| 12 | 未解析工具连击 + 参数漂移指纹（P0-05） | 已覆盖 P0 | `66:30`；`R5-08 §3.3`；`R5-09 CT-03`；`ai CHANGELOG[19.3.0]:87/106` | `ideToolCallLoopGuard` 增 `unresolved`/归一化；PR-02+PR-05 |
| 13 | `task.maxRecursionDepth` 默认 2→1、`0`=完全禁用（R4-P1-1） | 已覆盖 P1 | `66:215`；`R4-04 R4-01`；`R5-08 §6.1`；`agent CHANGELOG[19.3.0]` 无此行（见 `coding-agent[19.4.0]:259`） | 下游 `spawnPolicyCore` 默认 depth 3 vs 上游 1，需产品定夺；PR-05 |
| 14 | RPC stdin >64MiB / 非 UTF-8 拒绝（R4-P1-2） | 已覆盖 P1 | `66:216`；`R4-04 R4-02`；`coding-agent CHANGELOG[19.4.0]:307` | RPC 入口边界；PR-05/PR-11 |
| 15 | thinking-loop 中日泰无空格文种检测（R4-P1-3） | 已覆盖 P1（**基线归属偏差**） | `66:217`；`R4-04 R4-03`；`ai CHANGELOG[19.3.0]:111`；提交 `ab906cf3d6` 在 `v19.2.1..0ba99` 窗口内 | 下游 `thinkingLoopDetectorCore` 仍缺；PR-03；口径见 §7-C1 |
| 16 | 压缩覆盖 `/clear` 前保留尾（R4-P1-7） | 已覆盖 P1 | `66:221`；`R4-04 R4-07`；`agent CHANGELOG[19.4.0]:26` | 压缩链；PR-07 |
| 17 | 压缩回退可读性 / 跨 provider 先 handoff / 摘要重试归属 | 已覆盖 P1 | `66:46`；`67:82`；`R4-05 01-P1-a` | 压缩方法链；PR-05/PR-07 |
| 18 | 空闲投递 1s 窗口 + `takeIdle` / `/schedule` | 已覆盖 P1 | `66:46`；`R4-05 01-P1-b/d`；`R5-09 CT-23` | 默认关/灰度；PR-05 |
| 19 | 推理拒绝跨 resume 持久化 / 失败尾连同合成 tool result 删除 | 已覆盖 P1 | `66:46`；`R4-05 01-P1-f/g`；`R5-08 §5.3` | 检查点字段；PR-05 |
| 20 | `Agent.inheritToolDescriptions()` / `normalizedTools()` | 部分覆盖（66 表未列） | `R4-04 §3.1`（A 类）；`agent CHANGELOG[19.3.0]:32`；`phase11-07` 已述 | 可选接入；PR-05；建议回填 66 §3 |
| 21 | `INTERRUPTED_TURN_ERROR` 归 `shutdown`（可恢复）+ 子代理恢复续跑 | 已覆盖 P1 | `R5-08 §5.3/§6.3`；`coding-agent CHANGELOG[19.4.0]:319` | 中止五值分类；PR-05 |
| 22 | token 计数器会话结束内存泄漏 / OpenAI 远程压缩含图与历史 / Cursor 工具结果重复计数 / shake recovery / `$` 输出与 `@file` 计数 | **未覆盖** | `agent CHANGELOG[19.4.0]:23-25`；`[19.3.0]:45-46` | 登记 P2，进 01/07 核对清单；PR-05/PR-07 |

### 2.3 02 工具 / 渲染（轨道 02）

| # | 变更（版本/来源） | 分类 | 证据（文件:行） | 下游动作 / PR |
|---|---|---|---|---|
| 23 | bash 删除 `cwd`（4 变体 + `BashToolInput`）；`notify` 两版均有 | 已覆盖 P0（契约） | `R5-01 §1.1/§2.2`；`67:214`；`coding-agent CHANGELOG[19.3.0]:358` | `runCommandSchemaCore`/catalog 去 `cwd`，前导 `cd`；PR-09 |
| 24 | glob `limit` 去上界、运行时钳 200 并回报 `requested` | 已覆盖 P1 | `R5-01 §2.4`；`67:91` | schema 放宽 + 钳制；PR-09 |
| 25 | edit `notice`/`checkoutNotice` 渲染 | 已覆盖 P1 | `66:47`；`67:89`；`R4-05 02-P1-b` | 围栏渲染；PR-09 |
| 26 | bash `access`/`changes` 渲染 | 已覆盖 P1 | `66:47`；`67:90`；`R4-05 02-P1-c` | 围栏渲染；PR-09 |
| 27 | `write` 截断投影拒绝 / hashline 原语 | 已覆盖 P1 | `66:47`；`R5-01 §1.7`；`R4-05 02-P1-a` | 写守卫；PR-09 |
| 28 | `tools.maxTimeout` / `images.noAutoResize` / `toolInterceptor` | 已覆盖 P2 | `66:61`；`R4-04 §3.1/§5.3`；`R5-01 §2.9` | 设置面登记；PR-09 |
| 29 | browser/computer 新增 `act`/`expect`（受 `act.enabled` 门控） | 已覆盖 P2（产品待决） | `R5-01 §1.5/§1.6/§2.5` | `capabilityToolCatalog` 视决策；PR-09 |
| 30 | 异步 job id `bg_N`→slug（P0-11） | 待决（延后） | `66:36`；`66:117`；`R3-07 §7` | 保持 `bg_` 兼容，不迁移；PR-09（延后） |
| 31 | bash 经 `exit`/`set -e` 结束现在上报结束方式；信号终止退出码纠正 | **未覆盖** | `coding-agent CHANGELOG[19.4.0]:334`；`natives CHANGELOG[19.4.0]:60`（`ShellRunResult.exited`） | 渲染/呈现对齐；登记 P2；PR-09/PR-10 |

### 2.4 03 扩展 / MCP / Skills（轨道 03）

| # | 变更（版本/来源） | 分类 | 证据（文件:行） | 下游动作 / PR |
|---|---|---|---|---|
| 32 | MCP legacy GET SSE 保活 + 415/422 回退（P0-06） | 已覆盖 P0 | `66:31`；`R5-07 §3.1/§3.2`；`R5-09 CT-05`；`R3-03 §7` | `remoteHttp.ts`/`peers.ts`；PR-08 |
| 33 | MRTR/elicitation 闭环 | 已覆盖 P1 | `66:48`；`R5-07 §1`；`R5-09 CT-07` | broker + ACP 合并队列；PR-08 |
| 34 | 运行时 mount/unmount + `oauth.scope` 优先 + `sessionOwned` | 已覆盖 P1（产品待决） | `66:48`；`R5-07 §5.1/§6.3`；`R5-09 CT-06/CT-08` | 视产品决定；PR-08 |
| 35 | 媒体 blob/`resource_link` + scoped grant entry/issuer | 已覆盖 P1 | `66:48`；`R5-07 §1/§2`；`R5-09 CT-09` | 结果落盘/授权；PR-08 |
| 36 | 市场插件依赖安装（`--prod --ignore-scripts`） | 已覆盖 P1 | `66:48`；`R3-09 §2.3`；`R4-05 03-P1-d` | 插件安装策略；PR-08 |
| 37 | MCP 连接/重连/断开不重写 system prompt（R4-P1-4） | 已覆盖 P1 | `66:218`；`R4-04 R4-04`；`coding-agent CHANGELOG[19.4.0]:281` | 隐藏 notice + 保 cache；PR-08 |
| 38 | OAuth 链路 `NODE_EXTRA_CA_CERTS`（额外 CA） | 已覆盖 P1 | `R5-07 §5.2`；`utils CHANGELOG[19.3.0]:49` | oauth fetch 包裹；PR-08/PR-06 |
| 39 | imported 外部工具配置收敛为项目级 / `putMCPServer` | **未覆盖**（发现类） | `R5-07 §7 #8/#9` | 发现/配置任务统一评估；PR-08/待定 |
| 40 | MCP 工具命名规则（区间内无变化） | 已覆盖（无需动作） | `R5-07 §4`；`mcpToolsCore.ts` 已对齐 | 无需同步；— |

### 2.5 04 provider / 鉴权（轨道 04）

| # | 变更（版本/来源） | 分类 | 证据（文件:行） | 下游动作 / PR |
|---|---|---|---|---|
| 41 | OAuth 安全与生命周期：恒定时间 state、`access_denied`=取消、超时、signOut、DPoP、凭据静态加密（P0-08） | 已覆盖 P0 | `66:33`；`R5-03 §5`；`R4-04 §3.1`（A 类）；`ai CHANGELOG[19.3.0]:70/79/80` | 新建 `callbackServer`/`secureCompare`；PR-06 |
| 42 | 目录 84→86 provider / 6236→6304 model；删 `google-antigravity`；`google-gemini-cli`→`google-interactions`；Moonshot env 收紧 | 已覆盖 P0 | `R5-03 §1/§3.1/§4.4`；`R5-05 §3.2/§3.3`；`catalog CHANGELOG[19.3.0]:67-70` | 注册表/默认模型/目录映射；PR-04/PR-06 |
| 43 | `summaryMaxTokens` / `handoffTimeoutSeconds` 注册与消费 | 已覆盖 P1 | `R3-06 §6`；`R5-09 CT-11`；`67:103` | 设置注册先冻结；PR-06/PR-07 |
| 44 | reasoning 梯度对象发现 + 登录后默认模型采纳 | 已覆盖 P1 | `66:49`；`R5-09 CT-12`；`R5-03 §3.4` | 发现/模型选择；PR-06 |
| 45 | 限流按模型 / overflow 按错误码（与 05 合并） | 已覆盖 P1 | `66:49`；`R4-05 04-P1-c`；`R5-08 §4.3` | `llmErrorClassifyCore`；PR-06/PR-03 |
| 46 | 新 provider（verda/arkanecloud/refuseless/kimi-code-global） | 已覆盖 P2（产品待决） | `R5-03 §4.1`；`R5-03 §8.2 U1` | 视产品取舍登记；PR-04 |
| 47 | 边缘 provider 修复：Devin 周配额切换/思考签名、auth broker URL 恢复、`<think>` 代码块、Anthropic 缓存重建、OpenAI 工具回放、Responses `created_by`、Z.AI 多计量、取消准备中请求、Vertex `GOOGLE_CLOUD_PROJECT` | **未覆盖** | `ai CHANGELOG[19.4.0]:39-58`；`[19.3.0]:91-114` | 登记 P2/P3，按 provider 取舍；待定 |
| 48 | `PI_ANTHROPIC_OAUTH_CALLBACK_PORT` / Android 网络接口兜底 | 部分覆盖（未覆盖） | `ai CHANGELOG[19.3.0]:79/104` | OAuth 可配置端口/兜底；PR-06 |

### 2.6 05 packages/ai（轨道 05）

| # | 变更（版本/来源） | 分类 | 证据（文件:行） | 下游动作 / PR |
|---|---|---|---|---|
| 49 | Responses/Codex 缓存 usage 归属 + thinking duration | 已覆盖 P1 | `66:50`；`R4-05 05-P1-a/b`；`ai CHANGELOG[19.4.1]:21` | usage/块级 duration；PR-03 |
| 50 | `onDiscardedAttempt` 丢弃重试计费 | 已覆盖 P1 | `66:50`；`ai CHANGELOG[19.3.0]:77` | 用量回调；PR-03 |
| 51 | overflow 按错误码、流态 429/529、模型级限流 | 已覆盖 P1 | `66:50`；`R5-08 §4.3`；`ai CHANGELOG[19.3.0]:105` | 错误分类；PR-02/PR-03 |
| 52 | tool 参数增量验证 / OpenAI-compatible 工具参数流式 | 已覆盖 P2 | `66:50`；`R4-04 R4-14`；`R4-05 05-P1-e` | 工具校验/流式；PR-03 |
| 53 | BREAKING：`KnownProvider`/`OAuthProvider`/`google-gemini-cli`/`SPEECH_FORMATS`/prompt perturbation/`oauthFetch` | 已覆盖（无直连） | `R5-05 §4`；`ai CHANGELOG[19.3.0]:64-66` | 下游未 import，无需改；— |
| 54 | `promptCache.breakpoint` 重命名 `latest-stable-message`→`message-boundaries` | N/A（下游自有缓存） | `ai CHANGELOG[19.3.0]:65`；`66:63` | 不跟随；— |

### 2.7 06 catalog / omptype（轨道 06）

| # | 变更（版本/来源） | 分类 | 证据（文件:行） | 下游动作 / PR |
|---|---|---|---|---|
| 55 | provider 身份键 + thinking 阶梯（不照搬封闭枚举，建映射层）（P0-10） | 已覆盖 P0 | `66:35`；`R5-09 CT-13`；`R5-03 §3.4` | `providerIdentityKeyCore`/`thinkingLadderCore`；PR-04 |
| 56 | 价格/context 长上下文分级、`serviceTierCost`、能力标志族 | 已覆盖 P1 | `66:51`；`R4-05 06-P1-a/b`；`R4-04 §3.1` | 元数据/成本面板；PR-04 |
| 57 | tokenizer 新族（qwen2/minimax/llama4/gemma3/gemma4/gemini4） | 已覆盖 P2/R2 | `R5-03 §3.4`；`natives CHANGELOG[19.4.0]:57`；`catalog CHANGELOG[19.4.0]:54` | 模型→编码映射；PR-12 |
| 58 | `Model.priorityLane/voice/speechFormats`、`Usage.aiu/aiuMissing` | 已覆盖（条件） | `R5-03 §3.4`；`R5-05 §3.8` | 可选字段，语音 N/A；PR-04 |

### 2.8 07 agent-memory / 压缩（轨道 07）

| # | 变更（版本/来源） | 分类 | 证据（文件:行） | 下游动作 / PR |
|---|---|---|---|---|
| 59 | 默认压缩阈值 690K 封顶（P0-07） | 已覆盖 P0 | `66:32`；`R5-09 CT-11`；`agent CHANGELOG[19.3.0]:37` | `modelCompactionThresholdCore`；PR-07 |
| 60 | 摘要分窗折叠 + 预算对齐（P0-09） | 已覆盖 P0 | `66:34`；`R4-05 P0-09`；`R5-09 CT-11`；`agent CHANGELOG[19.3.0]:33` | `summaryWindowBudgetCore`；PR-07 |
| 61 | `retainedPrompts` 上游字段 | 待决（硬阻塞 `attribution`） | `66:117`；`R3-02 §6.1`；`R5-06 §3.1`；`66:164` | 下游自研可选，先补来源位；PR-07（延后） |
| 62 | split-turn 兄弟摘要取消 / snapcompact 文本回退 / 单字体 | 已覆盖 P1 | `66:52`；`R4-05 07-P1-a/b`；`snapcompact CHANGELOG[19.3.0]:20` | 压缩取消/文本回退；PR-07 |
| 63 | 记忆回溯预览居中/原文保全；`embedQuery`、睡眠巩固、working memory 上限 | 部分覆盖 | `66:52`；`R4-04 §3.1`（A 类）；`mnemopi CHANGELOG[19.4.1]:13/17/18`、`[19.3.0]:38` | 记忆链路按产品取舍；PR-07/待定 |

### 2.9 08 infra / stats / relay（轨道 08）

| # | 变更（版本/来源） | 分类 | 证据（文件:行） | 下游动作 / PR |
|---|---|---|---|---|
| 64 | SQLite 幂等 schema + stats 并发 init（P0-12） | 已覆盖 P0 | `66:37`；`R5-09 CT-20`；`utils CHANGELOG[19.4.0]:27`；`stats CHANGELOG[19.4.1]:9` | `sqliteSchemaCore`/`statsSingletonCore`；PR-01 |
| 65 | stats 审批 + AI credits（`aiu_nano` NULL≠0）+ 成本分档 | 已覆盖 P1 | `66:53`；`R3-09 §3.2/§6`；`R5-09 CT-18`；`stats CHANGELOG[19.3.0]:15-16` | usageJournal/costDashboard；PR-01 |
| 66 | live 稳健性 / relay 重连退避 / `Retry-After` HTTP-date | 已覆盖 P1 | `66:53`；`R5-09 CT-22`；`utils CHANGELOG[19.4.1]:13`；`stats CHANGELOG[19.3.0]:20` | 退避/解析；PR-01 |
| 67 | Windows 8.3 短名路径归一（R4-P1-6） | 已覆盖 P1 | `66:220`；`R4-04 R4-06`；`utils CHANGELOG[19.4.1]:15` | `resolveEquivalentPath`；PR-01 |
| 68 | `NODE_EXTRA_CA_CERTS` 信任扩展（R4-10） | 已覆盖 P2 | `R4-04 R4-10`；`utils CHANGELOG[19.3.0]:49` | 信任链；PR-01/PR-08 |
| 69 | `omp stats` 把 `/tan` clone 活动归因到原会话 | **未覆盖** | `stats CHANGELOG[19.3.0]:21` | 成本归因；登记 P2；PR-01 |
| 70 | 损坏 store 恢复（可读历史/标题/recap 保留） | **未覆盖** | `utils CHANGELOG[19.4.0]:31` | 会话恢复；登记 P2；PR-01 |
| 71 | `parseImageMetadata` 短 VP8L 无损 WebP 尺寸 | **未覆盖** | `utils CHANGELOG[19.3.0]:48` | 媒体元数据；登记 P2；PR-07/PR-09 |

### 2.10 09 peripheral / SDK（轨道 09）

| # | 变更（版本/来源） | 分类 | 证据（文件:行） | 下游动作 / PR |
|---|---|---|---|---|
| 72 | browser relay `pastSessions`/`resume`（侧栏会话切换） | 已覆盖 P1（方案 A） | `66:54`；`R4-05 09-P1-a`；`browser-relay CHANGELOG[19.4.0]:9` | 不移植，基于 Yuna thread store；PR-10 |
| 73 | 新 native 能力（`analyzeBashApproval`/`ShellDeadline`/`ShellAccess`/`TouchSession`/`MessageCounter`/`ThinkingReplay`） | 已覆盖 P1（依赖发版） | `66:54`；`67:135`；`natives CHANGELOG[19.3.0]:94`、`[19.4.0]:56` | 能力探测 + fail-loud；PR-10 |
| 74 | SDK/wire 字段（`interrupted`、`tape`、`noop`/`exited`、`aiu`） | 已覆盖 P2（仅登记） | `66:61`；`R4-05 09-P1-c`；`wire CHANGELOG[19.4.1]:9-10` | 仅登记，不接入；PR-10 |
| 75 | 19.4.1 新 native shell/编辑行为：`ShellFilesystem.onAccess`、`ShellRunResult` 退出语义、`EditStore.close`、`commit hookSession`、`spawnBreakaway`、embedded `cp/mv/rm` 去 `-g`、sed GNU 替换 | **未覆盖** | `natives CHANGELOG[19.3.0]:86/89`、`[19.4.0]:58-60`、`[19.4.1]:34` | 登记 P2/P3；PR-10/PR-12 |

### 2.11 10 delivery / 11 rust / prompts

| # | 变更（版本/来源） | 分类 | 证据（文件:行） | 下游动作 / PR |
|---|---|---|---|---|
| 76 | LSP tsserver 退出识别（P0-13） | 已覆盖 P0 | `66:38`；`67:142`；`coding-agent CHANGELOG[19.4.0]:304` | 解析退出→重启；PR-11 |
| 77 | 13 步冒烟 / 回滚 / token-counting 文档 / 文档脱敏 | 已覆盖 P1 | `66:55`；`R4-10 §6`；`67:140` | 脚本/文档；PR-11 |
| 78 | 六平台 CI / 签名 / 公证 / 发布清单签名（发版门禁） | 已覆盖 P0（发版阻塞） | `R4-07 §3/§7`；`R4-09 §7`；`R5-11 G-REL-*` | 发布前必做；PR-11/发版 |
| 79 | Rust R1 diff / R2 tokenizer / R3 grep / R4 glob + `createRequire` 兜底 | 已覆盖 P1 | `66:84-93`；`R4-02 §9`；`R3-08 §11`；`R5-11 R-16` | 原生入口 + 对拍 + 开关；PR-12 |
| 80 | R5 web reader（`renderHtml`/`Reader`） | 待决（**口径存疑**） | `67:151`；`R3-11 §6.2`；但 `natives/index.d.ts:794`（`Reader`）与 `:4174`（`renderHtml`）在 19.4.0 已存在；`natives CHANGELOG[19.3.0]:93` | 复核后决定，勿默认 No-Go；PR-12 |
| 81 | R6 edit/AST、R8 shell/builtins、R10 desktop/voice Rust 化 | 待决（延后） | `66:89-93`；`67:151`；`R4-11 §7` | 后续轮次；N/A（本轮） |
| 82 | prompt 引擎 Handlebars→Jinja2 子集（69 模板） | N/A（下游自有） | `66:62`；`R5-02 §1/§3.1`；`utils CHANGELOG[19.4.0]:21` | 不吸收语法，人工改写；— |
| 83 | prompt 行为语义变化（验证纪律、edit 脚本放宽、子代理秒级检查） | 待决（产品） | `R5-02 §4/§6 D1-D7`；`66:62` | 按语义挑选；PR-05/PR-07 |
| 84 | 上游 `.github/`、`Dockerfile`、`BUILD.bazel/.bazelrc/.bazelversion` | N/A（零变更/无对应） | `git diff --name-only v19.2.1 v19.4.0` 对以上路径为空；`66:62` | 不搬；— |
| 85 | 上游 `docs/` 79 文件、`scripts/`（web-bench、install、prompt 迁移、changelog） | N/A（文档/工具链） | `git diff --name-only v19.2.1 v19.4.0 -- docs` = 79；`scripts` 13 文件 | 不搬；— |
| 86 | `packages/tui`、CLI flag 面、`collab-web`、`metaharness`、`bazel`、`robomp` | N/A（架构不消费） | `66:62`；`67:186-192`；`R4-04 §6` | 永久排除；— |

> 说明：#9/#29/#35/#58 的「待决/条件」与 #2/#30/#61/#80 的「待决」均已有证据，不是漏搬；#22/#31/#39/#47/#69/#70/#71/#75 才是「无独立证据」的覆盖缺口（汇总见 §3）。

**矩阵分类计数（86 行）**：以表内 `分类` 列统计——`已覆盖 62`（含 P0 13、P1/P2 归档）、`待决 6`、`部分覆盖 3`、`未覆盖 8`、`N/A 7`；合计 86。覆盖缺口清单 12 条（§3），其中真正无独立证据 10 组。

---

## 3. 覆盖缺口

> 判定口径：R1-R5 任何证据文件与 66/67/README 均未单独登记，且非纯文档/工具链项。缺口不等于必须搬，但必须显式登记与决策。

| 缺口 | 变更 | 来源（可验证） | 影响 | 建议级别 |
|---|---|---|---|---|
| G-01 | bash `exit`/`set -e` 结束方式上报、信号退出码；`ShellRunResult.exited` | `coding-agent CHANGELOG[19.4.0]:334`；`natives CHANGELOG[19.4.0]:60` | 下游 bash 结果卡无法区分正常退出/被信号杀 | P2 |
| G-02 | `EditStore.close()`、`commit hookSession`、`spawnBreakaway`、embedded `cp/mv/rm` 去 `-g`、sed GNU 替换规则 | `natives CHANGELOG[19.4.0]:58-59`、`[19.3.0]:86/89` | 下游未用这些原生入口，影响低；若未来接入 edit/VCS 需对齐 | P2/P3 |
| G-03 | `Agent.inheritToolDescriptions`/`normalizedTools` 未进 66 表 | `R4-04 §3.1`；`agent CHANGELOG[19.3.0]:32` | 证据在但清单缺；影响 fork 复用 prompt cache | P2（补录） |
| G-04 | token 计数器内存泄漏、OpenAI 远程压缩含图/历史、Cursor 重复计数、shake recovery、`$` 输出/`@file` 计数 | `agent CHANGELOG[19.4.0]:23-25`、`[19.3.0]:45-46` | 长会话/压缩稳定性与计量准确性 | P2 |
| G-05 | 边缘 provider 修复族（Devin、auth broker、Anthropic 缓存、OpenAI 回放、Z.AI、Vertex） | `ai CHANGELOG[19.4.0]:39-58`、`[19.3.0]:91-114` | 逐 provider 真实端点行为；不影响主链路 | P2/P3 |
| G-06 | `stats` `/tan` clone 归因到原会话 | `stats CHANGELOG[19.3.0]:21` | 克隆会话成本误归因 | P2 |
| G-07 | `utils` 损坏 store 恢复、短 VP8L WebP 尺寸 | `utils CHANGELOG[19.4.0]:31`、`[19.3.0]:48` | 会话恢复与图片元数据 | P2 |
| G-08 | 19.4.1 native shell 行为（`onAccess`/`HighlightStream.preview`/220 语法） | `natives CHANGELOG[19.4.1]:34-39` | 仅 19.4.1，当前不可做 | N/A（等发版） |
| G-09 | `Cargo.toml` 新增 `crates/web`、删除 `crates/vendor/cfg_aliases`、jaq 3.1.2 | `git diff v19.2.1 v19.4.0 -- Cargo.toml`；`crates/web` 在 `0ba99` 已存在 | Rust 轨构建清单与 vendor 策略 | P2（登记） |
| G-10 | `imported` 外部工具配置收敛为项目级、`putMCPServer` | `R5-07 §7 #8/#9`（已记录事实，无单独设计） | discover/config 行为分叉 | P2 |
| G-11 | release 相关：更新清单签名/`publisherName`/公证（存量） | `R4-07 §3` | 发版安全 | P0（发版门禁，已有证据，非漏搬） |
| G-12 | `.github/` CI 与 `Dockerfile` 零变更仍需在 W0 后复验下游矩阵 | `git diff --name-only` 为空 | 上游无变更，但下游打包矩阵需自证 | P3（复核项） |

> G-11 虽列缺口表，但证据充分（R4-07），属于「已登记、未就绪」，不是「未被覆盖」；真正无独立证据的是 G-01~G-10、G-12。

---

## 4. N/A 依据

| N/A 项 | 理由 | 可验证依据 |
|---|---|---|
| `images.autoResize`→`noAutoResize` | 下游无该设置 | `66:62`；`R4-04 §6`；`coding-agent CHANGELOG[Unreleased]:5` |
| prompt Handlebars→Jinja2 | 下游 `resources/builtin-prompts/` 88 文件自持、运行时解耦；技能模板仍 Handlebars | `R5-02 §5.1`；`66:62` |
| Bazel 平台改名 | 下游无 Bazel 构建；`BUILD.bazel/.bazelrc/.bazelversion` 区间零变更 | `git diff --name-only v19.2.1 v19.4.0 -- BUILD.bazel .bazelrc .bazelversion` 为空；`66:62` |
| `.github/` CI / `Dockerfile` / `robomp` | 下游自有发布链；上游对应文件区间零变更 | `git diff --name-only v19.2.1 v19.4.0 -- .github`=0；`-- Dockerfile*` 空；`66:62` |
| `packages/tui` 全部 | 下游不消费 TUI；wire TSP/Tape 均无为下游协议 | `66:62`；`67:188`；`R5-05 §3.5`；`wire CHANGELOG` |
| CLI flag 面 / `omp mv/toks/debug` / `/schedule` CLI 形态 | 下游为 Electron IDE，无 CLI 载体 | `66:62`；`R4-04 §6`；`README §1.2` |
| 语音（xAI STT、local parakeet/gigaam、TTS、Codex live voice） | 下游无对应语音链路 | `R4-04 §6`；`ai/catalog CHANGELOG` |
| auth-gateway `/v1/spotlight`、`response_format` 透传 | 下游非网关 | `R4-04 §6`；`ai CHANGELOG[19.4.0]:35` |
| `collab-web` / `metaharness` | 下游无对应物 | `66:62`；`67:191`；`R4-04 §6` |
| 上游安装/发布脚本、`CHANGELOG` 脚本、`web-bench` | 下游发布链自持 | `git diff --stat ... -- scripts`；`66:63` |
| 依赖版本盲目跟随（Babel8/OTel3/TS7/puppeteer） | 宿主独立栈，仅 worker bundle 随包 | `R5-04 §3.3`；`R3-09 §2.1`；`66:63` |

> 映射说明：§4 按变更粒度展开为 **11 项依据**，对应矩阵 §2 的 **7 条 N/A 行**（#7 依赖、#9 未发版 native、#54 prompt cache、#82 prompt 引擎、#84 构建/CI、#85 文档/脚本、#86 TUI/CLI/协作等聚合项）。
> 校验：以上 N/A 均未混入 P0/P1 主链路；剔除 N/A 后，剩余变更全部落在矩阵 §2 的已覆盖/待决/缺口三类。

---

## 5. 残余缺口与补齐条件

### 5.1 按严重度排序

| 级别 | 残余项 | 补齐条件 | 责任槽位 |
|---|---|---|---|
| **P0（流程）** | 缺 Sir 启动授权 | 收到明确「启动 W0」指令 | 00-integration |
| **P0（正确性）** | `P0-01` worker 19.4.0 升级未执行 | `npm view @oh-my-pi/pi-coding-agent@19.4.0` = E200；`@19.4.1` = E404；catalog 重生成 + 13 步冒烟 | 09/10 |
| **P0（延后）** | `P0-02` 单 addon、`P0-11` job slug | 等 19.4.1 引擎发版 + darwin leaf 齐全 | 09/02 |
| **P0（发版）** | 更新链签名/公证/SBOM/六平台 | R4-07 §7 16 项门禁全绿 | 10 |
| **P1** | `retainedPrompts` 硬阻塞：`IdeChatHistoryItem` 缺 `attribution` | 补来源位后再评估，否则只做「可选自研」 | 01/07 |
| **P1** | OAuth 下游为未接线纯函数 | 新建 `callbackServer`/`secureCompare` + 22 条安全用例先红 | 04 |
| **P1** | MCP host 直接测试盲区 | `remoteHttp`/`peers`/`hostDataPlane` 先补 direct 用例 | 03 |
| **P1** | 测试夹具缺失 | F1-F5 夹具（MCP HTTP/SSE、stdio、OAuth 回调、临时 SQLite、tokenizer mock）建成 | 00 |
| **P1** | 子代理递归默认值/超时策略冲突（上游 1 vs 下游 depth 3、30min） | 产品确认真实默认与语义 | 01 |
| **P1** | `summaryMaxTokens` 默认值（下游 4000 vs 上游放大） | 产品确认；未配置保持 4000 | 04/07 |
| **P1** | R5 web reader「等 19.4.1」口径存疑 | 复核 `renderHtml/Reader` 在 19.4.0 可用性，更新 No-Go 判定 | 11 |
| **P2** | G-01~G-10 未覆盖变更 | 逐项登记、按产品取舍；不阻塞 W0 | 各轨 |
| **P2** | 基线口径 `0ba99` vs `v19.2.1`（C1） | 统一为 tag 基线或在 66 标注 R5 比对口径 | 00 |
| **P3** | `67:225` 陈旧表述（C2） | 与 66:291 对齐，删除「待文档修正」 | 00 |

### 5.2 实现前必须补齐的证据/决策

1. **版本与基线**：统一 66/67/README 的「`0ba99`（19.2.1）」与 R5 的「`v19.2.1` tag」口径，明确矩阵以哪个 commit 为 delta 起点（§7-C1）。
2. **产品决策**：D12 `summaryMaxTokens` 默认、D13 edit 多匹配、D14 MCP/ACP 表单合并、D15 插件 digest、子代理递归默认值（`R5-11 §3`）。
3. **安全决策**：DPoP 范围、凭据静态加密是否引入、MCP 远程包默认确认（`R5-03 §8.2`、`R4-07 §6`）。
4. **W0 门禁**：`R5-11 §5.1` 的 G-W0-01~G-W0-09 全绿，尤其文档口径 C-01/C-05/C-06/C-07/C-11 复核（注：66:291 称已修，但仍需以最终文本核对）。
5. **R5 web reader 决策**：先验证 19.4.0 的 `renderHtml/Reader` 与 `crates/web` 是否满足需求，再决定 No-Go 是否解除（§7-C3）。
6. **R5-09 契约分层**：按 19.4.0 复核 25 条 adapter 契约，把 `ShellAccess` 等 19.4.1-only 能力从 W1 合同中剥离，标注「等发版」（§7-C4）。

---

## 6. 就绪度评分

> 口径：0=无证据；100=设计、落点、测试参照、门禁、回滚均就绪且无未决阻塞。评分仅针对「实现前就绪度」，不代表已实施。

| 轨道 | 分数 | 主要扣分项 |
|---|---:|---|
| 00 集成 / W0 | 88 | 缺启动授权；基线口径 C1；W0 真跑证据充分 |
| 01 agent-core | 86 | U1-U5 未确认（重试叠加、失败尾、操作保真）；P1 项多 |
| 02 工具 / 渲染 | 80 | bash `cwd` 去留、act/expect 引入待产品；G-01 未覆盖 |
| 03 扩展 / MCP | 84 | host 直接测试待补；mount/媒体路线待产品 |
| 04 provider / 鉴权 | 76 | OAuth 自研工程量最大；6 项迁移；边缘 provider 未覆盖 |
| 05 packages/ai | 80 | 错误分类系统性落后；G-05 边缘 provider |
| 06 catalog | 78 | 封闭枚举与身份键映射并存；语音/长上下文口径待定 |
| 07 agent-memory | 74 | `retainedPrompts` 硬阻塞；摘要默认值待定 |
| 08 infra / stats | 84 | 归因/恢复类 P2 未覆盖；迁移端到端用例待建 |
| 09 peripheral / native | 70 | 单 addon 等发版；新 native 能力依赖 19.4.1；G-02/G-08 |
| 10 delivery | 78 | 签名/公证/SBOM/六平台未就绪 |
| 11 rust | 84 | R1-R4 原型通过；R5 web reader 口径存疑；G-09 |
| **总评（算术均值）** | **80** | — |

**就绪度结论**：**80/100，Go（有条件启动 W0）**。技术可行性成立；但必须先完成 §5.2 的基线口径、产品决策与 W0 门禁，才能从「分析完成」进入「执行」。

---

## 7. 文档一致性复核

> 仅审计，不改 66/67/README。核对版本、worktree、P0 编号、R5 修正后的口径。

| ID | 检查点 | 结论 | 证据 |
|---|---|---|---|
| C-01 | 版本标题 | ✅ 一致：66:1、67:4、README:383 均为「19.2.1 → 19.4.0（分析 HEAD 19.4.1）」 | `66:1/3`；`67:4`；`README:383` |
| C-02 | 单 addon 归属 | ✅ 一致：均写明属未发版 19.4.1、本轮保留双变体 | `66:14/27`；`README:401`；`67:53` |
| C-03 | bash `notify` 归属 | ✅ 一致：均写「两版均有，非新增」 | `66:26/291`；`R5-01 §1.2` |
| C-04 | 60K 摘要输入 | ✅ 一致：P0-09 已改「60K 字符」 | `66:34`；`R5-11 C-06` |
| C-05 | worktree 数量 | ✅ 一致：均写 12（00 + 01..11） | `66:111`；`67:17`；`README:402` |
| C-06 | P0 编号 | ✅ 一致：P0-01..P0-13；P0-13 在 66:38/67:142 对齐 | `66:24-38`；`67:142` |
| C-07 | 章节顺序 | ✅ 已修正：§6→§7→§8→§9→§10→§11 | `66:104/121/157/193/257/295` |
| C-08 | 严重度口径含 P3 | ✅ 已补：66:8 含 P3 | `66:8` |
| C-09 | 性能双口径 | ✅ 已标注：README:404 注明 R3 初测/R4 复测，以 R4-02 为准 | `README:404`；`R5-11 C-10` |
| **C1** | **基线 hash vs tag** | ⚠️ **不一致（P2）**：66/67/README 写 `0ba99d7b35`；真实 tag `v19.2.1=b55cd1bb`；`0ba99=v19.2.1-174-g0ba99d7b35`（晚 174 提交）。R5-01~R5-10 按 tag 比对。实例：R4-P1-3 的 `ab906cf3d6` 在 `v19.2.1..0ba99` 窗口内，已含于第十期基线 | `66:3`；`R5-02 §2.1`；`git rev-parse v19.2.1`；`git describe 0ba99d7b35`；`git merge-base --is-ancestor ab906cf3d6 0ba99d7b35`（真） |
| **C2** | **67:225 陈旧表述** | ⚠️ **不一致（P3）**：67 仍写「须先完成 66 §10 的文档口径修正」，但 66:291 已声明 12 处已收口 | `67:225`；`66:291` |
| **C3** | **R5 web reader 阻塞口径** | ⚠️ **存疑（P1）**：67:151/66 称需等 19.4.1 `renderHtml/Reader`；实际上 `renderHtml`/`Reader` 在 `v19.4.0` 的 `packages/natives/native/index.d.ts` 已存在（`:4174`/`:794`；`0ba99` 为 `:4066`），`v19.2.1` 才缺失；「等 19.4.1」无依据 | `67:151`；`R3-11 §6.2`；`natives CHANGELOG[19.3.0]:93`；`git grep -n 'function renderHtml\\|class Reader' v19.4.0 -- packages/natives/native/index.d.ts`；同命令对 `v19.2.1` 无输出 |
| **C4** | **R5-09 证据上界** | ⚠️ **不一致（P2）**：R5-09 声明用 `v19.2.1..v19.4.1` 设计与取证，交付目标却是 19.4.0；其 `CT-15` 的 `ShellAccess`/`ShellFilesystem.onAccess` 属 19.4.1，可能被误纳入 W1 | `R5-09:4`；`R5-09 CT-15`；`66:54`；`natives CHANGELOG[19.4.1]:34`；`66:117` |
| C-10 | R5 修正是否落地 | ✅ 66:291 声明版本标题、notify、60K、12 worktree、单 addon、P3、章节顺序、性能双口径已修；逐项核对与文本一致 | `66:291` |
| C-11 | P0-11 降级表述 | ✅ 一致：66:36/117、67:88 均「延后，保持 bg_」 | `66:36/117`；`67:88` |
| C-12 | `retainedPrompts` 归属 | ✅ 一致：66:117、67:60、R5-11 R-08 均转下游自研可选 | `66:117`；`67:60`；`R5-11 §2 R-08` |

> 结论：**版本标题、worktree、P0 编号三项核心口径已一致**；剩余为 2 处 P1（C3，可能误判 R5 web reader 范围；C4，R5-09 证据上界 19.4.1）、1 处 P2（C1 基线 hash）、1 处 P3（C2 陈旧文字）。均为文档口径，不改变 P0 正确性链结论。

---

## 8. 结论

1. **符合性成立**：86 行矩阵中，13 项 P0 全有证据落点（P0-02/P0-11 明确延后），P1/P2 主体均被 R1-R5 覆盖；N/A 逐项有可验证依据。
2. **残余缺口可控**：缺口清单 12 条（真正无独立证据 10 组）集中在 non-core 包、边缘 provider、平台/工具链；最高为 P2，不构成 W0 阻塞。
3. **口径需收口**：C1（baseline `0ba99` vs `v19.2.1` tag）、C3（R5 web reader 误称依赖 19.4.1）、C4（R5-09 证据上界 19.4.1）必须在 W0 前澄清，否则可能造成范围误判；C2 为文字陈旧。
4. **最终判定**：**Go（有条件启动 W0）**；`P0-02`/`P0-11`/`retainedPrompts` 维持 No-Go/延后；**发版 No-Go**。启动前完成 §5.2 的基线口径、产品决策、W0 门禁与 C3/C4 复核。
5. **下一步**：Sir 授权 → 修正 C1/C2/C3/C4 口径 → 按 `R5-11 §5.1` 勾选 W0 门禁 → 按 `R3-06` 13 PR 顺序推进 W1/W2。

---

*证据边界：本文件仅汇总并交叉核对既有 66/67/README 与 `phase11-r3-*`/`r4-*`/`r5-*` 证据，辅以上游 tag 只读 `git diff/log/grep`；未运行 build/test/install，未修改业务代码、上游仓库或其他文档。*
