# Design: 2026-10-21-ide-kernel-runtime-phase1

> 前置规则：[`docs/rules/idea-preflight.md`](../../../../docs/rules/idea-preflight.md)。本设计第 1 节「对照基线表」是进入 `build` 的硬门槛：**本表必须逐条覆盖 `tasks.md` 的全部任务**，未覆盖的任务不得开工。
> 搬运方式口径：**复用**（公开契约/公开资产/本仓已有资产）、**对等开发**（通用机制，不逐行复刻）、**对等开发补充**（参考实现的资产不可公开获取或含版权，用等效设计替代）、**自研**（参考运行时无等价实现，按本仓需求新设计并记录理由）。
> **裁决顺序（与 `docs/rules/governance.md` §3.2 一致）**：参考实现既有设计优先 → 其次优先采用开源库 / npm 包重写 → 最后才本仓自研；默认按此顺序裁决，不逐项上抛。

---

## 1. 对照基线表（覆盖 tasks.md 全部 49 个一期任务 + 7 个二期并行项）

### Wave 0 · 前置探针与基线

| 任务 | 能力项 | 基线路径 | 本仓落点 | 行为要点 | 搬运方式 | 验收判据 |
|---|---|---|---|---|---|---|
| T0.1 | 能力判定三元组 | 参考运行时 `packages/agent/src/compaction/compaction.ts`（端点资格判定段落） | `ide/chat/nativeCompaction/nativeCompactionCapability.ts` | 资格按「协议 + 端点 + 模型」判定；聚合端点与重定向端点默认不具备 | 对等开发 | 单测覆盖官方 / 自建代理 / Bedrock / 聚合四类判定 |
| T0.2 | 压缩契约探针 | 参考运行时 `packages/agent/src/compaction/anthropic.ts` + `packages/ai/src/providers/anthropic-compaction.ts` | `ide/chat/nativeCompaction/`（探针） | 用真实请求核对响应结构与账号权限 | 复用公开契约 | 探针记录落档；失败即触发备选方案 |
| T0.3 | Claude 计数选型（优先开源 + 官方 API） | 参考运行时使用**非公开词表**（不可复用） | `ide/chat/tokenizer/`（选型与校准层设计） | 四层方案：本地精确 → 官方 `count_tokens` API → 本地近似 → 本仓校准层；**自建仅保留校准层** | 对等开发补充（**优先开源库**，见 `docs/omp1期/18-Tokenizer选型修订.md`） | 选型对比表留档；误差 ≤3%（锚定段 ≤2%）；冷启动不高估 |
| T0.4 | 对照基线表补全 | —— | 本表 | 逐任务补全缺失列 | —— | 本表 100% 覆盖 tasks.md |

### Wave 1 · 运行时门

| 任务 | 能力项 | 基线路径 | 本仓落点 | 行为要点 | 搬运方式 | 验收判据 |
|---|---|---|---|---|---|---|
| T1.1 | 暂停门核心 | `packages/agent/src/pause.ts` | `core/pause/agentPauseGate.ts` | 进程级单例；pause 幂等；resume 返回时长；状态订阅 | 对等开发 | 单测：重复 pause 幂等、resume 时长 |
| T1.2 | 动作边界驻留 | 同上（`agentLoop` 两处边界） | `core/pause/pauseBoundary.ts` + 调用点 | 仅在模型调用前与工具启动前驻留；在途流与已启动工具自然结束 | 对等开发 | 单测：不打断在途流；中止行为回归 |
| T1.3 | 独立解锁与排队 | 同上（abort 释放段落） | `core/pause/pauseAbortRelease.ts`、`pauseQueueSemantics.ts` | 单 run abort 唤醒驻留但不解除全局门；暂停期消息保持排队 | 对等开发 | 单测：取消单会话不影响他会话；恢复后按序投递 |
| T1.4 | 暂停 RPC | 参考运行时无 HTTP 层（CLI 内部态） | `nodeServer/server/ideAsync/chatRpc.ts` | 暴露 pause/resume/status（含驻留计数） | 自研 | 三动作可从渲染层调用；typecheck 0 |

### Wave 2 · 计量层

| 任务 | 能力项 | 基线路径 | 本仓落点 | 行为要点 | 搬运方式 | 验收判据 |
|---|---|---|---|---|---|---|
| T2.1 | 编码族表 | `packages/agent/src/tokenizer.ts`（族映射与能力探测） | `ide/chat/tokenizer/tokenizerCatalog.ts` | 族 → 五级路由（本地精确 / 国产精确 / 官方端点 / 本地近似 / 校准）；未知族进校准层 | 对等开发（口径为本仓五级路由） | 映射表单测；未知族自动降级 |
| T2.2 | 计数实现（优先开源库） | `packages/agent/src/tokenizer.ts` + 其原生编码实现 | `ide/chat/tokenizer/gptTokenizerCounter.ts`、`hfTokenizerCounter.ts`、`localApproximationCore.ts` | OpenAI 族用 `gpt-tokenizer@3.4.0`；国产四族用 `@huggingface/tokenizers@0.2.0` + 官方 HF 表；Claude 族近似用 `bpe-lite@0.5.2`；**不自研 BPE** | 复用开源库（`gpt-tokenizer@3.4.0` / `@huggingface/tokenizers@0.2.0` / `bpe-lite@0.5.2`），自研仅限校准层 | 与开源实现对拍一致（OpenAI 族逐字相等）；每层不可用自动降级 |
| T2.3 | 词表资源与打包 | 参考运行时运行时自持资产（构建期随包分发） | `scripts/build-tokenizer-tables.mjs` + `ide/chat/tokenizer/tokenizerTableCore.ts` | OpenAI 族随已装依赖零下载；国产四族取官方表 + SHA-256 校验 + 落 `node_modules/.cache/yuna/tokenizer-tables`（不入版本库） | 复用公开资产 | 离线构建可复现（`--offline` + 本地源目录）；缺表有明确安装指引 |
| T2.6 | 官方 `count_tokens` 端点接入 | 参考运行时无对应能力（其用本地逆向表） | `ide/chat/tokenizer/anthropicCountTokensCore.ts` + `anthropicCountTokensRequest.ts` | 按需调用（预算临界 / 发送前预检 / 抽样校验）；限流 + 超时；失败降级 L3→L4；调用前过滤 server tools / MCP connector / url 源块 | 复用官方 API | 不阻断主链路；降级可观测（带 `degradeReason`） |
| T2.4 | TS 门面与估算缓存 | `packages/agent/src/compaction/message-cache.ts`（估算 memo 与版本失效） | `ide/chat/tokenizer/tokenizerFacade.ts` + `tokenizerEstimateCache.ts` | 缓存键含族、层级、内容指纹；内容变更即失效；版本号变更整表失效 | 对等开发 | 重复计数命中缓存；变更即失效 |
| T2.5 | 三链路接入 | `packages/agent/src/compaction/transcript-tokens.ts`（用量锚点） | `ide/chat/chatContextCore.ts`（估算）、`core/outputBudgetWiring.ts`（预算拟合）、`ide/chat/ideChatService.ts`（计量条事件） | 估算、预算拟合、计量条统一走门面；provider 报告仍优先 | 对等开发 | 三处改走门面；typecheck 0 |

### Wave 3 · 上下文与会话维护

| 任务 | 能力项 | 基线路径 | 本仓落点 | 行为要点 | 搬运方式 | 验收判据 |
|---|---|---|---|---|---|---|
| T3.1 | 条目模型定义 | `packages/agent/src/compaction/entries.ts` + 本仓 `ide/session/sessionEntriesCore.ts` | `ide/chat/contextEntries/types.ts` | 消息/压缩/裁剪/steer/模式/重置边界/标签；版本号与迁移策略 | 复用本仓资产 | 覆盖既有 12 类条目；单测锁定 |
| T3.2 | 上下文构建器 | `packages/agent/src/compaction/messages.ts`（条目→消息投影） | `ide/chat/contextEntries/buildContext.ts` | 纯函数；同输入同字节序列；处理顺序压缩→裁剪→steer 固定 | 对等开发 | 字节快照测试；不变量 ≥15 条逐条断言 |
| T3.3 | 压缩写入路径 | `packages/agent/src/compaction/compaction.ts`（追加压缩记录） | `ide/chat/contextEntries/applyCompaction.ts` | 只追加压缩记录，原消息保留；摘要为发送视图投影 | 对等开发 | 历史零丢失；工具配对 100% |
| T3.4 | 预算裁剪写入路径 | `packages/agent/src/compaction/pruning.ts` | `ide/chat/contextEntries/applyBudgetTrim.ts` | 追加裁剪记录（目标/释放量/占位）；落库与发送同口径 | 对等开发 | 裁剪可回溯；占位与折叠占位统一 |
| T3.5 | 发送路径接线 | `packages/agent/src/agent-loop.ts`（上下文装配） | `ide/chat/ideChatService.ts`（step 循环） | step 轮次不再原地改写数组；保留旧路径开关 | 对等开发 | 行为等价回归绿；**两个同名测试文件同跑全绿** |
| T3.6 | 稳定前缀 | `packages/agent/src/append-only-context.ts`（`StablePrefix`） | `ide/chat/contextEntries/stablePrefix.ts` | system+tools 字节冻结；工具集变化失效重算 | 对等开发 | 连续多轮前缀字节相同；失效正确 |
| T3.7 | 规则分桶与配额 | `packages/coding-agent/src/capability/rule-buckets.ts` + `rule.ts` | `ide/chat/contextEntries/ruleBucketsCore.ts` | 不同来源规则各占预算；超额可观测并降级 | 对等开发 | 分桶超额可观测；压缩频率不劣化 |
| T3.8 | 手动编辑上下文 | 参考运行时未定位到等价实现 | `ide/chat/contextEntries/contextEditCore.ts` | 删除/替换历史条目须校验工具配对；断裂则拒绝 | 自研 | 编辑后派生结果一致；断裂负例被拒 |
| T3.9 | 双向核验 | `packages/agent/src/compaction/message-cache.ts`（失效一致性） | `ide/chat/contextEntries/entryConsistency.ts` | 落库条目序列与发送派生序列比对；不一致告警不阻断 | 对等开发 | 不一致用例可检出 |
| T3.10 | 旧会话兼容 | `packages/coding-agent/src/session/agent-storage.ts`（存储兼容） | `ide/session/sessionLoaderCore.ts` | 历史数组转条目；转换留标记；异常降级旧路径 | 对等开发 | 旧会话可读可续；降级有日志 |
| T3.11 | 性能与缓存基线 | `packages/agent/src/compaction/message-cache.ts`（缓存命中率口径） | 基线报告（`docs/omp1期/09` 附录） | 重建耗时与 provider cached input 占比前后对比 | 对等开发 | 耗时 ≤ 基线 +10%；缓存占比不劣化 |

### Wave 4 · 协议与压缩

| 任务 | 能力项 | 基线路径 | 本仓落点 | 行为要点 | 搬运方式 | 验收判据 |
|---|---|---|---|---|---|---|
| T4.1 | 原生压缩客户端 | `packages/agent/src/compaction/anthropic.ts` + `packages/ai/src/providers/anthropic-compaction.ts` | `ide/chat/nativeCompaction/anthropicCompactionClient.ts` | 裸 HTTP + beta 头；请求只发待摘要前缀且与常规轮同源；传输层重试复用 | 复用公开契约 | 请求体/头断言；5xx/429 退避；4xx 判失败 |
| T4.2 | 前缀切分 | 同上（请求同源构造） | `ide/chat/nativeCompaction/anthropicCompactionPrefix.ts` | system/tools/history/thinking 与真实发送逐字段一致 | 复用公开契约 | 同源比对测试 |
| T4.3 | 签名块回放 | 同上（签名块原样回放段落） | `ide/chat/nativeCompaction/anthropicCompactionReplay.ts` | 签名块按字节原样存储与回放；保留尾段原样重放；禁止归一化 | 复用公开契约 | 字节不变断言；签名缺失判失败回退 |
| T4.4 | 压缩持久化 | `packages/agent/src/compaction/entries.ts`（压缩条目字段） | `ide/session/sessionEntriesCore.ts`（扩展） | 记录线路/内容/签名/工具变更/用量；旧条目缺字段降级 | 复用本仓资产 | 旧条目可读；新条目可完整回放 |
| T4.5 | 原生与本地仲裁 | `packages/agent/src/compaction/errors.ts` + `compaction.ts`（回退路径） | `ide/chat/nativeCompaction/nativeCompactionArbitration.ts` | 原生优先；失败回退本地摘要；回退事件进 trace | 对等开发 | 回退后 transcript 一致；事件可观测 |
| T4.6 | Responses 压缩请求与流解析 | `packages/agent/src/compaction/compaction-v2-streaming.ts` + `packages/ai/src/providers/openai-codex-compaction.ts` | `core/nativeResponsesRequestBody.ts`、`core/nativeResponsesSseParser.ts` | 追加 `compaction_trigger` 输入项；流中解析压缩输出项；未知事件不破坏流 | 复用公开契约 | 常规轮请求体字节不变；未知事件兼容 |
| T4.7 | 压缩项唯一性与保留预算 | 同上（恰好一项校验与保留预算） | `ide/chat/nativeCompaction/responsesCompaction*.ts` | 恰好 1 个压缩项；保留消息预算与图像计量；尾段原样回放 | 复用公开契约 | 0/多项判失败回退；保留集 ≤ 预算 |
| T4.8 | 幂等/历史变换/思考回放 | `packages/ai/src/oneshot-retry.ts`、`packages/ai/src/providers/transform-messages.ts`、`packages/catalog/` 思考回放兼容层 | `core/oneshotRetryCore.ts`、`core/transformMessagesCore.ts`、`core/thinkingReplayCore.ts` | 幂等最多重试一次不重复扣费；历史去重与 id 规范化；截断思考丢弃或降级 | 对等开发 | 不重复扣费；截断思考不触发 400 |

### Wave 5 · 任务执行与编排

| 任务 | 能力项 | 基线路径 | 本仓落点 | 行为要点 | 搬运方式 | 验收判据 |
|---|---|---|---|---|---|---|
| T5.1 | provider 并发配额 | `packages/coding-agent/src/task/provider-concurrency.ts` | `ide/chat/providerConcurrencyCore.ts` | 跨会话/跨 provider 限流；超配额排队而非报错 | 对等开发 | 超配额排队；不触发上游 429 |
| T5.2 | 派生策略与回压 | `packages/coding-agent/src/task/spawn-policy.ts` | `ide/subagents/spawnPolicyCore.ts` | 派生上限；超限回压并给可解释原因 | 对等开发 | 派生决策可解释；超限回压 |
| T5.3 | 失败三维归因 | `packages/coding-agent/src/task/error-attribution.ts` | `ide/chat/failureAttributionCore.ts` | 按工具/模型/环境归因 + 修复建议 | 对等开发 | 归因标签与建议完备 |
| T5.4 | 后台任务持久化复活 | `packages/coding-agent/src/task/persisted-revive.ts` | `ide/chat/asyncJobManagerCore.ts`（扩展） | 进程重启后按策略续跑或废弃；槽位不泄漏 | 对等开发 | 重启可恢复或按策略废弃 |
| T5.5 | 工作树隔离执行 | `packages/coding-agent/src/task/isolation-runner.ts` | `ide/chat/worktreeIsolationCore.ts` | 真实隔离工作区 + 结果回收 | 对等开发 | 隔离任务互不污染主工作区 |
| T5.6 | 子代理失败重试闭环 | 参考运行时未定位到等价实现（`task/agents.ts` 仅有派生） | `ide/subagents/subagentRetryCore.ts` | 派生→执行→回传→失败重试→复活五段闭环 | 自研 | 五段均有可复现证据 |
| T5.7 | 计划模式与审批 | `packages/coding-agent/src/plan-mode/`（`state.ts`/`approved-plan.ts`/`plan-autosave.ts`/`plan-protection.ts`/`plan-handoff.ts`） | `ide/chat/plan*.ts`（5 件） | 计划状态机 + 批准放行 + 自动保存 + 执行期保护 + 计划交接；放行主体沿用参考实现语义 | 对等开发 | 未批准计划不可执行；执行期不可被改写 |
| T5.8 | 上下文超限兜底 | 参考运行时 provider 错误分类链路（`packages/ai/src/error/`） | `ide/chat/contextOverflowFallbackCore.ts` | 超限→压缩→重试→降级换模型并告警 | 对等开发 | 全链路可复现；降级告警 |
| T5.9 | 会话自动重置/侧路轮/GC/写冲突 | `packages/coding-agent/src/session/btw-turn.ts`、`btw-history.ts`；`packages/coding-agent/src/session/agent-storage.ts`（清理） | `ide/session/autoResetCore.ts`、`sessionGcCore.ts`、`sessionWriteGuardCore.ts`、`ide/chat/sideTurnCore.ts` | 侧路轮历史独立；GC 按体积+年龄双阈值可 dry-run；会话级写前快照 | 对等开发（GC 与写冲突为自研） | 侧路轮不污染主轮；GC 不误删活跃数据 |
| T5.10 | 会话重载与续跑 | `packages/coding-agent/src/session/agent-session.ts`（恢复） | `ide/session/sessionLoaderCore.ts`（扩展） | 进程重启后恢复活跃会话并可继续 | 对等开发 | 重启后可恢复并继续 |

### Wave 6 · 交互、报告与验收

| 任务 | 能力项 | 基线路径 | 本仓落点 | 行为要点 | 搬运方式 | 验收判据 |
|---|---|---|---|---|---|---|
| T6.1 | steer 队列统一 | `packages/agent/src/live-steering.ts`（接受/延迟语义） | `ide/chat/streamingSteer/steerQueue.ts` | 先进先出；接受后入历史；一旦延迟其后不得同轮注入 | 对等开发 | 顺序确定可重放 |
| T6.2 | 流式期 steering | `packages/agent/src/live-steering.ts` + `packages/ai/src/providers/openai-codex/live-steering.ts` | `ide/chat/streamingSteer/`（探测/中止保全/排序） | 中止当次生成并保留已产出、标记不完整；下一步立即消费 | 对等开发（不复刻私有 WS 协议） | 产出不丢；abort 不丢批次 |
| T6.3 | 上下文报告 | `packages/coding-agent/src/slash-commands/helpers/context-report.ts` | `ide/chat/contextReportCore.ts` | 来源级 token 归因视图，回答「上下文被谁吃满」 | 对等开发 | 报告可定位来源级占比 |
| T6.4 | 门禁固化 | 参考运行时无（工程约定） | `package.json` 脚本 + `scripts/` | 一条命令跑完 typecheck/lint/jest/rules 并输出摘要 | 自研 | 一条命令输出四项结论 |
| T6.5 | 双同名测试文件治理 | 参考运行时无（单份测试） | `ide/chat/__tests__/`（整理） | 收敛为单一真源，历史断言不丢 | 自研 | 仅存一份；断言不丢 |
| T6.6 | CDP 验证项 | 参考运行时无（终端交互） | `docs/omp1期/09-测试与门禁矩阵.md` 附录 | 每能力 ≥1 条实机项（触发/观测/判据/证据/失败处置） | 自研 | 验证记录落档且可复现 |
| T6.7 | 一期出口判据复核 | —— | `docs/omp1期/14` §5.3 | 9 条判据逐条判定 + 数据支撑 | 自研 | 9 条全绿 |

### 二期并行项

| 项 | 能力项 | 基线路径 | 本仓落点 | 行为要点 | 搬运方式 | 验收判据 |
|---|---|---|---|---|---|---|
| P-1 | dialect / inband 工具协议 | `packages/ai/src/dialect/`（公开协议形态；私有标记格式不复刻） | `core/dialect/`（选择器/矩阵/编码器/解码器/泄漏守卫） | 自建公开协议：工具定义入提示词、文本回写调用、增量解析、防泄漏确定性修复 | 对等开发 | 编码稳定；半截不误判；泄漏可检出修复；走同一审批链 |
| P-2 | 记忆巩固与自学习 | `packages/coding-agent/src/memory-backend/` + `packages/mnemopi/src/` | `ide/memory/`（巩固/回溯/配额/去重/可信度） | 抽取→归并→去重→落库；写入配额；来源可信度降权 | 对等开发 | 巩固后召回不降；超配额拒答；低可信降权 |
| P-3 | 安全与合规 | `packages/coding-agent/src/secrets/` + `security/`（SARIF/预检/provenance） | `core/outboundGuardCore.ts`、`sarifCore.ts`、`preflightGuardCore.ts`、`provenanceCore.ts`、`exportAnonymizeCore.ts` | 外发统一准入；扫描结果标准化；提交前预检；来源标记贯通；导出脱敏 | 对等开发 | 敏感内容不出站；SARIF 合法；预检阻断 |
| P-4 | 可观测与调试 | `packages/coding-agent/src/utils/event-bus.ts`、`debug/report-bundle.ts`、`debug/profiler.ts`、`eval/`、`packages/ai/src/judgment/` | `core/eventBusCore.ts`、`debugBundleCore.ts`、`profilerCore.ts`、`ide/eval/`、`ide/stats/costAttributionCore.ts` | 统一事件总线；调试包；性能剖析；成本归因（需条目维度）；轻量评测台与评判器 | 对等开发 | 归因总和与总量一致；评分可复现 |
| P-5 | provider 协议健壮性余项 | `packages/ai/src/provider-session-state.ts`、`providers/vision-guard.ts`、`packages/ai/src/auth/`、`packages/catalog/src/` | `core/providerSessionStateCore.ts`、`visionGuardCore.ts`、`authPoolCore.ts`、`protocolCapabilityMatrix.ts` | 会话粘性/路由态；视觉输入安全校验；鉴权池健康度与轮换；协议能力表 | 对等开发 | 会话稳定命中同上游；失效凭据冷却；矩阵被单测锁定 |
| P-6 | 扩展与协作生态 | `packages/coding-agent/src/discovery/`、`skillshare/`、`dap/`、`ssh/`、`blob-broker/`、`capability/hook.ts`、`slash-commands/` | `ide/plugins/ecosystemDiscoveryCore.ts`、`ide/skills/skillPackageCore.ts`、`ide/dap/`、`ide/terminal/sshConnectionPoolCore.ts`、`ide/chat/blobUploadCore.ts`、`core/hookContractCore.ts`、`ide/chat/slashCommandRegistryCore.ts` | 多生态发现与去重；技能打包分发；DAP 调试；SSH 连接池与重连；大文件外传；三类钩子契约；命令注册与冲突检测 | 对等开发 | 发现去重；包校验通过；断点命中；连接自动重连；钩子异常不阻断主流程 |
| P-7 | 媒体与产出物 | `packages/coding-agent/src/export/`、`markit/`、`tts/`、`stt/` | `core/sessionExportCore.ts`、`ide/artifacts/documentGenCore.ts`、`ide/voice/ttsPlaybackCore.ts`、`ide/voice/sttRuntimeCore.ts`、`ide/chat/clipShareCore.ts` | 会话导出（脱敏）；docx/xlsx/pptx 生成；TTS 流式播放队列；STT 端点检测；片段上传分享 | 对等开发 | 导出已脱敏；文档可打开；播放有序；识别闭环可用 |

### 1.1 开源选型对比表（WS-E 计量层 · 规则强制，见 `docs/rules/governance.md` §3.1）

> **定稿（Wave 0 · T0.3）**：下表为最终选型，版本与体积为本机实测值（2026-10-22 安装核对）。
> 实际包形态与初版假设有出入，已按实测修订：`@huggingface/tokenizers@0.2.0` 为**纯 JS 实现**（0.3MB，无原生二进制），
> 不再是「Rust N-API + 66MB 预编译」；`bpe-lite@0.5.2` 体积 7.4MB（MIT，零依赖）。

| 候选 | 版本（实测） | 许可 | 功能匹配 | 边界覆盖 | 维护活跃 | 体积/开销 | 集成成本 | 与已有依赖重叠 | 结论 |
|---|---|---|---|---|---|---|---|---|---|
| `gpt-tokenizer` | 3.4.0（本仓已装） | MIT | OpenAI 族完全匹配 | 词表随包、无下载失败面 | 持续维护 | 6.7MB（表 6.7MB） | 零 | 已在 package.json | **采用**（L1） |
| `tokenizers` | 0.2.0（本轮显式声明） | Apache-2.0 | 加载任意 HF `tokenizer.json`，覆盖国产四族 | 纯 JS 实现，边界由 JSON 词表决定 | 持续维护 | 0.3MB（无原生二进制） | 低（`new Tokenizer(json, {})` + `encode`） | 无 | **采用**（L1'，显式声明；词表按需下载 + SHA-256 校验） |
| Anthropic `count_tokens` API | 官方 | 官方服务 | Claude 全系官方精确 | 服务端口径，含消息框架 | 官方 | 无 | 低（限流 + 超时 + 降级已落地） | 无 | **采用**（L2，按需调用） |
| `bpe-lite` | 0.5.2（本轮显式声明） | MIT | Claude 族近似（社区逆向表 + 字节修正） | 自带词表、零网络 | 新包、单维护者 | 7.4MB | 低 | 与 `gpt-tokenizer` 无重叠 | **采用**（L3 兜底，与 L4 校准联动） |
| 自研 BPE 分词器 | — | — | — | 需自行覆盖编码边界/资源上限/版本兼容 | — | 高 | 高 | — | **排除**（候选已覆盖需求） |

**自建范围声明**：仅 **L4 校准层**（按 `modelId` 分桶、用真实 provider usage 在线标定）为自建；不实现 BPE、不复制任何非公开词表。

**覆盖核对**：Wave 0 = 4、Wave 1 = 4、Wave 2 = 6、Wave 3 = 11、Wave 4 = 8、Wave 5 = 10、Wave 6 = 7 → **一期 50 项**；二期并行 7 项 → **合计 57 项，与 `tasks.md` 任务数一致**（T0.4 核对结论：本表 100% 覆盖 tasks.md 全部任务项）。

### 1.2 计量层定稿口径（T0.3）

| 项 | 定稿结论 |
|---|---|
| 五级路由 | `local-exact`（OpenAI 族）→ `local-hf-exact`（国产四族）→ `official-api`（Claude 族）→ `local-approx` → `calibrated`；未知族直接进 `calibrated` |
| 降级方向 | 恒为「精确 → 近似 → 校准」；任一级不可用都不抛异常、不阻断会话 |
| 同步热路径 | 只用本地层（精确/近似/校准），**不触网**；官方端点仅用于预算临界 / 发送前预检 / 抽样校验 |
| 误差目标 | 整体 ≤3%；**锚定段 ≤2%**（锚点取 provider 实测值，只对尾段做本地增量估算） |
| 冷启动约束 | 无校准样本时系数取 1.0（**不高估**），避免触发过早压缩 |
| 校准信号 | provider usage 回流（`modelId` + `threadId` 维度），按 `modelId` 分桶（吸收不同代际 tokenizer 差异） |
| 词表资源 | OpenAI 族随已装依赖零下载；国产四族按需下载官方 `tokenizer.json` + SHA-256 校验，落在 `node_modules/.cache/yuna/tokenizer-tables`（**不入版本库**） |
| 缺表行为 | 缺表 → 该族降级到 `local-approx`，并在计数结论里带降级原因（不静默失败） |
| 与参考实现的差异 | 参考运行时以本地逆向词表做 Claude 族精确计数（依赖 Rust 原生链 + 随包词表）；本仓按「优先官方 API + 开源库 + 校准兜底」落地，Claude 族走官方 `count_tokens` 端点，精度由端点保证；差异与误差上界记录在 `docs/omp1期/evidence/Wave2-T2.md` |


---

## 2. 架构分层（洋葱圈）

```
外环（二期）：dialect / 记忆巩固 / 安全 / 观测扩展 / 扩展生态 / 媒体产出
   ↓ 只依赖内环，不改内核接口
内环（一期）：⑤运行时门 → ①上下文与会话 → ②协议与压缩 → ③任务执行与编排 → ④交互与验收
```

- 环内顺序：⑤ → ① → ② → ③ → ④
- ① 内部：计量层（Wave 2）必须先于条目化重写（Wave 3）
- 外环并行约束见 `docs/omp1期/15-idea并行任务工作清单.md` §2（C1~C5）

## 3. 关键设计决策

| 编号 | 决策 | 内容 |
|---|---|---|
| D1 | 发送路径 | 条目化 + 派生；保留旧路径开关至二期结束；条目类型复用本仓既有 12 类 |
| D2 | 压缩落库 | 压缩记录追加，原消息不删；摘要只是发送视图的投影 |
| D3 | 计量 | 公开族原生精确；Claude 系对等开发校准估算；两级降级永不阻断会话 |
| D4 | 原生压缩 | 两条线路共用能力判定与仲裁层，协议细节各自适配；压缩轮跳过本地裁剪 |
| D5 | steering | 自建队列语义，不移植私有 WS 控制帧 |
| D6 | 并发治理 | 配额排队 + 派生回压 + 三维归因；超限不报错 |
| D7 | 计划门 | 状态机 + 批准放行 + 执行期保护；放行主体沿用参考实现语义，不另设人工审批流 |
| D8 | 二期并行 | 允许并行，受 C1~C5 约束；反向依赖先提接口冻结请求 |
| D9 | 非公开资产 | 一律对等开发补充（不复制、不留空、不占位），并给出误差上界与降级路径 |

## 4. 风险与降级

| 风险 | 降级方案 |
|---|---|
| R1 Anthropic 契约/权限不可用 | 切本地摘要降本方案（WS-A 转为优化本地摘要成本） |
| R2 词表不可得 | 已由 D3 对等开发方案覆盖（校准估算器） |
| R4 重写回归 | 旧路径开关 + 双同名测试同跑 + 分步落地 |
| R7 子智能体不可用 | 验收降级为主控自验 + 用户实机；额度恢复后补独立复核 |
| R11 条目与落库双轨 | 一期结束即下线旧路径开关（二期收口时强制执行） |
