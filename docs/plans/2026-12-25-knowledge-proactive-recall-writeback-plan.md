# 知识库主动召回与回写提取实现计划

- 设计依据：`docs/plans/2026-12-25-knowledge-proactive-recall-writeback-design.md`
- 技术栈：TypeScript + Electron 主进程（nodeServer POST 路由/现有知识库存储）+ React/antd/styled-components 渲染层 + Jest
- 约束：核心纯逻辑与主进程新增/改动的核心文件必须配套 jest；文件 ≤250 行；函数/变量中文注释；不引入 `any`、不硬编码颜色/字号/字重；不破坏缓存不变量（system 只进 `project` 桶、自动召回并入 `prep.turnContextBlocks` 后进入 `onModelUserMessage`、回写不进主对话上下文、`knowledge` 工具描述静态稳定）；所有改动文件交付前集中跑 `lint:changed`、`typecheck`、`rules:check`。
- 执行方式：按任务顺序推进；每个任务包含实现 + 对应单测，核心任务完成后运行目标 jest。

## 文件分工

| 任务 | 文件 | 职责 |
| --- | --- | --- |
| T1 设置面 | `ide/settings/defaultSettingsCatalogCore.ts`、`knowledge/knowledgeRecallCore.ts` 设置解析 | 注册 `knowledge.*` 5 个设置键与归一 |
| T2 召回纯函数 | `knowledge/knowledgeRecallCore.ts` + `__tests__/knowledgeRecallCore.test.ts` | 设置归一、query 门槛、库匹配打分、分数归一、命中筛选、catalog/auto-recall 文本与预算 |
| T3 句柄 | `knowledge/knowledgeHandleCodec.ts` + 测试 | HMAC `k1` 句柄签发/校验、会话绑定、篡改/过期提示 |
| T4 存储扩展 | `nodeServer/store/ai/knowledge.ts`、`nodeServer/consts`? (`src/main/consts/index.ts`)、`nodeServer/types/ai/knowledgeType.ts` | 新表创建与 CRUD、模型新字段、级联删除、知识项版本/候选/任务表 |
| T5 挂载服务 | `knowledge/knowledgeMountService.ts` + 测试 | 路径规范化、项目→会话覆盖/禁用、显式 @ 临时合并、挂载校验/CRUD |
| T6 工具入口 | `knowledge/knowledgeToolEntry.ts`、`knowledge/knowledgeToolOperations.ts`、`knowledge/knowledgeSearchOpsCore.ts` + 测试、`ide/chat/ideToolLoadModeCore.ts` | 静态 `knowledge` schema、list/describe/call、5 操作与范围限权、essential 档位 |
| T7 召回编排 | `knowledge/knowledgeRecallService.ts` + 测试 | 地图文本加载、逐库并发检索（≤4）、fail-open、阈值/预算、格式化入上下文 |
| T8 对话接线 | `ide/chat/ideChatService.ts`、`ide/chat/knowledgeContextCore.ts`、相关测试 | buildIdeSystemPrompt 注入地图（project 桶）、buildIdeToolSet 替换工具集并传 knowledgeScope、轮次上下文并入自动召回、文档块句柄 |
| T9 回写核心 | `knowledge/knowledgeWritebackCore.ts` + 测试、`knowledge/knowledgeWritebackModel.ts` | 提取提示、JSON 输出校验、敏感拒绝、策略/置信度判定、去重、冲突判定、结果摘要、模型路由解析与独立调用 |
| T10 回写服务 | `knowledge/knowledgeWritebackService.ts` + 测试 | outbox 入队/认领/租约/退避重试、worker、候选创建、create/append/revise 应用、版本记录、审核、手动重试 |
| T11 接口与事件 | nodeServer 路由 handlers + `router/ai/basics.ts` + `consts/router.ts`、`chatRpc.ts` 入队、写入状态事件 | 挂载/候选/任务 POST 接口；回答落库后入队；状态推送 |
| T12 渲染层 | `apis/knowledgeMount.ts`、`apis/knowledgeWriteback.ts`、`components/settings/knowledge/mountRecall/*`、`KnowledgeSettingsPanel.tsx`、`SettingsPageContent.tsx`、回答状态行组件、主题 CSS | 「挂载与召回」弹窗（挂载/召回设置/回写策略/待审核与任务）、回答下状态行 |
| T13 校验与验收 | 目标 jest、`lint:changed`、`typecheck`、`rules:check`、`pnpm run start:debug:ide` 实机正反向 | 全量验收记录、清理临时实例/数据 |

## 任务细则

### T1 设置面

- 在 `CORE_SETTINGS` 注册：`knowledge.autoRecallLimit`（number, 默认 3，0–10 取整）、`knowledge.autoRecallMinScore`（number, 默认 0.2，0–1）、`knowledge.recallMaxChars`（number, 默认 5000，500–20000 取整）、`knowledge.writebackPolicy`（enum: conservative/proactive，默认 conservative）、`knowledge.writebackModelMode`（enum: base-first/session-only，默认 base-first）。
- `resolveKnowledgeRecallSettings(raw)` 读取根快照平铺键 `'knowledge.autoRecallLimit'` 等，缺失/非法回退默认，越界钳制。
- 验证：新增/更新 `defaultSettingsCatalogCore.test.ts` 相关断言（或新测试文件导入 `registerCoreSettings` + `lookupSetting`）。

### T2 召回纯函数（`knowledgeRecallCore.ts`）

导出：
- `KNOWLEDGE_RECALL_DEFAULTS`、`KNOWLEDGE_QUERY_MAX_CHARS=6000`、`KNOWLEDGE_CATALOG_MAX_CHARS=6000`、`KNOWLEDGE_SNIPPET_MAX_CHARS=600`
- `resolveKnowledgeRecallSettings(raw?: Record<string, unknown>): KnowledgeRecallSettings`
- `shouldAutoRecall(query: string): boolean`（trim 后长度≥2 且非常规问候）
- `scoreMountedBases(query, mounts, limit=5): KnowledgeBaseMatch[]`（name 5 / description 3；中文 bigram 与字母数字 token；`general-purpose` 0.15 兜底；排序稳定）
- `normalizeAutoRecallScores(candidates)` 与 `selectAutoRecallHits(candidates, limit, minScore)`：relevance 直接 clamp[0,1]；ranking 按本批 ranking 命中的最大原始分归一（max<=0 → 0）；过滤非有限、阈值、按 `(baseId,itemId,chunkId)` 去重取最高、归一降序+键升序、截断 limit（0–10）
- `formatMountCatalog(mounts, maxChars): string`（排序稳定、协议文本、每库行截断 500 描述、超限剩余提示、整体 ≤ maxChars）
- `formatAutomaticRecall(hits, maxChars): string`（头部说明、每条 3 行 + 句柄 + 片段预览 ≤600 字符、整体 ≤ maxChars）
- 测试覆盖上述每条规则与预算边界。

### T3 句柄（`knowledgeHandleCodec.ts`）

- `class KnowledgeHandleCodec`（构造可选 `Buffer` 密钥，长度<32 抛错；默认 randomBytes(32)）
- `sign(sessionId, knowledgeBaseId, itemId): string` → `k1.<payload_b64url>.<sig_b64url>`
- `verify(handle, sessionId): { ok: true; payload } | { ok: false; code; message }`，codes：`REFERENCE_FORMAT_INVALID` / `REFERENCE_SIGNATURE_MISMATCH` / `REFERENCE_SESSION_MISMATCH` / `REFERENCE_PAYLOAD_INVALID`；中文错误信息提示重新检索。
- `getKnowledgeHandleCodec()` 进程单例（供 `knowledgeContextCore` 与工具共享）。
- 测试：往返、跨会话拒绝、篡改载荷/签名、坏格式、不同密钥（重启）拒绝。

### T4 存储扩展（`AIKnowledgeStore` / 类型 / 枚举）

- `src/main/consts/index.ts` 的 `StoreStorageKey` 增加：`AIKnowledgeMountStore`、`AIKnowledgeWritebackJobStore`、`AIKnowledgeWritebackCandidateStore`、`AIKnowledgeItemVersionStore`。
- `AIKnowledgeModel` 增加 `extractionInstructions?`、`writebackProvider?`、`writebackModel?`、`writebackPolicy?`；扩展 `CreateKnowledgeData` 对应可选字段；`knowledge.ts` 建表回调与 `columns` 迁移补齐新列（`extractionInstructions` text 默认 ''；`writebackProvider`/`writebackModel` nullable；`writebackPolicy` nullable）。
- 四张新表（列见设计 §5.2–5.5）：建表 + 必需索引/唯一键；`deleteKnowledge` 级联删除挂载；提供方法：
  - mounts: `listKnowledgeMounts()`, `saveKnowledgeMount(row)`, `deleteKnowledgeMount(id)`
  - jobs: `createWritebackJob(row)`, `getWritebackJobByTurn(threadId, assistantMessageId)`, `getWritebackJob(id)`, `claimDueWritebackJobs(now, leaseMs, limit)`, `updateWritebackJob(id, patch)`, `listWritebackJobs(filter)`
  - candidates: `createWritebackCandidate(row)`, `getWritebackCandidate(id)`, `listWritebackCandidates(filter)`（按状态/baseId 倒序分页）, `updateWritebackCandidate(id, patch)`, `candidateDedupeExists(jobId, dedupeKey)`, `listCandidatesByJob(jobId)`
  - versions: `getLatestItemVersion(itemId)`, `createItemVersion(row)`, `listItemVersions(itemId)`
- 注意 ListModel 的 `create` 机制与现有 `querySql/insertSql/updateSql/deleteSql` 用法一致；新表主键使用文本 `id`。
- 测试：可 mock querySql? 或使用 fakeKnowledgeDb 范式；核心服务测试会 mock store。存储层新增方法至少以小型 fake 或集成测试覆盖基本 CRUD/唯一约束（如 server 测试环境允许真实内存库）。

### T5 挂载服务（`knowledgeMountService.ts`）

- 类型 `KnowledgeMountTargetKind`、`KnowledgeWriteMode`、`KnowledgeWritebackPolicy`、`AIKnowledgeMount`、`EffectiveKnowledgeMount`（含 `source: 'project'|'session'|'explicit'`）。
- 纯函数 `normalizeProjectPath(raw)`、`projectPathKey(p)`、`normalizeMountDraft(input)`（校验）、`resolveEffectiveMountsCore(input)`。
- 服务函数（依赖 `AIKnowledgeStore`）：`listMounts()`、`saveMount(input)`、`deleteMount(id)`、`resolveEffectiveMounts({threadId, workspaceRoot, explicitBaseIds})`（读库与挂载后调用 core）。
- 规则：库不存在或 `status==='failed'` 忽略；项目行 `enabled=true` 生效；会话行覆盖同库（`enabled=false` 阻断继承）；显式 base 库若未挂载/被禁用 → 临时 `source='explicit'`、`enabled=true`、`recallEnabled=true`、`writeMode='none'`；若已有挂载则 `recallEnabled` 强制 true。
- 测试：覆盖所有规则 + Windows/POSIX 路径归一与大小写比较。

### T6 工具入口与操作

- `ideToolLoadModeCore.ts`：`ESSENTIAL_TOOL_NAMES` 增加 `knowledge: true`；测试同步。
- `knowledgeToolEntry.ts`：引导描述常量；Schema（手写 JSON Schema 或 zod → 需与 AI SDK 的 `aiTool` 兼容：参考 `createKb*` 用 `z.object` + `tool()`。入口 schema 用 zod：`action: z.enum(['list','describe','call'])`、`tool: z.string().optional()`、`arguments: z.record(z.unknown()).optional()`；execute 内部校验说明）。`createKnowledgeToolEntry(deps)` 接收操作依赖与 `getScope: () => KnowledgeTurnScope`；返回 ToolEntry/aiTool（与 `getIdeKnowledgeBaseToolSet` 返回形态一致，供 `set` 注入）。
- `knowledgeToolOperations.ts`：5 个操作实现与统一错误文本；依赖 store/services/codec/scope 解析；搜索用 `EmbeddingService` + `KnowledgeSearchService`；对不支持向量时走 keyword；生成每个结果 handle；`knowledge_base_search` 复用 `scoreMountedBases`；`knowledge_read` 验证句柄并重查有效挂载 + 分页读取 item chunks（复用 `KnowledgeReadTool` 逻辑并改造）；`knowledge_grep`/`knowledge_tree` 复用 `KnowledgeSearchService.grepConcept`/树构建逻辑（参考 `KnowledgeListTool.buildTreeFromItems`、`KnowledgeSearchTool` grep）。
- 测试：mock store/services；验证 list/describe/call 路由与参数错误、未挂载库拒绝、显式 @ 临时库放行、句柄往返读取/跨会话拒绝、grep/tree 正确结果。

### T7 召回编排（`knowledgeRecallService.ts`）

- `buildKnowledgeMountCatalogForTurn({threadId, workspaceRoot})`：resolveEffectiveMounts 后只取持久挂载（排除 `source==='explicit'`）且 `recallEnabled` → `formatMountCatalog(..., Math.min(recallMaxChars, 6000))`；任何异常返回 ''（fail-open）。
- `buildAutoRecallForTurn({threadId, workspaceRoot, explicitBaseIds?, rawUserText})`：设置 limit=0 或 `shouldAutoRecall` false → ''；对 effective 中 `recallEnabled` 的库并发（≤4，自实现 mapConcurrent 小函数）逐库搜索：`topK=Math.min(limit*3,20)`、生成 queryVector（库模式 hybrid/vector 且配 embeddingModelId 时调 `EmbeddingService.generateEmbedding`）、`KnowledgeSearchService.search`；每库 catch；汇总候选 → `selectAutoRecallHits` → 为命中生成 handle 与 snippet → `formatAutomaticRecall`；异常整体 catch 返回 ''。候选需带 context（库名/item名/路径）用于格式化。
- 测试：mock mountService/search/embedding/handle codec；验证 limit/阈值/预算/fail-open/并发不超过4/跳过问候等（部分在 core 测）。

### T8 对话接线

- `knowledgeContextCore.ts`：文案与句柄注入更新（`buildKnowledgeBaseSection` 指向 `knowledge_search`/`knowledge_read` 操作；`buildKnowledgeDocumentSection` 生成句柄；为测试可注入 codec 或使用进程单例）；更新既有测试。
- `ideChatService.ts`：
  - `getIdeKnowledgeBaseToolSet` 改为构建 `knowledge` 入口（需要运行时 scope 解析：按 threadId 存当前轮 scope 表；在 `runIdeChatTurn` 装配前设置，结束清理，子代理读取同一 threadId 时回退 `{}`）。
  - `buildIdeToolSet` 无签名变化若用 scope 表；若改动签名保持可选参数兼容所有调用方。
  - `buildIdeSystemPrompt` 增加异步获取挂载库地图（用 `threadId/workspaceRoot`），`pushProject('knowledgeMountCatalog', text)`；注意 buildIdeSystemPrompt 调用方传了 threadId/workspaceRoot 已存在。
  - 轮次上下文装配处（`buildKnowledgeBaseSection` 同段）：解析 `effective` 挂载 + 显式 bases；调用 `buildAutoRecallForTurn`，结果 push 到 `prep.turnContextBlocks`（位置在知识库块之后）；确保进入 `turnContextSection` → `onModelUserMessage`。
  - 处理权限：本轮有效挂载供 `knowledge` 工具操作使用（scope 表保存 threadId → {workspaceRoot, explicitBaseIds, explicitItemIds}）。
  - 既有 `buildKnowledgeBaseSection`/`buildKnowledgeDocumentSection` 仍按显式选择工作。
- 契约测试：ideChatService 源文本断言（pushProject('knowledgeMountCatalog'）、buildAutoRecall、tool set）；`ideToolLoadModeCore.test.ts`；`knowledgeContextCore.test.ts`。

### T9 回写核心与模型

- `knowledgeWritebackCore.ts`（纯函数）：
  - 常量：退避 `[5000,15000,60000,180000]`、MAX_ATTEMPTS=5、LEASE_MS=15*60*1000、minConfidence conservative 0.85 / proactive 0.7、字段长度上限。
  - `resolveExtractionRoute({mode, base, turn})`：session-only → turn route；base-first → 库成对专用字段优先，否则 turn route。
  - `buildExtractionSystemPrompt()`、`buildExtractionUserPrompt({userText, assistantText, bases, relatedSnippets})`。
  - `parseExtractionOutput(raw)`：严格 JSON 解析（去除可能的 ```json 围栏后 JSON.parse），校验 `candidates` 数组；返回 `{ok, candidates}` 或 `{ok:false, error}`。
  - `validateCandidate(candidate, ctx)`：字段/长度/置信度/baseIds 合法；敏感模式检测 `containsSensitiveContent(text)`；动作合法；返回合法候选或拒绝原因。
  - `decideCandidateDisposition({writeMode, policy, confidence, action, conflict})` → `'direct' | 'candidate' | 'skip'`。
  - `makeDedupeKey`、`computeContentHash`、`isUniqueAnchor(body, oldText)`、`applyAppend(body, markdown)`、`applyRevise(body, oldText, markdown)`（纯函数返回新正文）、`appendSummary`。
  - 测试全量覆盖。
- `knowledgeWritebackModel.ts`：解析 route（provider/model 存在性）并调用现有模型工厂完成非流式文本生成。需查现有可用 API（如 `core/modelFactory.ts` 导出的 `generateTextForFeature`/`resolveModel` 或 memory extraction 的调用范式）；失败抛错；返回文本。输出 token 限制与超限低推理重试一次（如现有接口支持）。

### T10 回写服务（`knowledgeWritebackService.ts` + 拆分子模块以 ≤250 行）

- 入队 `enqueueTurnWriteback({threadId, assistantMessageId, userMessageId, userText, assistantText, provider, modelId})`：检查可写挂载存在 + 唯一键 + 创建 job + 调度 worker（fire-and-forget）。
- Worker：`processDueJobs()` 认领→执行；`runJob(job)`：重解析可写挂载→路由分组→构建相关片段（`KnowledgeSearchService` 按库查已有 note 项，失败继续？模型相关片段可不影响主流程，失败则空）→调用模型→解析/校验/去重→策略应用→写候选/写库→更新 job 状态和结果→推事件。
- 持久化写入适配：`applyCandidate(candidate, edited?)`：
  - create：`addItems({baseId, source:'note', name: title, noteContent: markdown, idempotencyKey})`；写版本 v1；记录 candidate/appliedItemId。
  - append/revise：读 note item 快照正文与版本/哈希；校验 expected version/hash 与 anchor；原子写文件（`fs.writeFileSync(tmp)` + `fs.renameSync`）；写版本行；`jobManager.enqueueJob('reindex-item', baseId, itemId)`（查签名）。
  - 冲突/版本不符/非 note → 抛 ConflictError 由调用方转 pending candidate。
- 审核 `reviewCandidate({id, decision, edited})`；手动重试 `retryJob(id)`。
- 事件：`emitKnowledgeWritebackUpdate(threadId, assistantMessageId)`? 需要复用现有推送通道：先查 `pushIdeChatEvent` 导出/用法与渲染层事件接收位置；决定最小改造：在 `chatRpc`/`ideChatService` 可导入的 pubsub 事件推送工具，扩展事件 type 并加渲染层订阅。实现时再探明。
- 测试：mock store/jobManager/workflow/model/fs（或在 tmpdir 用真实 fs + mock store）覆盖入队幂等、worker 重试预算/退避/租约恢复、direct create/append/revise、audit 候选、conflict 不覆盖、审核通过/拒绝/失败、每库路由、敏感拒绝。

### T11 接口与 chatRpc 入队

- 路由枚举/注册/handlers（见设计 §12）：mount list/save/delete、candidate list/review、job list/retry；handler 用 `LogicFuncProps` 风格并做入参校验。
- `chatRpc.ts`：`onFinish` 在助手消息落库并更新 `next.messages[threadId]` 之后，取末条用户消息文本 + 助手最终文本 + 解析模型（`modelId`/provider）调用 `enqueueTurnWriteback`（try/catch 仅日志，不阻断收尾）；向 job 写入 provider/model。
- 测试：handler 入参校验/错误映射；chatRpc 变更若可测走契约断言/现有测试。

### T12 渲染层

- `apis/knowledgeMount.ts` / `apis/knowledgeWriteback.ts`：复用现有 nodeServer 请求 hook 范式（查看 `apis/knowledgeBase.ts` 实现方式）。
- `KnowledgeSettingsPanel.tsx` 增加「挂载与召回」按钮与 `<KnowledgeMountRecallModal open ... threadId workspaceRoot onClose />`；`SettingsPageContent` 传递 threadId/workspaceRoot 给 `KnowledgeSettingsPanel`。
- `mountRecall/` 组件（每文件单组件 ≤250 行）：
  - `KnowledgeMountRecallModal.tsx`：Tabs（挂载管理 / 召回设置 / 回写策略 / 待审核与任务）。
  - `MountListPanel.tsx` + `MountFormModal.tsx`（新增/编辑挂载：targetKind、当前项目/手输路径、当前会话/手输 threadId、知识库 Select、启用/召回/写模式、extractionInstructions；loading/禁用）。
  - `RecallSettingsPanel.tsx`（3 个数值字段 + 保存 loading）。
  - `WritebackSettingsPanel.tsx`（2 个 Select + 保存）。
  - `WritebackReviewPanel.tsx` + `CandidateEditModal.tsx` + `WritebackJobList.tsx`（候选列表状态切换、预览/差异、通过/编辑后通过/拒绝、任务列表与重试按钮；loading/禁用）。
  - hooks：`useKnowledgeMounts.ts`、`useKnowledgeWritebackAdmin.ts`、`useKnowledgeRecallSettings.ts`（读设置用现有 settings snapshot API——查 `SettingsPage`/general 设置保存方式；若现有 hook 缺失，用 `/api/agent/settings` 或查阅 useSettings 保存键）。
- 回答下方状态行：`KnowledgeWritebackStatus.tsx` + `useKnowledgeWritebackStatus.ts`；查渲染层消息组件/事件订阅位置；状态事件新增通道路由。
- 样式：追加到 `src/renderer/packages/ide/src/features/yuna/styles/index.css` 或 agent-chat `styles/index.css`（按现有设置面板样式所在文件选择），只使用共享类与 `--void-*`；避免内联样式/硬编码颜色。表单选择行（checkbox/switch 横排）按 AGENTS.md 规则。按钮统一 icon+title 或沿用面板已有文字按钮样式；操作按钮 loading。
- 新增组件测试（若现有测试范式允许）验证保存/审核按钮 loading 禁用与参数。

### T13 校验与实机验收

- 按顺序串行执行：目标 jest → `pnpm run lint:changed` → `pnpm run typecheck`（或改动文件相关）→ `pnpm run rules:check`；修复所有报错。
- 检查新文件行数 ≤250、无 any、无 eslint 禁用注释（除非既有特例）、中文注释齐全、无参考项目名称/溯源词。
- 实机：确认无其他并行调试实例后，在当前工作区执行 `pnpm run start:debug:ide`（独立端口/userData），按设计 §15.2 逐项验证正向召回、未挂载负向、参数生效、旧 @ 链路、回写 direct/audit/冲突/模型路由、缓存字节稳定、UI 明暗主题；记录结果并清理实例与测试数据。

## 实机验收记录（2026-12-26）

环境：当前工作区 dev 渲染产物（PORT=5391、CDP=9523、Inspector=9530、隔离 `YUNA_DEBUG_USER_DATA`、隔离 `YUNA_DEBUG_PROGRAM_DATA_NAME`，真实模型 deepseek-v4.1-flash 经已配置 996ai 网关）。因 IDE 专属调试（`YUNA_DEBUG_STARTUP=ide`）按设计跳过主窗口知识库恢复与 `JobManager` 启动，验收改用全量 dev 主进程（携带 `.yuna-workspace` 打开 IDE 窗口）并保持端口/ProgramData/userData 隔离；验收后已停止进程树、释放端口并删除隔离 userData/ProgramData/测试工作区/临时脚本与截图。

| 验收项 | 结果与证据 |
| --- | --- |
| 挂载管理与设置 UI | 设置→知识库面板展示已建知识库；「挂载与召回」弹窗四个页签（挂载管理/召回设置/回写策略/待审核与任务）渲染正常；通过 UI 新增挂载并保存（API 回读 1 条挂载），通过 UI 删除挂载（挂载数回读 0）；召回设置 UI 将自动召回条数改为 0 并保存（设置接口回读 `autoRecallLimit:0`）。 |
| 正向主动召回（未 @ 选择） | 挂载后新对话直接提问「Yuna 知识库暗号是什么？生产环境统一监听哪个端口？」；持久化 `modelContentByMessage` 出现 `[Automatically retrieved knowledge for the current user request]` 片段（含 `handle=k1.…`）；模型仅调用一次 `knowledge(action=call, tool=knowledge_read, arguments={handle})` 读完文档并正确回答 `极光海豚-7291` / `3081`。 |
| 挂载库地图 + 统一工具链（关闭自动召回） | 保持挂载并把 `autoRecallLimit=0` 后新对话问回滚口令；用户消息内容无召回块（`len=360`, `hasRecall=false`），模型按目录引导依次调用 `knowledge(list)` → `knowledge(call, knowledge_base_search)` → `knowledge(describe, knowledge_search)` → `knowledge(call, knowledge_search)` → `knowledge(describe, knowledge_read)` → `knowledge(call, knowledge_read)`，正确回答文档后半段口令「琥珀猫头鹰-5502」。 |
| 未挂载严格负向 | 删除挂载后新对话问同一知识问题；用户消息无召回块（`len=377`, `hasRecall=false`），无任何 knowledge 工具调用，模型明确回答「目前都不知道……不会猜测」，未泄露暗号/端口。 |
| 回写提取与冲突保护（审核写入挂载） | 首轮普通问答任务完成且无候选（0 写入）；第二轮用户明确要求记住长期发布规范，后台独立调用 deepseek-v4.1-flash 完成一次提取，生成 1 条 `pending` 冲突候选（目标为人工文件类 deploy-guide.md，审核说明「目标知识项不是 AI 沉淀的 note 知识项，不能自动改写」），未修改任何知识项/文件；回答下方状态行显示「知识库回写 · 待审核 1」，点击打开「待审核与任务」页签正确展示候选、理由、置信度 88%、审核说明与任务记录。 |
| 审核拒绝 UI | 在待审核页签点击「拒绝」，候选状态变为 rejected、待审核 0、拒绝列表 1，UI 刷新为「暂无待审核候选」。 |
| 对话缓存保护 | 自动召回块经 `prep.turnContextBlocks` 写入并随 `onModelUserMessage` 落入 `modelContentByMessage`（首轮 len=1275 `hasRecall=true`，第二轮 len=2268 `hasRecall=true`），下轮回放字节包含同一块；无选库/未挂载与 `autoRecallLimit=0` 轮次消息不含召回块；挂载库地图仅进入 `project` 桶并参与基座指纹。 |
| UI 明暗主题 | 挂载管理弹窗在亮色与暗色（`data-color-scheme=dark`）下截图核对：弹性行、标签、图标按钮与新增按钮可读，无文字重叠/空白块；暗色下 `--void-*` 令牌生效（行背景 `rgb(21,28,34)`、文字 `rgb(243,247,248)`）。 |
| 自动化检查 | 知识库目录 Jest 18 套件 130 用例全部通过（含回写队列/worker/审核/提取/设置写入）；`pnpm run lint:changed`、`pnpm run typecheck:changed`、`pnpm run rules:check` 均通过。 |

未在实机逐项走到的边界（由对应单元测试覆盖）：直接写入模式自动新建 note 项与 append/revise 版本更新、每库专用回写模型真实调用与 `session-only` 切换、旧 `@`/`+` 选择在真实 UI 的手动点击链路、任务耗尽 5 次重试的真实时间退避（已用 mock 时序测试验证）。
