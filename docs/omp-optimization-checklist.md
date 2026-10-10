# oh-my-pi → yuna 优化项清单

> 来源：对照 oh-my-pi（omp）`packages/coding-agent/src` 全量模块扫描（两轮，覆盖 70+ 目录），结合 yuna 现状筛选。
> 生成时间：2026-10-10
> 状态标记：✅ 已实施 ｜ 🟢 推荐（价值高/成本低）｜ 🟡 可选 ｜ ⚪ 不建议

---

## 一、已实施项（背景参考）

### 本轮上下文治理（P1-P4，均已通过验收）

| 项  | 内容                                                                                               | 落点                                                |
| --- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| P1  | 统一压缩阈值公式（dsh 委托 shared `computeCompactTokenLimit`，与前端计量条同刻度）                 | `runtimes/dsh/dshSessionMaintenance.ts`             |
| P2  | 轮内压缩（`compactModelMessagesForStep` 经 prepareStep 挂每步请求前，copy-on-write，最新轮恒保留） | `ide/chat/chatContextCore.ts` + `ideChatService.ts` |
| P3  | 投机压缩（轮末用量超阈值 80% 时 fire-and-forget 预生成 L2 摘要写缓存）                             | `ide/chat/ideChatService.ts`                        |
| P4  | dead-end 重武装（候选耗尽停驻，新工具消息到达即恢复评估）                                          | `ide/chat/ideChatService.ts` prepareStep 闭包       |

### 此前已搬运项

| omp 机制                             | yuna 落点                         |
| ------------------------------------ | --------------------------------- |
| AsyncJobManager 异步任务管理         | `ide/chat/asyncJobManagerCore.ts` |
| 投机预执行（effect 指纹 + 结果复用） | `ide/chat/ideReadFileCache.ts`    |
| 重试温度抖动（+0.05）                | `core/retryTemperatureJitter.ts`  |
| 传输层指数退避重试                   | `core/llmTransportCore.ts`        |
| MCP 结果消毒                         | `mcp/mcpResultSanitizer.ts`       |
| Anthropic cache decimation           | `ide/chat/anthropicCacheCore.ts`  |
| superseded read 裁剪                 | `ide/chat/chatContextCore.ts`     |
| Goal 模式（PAR-33~54）               | `ide/goals/`                      |
| 流断线错误恢复                       | `core/streamErrorHandler.ts`      |
| 通用命令执行封装                     | `ide/terminal/`                   |

---

## 二、候选优化项

### A. 上下文与缓存（延续 P1-P4 主线）

#### A1 提示词缓存预热 🟢

- **omp 出处**：`session/cache-warmer.ts`
- **机制**：缓存 TTL 过期前 90% 触发主动 refresh；区分 streaming/idle 阶段；基于预期节省成本决定是否预热；`getCacheWarmingDelayMs` 计算预热延迟，含最大年龄、最小预期节省、决策超时边界
- **yuna 现状**：缺失（cache decimation 只做历史锚点，无 TTL 预热）
- **价值/成本**：高 / 中
- **预期收益**：多轮长会话 cacheRead 命中率提升，直接降首 token 延迟与费用

#### A2 媒体限制 dead-end 识别 🟡

- **omp 出处**：`session/session-maintenance.ts`（media-limit dead-end 判定）
- **机制**：图片/媒体撑爆上下文时识别为死路终止，而非反复重试压缩
- **yuna 现状**：缺失（P4 只覆盖工具结果裁剪死路，未覆盖媒体型死路）
- **价值/成本**：中 / 低

#### A3 会话目录迁移/命名规范 ⚪

- **omp 出处**：`session/session-paths.ts`
- **理由**：yuna 会话用 DB 存储，不适用

### B. 工具链质量（直接提升每轮对话成功率）

#### B1 edit 编辑后语法自修复 🟢

- **omp 出处**：`edit/auto-repair.ts`
- **机制**：edit 落盘后解析回归检测 → diff hunk 定位最小 culprit → 构造参考文本 → 小模型修复重试；配合 `allowFuzzy`/`fuzzyThreshold` 模糊匹配
- **yuna 现状**：缺失（写坏即写坏，无自动修复兜底）
- **价值/成本**：高 / 中
- **预期收益**：编辑成功率硬兜底，减少「改坏了还要人肉回滚」场景

#### B2 统一工具输出截断元数据 🟢

- **omp 出处**：`tools/output-meta.ts`
- **机制**：所有工具截断统一记录方向（head/tail/middle）、行/字节计数、原始范围、artifact 指针的结构化元数据
- **yuna 现状**：部分（MCP utils 标字符数、WebFetch 标字节，各自为政，模型拿不到「被截了什么、完整内容在哪」的结构化信息）
- **价值/成本**：中高 / 低-中
- **预期收益**：模型可感知截断并主动取回，减少因截断导致的误判

#### B3 子任务软预算 + 强制 yield 🟡

- **omp 出处**：`task/executor.ts`
- **机制**：请求级预算软控制 + 超预算强制收尾 yield + 结构化失败/警告输出
- **yuna 现状**：部分（subagentProfileCore 有系统提示块预算，缺执行期护栏）
- **价值/成本**：中 / 低

#### B4 通用并发池 mapWithConcurrencyLimit 🟡

- **omp 出处**：`task/parallel.ts`
- **机制**：并发上限 + abort 传播 + 结果保留的通用并行调度设施
- **yuna 现状**：待查（各处可能散落自行实现）
- **价值/成本**：中低 / 低

#### B5 投机预执行授权控制（deferBeforeToolCall）🟡

- **omp 出处**：`speculation/host.ts`
- **机制**：只读 effect 白名单校验（资源、路径、内容类型）+ 延迟到 beforeToolCall 后执行
- **yuna 现状**：部分（ideReadFileCache 已有指纹复用，缺授权面）
- **价值/成本**：中低 / 低

### C. 多模态与内容治理

#### C1 落库图片外部化（blob-broker 式）🟢

- **omp 出处**：`blob-broker/broker.ts` + `session/session-persistence.ts`
- **机制**：大图转内容寻址外部引用（BlobRegistry：持久化 URL index + TTL 服务窗口 + lazy fetcher + 失败回退 inline base64）；落库前裁剪超长字符串、保留签名块
- **yuna 现状**：缺失（多模态会话有上下文膨胀风险；配合 A2 使用）
- **价值/成本**：中高 / 中
- **预期收益**：多模态长会话历史不再因图片重复内联而膨胀

### D. 模型行为智能

#### D1 auto-thinking 思考预算自适应 🟢

- **omp 出处**：`auto-thinking/classifier.ts`
- **机制**：按 prompt 难度分类 → judge 分类结果 clamp 到当前模型支持的推理层级 → 自动分配 thinking effort/max effort 上限
- **yuna 现状**：缺失（thinking 档位静态配置）
- **价值/成本**：中高 / 中
- **预期收益**：简单问题不浪费推理 token，复杂问题自动升档

#### D2 memories 抽取认领（watermark + ownership token）🟡

- **omp 出处**：`memories/storage.ts`
- **机制**：按线程、时间窗口、并发上限、watermark 筛选候选 rollout，写入 running job/ownership token 防并发重抽取
- **yuna 现状**：部分（有抽取，无认领协议）
- **价值/成本**：低-中 / 中（多窗口场景才显著）

### E. 安全与脱敏

#### E1 secrets 运行期占位符脱敏 🟡

- **omp 出处**：`secrets/index.ts`
- **机制**：provider 可见内容中密钥替换为持久化占位 key；项目级 + 全局 secrets.yml 合并加载
- **yuna 现状**：缺失（仅提交期脱敏，无运行期内容脱敏）
- **价值/成本**：中 / 低-中

### F. 生态增量（对已有模块补强）

#### F1 MCP 工具定义缓存 🟡

- **omp 出处**：`mcp/tool-cache.ts`
- **机制**：启动快取 tool definitions + TTL + 版本/配置 hash 校验决定缓存可用性
- **yuna 现状**：待确认
- **价值/成本**：中 / 低

#### F2 MCP 超时分级控制 🟡

- **omp 出处**：`mcp/timeout.ts`
- **机制**：按工具/阶段差异化超时
- **yuna 现状**：待确认
- **价值/成本**：中 / 低

#### F3 多源并行搜索 🟡

- **omp 出处**：`web/search/providers/parallel.ts` + `web/search/index.ts`
- **机制**：搜索 provider 抽象（base.ts）+ 多源并行聚合
- **yuna 现状**：部分（单源 WebSearchTool）
- **价值/成本**：中 / 中

#### F4 LSP 诊断增量注入 🟡

- **omp 出处**：`lsp/deferred-diagnostics.ts`、`lsp/writethrough.ts`、`lsp/workspace-diagnostics.ts`
- **机制**：延迟诊断（避免编辑风暴期全量推送）+ 写透机制，edit 后主动拉诊断回注对话
- **yuna 现状**：部分（ide/lsp 已有基础）
- **价值/成本**：中 / 中

#### F5 智能 commit 信息（conventional 推断）🟡

- **omp 出处**：`commit/conventional/inference.ts` + `commit/pipeline.ts`
- **机制**：diff 分析 + conventional commit 类型推断 + 提交流水线
- **yuna 现状**：缺失
- **价值/成本**：中低 / 低

### G. 评估后不建议搬运 ⚪

| 项                                          | 理由                                          |
| ------------------------------------------- | --------------------------------------------- |
| predict daemon                              | CLI 输入预测，IDE 意义弱                      |
| collab 实时协作                             | yuna 已有 team 编排，能力重叠                 |
| ratchet                                     | hillclimb 审批场景特定                        |
| capability registry                         | 与 ToolRegistry 重叠                          |
| dap/debug 远程调试                          | yuna 已有 CDP 调试 SOP（docs/agent-debug.md） |
| session JSONL 流式解析                      | 架构不同（yuna 用 DB 存储）                   |
| config JSON→YAML 迁移                       | 一次性工程，无复用价值                        |
| ida / ssh / irc / tts / stt / internal-urls | IDE 场景边缘                                  |
| auto-graph / autoresearch / discovery       | 实验性功能，收益不明确                        |
| hindsight / judgment / if-bench             | 实验性评估设施，依赖 omp 内部基建             |

---

## 三、实施优先级建议

按「价值 ÷ 成本」排序的第一梯队：

1. **B1 edit 语法自修复** — 每轮编辑质量的硬兜底
2. **A1 提示词缓存预热** — 与 P1-P4 同主题收口，直接降成本降延迟
3. **B2 统一截断元数据** — 成本低，补齐上下文治理最后一块
4. **D1 auto-thinking** — thinking 档位从静态变自适应
5. **C1 图片外部化** — 多模态会话膨胀防线（含 A2 media-limit 识别）

第二梯队（按需取用）：B3 / F1 / F2 / F4 / E1
其余为低优先级储备项。

---

## 四、增补轮发现（第三轮深挖：框架层与运行时层）

> 覆盖 omp 顶层其他 packages、system-prompt 组装、stream/exec/mcp/compress 运行时深层机制。

### H1. MCP 重连风暴防护 🟢

- **omp 出处**：`mcp/manager.ts`（L93-146）
- **机制**：重连滑动窗口限制 + burst limit + ladder/retry 阶梯策略，防止 MCP server 崩溃后客户端重连风暴
- **yuna 现状**：待确认（mcp-bridge 有基础连接管理，未见风暴防护）
- **价值/成本**：高 / 低-中
- **预期收益**：MCP server 故障时不拖垮主进程网络栈

### H2. 摘要压缩质量评估协议 🟢

- **omp 出处**：`compress/protocol.ts`（L120-174）
- **机制**：计算 source/draft 的 words/tokens/ratio，`submit`/`accept` 维护 draft → review → approved 状态机，压缩结果先评审再生效
- **yuna 现状**：缺失（L2 摘要为 fire-and-forget 直接写缓存，无质量评估）
- **价值/成本**：中高 / 中
- **预期收益**：低质量摘要（幻觉/丢失关键上下文）不进入对话历史

### H3. MCP 超时与取消信号分层 🟡

- **omp 出处**：`mcp/timeout.ts`（L47-109）
- **机制**：区分 caller abort 与 timer timeout 两条信号路径，避免超时与取消互相覆盖；默认 30s 且可禁用
- **yuna 现状**：待确认
- **价值/成本**：中高 / 低

### H4. 流背压感知与 drain 重同步 🟡

- **omp 出处**：`stream/publisher.ts`（L239-260）
- **机制**：`socket.write` 返回 false 标记 backpressured，`drain` 事件后 flush/resync，避免快生产者压垮慢消费者
- **yuna 现状**：待确认（IPC 流转发链路）
- **价值/成本**：中 / 中

### H5. 系统提示词分块可比化 + 覆盖去重 🟡

- **omp 出处**：`system-prompt.ts`（L60-383）
- **机制**：`cfgSystemPromptInputs` 白名单限定触发重建的配置项；`splitComparablePromptBlocks` 分块可比化用于覆盖判断；context files 按目录深度排序去重
- **yuna 现状**：部分（已有 thread-scoped snapshot + FIFO cache 保 prefix 稳定，缺分块级覆盖判断与深度去重）
- **价值/成本**：中 / 中

### H6. 会话级成本统计归集 🟡

- **omp 出处**：`session/session-stats.ts`（L149-221）
- **机制**：会话级 token、成本、模型路由统计汇总，统一口径分账
- **yuna 现状**：部分（有 usage 锚 + goal 记账，无会话级成本归集视图）
- **价值/成本**：中 / 中

### H7. 持久化节奏控制（PersistCadence）🟡

- **omp 出处**：`text-predict/daemon.ts`（L77-115）
- **机制**：防抖 + 最大 dirty age 双条件持久化——高频变更不逐次落盘，但保证脏数据最迟 N 秒内刷新
- **yuna 现状**：待确认（记忆写入/压缩缓存落库可复用）
- **价值/成本**：中 / 低（通用工程手段）

### H8. 会话加密分享导出 ⚪

- **omp 出处**：`export/share.ts`
- **机制**：gzip + AES-256-GCM 加密、blob/gist 双存储、1MB 上限截断
- **yuna 现状**：部分（已有 Markdown 导出，无加密分享）
- **价值/成本**：中低 / 中

### H9. 流式重连调度 ⚪

- **omp 出处**：`stream/server-client.ts`（L144-159）
- **机制**：断线后指数退避 + 随机抖动重连
- **yuna 现状**：部分（传输层已有 fetchWithTransportRetry，流式连接层未覆盖）
- **价值/成本**：中低 / 低

### H10. MCP HTTP header 安全策略 ⚪

- **omp 出处**：`mcp/transports/header-policy.ts`（L88-131）
- **机制**：header 优先级、origin-locked 重定向策略、超时/取消信号处理
- **yuna 现状**：待确认
- **价值/成本**：中低 / 低

### 增补轮优先级更新

第一梯队候选新增（插入原推荐序列）：

1. **H1 MCP 重连风暴防护** — 成本低、防故障级联，性价比最高
2. **H2 摘要质量评估协议** — 补齐 P3 投机压缩的「写缓存前评审」缺口

与原第一梯队合并后的推荐顺序：
**B1 edit 自修复 → A1 缓存预热 → B2 截断元数据 → H1 MCP 风暴防护 → H2 摘要质量评估 → D1 auto-thinking → C1 图片外部化**

---

## 五、第四轮深挖发现（工具执行细节 / 会话高级功能 / 顶层其他包）

### I1. 工具输出 artifact 溢出 + 引用指针 🟢
- **omp 出处**：`exec/bash-executor.ts`（L523-594 OutputSink、L813-838 artifact 保存）+ `tools/output-meta.ts`（L460-480 spill 配置）
- **机制**：OutputSink 配置 headBytes/artifactMaxBytes/maxColumns/chunkThrottleMs；超大输出经 native minimizer 改写后，原始输出落盘为 artifact，sink 插入 `artifact://<id>` 脚注，模型可凭指针取回完整原文；溢出阈值（cfgToolsArtifactSpillThreshold/TailBytes/HeadBytes）可配置
- **yuna 现状**：缺失（截断后原文即丢，模型无法取回）
- **价值/成本**：高 / 中（实施 B2 时应一并设计，二者是同一体系）
- **预期收益**：读大文件/长日志场景模型可按需取回原文，不再因截断误判

### I2. advisor 输出隔离（quarantine）🟢
- **omp 出处**：`advisor/runtime.ts`（L151-200）
- **机制**：对 advisor 类辅助模型生成的危险输出进行改写/隔离，避免破坏性指令进入模型可见上下文；含失败重试、模型切换、quota 恢复
- **yuna 现状**：缺失（辅助通道输出直接进入上下文）
- **价值/成本**：中高 / 中
- **预期收益**：子代理/辅助模型幻觉产生的危险指令不会污染主对话

### I3. persistent shell 并发治理 🟡
- **omp 出处**：`exec/bash-executor.ts`（L663-776）
- **机制**：持久 shell 会话为 mutex-guarded queue，并发命令自动降级 one-shot shell；超时/abort 处理、quarantine 废弃会话、incomplete output 场景兜底
- **yuna 现状**：待确认（ide/terminal 有基础，未见并发降级与隔离）
- **价值/成本**：中 / 中

### I4. plan-mode 文件化 handoff 协议 🟡
- **omp 出处**：`plan-mode/approved-plan.ts`（L151-190）、`plan-autosave.ts`（L60-94）、`plan-handoff.ts`（L12-42）
- **机制**：批准的计划落盘为 plan 文件（finalize title 按 supplied title/heading/filename 优先级）；autosave 用 `wx` 独占创建防并发冲突；`local://` 协议供 subagent 加载计划上下文
- **yuna 现状**：部分（有 plan mode 交互规则，缺计划文件化与 subagent handoff）
- **价值/成本**：中 / 中

### I5. 模型等价性与 compat rules 目录 🟡
- **omp 出处**：`packages/catalog`（pi-catalog）
- **机制**：模型目录、provider discovery、模型身份/分类/等价性判定、compat rules（温度限制、thinking 支持等）集中管理
- **yuna 现状**：部分（有 isReasoningModelFixedTemperature 等散落判定，无集中 compat 规则表）
- **价值/成本**：中 / 中

### I6. loop 条件状态机 ⚪
- **omp 出处**：`modes/loop-condition.ts`（L86-147）
- **机制**：`/loop` 模式按 shell 条件命令退出码决定 continue/halt/error
- **yuna 现状**：缺失（场景特定）
- **价值/成本**：中低 / 低

### I7. 会话迁移/合并 normalization ⚪
- **omp 出处**：`session/session-manager.ts`
- **机制**：会话创建、迁移、合并、artifact 移动与使用统计 normalization
- **yuna 现状**：不适用（DB 架构）
- **价值/成本**：低 / —

### 第四轮结论

- **I1（artifact spill）** 与 B2 合并为同一实施项后，成为工具链最高优先级——omp 的「截断不丢数据」是完整闭环：元数据告知截断 + artifact 指针可取回 + 溢出阈值可配
- **I2（输出隔离）** 是安全类唯一高价值项
- 提示词命令层（prompts/slash-commands）yuna 已有对等实现（builtinPromptCatalog + overrides + baseVersion stale 标记），无增量
- 本轮后 omp 扫描覆盖度已基本收敛，剩余目录（渲染层参考、CLI 专属）对主进程对话引擎无实质增量

---

## 六、第五轮（最终轮）深挖发现（pi-ai / pi-agent 核心包 + 收尾核查）

> 本轮穿透到 coding-agent 之下的两个核心包：`@oh-my-pi/pi-ai`（统一 LLM API）与 `@oh-my-pi/pi-agent`（状态化 agent 循环），并核查 security/cleanse/memories/compress 剩余目录。

### J1. provider 错误细分分类与退避映射 🟢
- **omp 出处**：`packages/ai/src/error/rate-limit.ts`（L1-210）、`error/auth-classify.ts`（L29-62）、`stream.ts`（L1140-1164）、`oneshot-retry.ts`（L109-126）
- **机制**：`RateLimitReason` 枚举细分 quota exhausted / rate limit exceeded / concurrent limit / model capacity / server error，正则+结构化识别后分别计算 backoff；auth 错误分类区分 token refresh / usage limit / account policy / invalid OAuth / 401/403，决定走 credential rotation 还是 provider backoff；oneshot 场景把 transient overload 与 context overflow/content blocked 区分，避免瞬态错误被当成空结果
- **yuna 现状**：部分（`core/llmTransportCore.ts` 仅粗粒度「可重试错误」判定 + 指数退避，无 reason 细分映射，无 credential rotation 路径）
- **价值/成本**：高 / 中
- **预期收益**：并发上限/容量不足类错误获得正确短退避而非长等待；账户额度类错误快速失败并提示，不做无意义重试

### J2. 未配对 tool-call 尾部续跑（崩溃恢复点）🟢
- **omp 出处**：`packages/agent/src/agent-loop.ts`（L661 `unpairedToolCallTail`、L677-692、L1247-1254）
- **机制**：恢复上下文时检测最后一条 assistant 消息是否带「已声明但未执行」的 runnable tool calls；若是，则不从模型重新生成，而是直接续跑这些工具调用——恢复点精确落在工具执行边界，崩溃/中断后不重复消耗一轮 LLM 请求
- **yuna 现状**：缺失（中断/续写未识别尾部未配对 tool call，存在重复生成或配对悬空风险）
- **价值/成本**：中高 / 中
- **预期收益**：长任务工具循环中断后续跑成本降低，消除 tool-call/tool-result 配对悬空

### J3. 工具执行中 live steering（引导插入与协作中断）🟡
- **omp 出处**：`packages/agent/src/agent-loop.ts`（L58-59、L152、L185-191 `STEERING_INTERRUPT_POLL_MS=250`）+ `live-steering.ts`、`pause.ts`
- **机制**：长工具执行期间用户可插入 steering 消息进入队列；可中断工具每 250ms 轮询队列，命中则携带专用 abort reason 中止当前工具，agent 循环消费 steering 后继续；pause gate 支持显式暂停/恢复
- **yuna 现状**：部分（有 agentActionsCore 的 sendInput/wait/resume 状态通道，缺工具执行点的协作式中断轮询）
- **价值/成本**：中 / 中
- **预期收益**：用户可在长任务中途纠偏（「别读那个目录了」），无需等整轮结束或强杀

### J4. security 静态扫描套件 ⚪
- **omp 出处**：`security/`（preflight/coordinator/sarif/remediation/provenance 等 12 文件）
- **核查结论**：这是面向仓库的代码安全扫描工作流（SARIF 报告、扫描计划、知识库比对、修复建议），属 CLI 审计功能，**不是**对话引擎的 prompt injection/命令注入防御；与 yuna 对话引擎无直接对应
- **价值/成本**：低（场景不同）

### J5. 收尾核查无增量项 ⚪

| 核查对象 | 结论 |
|---|---|
| `cleanse/` | 空目录，无实现 |
| `memories/`（index/settings/storage） | 仅抽取认领与存储（D2 已收录）；stage pipeline 在 memory-backend，与 yuna 现有 LLM 精选+启发式打分体系无显著增量 |
| `compress/session.ts`、`types.ts` | CLI 压缩会话编排，核心逻辑即 H2 已收录的质量协议 |
| deadline 硬截止（agent-loop L1108/1192） | yuna `ideChatService.ts` 已有 turnTimeout/deadline 概念，对等覆盖 |
| 工具并发屏障 | yuna `toolConcurrencyScheduler.ts` 已有 shared/exclusive 两级屏障（只读并行/写独占），明确对标 omp，无增量 |

### 最终轮结论

- **J1（错误细分分类）** 是本轮最高价值项——重试体系的「最后一公里」：有了 P1-P4 的上下文治理和温度抖动，但重试决策仍缺错误语义细分
- **J2（未配对 tool-call 续跑）** 与长任务延续（long-task-continuation）主题直接相关，建议纳入
- 五轮扫描至此**完全收敛**：security（CLI 扫描套件）、cleanse（空）、collab-web（渲染层）、predict/ida/ssh/tts 等剩余部分均已确认不适用

### 全清单最终推荐实施顺序（五轮汇总）

**第一梯队（工具链闭环 + 重试收口）：**
1. **B1 + B2/I1** edit 自修复 + 工具输出截断/artifact spill 闭环
2. **J1** provider 错误细分分类与退避映射
3. **A1** 提示词缓存预热
4. **H1** MCP 重连风暴防护
5. **H2** 摘要压缩质量评估协议

**第二梯队（恢复、安全、智能）：**
6. **J2** 未配对 tool-call 尾部续跑
7. **I2** advisor 输出隔离
8. **D1** auto-thinking 自适应
9. **C1** 图片外部化（含 A2 media-limit）
10. **J3** live steering 协作中断

**储备项**：B3/B4/B5、F1-F5、H3-H7、I3-I5、D2、E1

---

## 七、实施结果记录（2026-10-10 同步搬运完成）

> 实施方式：纯核心（洋葱圈 Core 层）+ TDD + 接线，typecheck / eslint / rules:check / aiRuntime 全量 5353 用例回归全绿。

### 已实施

| 项 | 落点 | 备注 |
| --- | --- | --- |
| J1 错误细分分类 | `aiRuntime/core/llmErrorClassifyCore.ts` | RateLimitReason 细分 + 退避映射 |
| H1 MCP 重连风暴防护 | `aiRuntime/mcp/reconnectStormGuardCore.ts` + McpServerStore/McpClientRuntime 接线 | 滑动窗口 + burst + 阶梯 |
| H3 MCP 超时/取消分层 | `aiRuntime/mcp/mcpTimeoutCore.ts` | caller abort 与 timer 分离 |
| F1 MCP 工具定义缓存 | `aiRuntime/mcp/toolDefsCacheCore.ts` + 接线 | TTL + 配置 hash 校验 |
| J2 尾部续跑 | `aiRuntime/ide/chat/streamSalvageCore`（扩展）+ ideChatService salvage 循环 | 未配对 tool-call 直执行 |
| A2 媒体死路 | `aiRuntime/ide/chat/mediaLimitDeadEndCore.ts` + 溢出链前接线 | cause 链识别 |
| B3 子代理软预算 | `aiRuntime/ide/subagents/subagentBudgetCore.ts` + 子代理 streamText 接线 | 80% 通知 + 强制收尾 |
| B1 语法回归检查 | `aiRuntime/ide/chat/editSyntaxGuardCore.ts` + write/edit 接线 | 轻量版：JSON 精确/编译器/括号启发式，警告附加自修复（未搬 diff hunk 小模型修复重试） |
| B2 统一截断元数据 | `aiRuntime/ide/chat/toolOutputMetaCore.ts` + grep/shell/持久化 4 处接线 | head/tail 统一格式 |
| A1 缓存预热 | `aiRuntime/ide/chat/cacheWarmerCore.ts`（纯函数）+ `promptCacheWarmer.ts`（生命周期）+ ideChatService 轮末接线 | 仅 idle 相位 + 仅 Anthropic 协议 + 经济性门 + replay 带 tools/断点（streaming 相位未接：轮内 hook 点跨流管线，风险大）。注：idle 相位经济性门沿用原基准参数（$0.05 折算 16k token 单位），$3/M 价下约 ≥22 万 token 上下文才触发预热，与原实现保守行为一致 |
| H2 摘要质量评审 | `aiRuntime/ide/chat/summaryQualityCore.ts` + 投机/轮内/delta-merge 三处接线 | ratio 门禁（合并场景 0 阈值仅拒膨胀） |
| H7 持久化节奏 | `aiRuntime/ide/chat/persistCadenceCore.ts` + usageStatsService 接线 | 2s 防抖 + 15s 最大脏龄 |
| I2 输出隔离 | `aiRuntime/ide/chat/outputQuarantineCore.ts` + TaskOutput/TaskWait 6 处接线 | 仅子代理输出边界（辅助模型通道未接） |
| E1 secrets 运行期脱敏 | `aiRuntime/ide/chat/secretsRedactCore.ts` + 发送前消息接线 | 仅 provider api-key；占位符稳定命名保前缀 |
| D1 auto-thinking | `aiRuntime/ide/chat/autoThinkingCore.ts` + 主轮分类接线 + 渲染层 auto 档 | 温度 0 / 200 token / 10s 超时；不升 max |
| F2 多源并行搜索 | `ai/tools/openclaw/web/multiSourceSearchCore.ts` + WebSearchService 接线 | 显式 providerId 恒单源；未指定时多源 allSettled + url 去重 |
| F4 LSP 诊断回注 | `aiRuntime/ide/chat/lspDiagnosticsNoticeCore.ts` + write/edit 接线 | TS/JS 族门禁，error/warning 限量 5；omp 模式路径未覆盖（走独立 worker 管线） |
| F5 智能 commit（核心） | `src/main/utils/git/conventionalCommitCore.ts` | 提示词/解析/格式化/启发式兜底；RPC + UI 接线待交互确认 |

### 顺手修复

- 附件上传通道断链：渲染层 invoke `workspace:saveComposerAttachment` 与主进程 `workspace:saveAttachment` 名字漂移（改名映射仅存在于 mock，真实 shell 断链）——统一为主进程 channel 名。
- usageStatsService 测试硬编码日期超 30 天保留窗口（改动态今天）。

### 不搬运 / 待决策

| 项 | 结论 |
| --- | --- |
| C1 图片外部化 | **无需搬运**：yuna 主链路已是「附件目录实体 + image_ref 指针 + 发送时懒回填 + 压缩」的目标形态（yunaImageAttachmentCore/imageAttachmentContract） |
| J3 live steering | **已实施（B 方案）**：`aiRuntime/ide/chat/steeringInterruptCore.ts`（竞速原语）+ `ideAsyncJobs.takeSteerFollowUp`（原子消费 + 泵队首重校验防双消费 + persistSteerConsumed 轮内消费落库保证历史自洽）+ prepareStep 逐 step 注入 + shared 只读工具竞速让位（写工具等自然完成后在 step 边界注入）。复用既有 chat:steer/fireSteer/acquireSteerSignal 信号基建 |
| F5 智能 commit | **已实施**：核心 `git/conventionalCommitCore.ts` + Service `git/commitMessageService.ts`（LLM→解析→启发式兜底）+ gitRpc `git:generateCommitMessage` case + 新增 'commit' 辅助角色（设置页下拉）+ ScmMainGroup「AI 生成提交信息」按钮（成功填入草稿可编辑） |
| A3 / G 组 / H8-H10 / I3-I7 / J4-J5 / D2 | 按前文评估不搬运（CLI 场景特定 / 架构不同 / 实验性） |
| B4/B5、F3、H4-H6、I1 | 储备项未搬（I1 artifact spill 与 B2 同体系，B2 已先行落地统一格式，artifact 指针可后续增量） |
