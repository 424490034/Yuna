# TraceSettings 指标源缺口报告（yuna ide 轮次）

> 结论先行：**判定为「无等价」，任务返回 BLOCKED。未修改任何源码**，仅新增本报告。
> 核对范围：`src/renderer/src/features/ai/pages/TraceSettings/**` 及其主进程数据链路（只读核对，未改动 observability 底座）。

## 1. 现行指标源（旧 observability / OTel span）

| 能力 | 前端入口 | 主进程来源 | 证据 |
| --- | --- | --- | --- |
| OTel 链路追踪开关 | 设置页「链路追踪」Tab 的开关 | `SystemGlobalQuery` / `SystemGlobalUpdateTrace` → `ElectronControlModel.isTraceEnabled` → `NodeTraceService.init/shutdown` | `TraceSettings/index.tsx:136`、`hooks/useTraceSettings.ts:10`、`apis/systemGlobal/trace.ts:11`、`server/systemGlobalControl/trace/update.ts:33` |
| 按 topicId + traceId 查询 span | 「Trace 数据调试」卡片输入 topicId/traceId 后点「查看」 | `SystemGlobalGetTraceData` → `TraceStorageService.getSpans(topicId, traceId)`（内存 + 本地 NDJSON 历史合并） | `components/TraceDebugCard.tsx:103`、`apis/systemGlobal/trace.ts:24`、`server/systemGlobalControl/trace/getData.ts:36`、`observability/storage/TraceStorageService.ts:113` |
| 300ms 轮询 / 结束与失败停轮 | `useTracePolling` | 同上（前端轮询） | `hooks/useTracePolling.ts:63`（连续 20 次 ended 停、失败 3 次停、空 span 30 次停） |
| span 树（父子、耗时占比） | `TraceTree` / `traceTreeBuilder` | `SpanEntity`（id/name/parentId/traceId/status/kind/attributes/events/startTime/endTime/topicId/modelName） | `types/traceNode.ts:5`、`utils/traceTreeBuilder.ts`、`observability/traceCore/types/config.ts` |
| span 明细（ID/名称/标签/开始/结束/耗时 + HTTP、MCP、模型 token、inputs/outputs） | `SpanDetail` + presenters | 同上 span 的 `attributes` / `events` | `components/SpanDetail.tsx:138`、`utils/presenters/*` |
| 清空本地 trace 数据（内存 + 磁盘） | 「清空本地数据」按钮 | `SystemGlobalCleanTraceData` → `TraceStorageService.cleanLocalData` | `components/TraceDebugCard.tsx:113`、`apis/systemGlobal/trace.ts:37` |

**span 生产方现状**：`AiTurnTrace`（`observability/core/AiTurnTrace.ts:67`）唯一的消费者是旧 `agentSession` 链路：轮次入口 `AgentSessionRuntimeService.startRuntimeRootSpan`（`agentSession/AgentSessionRuntimeService.ts:514`）创建轮次子 span，入口调用方为 `nodeServer/server/ai/agentSessionTurn.ts`。旧链路的 span 元信息只登记 `topicId` / `modelName`（`AiTurnTrace.ts:97`）。

## 2. yuna ide 轮次现有的可观测数据

| 数据 | 位置 | 形态 | 可读方式 | 关键限制 |
| --- | --- | --- | --- | --- |
| 运行时剖析 span | `ide/chat/runtimeObservabilityHost.ts:78`、`ide/chat/ideChatService.ts:14335`、`:14387` | `ProfileSpan`：id/name/parentId/startedAt/endedAt/durationMs/status/tags；实际只产生 `chat.turn`（tags: threadId/modelId）与 `chat.step`（tags: step） | 仅在主进程 `readRuntimeSpans()` / `readRuntimeProfileAggregate()` 可读 | **无 nodeServer 路由暴露**；纯内存、上限 500 条、无持久化；无 traceId/topicId；无 HTTP/工具/模型子 span、无 payload、无 exception |
| 运行时事件总线 | `runtimeObservabilityHost.ts:31` | 最近 300 条事件（`chat.turn.start` / `chat.usage` / `activity.tail.read` 等） | 同上 `readRecentRuntimeEvents()` | 无路由暴露；内存环形，无 trace 关联 |
| 轮次用量统计 | `ide/chat/usageStatsService.ts:35`（`IdeUsageEvent`） | 持久化的按次 token 事件：at/modelId/threadId/input/output/cacheRead/cacheWrite/mode/purpose；另有小时 rollup 与 thread 级缓存指标 | 已暴露：`usageStats:get`、`usageStats:range`、`usageStats:threadMetrics`（`nodeServer/server/ideAsync/chatRpc.ts:7010`、`:7027`、`:7053`） | 属「用量域」聚合指标，非 span 树；无 traceId、无父子关系、无请求/响应 payload；受 usageStats 开关控制 |
| 调试包 | `runtimeObservabilityHost.ts:216` | 事件 + 剖析聚合 + 用量 JSON | 需 `YUNA_RUNTIME_DEBUG_DIR`，仅落盘 | 非查询接口，供人工取文件 |

**关键判定依据（yuna ide 当前不产生 OTel span）**：

1. `ide/**` 下没有任何 `AiTurnTrace` / `startAiTurnTrace` 引用；`startRuntimeRootSpan` 仅存在于旧 `agentSession`。
2. yuna ide 调用 `createLanguageModel(config)` 时未传第二个参数 `traceContext`（`core/modelFactory.ts:145`；ide 侧调用点如 `ideChatService.ts:14358`），而 HTTP span 包装只在传入 `traceContext` 且 `isTracePreferenceEnabled()` 时生效（`core/nativeLanguageModel.ts:480`、`:489`）。
3. `buildTelemetry`（AI SDK telemetry）只被旧 `core/AiRuntimeCore.ts:497`、`:851` 使用，ide 路径未使用。
4. ide 仅从 observability 引入两处非埋点能力：`customFetch`（纯 `net.fetch` 封装，无 span）与 `activityTail`（子 agent transcript 增量读取）。

## 3. 字段矩阵（TraceSettings 指标 → yuna ide 轮次）

| # | TraceSettings 指标/字段 | 现行来源 | yuna ide 轮次等价物 | 判定 |
| --- | --- | --- | --- | --- |
| 1 | `isTraceEnabled` 开关（控制 span 采集） | `ElectronControlModel.isTraceEnabled` + `NodeTraceService` | 无 OTel 开关；只有 `settings.usageStats.enabled`（仅控制用量统计落盘） | **无等价**（语义不同：一个控制 span 采集，一个控制用量统计） |
| 2 | 查询键 `topicId` | span `attributes['trace.topicId']` / `topicId` 字段 | yuna 侧会话键为 `threadId`（`chat.turn` tags + usage `threadId`） | **部分**（有会话维度键，但命名与语义不同） |
| 3 | 查询键 `traceId` | OTel `traceId`（32 位 hex） | 无 traceId 概念；profiler span id 为自增 `span_N`，不可作为链路键 | **无等价** |
| 4 | span 树（id/name/parentId/children） | OTel span 层级 | `chat.turn` → `chat.step`（parentId 链），仅 2 层 | **部分**（结构相似，层级与覆盖面严重不足） |
| 5 | span 状态 status | `SpanStatusCode`（UNSET/OK/ERROR） | `profile status` 仅 `running` / `completed`，无错误态 | **部分** |
| 6 | span 属性 attributes/tags | 全量 OTel attributes（HTTP 头、模型参数等） | profiler tags 仅 threadId/modelId/step/outcome 等少量键 | **部分**（字段量级差异大） |
| 7 | span 事件 events（exception） | OTel events（`exception` 等） | 事件总线有 `chat.turn.*` 事件，但非 span events、无 trace 关联 | **部分** |
| 8 | startTime / endTime / 耗时 | span 起止时间 | `startedAt` / `endedAt` / `durationMs` | **等价**（字段结构等价） |
| 9 | modelName / 模型 token（含 cached / reasoning） | span attributes 中的模型与 usage | usage `tokenEvents`（modelId/input/output/cacheRead/cacheWrite）+ rollup（ttft/duration/tps） | **部分**（数据存在，但走「用量域」接口，不是 trace 树节点） |
| 10 | HTTP 请求明细（method/url/status/headers） | `createHttpTraceFetch` 生成的 http span | 无（ide 未传 traceContext，`customFetch` 无埋点） | **无等价** |
| 11 | MCP / 工具调用 span | 工具 span | 无（工具调用不产生 span） | **无等价** |
| 12 | inputs / outputs 原文 | span attributes 中的请求/响应体 | 无 trace 侧 payload（对话内容仅在 transcript/session 存储） | **无等价** |
| 13 | 「清空本地 trace 数据」 | 内存 + NDJSON 文件清理 | profiler 的 `clear()` 未暴露；用量统计无清理接口 | **无等价** |
| 14 | 轮询增量读取（300ms） | `getData` 轮询 | 无按轮次/会话查询 span 的接口 | **无等价** |

统计：**等价 1 项、部分 6 项、无等价 7 项**，且「等价」项（时间字段）无法单独构成页面能力。

## 4. 为什么不能按「部分等价」直接切

1. **页面契约不成立**：页面以 `(topicId, traceId)` 为查询键并渲染 span 树；yuna 侧无 `traceId`，`threadId` 也不是 `topicId` 的同义键，直接复用会把空结果呈现给用户（等同伪造「无数据」）。
2. **缺可读接口**：profiler / 事件总线只有主进程导出函数，**没有任何 nodeServer 路由**；即使只切 `chat.turn` 耗时，也必须新增主进程路由，超出本任务允许的文件集（仅 TraceSettings 页），且属于改动可观测底座。
3. **字段缺口无法用 UI 掩盖**：HTTP 明细、工具 span、inputs/outputs、异常事件在 yuna 侧完全缺失；presenter（http/mcp/model）全部无数据可渲染。
4. **无持久化与容量约束**：profiler 为内存环形 500 条且无落盘，无法支撑「历史 trace 回看」「清空本地 trace 文件」等现有语义。
5. 规则约束：禁止 mock / 占位实现，因此不得以空壳视图或假数据填补上述缺口。

## 5. 建议方案（按成本升序，供后续计划决策）

### 方案 A（推荐，底座级接入，页面零改动）

- 在 yuna ide 轮次入口用现有 `startAiTurnTrace` 创建 `ai.turn` 根 span（`topicId` 取 `threadId`，`modelName` 取实际模型），并在该轮次调用 `createLanguageModel` 时补传 `traceContext = { topicId, modelName }`，使 provider HTTP 请求自动生成 http span（`nativeLanguageModel.ts:480`）。
- 效果：TraceSettings 现有「topicId + traceId → span 树」链路直接可读 yuna 轮次，presenter 能力（http/model）自动生效。
- 成本：主进程 2 处接入（轮次入口 + 模型工厂调用点）+ 轮次结束 `end()` 收口；风险集中在「轮次/子 agent 是否重复建根」与采样量。
- 前提决策：`topicId` 是否直接复用 `threadId`，或新增映射层（避免与旧运行时 `topicId` 语义混淆）。

### 方案 B（部分切源：轮次剖析视图）

- 新增 nodeServer 路由暴露 `readRuntimeSpans` / `readRecentRuntimeEvents` / `readRuntimeProfileAggregate`，按 `threadId` 过滤 `chat.turn` 并遍历其子 `chat.step`。
- 页面新增「yuna 轮次剖析」视图（轮次耗时 + step 耗时），原 trace 调试保留并标注「旧运行时」。
- 缺口需在页面明确标注「待补」：无 HTTP/工具 span、无 payload、无异常事件、仅内存最近 500 条、无持久化。

### 方案 C（仅切用量域）

- 复用已存在的 `usageStats:get` / `usageStats:range` / `usageStats:threadMetrics`，在页面提供「轮次用量与缓存命中」指标卡。
- 明确不覆盖 span 树/HTTP/工具调用；`traceId` 查询暂保留给旧运行时，并加「待退役」说明。

### 方案 D（临时止损）

- 页面标注「yuna 轮次暂无 span 数据源」，避免用户按 yuna 会话 id 查询空结果；不新增功能。

## 6. 后续任务拆分建议

| 拆分 | 内容 | 归属 |
| --- | --- | --- |
| D3-a | yuna 轮次接入 `AiTurnTrace` + `traceContext`（方案 A 主进程改造） | main / `ide/chat` |
| D3-b | profiler / 事件读取路由（仅方案 B 需要） | main / `nodeServer` |
| D3-c | TraceSettings 视图切换 + 空态/「待补」标注 + 单测（页面当前无既有测试） | renderer / TraceSettings |
| D3-d | 回归：旧 `agentSession` trace 不退化 + yuna 轮次 span 可查 + 关闭开关后零 span | QA |

## 7. 保留清单确认

本次核对**未改动** `observability/**`（含 `AiTurnTrace`、`NodeTraceService`、`TraceStorageService`）与 `nodeServer` 路由，符合「不改旧 observability 底座」约束。

## 8. 本次校验记录

| 校验 | 命令 | 结果 |
| --- | --- | --- |
| Jest | `pnpm exec jest src/renderer/src/features/ai/pages/TraceSettings --runInBand --passWithNoTests` | `No tests found, exiting with code 0`（该页无既有测试） |
| ESLint | `pnpm exec eslint --ext .ts --ext .tsx "src/renderer/src/features/ai/pages/TraceSettings/"` | 退出码 0，0 报错 |
| 类型检查 | `pnpm exec tsgo --noEmit -p tsconfig.renderer.json` | 退出码 0（无输出） |
| 变更面 | `git status --porcelain` | 仅新增本报告（未改源码） |

> 注：`pnpm exec eslint <dir> --ext .ts,.tsx` 在本机 ESLint 8.57 下报 “No files matching the pattern”，改用「目录带尾斜杠 + 分写 `--ext`」可正常执行；该差异不影响结论。

## 9. 最终结论（旧 Trace 下线）

- **旧 Trace 已下线**：设置页「链路追踪」Tab、Trace 调试卡片、span 树/明细/presenters、轮询 Hook、渲染侧 Trace API，以及仅供该页面使用的 `systemGlobalControl/trace/*` 路由与 handler 均已移除。
- **IDE 无对等实现**：yuna ide 当前不产生 OTel span，也不提供 `traceId` 查询、span 树、HTTP/工具明细与 payload 读取能力，无法承接旧 Trace 页面语义。
- **D3 取消**：原计划的 D3-a/D3-b/D3-c/D3-d（IDE 轮次接入 `AiTurnTrace`、profiler 路由、TraceSettings 视图切换、旧 Trace 回归）整体取消，不再等待对等数据源。
- **保留项**：`observability/**` 共享底座（`NodeTraceService`、`TraceStorageService`、`AiTurnTrace` 等）及其在 dsh / claudeCode / openclaw 链路中的使用保持不变；AIKK、联网搜索、文档处理页签与数据源继续保留。
- **后续约束**：旧 Trace 不再作为产品能力恢复；如后续需要链路观测，应基于 IDE 现有运行时剖析/用量数据重新设计，而不是复用本次下线的查询键与视图。
