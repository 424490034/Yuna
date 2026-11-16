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
| [38-七期计划](./38-七期计划.md) | **全功能对等收口**：剩余 18 目录 + 7 根文件；9 工作流 / 72 任务 / ≈127 人日；目标加权 ≥96%，最低 90% |
| [39-七期对照矩阵](./39-七期对照矩阵.md) | **25 单元逐项处置 + 覆盖率计分**：CLI/TUI/Headless、Eval、WebKit/Tern、专业工具、Downloads/Launch/Subprocess、Graph/Stream、AutoResearch/Predict/Tiny、OVNFS 与验收 |
| [omp-baseline-full.json](./evidence/omp-baseline-full.json) | X1 六期基线原始采集（S1~S5 真实链路数值） |
| [omp-wave6-x4-compare.md](./evidence/omp-wave6-x4-compare.md) | X4 S1~S6 前后对比：改造前真实数值 + 改造后待补说明 |

## 8. 六期交付索引（WS-X）

| 任务 | 状态 | 落点 / 证据 |
|---|---|---|
| X1 基线工具 | 已交付 | `scripts/omp-baseline/`；[omp-baseline-full.json](./evidence/omp-baseline-full.json) |
| X2 指标埋点核对 | 已交付 | `ide/stats/metricsAuditCore.ts`、`metricsCountersCore.ts`、`browser/browserMetricsCore.ts`；`metrics:audit` RPC |
| X3 门禁矩阵 | 已交付 | `scripts/check-gates.mjs`；`pnpm run check:gates` / `pnpm run check:gates:phase6` |
| X4 实机证据 | 部分交付 | [omp-wave6-x4-compare.md](./evidence/omp-wave6-x4-compare.md)；改造前数值已归档，改造后 S1~S6 待补 |
| X5 文档与索引 | 已交付 | 本文档 §7/§8、[36-六期计划](./36-六期计划.md)、[37-六期对照矩阵](./37-六期对照矩阵.md)、[10-风险登记与决策记录](./10-风险登记与决策记录.md) |

待交付：X4 改造后 S1~S6 同场景采集；S6 改造前真实链路数值。风险登记见 [R13](./10-风险登记与决策记录.md#1-风险登记)。

