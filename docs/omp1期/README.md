# 运行时栈补齐一期（omp1 期）— 总览

> 本目录是 yuna IDE agent 内核「运行时栈补齐」一期的**任务级施工文档**。
> 目标：把内核在 provider 原生压缩、流式 steering、暂停门、原生 tokenizer、append-only 发送路径、dialect 工具调用，以及**上下文/会话维护、任务执行与编排、协议健壮性、记忆巩固、安全合规、可观测调试、扩展协作生态、媒体产出物**等板块的能力缺口全部补齐。
> 文档口径：只描述**本仓库要实现的行为与验收标准**；新增源码注释遵守 AGENTS.md「注释溯源禁令」（不出现任何外部项目名与移植类表述）。
> 缺口盘点方法与逐项结论见 [12-全栈缺口矩阵](./12-全栈缺口矩阵.md)（153 个能力项逐条核对）。

---

## 1. 范围边界

### 1.1 本期要做（17 条工作流 / 126 任务 / ≈143 人日）

**第一组：运行时内核六项（WS-A … WS-H，58 任务 / 73.8 人日）**

| ID | 工作流 | 交付能力 | 任务数 | 预估人日 | 详情 |
|---|---|---|---|---|---|
| WS-A | Anthropic 原生压缩 | `compact-2026-09-04` beta 裸 HTTP 压缩请求，签名块原样回放 | 8 | 8.5 | [02](./02-原生压缩-Anthropic.md) |
| WS-B | OpenAI Responses 原生压缩 | `compaction_trigger` 输入项 + 压缩输出项流式解析 | 8 | 5.8 | [03](./03-原生压缩-OpenAI-Responses.md) |
| WS-C | 通用流式 steering | 文本流式生成中途注入用户输入（与 provider 无关） | 8 | 6.5 | [04](./04-通用流式-steering.md) |
| WS-D | 进程级暂停门 | 全进程 agent loop 安全驻留 + 恢复 | 6 | 4.0 | [05](./05-进程级暂停门.md) |
| WS-E | Tokenizer 计量层 | 开源优先四层（`gpt-tokenizer` / `tokenizers` / 官方 `count_tokens` API / 本仓校准层） | 9 | 9.8 | [06](./06-原生-Tokenizer.md) |
| WS-F | append-only 发送路径 | 发送路径整体迁移到条目模型 + 字节稳定前缀 | 11 | 20.0 | [07](./07-append-only-发送路径.md) |
| WS-G | dialect / inband 工具调用 | 无原生 tool-calling 模型的文本内联工具协议 | 7 | 11.0 | [08](./08-dialect-inband工具调用.md) |
| WS-H | 验收与集成 | 门禁固化、回归治理、端到端与成本基线 | 4 | 4.5 | [09](./09-测试与门禁矩阵.md) |

**第二组：全栈补齐（WS-I … WS-Q，67 任务 / 73.5 人日）**

| ID | 工作流 | 交付能力 | 任务数 | 预估人日 | 详情 |
|---|---|---|---|---|---|
| WS-I | 会话与上下文维护 | 自动重置、侧路轮、会话 GC、并发写冲突 | 8 | 7.5 | [13](./13-补充工作流与工时.md) |
| WS-J | 任务编排与并发治理 | provider 并发配额、派生策略、失败归因、任务复活、工作树隔离 | 9 | 10.0 | [13](./13-补充工作流与工时.md) |
| WS-K | 计划模式与审批门 | 计划状态机、审批门、自动保存、执行期保护、计划交接 | 6 | 6.0 | [13](./13-补充工作流与工时.md) |
| WS-L | provider 协议健壮性 | 幂等重试、会话态、历史变换、thinking 回放、视觉守卫、鉴权池 | 9 | 11.0 | [13](./13-补充工作流与工时.md) |
| WS-M | 记忆巩固与自学习 | 巩固调度、回溯写入、写入配额、技能质量门、去重 | 8 | 9.5 | [13](./13-补充工作流与工时.md) |
| WS-N | 安全与合规 | 外发准入、SARIF、提交前预检、来源可信度、导出脱敏 | 6 | 6.5 | [13](./13-补充工作流与工时.md) |
| WS-O | 可观测与调试 | 事件总线、调试报告包、性能剖析、成本归因、轻量评测台 | 7 | 7.5 | [13](./13-补充工作流与工时.md) |
| WS-P | 扩展与协作生态 | 斜杠命令注册表、钩子契约、多生态发现、DAP、SSH 池、大文件外传 | 8 | 9.0 | [13](./13-补充工作流与工时.md) |
| WS-Q | 媒体与产出物 | 会话导出、文档生成、TTS 流式播放、STT、片段分享 | 6 | 6.5 | [13](./13-补充工作流与工时.md) |

**合计 ≈ 143.1 人日**（基线）。

> ⚠️ **该分期已被深度复核修正**：经 [14-完整性复核与分期方案](./14-完整性复核与分期方案.md) 复核，新增 6 项内核级漏项（N1–N6）、3 处判定修正，并按**洋葱圈**重排为：
> **一期（内核可交付）≈98.7 人日**（WS-D / WS-E / WS-F / WS-I / WS-A / WS-B / WS-L 核心子集 / WS-J / WS-K / WS-C / WS-H + N1–N6）
> **二期（外环扩散）≈54.4 人日**（WS-G / WS-M / WS-N / WS-O 余项 / WS-P / WS-Q / WS-L 余项）
> 合计基线 153.1 人日，对外承诺 **≈175 人日**（含 15% 缓冲）。**分期以 14 号文档为准。**
> WS-E 另经 [18-Tokenizer选型修订](./18-Tokenizer选型修订.md) 按「自建优先复用开源库」原则重排：由自研 C++ BPE（13.5 人日）改为开源库集成 + 官方 API + 校准层（9.8 人日）。

### 1.2 明确不做（本期排除，避免范围蠕变）

| 排除项 | 理由 | 重新评估条件 |
|---|---|---|
| Codex WebSocket 传输 + `response.steer` 控制帧 | 本仓库无 Codex provider 接入，移植需新增 WS 传输与鉴权，收益不可验证 | 未来接入 Codex 端点时单独立项 |
| 非公开词表族（Claude 系）的精确分词 | 词表不可公开获得，见风险 R2 | 取得授权或改走 provider usage 锚定 |
| 渲染层 UI（暂停按钮、steer 提示条） | 本期只做内核与 RPC，UI 另立 | WS-C / WS-D 内核稳定后 |
| 记忆子系统（mnemopi 等）增强 | 记忆链路已存在，与本期六项无耦合 | — |
| 压缩后自动续跑语义改造 | 现有 `continuationCore` 已覆盖空停/预算/todo/inline-edit 四类续跑 | 追加新的续跑触发源时 |
| 交互/打印/无人值守多模式运行时 | IDE 为单一形态，缺少 CLI 载体 | 决定做 CLI 形态时单独立项 |
| 自动研究自治回路 | 无人监督的长程自治，风险与合规成本高 | 安全评审通过后按受限模式试点 |
| 递进式加严约束、冗余清理独立子系统 | 与记忆巩固能力重叠，优先在 WS-M 内以简化形态落地 | WS-M 交付后评估独立化 |
| 语法约束解码（GBNF） | 依赖具体 provider 是否支持 | 接入支持该能力的 provider 时 |
| 对外鉴权网关（多租户服务化） | 单机桌面形态暂不需要 | 转为服务端部署形态时 |
| 活动数据外发上报 | 隐私与合规前置未就绪 | 完成隐私评审并取得授权 |
| 远程调试附加、tmux/zellij 会话复用 | Windows 桌面形态收益低 | 主战场迁移到远端/类 Unix 环境时 |
| 实时语音对局、直播推流 | 与 IDE 编码工作流弱相关 | 产品形态扩展到实时协作时 |

---

## 2. 现状锚点（施工前必读的代码地图）

| 关注点 | 现状文件（已核实） |
|---|---|
| IDE 主循环 / 发送路径 | `src/main/utils/aiRuntime/ide/chat/ideChatService.ts`（14296 行；step 循环 12380–12500；`compactHistoryForSend` 调用点 1912 / 1922 / 2025；`resolveCompactTrigger` 引入于 65 行） |
| 上下文压缩核心 | `src/main/utils/aiRuntime/ide/chat/chatContextCore.ts`（80KB；`compactHistoryForSend` / `compactModelMessagesForStep` / `applyHistoryToolResultBudget` / `evaluateCompactionProgress` / `estimateHistoryTokensAnchored`） |
| 压缩触发与守卫 | `compactTriggerCore.ts`（mid-turn / idle）、`compactionGuardCore.ts`（载荷拒绝区分、恢复预算、缓存回看）、`compactionPersistCore.ts`、`compactCommandCore.ts`、`midTurnCompactionCore.ts`、`contextBandCore.ts`、`summaryQualityCore.ts` |
| 工具结果保护 | `toolTrimGuardCore.ts`（内部引用 scheme 前缀保护，等价于外部实现的 tool-protection 语义） |
| 输出预算 | `ide/chat/ideOutputBudgetCore.ts` + `core/outputBudgetWiring.ts` + `core/outputBudgetCore.ts`（窗口拟合、64 头寸、1024 下限、思考约束优先、usage 锚定） |
| 现有 steering（工具边界） | `ide/chat/steeringInterruptCore.ts`（工具执行竞速让位 + 标记文本） |
| 自动续跑 | `ide/chat/continuationCore.ts` + `continuationNudgeCore.ts` + `continuationJudgeRunner.ts` |
| 推测执行 | `ide/chat/speculativeExecutionCore.ts` + `speculativeRead*.ts` |
| 缓存断点 / 预热 | `ide/chat/anthropicCacheCore.ts`、`cacheWarmerCore.ts`、`promptCacheWarmer.ts`、`prefixDumpCore.ts`、`toolDefinitionStabilityCore.ts` |
| 会话条目模型（持久化侧） | `ide/session/sessionEntriesCore.ts`（Message/Compaction/BranchSummary/ResetBoundary/Custom/Label/Title/Mode 等条目类型齐备） |
| provider 装配 | `core/modelFactory.ts`（`createAnthropic` / `createOpenAI` / 自有 `createOpenAIResponsesLanguageModel`）、`core/anthropicHeaders.ts`（anthropic-beta 标志装配） |
| 自有 Responses 传输 | `core/nativeResponsesLanguageModel.ts`、`core/nativeResponsesRequestBody.ts`、`core/nativeResponsesSseParser.ts` |
| 传输可靠性 | `core/llmTransportCore.ts`、`core/llmErrorClassifyCore.ts`、`core/proxyFetch.ts` |
| 协议标识 | `apiProtocol`：`'anthropic-messages' \| 'openai-responses' \| 'openai-completions' \| 'google-gemini'`（`src/shared/types/codeCli.ts:533`；`src/main/utils/aiHelper/ai/provider/*` 侧解析） |
| RPC 入口（IDE） | `src/main/utils/nodeServer/server/ideAsync/chatRpc.ts`；路由常量 `src/main/utils/nodeServer/consts/router.ts`；注册 `src/main/utils/nodeServer/router/ideAsync/index.ts` |
| 原生模块 | `src/binding.gyp`（单 target `web-manage-pci`，源文件列于 `sources`）；`src/native/*.cpp`；`src/native/shared/taskbar_utils.h` |
| 可观测性 | `src/main/utils/aiRuntime/observability/traceCore/*` |
| 既有依赖 | `ai@~6.0.143`、`@ai-sdk/*@v3`、`gpt-tokenizer@^3.4.0`（当前仅 gateway / openclaw 引用，IDE 内核未用）、`jest@29` |

### 2.1 施工期硬约束（违反即返工）

1. **注释规范**：每个函数与变量前置中文注释，代码块结束留空行；禁用 `any`；禁用内联样式；单文件 ≤ 250 行（`src/renderer` 页面组件规则；主进程内核模块沿用同上限以便拆分）。
2. **注释溯源禁令**：新增注释只描述本仓库行为，禁止出现外部项目名与「同步自 / 移植自 / 照搬 / 摘自 / 参照 / 对标 / 对齐 / 基准 / 原版 / 参考实现」等表述。`pnpm run rules:check` 机械拦截。
3. **TDD**：主进程逻辑层先写失败用例（jest）再写实现；每个任务至少 1 条可复现断言。
4. **双测试文件陷阱**：现存两个同名 `chatContextCore.test.ts`（`ide/__tests__/` 与 `ide/chat/__tests__/`），断言大量重叠。WS-F 改造期间必须**同时**跑两个路径，且 WS-H 要收敛为单一真源。
5. **门禁**：`pnpm run typecheck`、`pnpm run lint`（仅改动手指定文件）、`npx jest <改动路径>`、`pnpm run rules:check`。
6. **不得在未落盘/未跑通时声称完成**；每条工作流收口需附命令输出证据。

---

## 3. 里程碑与关键路径

| 里程碑 | 内容 | 出口判据 | 累计人日 |
|---|---|---|---|
| M0 | WS-D 暂停门 + WS-B 起步 | 暂停门 RPC 可用；Responses 压缩请求体可构造 | ~7 |
| M1 | WS-A Anthropic 原生压缩 + WS-C 流式 steering | 两条原生压缩线路可在配置选中协议后自动生效；steer 可在流式期注入 | ~22 |
| M2 | WS-E Tokenizer 计量层 | 公开族精确计数接入预算与压缩判定；Claude 族走官方端点 + 校准层 | ~32 |
| M3 | WS-F append-only 发送路径（重写级） | 发送路径由条目派生；缓存命中率与重建耗时基线不退化 | ~56 |
| M4 | WS-G dialect | 目标模型族走内联工具协议，工具调用可解析可回填 | ~67 |
| M5 | WS-H 验收收口 | 端到端 + 成本/性能基线 + 双测试文件收敛 | ~74 |

**关键路径**：`WS-E（估算层）→ WS-F（发送路径重写）→ WS-G（dialect 依赖稳定派生层）`，约占总工作量 60%。WS-A / WS-B / WS-C / WS-D 与之并行，共享「provider 能力判定层」这一个交汇点。

---

## 4. 并行分组与文件所有权

并行冲突集中在 `ideChatService.ts`（14296 行）与 `chatContextCore.ts`（80KB）两个热点文件。按文件所有权切分：

| 组 | 工作流 | 独占文件 | 并行人数上限 |
|---|---|---|---|
| P1 | WS-A + WS-B | 新建 `ide/chat/nativeCompaction/**`（全新目录） | 2 |
| P2 | WS-C | 新建 `ide/chat/streamingSteer/**` | 1 |
| P3 | WS-D | 新建 `core/pause/**` | 1 |
| P4 | WS-E | `ide/chat/tokenizer/**`、新增依赖声明、词表资源目录 | 2（开源库集成 + 词表获取独立） |
| P5 | WS-F | `chatContextCore.ts`、`ideChatService.ts`、`ide/session/**` | 1（**独占热点，禁止并行**） |
| P6 | WS-G | 新建 `core/dialect/**` | 1 |
| P7 | WS-H | 测试与门控配置 | 1 |

**合并规则**：P5 与 P1–P4 的交界只在「能力判定层」与「发送路径接线」两点，合并窗口固定在 M2 末尾与 M3 入口各一次，各 0.5 人日。

---

## 5. 门禁与验收口径（全局）

| 门禁 | 命令 | 通过标准 |
|---|---|---|
| 类型 | `pnpm run typecheck` | 0 error（改动文件不得新增 warning） |
| Lint | `pnpm run lint -- <改动文件>` | 0 error；禁用 eslint 注释豁免 |
| 单测 | `npx jest <改动目录>` | 全绿；WS-F 期间两个同名测试文件同跑 |
| 注释合规 | `pnpm run rules:check` | 退出码 0 |
| 端到端 | `pnpm run start:debug` + CDP 实机 | 每条工作流至少 1 条真实链路证据（截图/日志） |

**验收智能体说明**：本机子智能体派发因上游账户余额不足不可用（`Insufficient account funds`）。验收降级为「主控自验 + 用户实机确认」，每个工作流的证据清单在 §9 逐条列明。恢复子智能体额度后，WS-H 的 H3 改为并行派发独立验收组复核。

---

## 6. 风险速览（详见 [10](./10-风险登记与决策记录.md)）

| ID | 风险 | 等级 | 缓解 |
|---|---|---|---|
| R1 | Anthropic 压缩 beta 的端点契约与账号权限未实测 | 高 | A1 阶段先做 0.5d 探针请求，失败则整条 WS-A 降级为 WS-B 同构实现 |
| R2 | Claude 系精确词表不可公开获得 | 极高 | **已缓解**：Claude 族走官方 `count_tokens` API（精确）+ 本地近似 + 本仓校准层；公开族用 `gpt-tokenizer` / `tokenizers` 精确化 |
| R3 | `compact_2026-09-04` 属预览契约，可能变更 | 中 | 压缩请求/响应体全部走版本化适配层，契约变更只改适配层 |
| R4 | WS-F 重写触及两个热点文件，回归面巨大 | 高 | 分 11 任务分步落地，每步保留旧路径可切回开关 |
| R5 | 同一 provider 可能配多种协议，能力判定需三元组 | 中 | 统一以 `(vendorId, apiProtocol, modelId)` 判定，禁止按 vendor 粗判 |
| R6 | 双同名 `chatContextCore.test.ts` 长期共存 | 中 | WS-H 收敛为单一真源 + 目录级命名规范 |
| R7 | 子智能体不可用，验收独立性下降 | 中 | 证据清单化 + 用户实机确认；额度恢复后补独立复核 |

---

## 7. 文档索引

| 文档 | 内容 |
|---|---|
| [01-工作量总表](./01-工作量总表.md) | WS-A…WS-H 共 58 任务总表：依赖、产出文件、验收判据、工时 |
| [02-原生压缩-Anthropic](./02-原生压缩-Anthropic.md) | WS-A 设计、任务分解、契约要点 |
| [03-原生压缩-OpenAI-Responses](./03-原生压缩-OpenAI-Responses.md) | WS-B 设计、任务分解、流式协议要点 |
| [04-通用流式-steering](./04-通用流式-steering.md) | WS-C 设计、任务分解、时序与顺序保证 |
| [05-进程级暂停门](./05-进程级暂停门.md) | WS-D 设计、任务分解、驻留边界语义 |
| [06-原生-Tokenizer](./06-原生-Tokenizer.md) | WS-E 设计（**开源优先四层**：本地精确 / 官方 `count_tokens` API / 本地近似 / 本仓校准层）、选型对比、任务分解 |
| [07-append-only-发送路径](./07-append-only-发送路径.md) | WS-F 设计、条目模型、不变量清单、任务分解 |
| [08-dialect-inband工具调用](./08-dialect-inband工具调用.md) | WS-G 设计、协议族、任务分解 |
| [09-测试与门禁矩阵](./09-测试与门禁矩阵.md) | 每任务的测试用例清单与验收证据要求 |
| [10-风险登记与决策记录](./10-风险登记与决策记录.md) | 风险明细、待决事项、决策留痕 |
| [11-附录-代码位置索引](./11-附录-代码位置索引.md) | 目标文件落点索引与命名规范 |
| [12-全栈缺口矩阵](./12-全栈缺口矩阵.md) | **153 个能力项逐条核对**（12 个板块）：具备 71 / 部分 39 / 缺失 43 |
| [13-补充工作流与工时](./13-补充工作流与工时.md) | WS-I…WS-Q 共 67 任务明细 + 一期分期建议 |
| [14-完整性复核与分期方案](./14-完整性复核与分期方案.md) | **复核结论 + 6 项核心漏项 + 复用/对等开发原则 + 洋葱圈一二期重排（以本文为准）** |
| [16-执行推荐手册](./16-执行推荐手册.md) | **给人执行的推荐文档**：仓库形态选型（单仓多分支+worktree，否决多仓库/单分支串行）、Idea 工作流 SOP、分支与 worktree 拓扑、任务执行模板、11 条已知坑、4 人×12 周排期、升级路径 |
| [17-开跑前核验结论](./17-开跑前核验结论.md) | 开跑前实测核验：11 项结论（基线路径可达性 / 插件配置 schema / jest 基线 153 用例 / 计量校准信号源 / 词表离线可得 / 凭据前置）、4 项方案调整、5 项待外部条件 |
| [18-Tokenizer选型修订](./18-Tokenizer选型修订.md) | Tokenizer 选型修订：**优先开源库**（gpt-tokenizer 已有 / tokenizers 覆盖国产四族 / Anthropic 官方 count_tokens API / bpe-lite 本地近似）+ 本仓仅自建校准层；WS-E 工时 13.5 → 9.8 人日 |
| [19-自主执行启动包](./19-自主执行启动包.md) | **无人值守自主执行包**（把本包丢给 opencode 即全程自动推进）：8 条执行契约、14 条自治决策表（替代停机点）、阶段 0 自治准备（分支/worktree/基线/依赖/凭据探测）、7 阶段执行剧本、4 张清单 + 2 张表的执行报告规范、3 种启动方式 |
| [23-子智能体模型配置](./23-子智能体模型配置.md) | **子智能体模型配置随仓库分发**：`config/oh-my-codes.json` 可直接复制到全局配置目录（8 category + 14 agent → `opencode/minimax-m3.1-flash-free`）、生效位置与范围、schema 校验记录、故障判别 |
| [22-新机启动速查](./22-新机启动速查.md) | **换机器一页速查**：新机一次性准备 4 步、启动话术（交互/无人值守，含 `--file=` 坑）、5 分钟干跑验证、必看三处、分支分工、6 条红线、故障速查、3 项待人工 |
| [24-完成内容总览](./24-完成内容总览.md) | **当前完成内容一页总览**：数字概览、主线/副线提交清单、一期 Wave 0~6 与二期 P-1~P-7 落点、两轮审查记录、测试与门禁、未完成与待决策、验证命令 |
| [36-六期计划](./36-六期计划.md) | **六期全量计划**：649 提交基线；主线 WS-S~WS-X + 两批扩展包共 27 工作流、203 任务/≈234 人日；含电脑控制、插件生态、指标、DoD、批次与风险 |
| [37-六期对照矩阵](./37-六期对照矩阵.md) | **全量裁决**：649 提交按能力聚合；扩展包两批逐项审计；五期遗留三层登记；76 目录 + 14 根文件全目录对账与落点索引 |
| [38-七期计划](./38-七期计划.md) | **全功能对等收口**：剩余 18 目录 + 7 根文件；9 工作流 / 75 任务 / ≈131 人日；目标加权 ≥96%，最低 90% |
| [39-七期对照矩阵](./39-七期对照矩阵.md) | **61 项基线 + 25 单元硬门禁 + 覆盖率计分**：CLI/TUI/Headless、Eval、WebKit/Tern、专业工具、Downloads/Launch/Subprocess、Graph/Stream/Live、AutoResearch/Predict/Tiny/Spotlight、OVNFS 与验收 |
| [40-七期Wave0基线设计](./40-七期Wave0基线设计.md) | **Wave 0 基线设计**：61 项清单、静态探针、估算计分、证据索引、残余登记；无模型依赖 |
| [41-七期Wave0任务](./41-七期Wave0任务.md) | **Wave 0 任务拆解**：9 个 TDD 任务 / 约 12.5h；先测试后实现，不改生产代码 |
| [42-七期残余登记](./42-七期残余登记.md) | **残余 ID 人读索引**（manifest 生成）：形态适配、产品限制、六期残余收口、monorepo/crates 汇总 |
| [43-第八期升级差异清单](./43-第八期升级差异清单.md) | **19.x 升级总账**：1576 commits / 4322 files；P0 协议、daemon、MCP host、dsm、Browser Relay v2、magic edit；已搬运落后项与验收口径 |
| [44-第八期深挖与迁移设计](./44-第八期深挖与迁移设计.md) | **P0 深挖**：tool commands、local://、help://、统一宿主、MCP host、dsm、Browser Relay v2、magic edit 的迁移切片、依赖、风险与验收 |
| [45-第八期配套工具与资源迁移清单](./45-第八期配套工具与资源迁移清单.md) | **配套审计与多轮扫描**：IDE worker bundle、浏览器扩展/native host、电脑控制原生桌面层、shell/builtins、local/help、daemon、MCP、dsm、magic、edit/AST、eval、VCS、task 隔离、扩展/hooks、prompts/LSP/provider/记忆等 |
| [46-第八期edit与AST深挖](./46-第八期edit与AST深挖.md) | **接口级深挖**：18.20.2 worker 基线、hashline/apply_patch/patch/replace/sloppy/magic、AST grammar/store/session、18→19 差异、配套迁移与测试矩阵 |
| [47-第八期并行深挖汇总](./47-第八期并行深挖汇总.md) | **四条并行线**：provider/catalog/auth、VCS/commit/task isolation、LSP/DAP/SSH/terminal、extensions/hooks/prompts/slash/plan 的差异、配套、波次与验收 |
| [48-第八期停止扫描与验证计划](./48-第八期停止扫描与验证计划.md) | **Wave 0.5**：停止模块扫描；只验证 worker、浏览器扩展、电脑控制原生层、provider、VCS/CoW 五个高风险项，并落定六个决策 |
| [49-第八期八路并行开发与合并计划](./49-第八期八路并行开发与合并计划.md) | **八路并行**：P8-01~P8-08 独立 worktree、依赖边界、统一检查与顺序合并门禁 |
| [50-第八期P1八路并行计划](./50-第八期P1八路并行计划.md) | **P1 八路并行**：会话索引、异步通知、审批记录、provider refusal、用量账本、shell 执行、provider/catalog、worktree/OVNFS |
| [51-第八期P1收尾八路并行计划](./51-第八期P1收尾八路并行计划.md) | **P1 收尾八路**：TTS、IRC mesh、stats range、正则/工具库、commit、spotlight、LSP、computer |
| [52-第八期P1接线与平台收尾八路并行计划](./52-第八期P1接线与平台收尾八路并行计划.md) | **接线与平台收尾八路**：builtins、browser native/panel、provider UI、session search UI、observability UI、daemon modules、computer platform |
| [53-第八期P2集成硬化八路并行计划](./53-第八期P2集成硬化八路并行计划.md) | **集成硬化八路**：shell runtime、MCP remote、dsm prelude、browser E2E、magic native、UI hardening、computer deep、session index hardening |
| [54-第八期P3发布准备八路并行计划](./54-第八期P3发布准备八路并行计划.md) | **发布准备八路**：worker staging、native host 打包、MCP OAuth、索引降级、daemon E2E、UI a11y、性能冒烟、打包资源 |
| [55-第八期P4质量收口八路并行计划](./55-第八期P4质量收口八路并行计划.md) | **质量收口八路**：CJS/ESM 测试修复、wiring、性能拆分、全量分片、UI/浏览器冒烟、daemon 日志 |
| [omp-phase7-wave0-baseline.json](./evidence/omp-phase7-wave0-baseline.json) | Wave 0 基线 JSON：61 项状态、21 项残余、性能待复跑 |
| [omp-phase7-wave0-baseline.md](./evidence/omp-phase7-wave0-baseline.md) | Wave 0 基线报告：当前交付 27/61、partial 8、加权 79.30（估算） |
| [omp-phase7-residuals.md](./evidence/omp-phase7-residuals.md) | 残余校验报告：manifest 与 42 号 ID 一致性 |
| [omp-baseline-full.json](./evidence/omp-baseline-full.json) | X1 六期基线原始采集（S1~S5；S5 浏览器调用未验证） |
| [omp-wave6-x4-compare.md](./evidence/omp-wave6-x4-compare.md) | X4 S1~S4/S6 同环境配对重跑对比；S5 浏览器调用未验证说明 |

## 8. 六期交付索引（WS-X）

| 任务 | 状态 | 落点 / 证据 |
|---|---|---|
| X1 基线工具 | 已交付 | `scripts/omp-baseline/`；[omp-baseline-full.json](./evidence/omp-baseline-full.json) |
| X2 指标埋点核对 | 已交付 | `ide/stats/metricsAuditCore.ts`、`metricsCountersCore.ts`、`browser/browserMetricsCore.ts`；`metrics:audit` RPC |
| X3 门禁矩阵 | 已交付 | `scripts/check-gates.mjs`；`pnpm run check:gates` / `pnpm run check:gates:phase6` |
| X4 实机证据 | 已交付 | [omp-wave6-x4-compare.md](./evidence/omp-wave6-x4-compare.md)；S1~S4/S6 已同环境配对重跑并归档，S5 浏览器两侧均未真实调用（记为未验证） |
| X5 文档与索引 | 已交付 | 本文档 §7/§8、[36-六期计划](./36-六期计划.md)、[37-六期对照矩阵](./37-六期对照矩阵.md)、[10-风险登记与决策记录](./10-风险登记与决策记录.md) |

> **六期收口结论**：27 工作流 / 203 任务已全部落地并完成批次合并（截至基线提交 `ce7df8be9`）。状态按「代码接线 + 门禁 + 证据文档」三层判定；未受外部环境限制的项均为已交付，标注 `skipped/未实测` 的项见 §8.3，不用估算值回填。

### 8.1 27 工作流交付状态总表

| 工作流 | 名称 | 状态 | 证据 | 未实测 / 边界 |
|---|---|---|---|---|
| WS-S | 子代理与任务编排效率 | 已交付 | [首批](./evidence/omp-wave1-swd-t.md)、[第二批](./evidence/omp-wave2-s4-t2-c-v1.md)、[第五批](./evidence/omp-wave5-mainline.md)、[S10](./evidence/omp-wave6-s10-subagent-e2e.md) | S10 已补真实 worker + 真实流式 provider（`YUNA_S10_REAL=1`），默认跳过 |
| WS-W | 等待与异步唤醒 | 已交付 | [首批](./evidence/omp-wave1-swd-t.md)、[W3/C1](./evidence/omp-wave3-w3-c1-br1-t35-u12.md)、[W4~W6](./evidence/omp-wave4-mainline.md) | X4 S3 使用本地 12s 后台脚本，300s 长窗未复现 |
| WS-C | 缓存 / 压缩 / 上下文 | 已交付 | [C3/C4](./evidence/omp-wave2-s4-t2-c-v1.md)、[W3/C1](./evidence/omp-wave3-w3-c1-br1-t35-u12.md)、[C2/C5~C7](./evidence/omp-wave5-mainline.md)、[C8](./evidence/omp-wave6-c8-cache-compaction.md) | C8 为单次真实长会话压缩采集（真实 `/compact` + 主进程事件循环采样）；>128k 缓存归零待 provider 侧确认 |
| WS-D | 会话存储与空闲维护 | 已交付 | [D1/D2](./evidence/omp-wave1-swd-t.md)、[D3~D7](./evidence/omp-wave6-d357.md)、[第五批](./evidence/omp-wave5-mainline.md) | 无外部环境阻塞（内核/RPC 验证） |
| WS-T | 工具 / 读取 / 检索 | 已交付 | [T1/T4](./evidence/omp-wave1-swd-t.md)、[T2](./evidence/omp-wave2-s4-t2-c-v1.md)、[T3/T5](./evidence/omp-wave3-w3-c1-br1-t35-u12.md)、[T6](./evidence/omp-wave4-mainline.md)、[T7~T9](./evidence/omp-wave6-t789.md) | 无外部环境阻塞（jest/集成验证） |
| WS-U | 辅助服务治理 | 已交付 | [U1/U2](./evidence/omp-wave3-w3-c1-br1-t35-u12.md)、[U3~U7](./evidence/omp-wave4-mainline.md)、[U6/U7](./evidence/omp-wave3-u6-u7-v23.md) | S6 判官失败/超时由本地探针端点触发，非远端真实故障 |
| WS-V | Provider / 传输效率 | 已交付 | [V1](./evidence/omp-wave2-s4-t2-c-v1.md)、[V2/V3](./evidence/omp-wave3-u6-u7-v23.md)、[V4~V7](./evidence/omp-wave4-mainline.md) | 以 jest 传输核用例为证据；逐 provider 真实端点未纳入本轮证据 |
| WS-BR | 浏览器执行效率 | 已交付 | [BR1](./evidence/omp-wave3-w3-c1-br1-t35-u12.md)、[BR2~BR5](./evidence/omp-wave4-mainline.md)、[BR6](./evidence/omp-wave5-br6-browser-metrics.md)、[BR7](./evidence/omp-wave5-br7-browser-e2e.md) | BR4 为控制通道 mock 100 次 + Relay 真实关闭空白页；BR7 为本地页面真实 Playwright，公网反爬页未覆盖 |
| WS-X | 观测与验收 | 已交付（环境受限） | [基线](./evidence/omp-baseline-full.json)、[X4 对比](./evidence/omp-wave6-x4-compare.md)、[X2~X5](./evidence/omp-wave5-mainline.md) | S1~S4/S6 同环境配对重跑；TTFT 5% 无回归线受 provider 波动限制未通过判定；S5 浏览器调用未验证 |
| WS-E | 扩展 / MCP / 技能 | 已交付 | [E11/E12](./evidence/omp-w15-e12.md) | E1~E10 以合并提交与 jest 套件为证据；E12 已用真实 Hook 子进程、`McpClientRuntime.connect` 与本地市场安装/升级/禁用；外部网络 MCP 与第三方市场未实测 |
| WS-L | LSP / SSH / DAP / 终端 | 已交付 | [L12](./evidence/omp-w15-l12.md) | 本机 `ssh2` 协议服务器覆盖真实 SSH 登录/exec 与生产 SFTP 读写；ControlMaster/ProxyJump 在 Windows `skipped`；LSP 拉取诊断与 watcher 已端到端实测 |
| WS-M | 记忆 / 顾问 / 审查 | 已交付 | [M8](./evidence/omp-w15-m8.md) | M5 已用临时本地 git 远端跑 PR clone/fetch/checkout 与 diff 冻结；真实 GitHub 远端未实测；advisor 真实模型调用无本机配置 `skipped` |
| WS-P | 计划 / 模式 / 提示词 / 命令 | 已交付 | [P10](./evidence/omp-w15-p10.md) | 斜杠子命令与中文 IME 已用 jsdom/Testing Library 覆盖；来源归因接真实装配函数；Electron 实机窗口视觉未走查 |
| WS-G | 联网 / 导出 / 分享 / 流规则 | 已交付 | [G10](./evidence/omp-w15-g10.md)、[G8](./evidence/omp-w15-g8.md) | 真实 Electron BrowserWindow 验证 JS 门兜底、关闭截止与无孤儿；webFetch 已接入兜底；公网反爬页与上传通道未实测 |
| WS-H | 语音 / TTS / STT | 已交付 | [H4~H6](./evidence/omp-wave-h4-h6.md) | H1~H3 以合并提交与 jest 套件为证据；全部为 jest 证据，真实麦克风/扬声器/本地模型耗时未实测 |
| WS-Q | 会话包 / 外部导入 / 协作 | 已交付 | [Q7](./evidence/omp-w15-q7-session-collab.md) | RPC 层验证，未在真实 Electron 双端人工操作 |
| WS-R | 配置 / 安全 / 观测 / 统计 | 已交付 | [R7](./evidence/omp-w15-r7-approval.md)、[R8](./evidence/omp-w15-r8-stats.md)、[R9](./evidence/omp-w15-r9.md) | Electron 实机 UI 未走查；POSIX 0700/0600 在 Windows 未校验 |
| WS-AG | 图像 / Blob / 附件 | 已交付 | [AG4~AG6](./evidence/omp-wave-ag4-ag6.md) | ffmpeg/HEIC 成功路径 `skipped`（Windows 无 ffmpeg）；PDF 走随包 poppler |
| WS-CM | Git / 提交 | 已交付 | [CM4/CM5](./evidence/omp-wave6-cm4-cm5.md) | Windows 真实 git；POSIX mode/symlink 跨平台未实测 |
| WS-AP | ACP / Headless / 外部宿主 | 已交付 | [AP4~AP7](./evidence/omp-w12-ap4-ap7.md) | 外部 CLI 的 `usage_update` 与真实宿主未实测；Headless 冷启动延迟未实测 |
| WS-CL | Cleanse / 代码质量修复 | 已交付 | [CL4~CL6](./evidence/omp-w14-cl4-cl6.md) | 缺失检查器 `skipped`；Go/Rust 用例显式 `it.skip`（便携二进制可用则真跑），CL6 验收为 partial |
| WS-MD | 媒体 / 文档产出 | 已交付 | [MD4~MD7](./evidence/omp-w14-md4-md7.md) | HEIC/HEIF 成功路径未实测；真实 provider 图片远端未实测 |
| WS-ST | 统计 / 用量 / 成本 | 已交付 | [ST4~ST6](./evidence/omp-w14-st-st4-st6.md)、[R8](./evidence/omp-w15-r8-stats.md) | 未在真实 Electron 内核对 worker 数据面 |
| WS-GL | 目标 / 长程任务 | 已交付 | [GL1~GL4](./evidence/omp-w15-gl.md) | 实机状态条视觉未走查 |
| WS-DG | Doctor / 运行时诊断 | 已交付 | [DG1~DG4](./evidence/omp-w15-dg-doctor.md) | 未做 Electron 实机错误页/对话框走查 |
| WS-CU | 电脑控制 / Computer Use | 已交付 | [CU4~CU6](./evidence/omp-ws-cu-cu4-cu6.md) / [统一入口](./evidence/omp-ws-cu-unified-entry.md)、[CU7~CU9](./evidence/omp-ws-cu-cu7-cu9.md) | Windows 11 实机含剪贴板；真实输入注入仅 worker 层 opt-in；macOS/Linux 后端与输入 `skipped` |
| WS-PL | 插件生态 / Plugin Runtime | 已交付 | [PL7~PL9](./evidence/omp-pl7-pl9.md) | 明暗主题实机视觉走查未做；远程 git/github 安装受网络影响 |

### 8.2 六期证据文件索引

| 证据文件 | 覆盖范围 |
|---|---|
| [omp-wave1-swd-t.md](./evidence/omp-wave1-swd-t.md) | S1/S3、W1/W2、D1/D2、T1/T4 |
| [omp-wave2-s4-t2-c-v1.md](./evidence/omp-wave2-s4-t2-c-v1.md) | S4、T2、C3/C4、V1 |
| [omp-wave3-w3-c1-br1-t35-u12.md](./evidence/omp-wave3-w3-c1-br1-t35-u12.md) | W3/C1、BR1、T3/T5、U1/U2 |
| [omp-wave3-u6-u7-v23.md](./evidence/omp-wave3-u6-u7-v23.md) | U6/U7、V2/V3 |
| [omp-wave4-mainline.md](./evidence/omp-wave4-mainline.md) | W4~W6、BR2~BR5、T6、U3~U7、V2~V7 |
| [omp-wave5-mainline.md](./evidence/omp-wave5-mainline.md) | S2/S5/S8、C2/C5~C7、D3~D7、T7~T9、BR6/BR7、X2~X5 |
| [omp-wave6-s10-subagent-e2e.md](./evidence/omp-wave6-s10-subagent-e2e.md) | S10 子代理端到端 |
| [omp-mainline-audit-closure.md](./evidence/omp-mainline-audit-closure.md) | 主线审计缺口收口：S6/S10/W3/W6/BR4/BR7 真实链路与数值 |
| [omp-wave6-d357.md](./evidence/omp-wave6-d357.md) | D3~D7 |
| [omp-wave6-t789.md](./evidence/omp-wave6-t789.md) | T7~T9 |
| [omp-wave6-c8-cache-compaction.md](./evidence/omp-wave6-c8-cache-compaction.md) | C8 缓存/压缩端到端（数据见 [omp-c8-cache-compaction.json](./evidence/omp-c8-cache-compaction.json)） |
| [omp-wave5-br6-browser-metrics.md](./evidence/omp-wave5-br6-browser-metrics.md) | BR6 浏览器指标 |
| [omp-wave5-br7-browser-e2e.md](./evidence/omp-wave5-br7-browser-e2e.md) | BR7 浏览器端到端 |
| [omp-wave-h4-h6.md](./evidence/omp-wave-h4-h6.md) | H4~H6 语音 |
| [omp-wave-ag4-ag6.md](./evidence/omp-wave-ag4-ag6.md) | AG4~AG6 图像/Blob |
| [omp-wave6-cm4-cm5.md](./evidence/omp-wave6-cm4-cm5.md) | CM4/CM5 选择性提交 |
| [omp-ws-cu-cu4-cu6.md](./evidence/omp-ws-cu-cu4-cu6.md) | CU4~CU6 桌面输入/审批/监督 |
| [omp-ws-cu-cu7-cu9.md](./evidence/omp-ws-cu-cu7-cu9.md) | CU7~CU9 显示/跨平台/全链路 |
| [omp-ws-cu-unified-entry.md](./evidence/omp-ws-cu-unified-entry.md) | CU1~CU9 统一入口接线与审计缺口补齐 |
| [omp-pl7-pl9.md](./evidence/omp-pl7-pl9.md) | PL7~PL9 插件生态 |
| [omp-w12-ap4-ap7.md](./evidence/omp-w12-ap4-ap7.md) | AP4~AP7 ACP/Headless |
| [omp-w14-cl4-cl6.md](./evidence/omp-w14-cl4-cl6.md) | CL4~CL6 Cleanse |
| [omp-w14-md4-md7.md](./evidence/omp-w14-md4-md7.md) | MD4~MD7 媒体/文档 |
| [omp-w14-st-st4-st6.md](./evidence/omp-w14-st-st4-st6.md) | ST4~ST6 统计/成本 |
| [omp-w15-e12.md](./evidence/omp-w15-e12.md) | E11/E12 扩展/MCP/技能 |
| [omp-w15-l12.md](./evidence/omp-w15-l12.md) | L12 LSP/SSH/DAP/终端 |
| [omp-w15-m8.md](./evidence/omp-w15-m8.md) | M8 记忆/顾问/审查 |
| [omp-w15-p10.md](./evidence/omp-w15-p10.md) | P10 计划/提示/命令 |
| [omp-w15-g10.md](./evidence/omp-w15-g10.md) | G10 联网/导出/分享/流规则 |
| [omp-w15-g8.md](./evidence/omp-w15-g8.md) | G8 搜索 JS 门浏览器兜底与 webFetch 接线 |
| [omp-w15-q7-session-collab.md](./evidence/omp-w15-q7-session-collab.md) | Q7 会话包/导入/协作 |
| [omp-w15-r7-approval.md](./evidence/omp-w15-r7-approval.md) | R7 审批规则 |
| [omp-w15-r8-stats.md](./evidence/omp-w15-r8-stats.md) | R8 统计 worker |
| [omp-w15-r9.md](./evidence/omp-w15-r9.md) | R9 配置/安全/观测 |
| [omp-w15-dg-doctor.md](./evidence/omp-w15-dg-doctor.md) | DG1~DG4 Doctor |
| [omp-w15-gl.md](./evidence/omp-w15-gl.md) | GL1~GL4 目标/长程 |
| [omp-wave6-x4-compare.md](./evidence/omp-wave6-x4-compare.md) | X4 S1~S4/S6 同环境配对对比（S5 浏览器未验证；原始 JSON：`omp-baseline-after-x4*.json`、[omp-baseline-full.json](./evidence/omp-baseline-full.json)） |

> 早期批次（E1~E10、L1~L11、M1~M7、P1~P9、G1~G9、H1~H3、Q1~Q6、R1~R8、AG1~AG3、CM1~CM3、AP1~AP3、CL1~CL3、MD1~MD3、ST1~ST3、CU1~CU3、PL1~PL6）未单列独立证据 md，验收记录见对应合并提交与 jest 套件；如后续需要逐任务证据，按本目录命名规范补档，不回填估算数值。

### 8.3 残余风险与未实测项

以下项受外部环境限制，已在证据文件标注 `skipped/未实测`，不作为已实测结论：

1. **真实 SSH**：本机无系统 `sshd` 与 `YUNA_SSH_HOST`；已用本机 `ssh2` 协议服务器验证真实 SSH 登录/exec 与生产 SFTP 读写。ControlMaster 在 Windows OpenSSH 不支持多路复用，ProxyJump 经 `ssh2` 跳板握手未通过，均 `skipped`；补测需支持这些能力的平台或远端主机。
2. **macOS/Linux 真机**：WS-CU 仅 Windows 11 实机；macOS JXA/`screencapture`、Linux X11/Wayland 后端与输入注入 `skipped`。
3. **ffmpeg/HEIC**：Windows 环境无 ffmpeg 8.1+，HEIC/HEIF 成功解码路径 `skipped`，仅验证缺失提示与降级。
4. **外部 CLI usage 与真实宿主**：ACP 外部 CLI 的 `usage_update`、真实 Headless 宿主冷启动与远端文件状态未实测。
5. **S5 浏览器未验证**：S1~S4/S6 已在同一环境配对重跑；S5 两侧模型均未真实调用 browser 工具，记为环境/模型受限，不是采集批次差异。
6. **实机 UI 走查**：WS-PL/GL/DG/R 的明暗主题间距、空态与对话框未在 Electron 内逐页核对。
7. **真实 GitHub PR 与远端故障注入**：WS-M 已用临时本地 git 远端覆盖 PR clone/fetch/checkout 与 diff 冻结；真实 GitHub 远端与 WS-U 远端判官故障仍以本地凭证/探针为边界。
8. **advisor 真实模型与 G8 公网页**：advisor 真实模型调用无本机模型配置，opt-in 用例 `skipped`；G8 以本地 JS 门页与挂起端口验证，未访问公网反爬页。

完整风险登记见 [10-风险登记与决策记录](./10-风险登记与决策记录.md#1-风险登记) 的 R13；未实测项不得以「环境差异」豁免或估算回填。

## 9. 第八期（OMP 19.x 升级）

| 文档 | 说明 |
|---|---|
| [43-第八期升级差异清单](./43-第八期升级差异清单.md) | 以上游 `887509b77e` → `517aaf00c4` 为基线，登记 P0/P1/P2 未搬运能力、已搬运落后项与第七期历史残余 |
| [44-第八期深挖与迁移设计](./44-第八期深挖与迁移设计.md) | P0 深挖：tool commands、`local://`、`help://`、统一后台宿主、MCP host、`dsm`、Browser Relay v2、magic edit |
| [45-第八期配套工具与资源迁移清单](./45-第八期配套工具与资源迁移清单.md) | 破坏性变更的伴生组件审计与多轮扫描：IDE worker bundle、浏览器扩展/native host、电脑控制原生桌面层、shell/builtins、local/help、daemon、MCP、`dsm`、magic、edit/AST、eval、VCS、task 隔离、扩展/hooks、prompts/LSP/provider/记忆等 |
| [46-第八期edit与AST深挖](./46-第八期edit与AST深挖.md) | 接口级深挖：18.20.2 worker 基线、edit 各模式、magic、AST grammar/store/session、18→19 差异与验收 |
| [47-第八期并行深挖汇总](./47-第八期并行深挖汇总.md) | 四条并行线：provider/catalog/auth、VCS/commit/task isolation、LSP/DAP/SSH/terminal、extensions/hooks/prompts/slash/plan |
| [48-第八期停止扫描与验证计划](./48-第八期停止扫描与验证计划.md) | Wave 0.5：停止模块扫描；五个高风险验证项 + 六个决策点 + 通过/停止条件 |
| [49-第八期八路并行开发与合并计划](./49-第八期八路并行开发与合并计划.md) | 八路并行：P8-01~P8-08 独立 worktree、依赖边界、统一检查与顺序合并门禁 |
| [50-第八期P1八路并行计划](./50-第八期P1八路并行计划.md) | P1 八路并行：会话索引、异步通知、审批记录、provider refusal、用量账本、shell 执行、provider/catalog、worktree/OVNFS |
| [51-第八期P1收尾八路并行计划](./51-第八期P1收尾八路并行计划.md) | P1 收尾八路：TTS、IRC mesh、stats range、正则/工具库、commit、spotlight、LSP、computer |
| [52-第八期P1接线与平台收尾八路并行计划](./52-第八期P1接线与平台收尾八路并行计划.md) | 接线与平台收尾八路：builtins、browser native/panel、provider UI、session search UI、observability UI、daemon modules、computer platform |
| [53-第八期P2集成硬化八路并行计划](./53-第八期P2集成硬化八路并行计划.md) | 集成硬化八路：shell runtime、MCP remote、dsm prelude、browser E2E、magic native、UI hardening、computer deep、session index hardening |
| [54-第八期P3发布准备八路并行计划](./54-第八期P3发布准备八路并行计划.md) | 发布准备八路：worker staging、native host 打包、MCP OAuth、索引降级、daemon E2E、UI a11y、性能冒烟、打包资源 |
| [55-第八期P4质量收口八路并行计划](./55-第八期P4质量收口八路并行计划.md) | 质量收口八路：CJS/ESM 测试修复、wiring、性能拆分、全量分片、UI/浏览器冒烟、daemon 日志 |
| [omp-phase8-real-machine.md](./evidence/omp-phase8-real-machine.md) | 实机回归：UI、扩展、CLI、媒体、原生浏览器 E2E 结果与剩余边界 |

> 第八期按 OMP 19.x 原始设计推进，设计基准与锁定决策见 44 号文档第 0 节；功能线已合并，当前进入质量收口八路，全部完成后才合入 `vite`。

## 10. 第九期（OMP `6f3c2844b5` 同步）

| 文档 | 说明 |
|---|---|
| [56-第九期OMP同步清单](./56-第九期OMP同步清单.md) | 以上游 `517aaf00c4` → `6f3c2844b5` 为基线，登记 MCP host 接线/最新修复、Skills 单管线、Workspace 单次索引、VCS 整体文件冻结、worker/native 升级路径与 P1/P2 项 |
| [omp-phase9-six-track-exploration.md](./evidence/omp-phase9-six-track-exploration.md) | 第一轮六路并行探索：session、provider/catalog、VCS/commit、LSP/DAP/SSH、extensions/prompts/plan、browser/computer/native |
| [omp-phase9-second-six-track-exploration.md](./evidence/omp-phase9-second-six-track-exploration.md) | 第二轮六路深挖：MCP、extension runtime、prompt/context、subagent/wait、工具面、worker/native 迁移 |
| [57-第九期Skills与MCP载入与自主发现安装设计](./57-第九期Skills与MCP载入与自主发现安装设计.md) | 专项设计：OMP Skills/MCP 载入、市面 MCP 格式兼容、registry 生态、统一 Package/信任/锁/审计、自主发现安装；含第三/第四轮八路修正 |
| [omp-phase9-skills-mcp-market-scan.md](./evidence/omp-phase9-skills-mcp-market-scan.md) | Skills/MCP 市场扫描证据：客户端配置矩阵、registry API、Skills 生态、官方 URL |
| [omp-phase9-third-eight-track-exploration.md](./evidence/omp-phase9-third-eight-track-exploration.md) | 第三轮八路深挖：OMP 真实链路、18 客户端配置矩阵、registry 修正、自主安装状态机、Skills 生态、插件贡献、架构切片 |
| [omp-phase9-fourth-eight-track-exploration.md](./evidence/omp-phase9-fourth-eight-track-exploration.md) | 第四轮八路深挖：MCP 2026-07-28 协议、host 回灌、OAuth 安全、配置夹具、Registry 实测、Skills 安装安全、Agent Plugins 1.0 |
| [58-第九期IDE运行效率与时效优化清单](./58-第九期IDE运行效率与时效优化清单.md) | 第八条专项：启动/每轮/工作区/LSP/IPC/会话/渲染/资源八条链路，P0/P1/P2、波次与预算 |
| [59-第九期并行开发工作区准备](./59-第九期并行开发工作区准备.md) | 并行开发准备：10 个低冲突任务、11 个 worktree、文件所有权、合并顺序与门禁；不表示已启动 |
| [omp-phase9-fifth-eight-track-performance.md](./evidence/omp-phase9-fifth-eight-track-performance.md) | 第五轮八路性能证据：热点、重复工作、缓存/失效、基准方法 |
| [omp-phase9-sixth-eight-track-performance.md](./evidence/omp-phase9-sixth-eight-track-performance.md) | 第六轮八路性能证据：搜索/Git/编辑器/插件/浏览器/Provider/知识/后台任务 |
| [omp-phase9-seventh-eight-track-performance.md](./evidence/omp-phase9-seventh-eight-track-performance.md) | 第七轮八路性能证据：工具/编辑AST/Shell构建/Web/媒体/设置/下载更新/DB |
| [omp-phase9-eighth-ten-track-performance.md](./evidence/omp-phase9-eighth-ten-track-performance.md) | 最终轮十路性能证据：多窗口/输入IME/主题i18n/事件/远程/导出ACP/Forge/缓存/并发/文件系统 |

> 第九期从 6f3c 源码基线开始，但生产 worker 仍固定 18.20.2；npm `19.1.0`（tag `c61a4881a5`）既有 `native-host-manifest` 路径缺陷，也不包含 6f3c 的浏览器/电脑修复，未完成重发或源码构建前不升级。当前状态为探索与登记，不表示已实现。

## 11. 第十期（OMP `0ba99d7b35` 同步）

| 文档 | 说明 |
|---|---|
| [60-第十期OMP同步清单](./60-第十期OMP同步清单.md) | 以上游 `6f3c2844b5` → `0ba99d7b35`（19.1.0 → 19.2.1，828 提交）为基线，登记 worker 升级路径 A 复评（npm 19.2.1 已发布）、OAuth refresh/step-up 回灌、RPC 协议增量（detachTools/queue_update/movedCwd）、P9-13 基线更新（commitReconciled 原生化）、P9-11/P9-12 上游现成实现回灌、28 个 perf 提交高价值模式回灌；并含 §3.1 第十一轮十八路一致性核查新增 P0/P1 项（P10-17~27）与 §3.2 P2 登记 |
| [omp-phase10-ten-track-exploration.md](./evidence/omp-phase10-ten-track-exploration.md) | 第十期十路并行探索证据：TUI 重建与 UI 架构、工具面与执行引擎、AI/Provider/Auth、会话与 Agent 运行时、性能专项、安全与凭据、MCP 与扩展生态、Web reader/电脑控制/voice、VCS/OVNFS/archive、新子系统盘点与升级路径 |
| [omp-phase10-second-ten-track-deep-dive.md](./evidence/omp-phase10-second-ten-track-deep-dive.md) | 第二轮十路深挖（执行级细化）：RPC wire 全量比对、LSP/daemon 逐项回归、OAuth 实现级规格、性能落点定位、P9-13 实操分级、MCP 四组补丁落点、breaking 导出迁移扫描、reader/fetch 与新 provider 接入面 |
| [omp-phase10-third-ten-track-subsystems.md](./evidence/omp-phase10-third-ten-track-subsystems.md) | 第三轮：上游剩余功能子系统盘点（eval/task、命令交互、archive/导出、记忆目标、自动化、二进制分析、流与压缩、远程协作、配置提示、工具渲染细节） |
| [omp-phase10-fourth-ten-track-upgrade-readiness.md](./evidence/omp-phase10-fourth-ten-track-upgrade-readiness.md) | 第四轮：升级执行准备（staging 手册、npm 包实测、RPC 握手、回滚灰度、消费 API 矩阵、relay 迁移、Bun 版本链、jest 回归、版本上报、CHANGELOG 盲区） |
| [omp-phase10-fifth-ten-track-test-references.md](./evidence/omp-phase10-fifth-ten-track-test-references.md) | 第五轮：上游测试与夹具参照（MCP host、RPC/session、tools、auth/catalog、agent 循环、session/vcs、LSP/daemon、web/browser/computer） |
| [omp-phase10-sixth-ten-track-alignment.md](./evidence/omp-phase10-sixth-ten-track-alignment.md) | 第六轮：provider/catalog 全量、错误分类对照、行为风险清单、snapcompact 核查、设置面、thinking/路由、xd:// 适配设计、relay E2E、LSP 设置核对、性能基线方案 |
| [omp-phase10-seventh-ten-track-tool-kernels.md](./evidence/omp-phase10-seventh-ten-track-tool-kernels.md) | 第七轮：工具内核深挖（bash、edit、read/grep/glob、图像媒体、压缩链、wait/async、审批权限、提示词体系、skills 增补） |
| [omp-phase10-eighth-ten-track-upgrade-acceptance.md](./evidence/omp-phase10-eighth-ten-track-upgrade-acceptance.md) | 第八轮：升级验收与发布体系（冒烟 13 步、e2e 盘点、回滚演练、灰度策略、试前清单、回归总清单 6 层、应急预案、P0 依赖修正 W1→W2→W3、版本面同步、PR 拆分 5 个） |
| [omp-phase10-ninth-ten-track-implementation-designs.md](./evidence/omp-phase10-ninth-ten-track-implementation-designs.md) | 第九轮：本仓落点实施设计（details 透传、job 事件推送、ChatMarkdown 块缓存、wait 互斥、压缩兜底、P9-04/05/01/13 四大 P0 实施、OAuth 两 PR 组织） |
| [omp-phase10-tenth-ten-track-delivery.md](./evidence/omp-phase10-tenth-ten-track-delivery.md) | 第十轮：交付组织定稿（联合任务分解总表 W0-W3、61 号骨架、决策收敛 10 项、风险登记簿 15 条、技术债 17 条） |
| [61-第九期遗漏并行搬运计划](./61-第九期遗漏并行搬运计划.md) | 第九期遗漏能力项并行搬运：10 路任务（MCP/OAuth/Skills/Workspace/VCS/运行时/上下文/编辑工具/LSP-DAP/Provider-Browser）+ worker 升级，含文件所有权、禁止改、验收与合并顺序 |
| [62-第十期剩余并行搬运计划](./62-第十期剩余并行搬运计划.md) | 第十期剩余项并行搬运：10 路任务（RPC 增量/渲染三件套/轮询事件化/延迟 import/安全标记/daemon 对齐/token 与落盘/错误脱敏/secrets 与归档/eval 与媒体），含所有权与合并顺序 |
| [63-图像能力与升级回归并行计划](./63-图像能力与升级回归并行计划.md) | 图像能力与升级回归：10 路任务（图像读取/变换/视频封面/归档转录/main 导入图/6 层回归/13 步冒烟/回滚演练/soak/UI 冒烟），含所有权与合并顺序 |
| [64-第十期续探项与媒体展示并行计划](./64-第十期续探项与媒体展示并行计划.md) | 续探项与媒体展示：10 路任务（xai voice/原生转录/跨实例/ovnfs 归属/fork 新会话/看门狗采样/provider roster/P9-13 设计/daemon cwd/媒体展示），含所有权与合并顺序 |
| [65-P913-L2与平台natives矩阵并行计划](./65-P913-L2与平台natives矩阵并行计划.md) | P9-13 L2 与平台原生包矩阵：主进程复用 worker pi-natives 实施 commitReconciled 根修，平台/架构原生包校验与打包脚本 |
| [omp-phase10-eleventh-eighteen-track-consistency-audit.md](./evidence/omp-phase10-eleventh-eighteen-track-consistency-audit.md) | 第十一轮十八路：上下文裁剪与材料注入逻辑一致性核查（T1-T10 裁剪维度：压缩链/工具截断/系统提示/子代理预算/tokenizer/落盘/渲染/错误诊断/eval任务/网关请求；M1-M8 材料维度：工具注册/技能/MCP/规则/图像/子代理命令/记忆goals/安全脱敏） |

> 第十期结论（十轮共 100 路只读调研收口）：npm `19.2.1` 已发布，worker 升级路径 A（npm 直装）恢复且成为首选，升级必改仅 3 处 + bun 1.4.5 一处环境阻断；第九期 P0 五项全部完成实施设计并修正波次（W1 升级先行→W2 并行四路→W3 根修）；性能回灌三大项全部有落点+设计+基线方案；交付体系（任务分解/验收 6 层/回滚/风险 15 条/债务 17 条）齐备。当前状态为探索与登记，不表示已实现。

## 12. 第十一期（OMP `2c974c4c` 同步，19.2.1 → 19.4.0；分析 HEAD 19.4.1）

| 文档 | 说明 |
|---|---|
| [66-第十一期OMP同步清单](./66-第十一期OMP同步清单.md) | 以 `0ba99d7b35` → `2c974c4c`（3560 commits / 6446 files）为基线，汇总 10 路功能面 + 1 路 Rust 专轨的 P0/P1/P2、破坏性变更、下游现状与待决门槛 |
| [67-第十一期并行搬运计划](./67-第十一期并行搬运计划.md) | 10 路功能 + 1 路 Rust 的 worktree 布局、W0/W1/W2 波次、任务卡、合并顺序与门禁 |
| [68-第十一期剩余可搬运功能清单](./68-第十一期剩余可搬运功能清单.md) | R7 剩余可搬运功能：11 轨约 95 项候选、建议立即约 29 项；含“模型自主安装 MCP”专项（方案 B / PR-16）与 N/A 复核 |
| [69-第十一期排版与UI搬运设计](./69-第十一期排版与UI搬运设计.md) | R8 排版/UI 搬运：164 项映射、114 项新候选（去重 111）、46 项立即、Top20；OMP 结构 + yuna 令牌强制规则、T1–T10 令牌整改、PR 映射 |
| [phase11-01-agent-core.md](./evidence/phase11-01-agent-core.md) | agent 主循环/恢复/重试/压缩编排/空闲投递 |
| [phase11-02-tools-edit.md](./evidence/phase11-02-tools-edit.md) | 工具/编辑/执行面、catalog、job slug |
| [phase11-03-ext-mcp-skills.md](./evidence/phase11-03-ext-mcp-skills.md) | 扩展/MCP/Skills/插件/Hooks |
| [phase11-04-provider-auth.md](./evidence/phase11-04-provider-auth.md) | provider/model/auth/原生压缩/tokenizer |
| [phase11-05-ai-package.md](./evidence/phase11-05-ai-package.md) | packages/ai 传输/流式/错误/类型 |
| [phase11-06-catalog-omptype.md](./evidence/phase11-06-catalog-omptype.md) | catalog/omptype 身份键/thinking/价格 |
| [phase11-07-agent-memory-compact.md](./evidence/phase11-07-agent-memory-compact.md) | agent/mnemopi/snapcompact 压缩与记忆 |
| [phase11-08-infra-collab.md](./evidence/phase11-08-infra-collab.md) | utils/stats/wire/metaharness/collab-web |
| [phase11-09-peripheral-sdk.md](./evidence/phase11-09-peripheral-sdk.md) | robomp/browser-relay/natives/sdk-rust/bazel |
| [phase11-10-tui-delivery.md](./evidence/phase11-10-tui-delivery.md) | tui/docs/版本/打包/交付面 |
| [phase11-11-rust-integration.md](./evidence/phase11-11-rust-integration.md) | Rust 环境安装实测、crates 工具面、下游 Rust 化候选与 diff PoC |

> 第十一期结论：上游进入 19.4.x 且 Rust 面显著扩张，native 单 x64 addon 属未发版的 19.4.1（本轮保留双变体）；下游 worker 仍锁 19.2.1，升级为首要前置。Rust 工具链已在本机就绪（stable 1.100.1 + nightly-2026-11-08），推荐以 diff 作为首个 Rust 化 PoC。
> **状态（2026-12-03）**：分析完成、决策已登记（D1 并行工作区升级 / D2 diff+tokenizer+grep+glob / D3 P0+P1 全量 / D4 12 worktree：00 集成 + 01..11），**本轮不执行搬运**，不创建 worktree、不改业务代码，待 Sir 下达启动指令后按 67 号执行。
> **第二轮深挖（D01-D11）**：已在 `evidence/phase11-deep-*.md` 落档，覆盖 W0 跑批手册、Rust diff/tokenizer/grep/glob 设计、agent/压缩/MCP/provider/catalog/infra/RPC-UI 实施设计、未覆盖域与 Rust 构建验证。关键修正：npm 最新为 **19.4.0**（19.4.1 未发布），W0 目标改为 19.4.0；R1-R4 用现有 19.2.1 natives 即可（`omp-xfs` 184 passed、`omp-diff` 12 passed）。
> **第三轮深挖（R3-01~R3-11）**：已在 `evidence/phase11-r3-*.md` 落档，覆盖上游测试参照、下游 Jest 基线（157 套件/1584 用例，1 个既有失败）、跨轨冲突矩阵与 13 个 PR 合并计划、W0 19.4.0 实证、Rust 适配设计与性能基线（R3 初测 diff 3.2–10x、token 1.5–3.4x、grep 4.8–5x、glob 9–17x；R4 复测 diff 3.2–12x、token 2.4x、grep 2.3x、glob 2.8x，以 R4-02 为准）。关键修正：**19.4.0 无 job slug、无 retainedPrompts，单 addon 仅在未发版的 19.4.1**；P0-02/P0-11 降级延后，retainedPrompts 转下游自研可选。
> **第四轮深挖（R4-01~R4-11）**：已在 `evidence/phase11-r4-*.md` 落档。W0 19.4.0 在临时目录真跑成功（bun install + dump-tools + catalog 核对）；Rust 原型 diff/token/grep/glob 对拍全一致；净新增测试约 197 条；CHANGELOG 补录 7 项 P1；影响面约 220 文件；16 个灰度开关；安全门禁、六平台 CI、回滚与可观测清单已列。
> **第五轮深挖（R5-01~R5-11）**：已在 `evidence/phase11-r5-*.md` 落档，聚焦实现前最后一公里：工具 schema 唯一破坏为 bash 删 `cwd`；提示模板引擎迁移（下游文案自持，不直接吸收）；目录 84→86 provider / 6236→6304 model 与凭据 schema v8→v9；依赖 zod 3→4、otel 2.9→3.1 等主版本跃迁；上游 17 项 BREAKING 但下游 45 个引用符号签名不变；会话 JSONL v3 双向兼容；MCP 5 处传输/OAuth 差异；循环/重试 12 条语义差异；25 条 adapter 契约（14 条新路由 / 30 个测试文件）；5 个测试夹具。Go/No-Go 判定 **Go（有条件启动 W0）**，P0-02/P0-11/retainedPrompts 仍 No-Go（R6-11 复核：web reader 在 19.4.0 已可用，非 No-Go）；风险 29 条（P0×5/P1×18）。本轮已修正 66/67 的版本、worktree、60K、`notify`、单 addon 归属等口径。
> **第六轮深挖（R6-01~R6-11）**：已在 `evidence/phase11-r6-*.md` 落档，推进到可执行编排：PR 由 13 扩为 **16**（新增 LSP / MCP 媒体 / native 能力）；Wave1 P0 **81 用例**、Wave2 P1 **86 用例**；33 个类型项 + 8 个类型先行 PR；19 个错误 kind / 28 行重试矩阵；15 个崩溃场景 / 14 条不变量；addon 为 napi10 且仅 Bun 子进程加载；Rust 构建须 nightly-2026-11-08；20 个开关 / 31 组组合；25 个包体启动指标（addon +8.4MB）；符合性矩阵 86 行、缺口 12、就绪度 **80/100（Go 有条件）**。已修正 web reader 口径（19.4.0 可用）、基线 tag 与 CT-15 上界。
> **第七轮再发现（R7-01~R7-11）**：已在 `evidence/phase11-r7-*.md` 落档，汇总见 [68-剩余可搬运功能清单](./68-第十一期剩余可搬运功能清单.md)。11 轨约 **95 项候选**、建议立即 **约 29 项**；专项确认上游无“模型自主安装并持久化 MCP”的现成工具（仅 `o2ctl mcp mount` 运行时段可经 bash 调用），推荐 **builtin MCP server 方案 + PR-16**，首版审批档、后续灰度全自主。其余高价值项：技能脚本审批门禁、目标续跑抑制、Fork 计费基线、AIU NULL≠0、fork 成本去重、commit 归一化/校验、跨 checkout 解析、relay 退避抖动。N/A 复核修正 6 处过时结论（web reader、collab、desktop、voice、shell/edit/AST、Bazel）。
> **第八轮排版搬运（R8-01~R8-11）**：已在 `evidence/phase11-r8-*.md` 落档，汇总见 [69-排版与UI搬运设计](./69-第十一期排版与UI搬运设计.md)。共 **164 项排版映射**、**114 项新候选（去重 111）**、**46 项立即**、Top20；覆盖工具卡/Markdown/计划待办/审批错误/设置/MCP市场/会话压缩/状态主题。规则：**结构按 OMP、视觉按 yuna**（`--void-*` + 共享类，禁内联/硬编码），并列出 **T1–T10 令牌整改**（状态色重复、开关/徽标/toast 硬编码、完成态语义错位、diff 卡私色、token 双实现等）。另再扫描出 packages 13 项、crates 16 项，Top3 为 PTY 能力应答、容错 JSON、进程树终止。

## 13. 第十二期（OMP `ec6b512c` 同步，19.4.1 → 19.5.1；分析 HEAD 19.5.1+34）

| 文档 | 说明 |
|---|---|
| [70-第十二期OMP同步清单](./70-第十二期OMP同步清单.md) | 以 `2c974c4c29`（v19.4.1）→ `ec6b512c22`（v19.5.1+34，2802 commits / 3839 files）为基线，10 路只读分析汇总：P0 14 / P1 ≈53 / P2 ≈75，含破坏性变更、版本升级前置、未发版登记与待决 |
| [71-第十二期并行搬运计划](./71-第十二期并行搬运计划.md) | 10 功能 worktree + 00 升级前置 + sync 集成（`D:\code\me\yuan-platform-wt12`）；W0~W3 波次、文件所有权、任务卡模板、门禁与合并顺序 |
| [72-第十二期剩余可搬运功能清单](./72-第十二期剩余可搬运功能清单.md) | 5 路遗漏再扫描：新增候选 ≈74 项（P1 7 / P2 ≈40 / P3 ≈28 / N-A ≈27），与 70 号 P0/P1 去重后的增量清单与待决 |
| [phase12-01-agent-core.md](./evidence/phase12-01-agent-core.md) | T01 Agent 核心与会话运行时（effect 排序/重试 saga/rewind/yield/TTSR） |
| [phase12-02-tools-edit.md](./evidence/phase12-02-tools-edit.md) | T02 工具/编辑/执行/Web/内部URL（bash 去 async、sloppy `@@:`、`git://` 协议族） |
| [phase12-03-ext-mcp.md](./evidence/phase12-03-ext-mcp.md) | T03 扩展/MCP/技能/钩子/插件/斜杠命令（legacy SSE 重连、双 era stdio、审批 broker） |
| [phase12-04-auth-provider.md](./evidence/phase12-04-auth-provider.md) | T04 认证/凭据/密钥/用量/账户池（setSource 安全、AI Ultra、plan-cap lane、命名密钥） |
| [phase12-05-ai-transport.md](./evidence/phase12-05-ai-transport.md) | T05 packages/ai 传输与 provider（Qwen/Ollama 工具调用、错误分类补强） |
| [phase12-06-catalog-omptype.md](./evidence/phase12-06-catalog-omptype.md) | T06 Catalog/omptype（1089 计费、Astra persistent/922K、service tier/plan cap） |
| [phase12-07-memory-compaction.md](./evidence/phase12-07-memory-compaction.md) | T07 记忆/压缩/Snapcompact/Eval（大工具输入折叠、kept 边界、帧布局、空闲压缩） |
| [phase12-08-infra-collab.md](./evidence/phase12-08-infra-collab.md) | T08 基础设施/统计/wire/协作/中继/daemon/LSP（venv、SessionState、退避、perf） |
| [phase12-09-tui-ui.md](./evidence/phase12-09-tui-ui.md) | T09 TUI/UI/CLI/Prompt（thinking timeline 合并、用户气泡媒体、persistent ∞） |
| [phase12-10-rust-delivery.md](./evidence/phase12-10-rust-delivery.md) | T10 Rust crates/natives/交付/SDK（worker 19.5.1、双变体、vcs 能力、Chromium） |

> 第十二期结论：上游 19.4.1→19.5.1 跨 14 个发版、2802 提交；**worker 升级（19.4.0→19.5.1）+ natives 双变体重建 + catalog 重生成**为一切工具/协议/native 搬运的统一前置（W0）。工具面出现模型级破坏性变更（bash 去 `async`、编辑默认 `sloppy @@:`、`read` 去 `rev` 改 `git://show`）。关键正确性缺口：多工具 effect 依赖排序、重试 saga 取消、reasoning 拒答重试、远端压缩 kept 边界、MCP legacy SSE 重连。安全项：外部托管 OAuth 不变量。**状态（2026-12-12）**：10 路只读分析与清单/计划已完成，未改业务代码、未建 worktree；待 Sir 下达启动指令后按 71 号执行。

