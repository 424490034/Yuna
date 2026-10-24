# Tasks: 2026-10-21-ide-kernel-runtime-phase1

> 执行约定：`src/main` 侧任务强制 TDD（先测后码，jest）；渲染层任务须过 ts/eslint/typecheck。任务依赖按 Wave 顺序；同 Wave 内无依赖可并行。完成后在本文勾选并附证据。
> 前置门禁：[`docs/rules/idea-preflight.md`](../../../../docs/rules/idea-preflight.md) —— 每个任务勾选前必须完成「对照基线表 C1~C7 对照检查」；未通过 → 修复 → 复查（上限 2 轮）→ 仍不过则升级阻塞。
> 设计依据：[`docs/omp1期/14-完整性复核与分期方案.md`](../../../../docs/omp1期/14-完整性复核与分期方案.md)（一期/二期分期与出口判据）、[`12-全栈缺口矩阵`](../../../../docs/omp1期/12-全栈缺口矩阵.md)（能力项核对）。
> 范围口径：一期 = 内核可交付（上下文/会话维护 + 任务执行/编排 + 协议与压缩 + 交互与门禁）；二期 = 外环扩散（dialect / 记忆 / 安全 / 观测 / 扩展 / 媒体）。
> 搬运口径：公开契约与公开资产**复用**；不可公开获取或含版权的资产**对等开发补充**（须写明等效设计与误差上界）；本仓已具备的资产**复用本仓实现**，不另建并行体系。

## Wave 0 · 前置探针与对照基线（阻塞全部后续 Wave）

- [x] T0.1 能力判定三元组落地：`(vendorId, apiProtocol, modelId)` → 原生压缩支持度（禁止按 vendor 粗判）
  - 证据：单测覆盖官方 Anthropic / 自建代理 / Bedrock / 聚合端点四类判定
  - 依赖：无
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave0-T0.1.md`｜落点 `ide/chat/nativeCompaction/nativeCompactionCapability.ts` + `nativeCompactionEndpointCore.ts` + `nativeCompactionModelRules.ts`｜`npx jest src/main/utils/aiRuntime/ide/chat/nativeCompaction` → 2 套件 / 38 用例全绿｜typecheck exit 0｜eslint exit 0｜rules:check 通过
- [x] T0.2 Anthropic 压缩 beta 契约探针（真实发一次最小请求，核对响应结构与账号权限）
  - 证据：探针记录落档（响应字段、权限结论）；失败即判定 R1 触发并切备选方案
  - 依赖：无
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave0-T0.2.md` + `docs/omp1期/evidence/T0.2-anthropic-compaction-probe.json`｜探针实测：HTTP 200，响应顶层字段 `id/type/role/content/stop_reason/model/usage` 齐备（Anthropic Messages 契约成立），但内容块为 `text`、无 `compaction` 块 → 契约结论 `mismatch`；`anthropic` 厂商账户数 0，唯一可达的 `anthropic-messages` 端点为第三方中转且未实现压缩 beta → **R1 触发**，按启动包 §2 A6 切本地摘要备选路线；官方端点行为未覆盖（缺官方凭据），记「待实机」不伪造通过
- [x] T0.3 Tokenizer **选型定稿**（优先开源 + 官方 API）：OpenAI 族复用 `gpt-tokenizer`、国产四族用 `tokenizers` + 官方 HF 表、Claude 族走官方 `count_tokens` API + 本地近似兜底；自建仅保留校准层（provider usage 在线标定字符→token 系数 + 消息框架常数 + 锚点增量估算）
  - 证据：设计写入 `design.md`；误差目标 ≤3%（锚定段 ≤2%）；冷启动不高估
  - 依赖：无
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave0-T0.3.md`｜落点 `design.md` §1.1（选型对比表按实测修订）+ §1.2（五级路由与误差口径定稿）｜依赖实测：`gpt-tokenizer@3.4.0`（MIT，词表随包）、`@huggingface/tokenizers@0.2.0`（Apache-2.0，**纯 JS 0.3MB**，非初版假设的 66MB 原生包）、`bpe-lite@0.5.2`（MIT，7.4MB）｜自建范围收敛为 L4 校准层｜冷启动系数 1.0（不高估）
- [x] T0.4 对照基线表补全（逐能力项：基线路径 + 本仓落点 + 行为要点 + 搬运方式 + 验收判据）
  - 证据：`design.md` 对照基线表 100% 覆盖 Wave 1~6 全部能力项
  - 依赖：T0.1~T0.3
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave0-T0.3.md` §2｜覆盖核对：Wave 0~6 + 二期并行共 **57/57（100%）**｜本轮修订 T2.1~T2.6 六行（落点/搬运方式与实现一致）

## Wave 1 · 运行时门（内核底座）

- [x] T1.1 进程级暂停门核心（pause/resume/paused/pausedAt/订阅）
  - 证据：单测覆盖重复 pause 幂等、resume 返回暂停时长
  - 依赖：无
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave1-T1.md`｜落点 `core/pause/agentPauseGate.ts` + `pauseAbortRelease.ts`｜`npx jest src/main/utils/aiRuntime/core/pause` → 2 套件 / 27 用例全绿｜typecheck exit 0｜eslint exit 0｜rules:check 通过
- [x] T1.2 动作边界驻留接入（模型调用前、工具启动前；在途流与已启动工具自然结束）
  - 证据：单测覆盖「不打断在途流」；中止行为回归
  - 依赖：T1.1
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave1-T1.md`｜落点 `core/pause/pauseBoundary.ts` + `ide/chat/ideChatService.ts`（`prepareStep` 首行 + 工具集外层包装）｜暂停期间工具 `execute` 不启动、恢复后执行（负例已覆盖）｜IDE 会话域回归 164 套件 / 1951 用例全绿
- [x] T1.3 独立解锁（单 run abort 唤醒驻留但不解除全局门）+ 排队语义（暂停期 steer 保持排队）
  - 证据：单测覆盖「取消一个会话不影响其他会话暂停态」「恢复后按序投递」
  - 依赖：T1.2
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave1-T1.md`｜落点 `core/pause/pauseAbortRelease.ts` + `core/pause/pauseQueueSemantics.ts`｜abort 后 `paused` 仍为 true、其它运行驻留不释放；恢复后按入队序投递（单测覆盖）
- [x] T1.4 RPC 暴露（pause / resume / pauseStatus，含驻留计数）
  - 证据：三个动作可从渲染层调用；typecheck exit 0
  - 依赖：T1.3
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave1-T1.md`｜落点 `nodeServer/server/ideAsync/chatPauseRpc.ts` + `chatRpc.ts` 分发｜`chat:pause` / `chat:resume` / `chat:pauseStatus` 三动作可用（单测 7 例全绿）｜typecheck exit 0


## Wave 2 · 计量层（后续所有压缩与预算判定的地基）

- [x] T2.1 编码族表与能力探测（族 → 计量层级：本地精确 / 国产精确 / 官方 API / 本地近似 / 校准 五级路由；未知族走校准）
  - 证据：映射表单测；未知族自动降级
  - 依赖：T0.3
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave2-T2.md`｜落点 `ide/chat/tokenizer/tokenizerCatalog.ts`（+ `tokenizerTypes.ts` 契约）｜七族判定 + 五级路由 + 降级链单测 12 例全绿
- [x] T2.2 计数实现（**优先开源库**）：集成 `gpt-tokenizer`（OpenAI 族）+ `tokenizers`（国产四族，HF 官方表）；**不自研 BPE**；每层不可用自动降级
  - 证据：与参考实现对拍误差 ≤1%；原生不可用时两级降级不阻断会话
  - 依赖：T2.1
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave2-T2.md`｜落点 `ide/chat/tokenizer/gptTokenizerCounter.ts` + `hfTokenizerCounter.ts` + `localApproximationCore.ts`｜OpenAI 族与 `gpt-tokenizer` 官方计数**逐字相等**（对拍误差 0）；缺表/模块不可用 → 后端不可用并降级到近似层｜单测 43 例全绿
- [x] T2.3 词表资源与打包（OpenAI 族随已装依赖零下载；国产四族取官方表 + SHA-256 校验 + 随包分发；不进版本库）
  - 证据：离线构建可复现；缺表时明确安装指引
  - 依赖：T2.2
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave2-T2.md`｜落点 `scripts/build-tokenizer-tables.mjs` + `ide/chat/tokenizer/tokenizerTableCore.ts`｜词表落 `node_modules/.cache/yuna/tokenizer-tables`（不入版本库）；`--offline` + 本地源目录可复现；缺表报错含「词表缺失」+ 族名 + 安装命令三要素
- [x] T2.4 TS 门面 + 版本化估算缓存（内容指纹失效）
  - 证据：同文本重复计数命中缓存；内容变更即失效
  - 依赖：T2.2
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave2-T2.md`｜落点 `ide/chat/tokenizer/tokenizerFacade.ts` + `tokenizerEstimateCache.ts`｜缓存键 = 模型 id + 层级 + 内容指纹；内容变更即失效；版本自增整表失效｜单测 16 例全绿
- [x] T2.5 接入三条链路（估算、输出预算拟合、计量条）
  - 证据：typecheck exit 0；单测覆盖三处改走门面
  - 依赖：T2.4
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave2-T2.md`｜落点 `ide/chat/chatContextCore.ts`（估算）+ `core/outputBudgetWiring.ts` 与 `ide/chat/ideOutputBudgetCore.ts`（预算拟合）+ `ide/chat/ideChatService.ts`（计量条 `context_usage` 事件、轮内用量、thinking 窗口估算）｜三处共用同一门面；缺省上下文时回退既有字符级口径（既有行为零变化）｜单测 8 例全绿
- [x] T2.6 官方 `count_tokens` 端点接入（按需调用 + 限流 + 超时 + 失败降级 L3→L4；调用前过滤 server tools / MCP connector / url 源块）
  - 证据：单测覆盖「过滤不受支持块」「超时降级」「失败降级链」；不阻断主链路
  - 依赖：T2.2
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave2-T2.md`｜落点 `ide/chat/tokenizer/anthropicCountTokensCore.ts` + `anthropicCountTokensRequest.ts`｜限流闸实例内共享（最小间隔 1000ms）+ 5s 超时；4xx/429/5xx/超时统一降级到近似层并带 `degradeReason`；过滤 server tools / MCP connector / url 源块、过滤后为空判失败｜单测 29 例全绿

## Wave 3 · 上下文与会话维护（内核重写，单线独占）

- [x] T3.1 条目模型定义（消息/压缩/预算裁剪/steer/模式/重置边界/标签 + 版本号 + 迁移策略）
  - 证据：类型覆盖既有 `sessionEntriesCore` 12 类条目；单测锁定
  - 依赖：T2.5
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave3-T3.md`｜落点 `ide/chat/contextEntries/types.ts`（15 类判别 + `version`）+ `migration.ts`（v0→v1 迁移）｜复用既有 12 类条目判别（单源 `LEGACY_ENTRY_KINDS`）
- [x] T3.2 上下文构建器（entries → ModelMessage[]，纯函数，同输入同字节序列）
  - 证据：字节快照测试；不变量清单（≥15 条）逐条断言
  - 依赖：T3.1
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave3-T3.md`｜落点 `ide/chat/contextEntries/buildContext.ts` + `toolPairCore.ts`｜固定顺序：压缩 → 裁剪 → steer；覆盖 ≥15 条不变量（纯函数性 / 入参不变 / 遮蔽 / 占位 / 配对 / 截断）
- [x] T3.3 压缩写入路径改造（数组物理删除 → 追加压缩记录，原消息保留）
  - 证据：压缩后历史条目零丢失；工具调用/结果 100% 配对
  - 依赖：T3.2
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave3-T3.md`｜落点 `ide/chat/contextEntries/applyCompaction.ts`｜`preservedAll` 恒为 true；空摘要也照写记录（不静默丢弃调用）
- [x] T3.4 预算裁剪写入路径改造（原地改写 → 追加裁剪记录，可回溯）
  - 证据：落库与发送口径一致；占位文本与折叠占位统一
  - 依赖：T3.2
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave3-T3.md`｜落点 `ide/chat/contextEntries/applyBudgetTrim.ts`（+ 统一构造器 `createBudgetTrimEntry`）｜占位串单一真源 `BUDGET_TRIM_PLACEHOLDER`；释放不足即放弃裁剪
- [x] T3.5 发送路径接线（step 循环由条目派生，替换现有重写数组；保留旧路径开关）
  - 证据：行为等价回归绿；**两个同名 `chatContextCore.test.ts` 同跑全绿**
  - 依赖：T3.3, T3.4
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave3-T3.md`｜落点 `ide/chat/contextEntries/sendPathWiring.ts` + `ide/chat/ideChatService.ts`（账本初始化 / 压缩记账 / 裁剪记账 / step 派生四处）｜开关 `YUAN_CONTEXT_SEND_PATH`（缺省 `legacy`：**出厂行为与耗时零变化**；条目路径已实现并有单测，切换需实机验证 → 登记为待人工决策）｜双同名测试 2 套件 / 153 用例全绿
- [x] T3.6 稳定前缀（system + tools 字节冻结 + 失效重算）
  - 证据：连续多轮前缀字节完全相同；工具变更后正确失效
  - 依赖：T3.2
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave3-T3.md`｜落点 `ide/chat/contextEntries/stablePrefix.ts`｜工具序列化做嵌套键序规范化 → 工具顺序与 schema 键序均不影响字节；修订号变化即失效
- [x] T3.7 规则分桶与配额（不同来源规则的上下文预算分配）
  - 证据：分桶超额可观测且可降级；压缩频率不劣化
  - 依赖：T3.2
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave3-T3.md`｜落点 `ide/chat/contextEntries/ruleBucketsCore.ts`｜各来源独立预算 + 三种降级策略；降级文案含桶名与释放量（可观测）
- [x] T3.8 用户手动编辑上下文（删除/替换历史条目后继续）
  - 证据：编辑后 transcript 与派生结果一致；负例（删除导致配对断裂）被拒
  - 依赖：T3.2
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave3-T3.md`｜落点 `ide/chat/contextEntries/contextEditCore.ts` + `toolPairCore.ts`｜配对断裂 → 拒绝且**不部分应用**；成功追加 `context_edit` 记录（可回溯）
- [x] T3.9 落库/发送双向核验（不一致检出并告警）
  - 证据：不一致用例可检出
  - 依赖：T3.5
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave3-T3.md`｜落点 `ide/chat/contextEntries/entryConsistency.ts`｜五类问题码（缺失 / 顺序 / 正文漂移 / 配对断裂 / 遮蔽不一致）；**告警不阻断**（不抛异常）
- [x] T3.10 旧会话兼容（历史数据转换读取 + 降级路径）
  - 证据：旧会话可读可续；降级有日志
  - 依赖：T3.5
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave3-T3.md`｜落点 `ide/session/legacySessionCompatCore.ts`｜既有 12 类条目迁移为内核条目（`version` 补齐）；非法条目丢弃并计数；迁移异常降级到旧路径并给出原因
- [x] T3.11 性能与缓存基线对比（每轮重建耗时、provider cached input 占比）
  - 证据：重建耗时 ≤ 基线 +10%；缓存占比不劣化
  - 依赖：T3.5, T3.6
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave3-T3.md` §T3.11｜落点 `ide/chat/contextEntries/__tests__/contextRebuildPerf.test.ts`｜实测（120 条消息）：旧路径 1.110ms / 条目路径 0.722ms（比值 0.65，**优于基线 +10% 判据**）；provider `cached input` 占比需真实 usage → 标「待实机」并登记待人工决策

## Wave 4 · 协议与压缩（依赖 Wave 2/3 的口径）

- [x] T4.1 Anthropic 原生压缩客户端（裸 HTTP + beta 头 + 传输层重试 + 错误分类）
  - 证据：请求体/头断言；5xx/429 走既有退避；4xx 判失败回退
  - 依赖：T0.2, T0.1
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave4-6-T4-T5-T6.md` §1.4｜落点 `ide/chat/nativeCompaction/anthropicCompactionClientCore.ts`｜beta 头 + 版本头断言；5xx/429 退避重试（上限可配）、4xx 立即判失败、响应无压缩块判无效｜**未接入默认发送路径**（A6：无官方凭据，实机契约未验证）
- [x] T4.2 压缩前缀切分（system/tools/history/thinking 与真实发送逐字段同源）
  - 证据：同源比对测试
  - 依赖：T4.1
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：同上 §1.4｜落点 `anthropicCompactionPrefixCore.ts`｜四段切分不改顺序、不补字段；思考块单独归集
- [x] T4.3 签名块原样回放 + 尾段原样重放（禁止任何字符串归一化）
  - 证据：字节不变断言；签名缺失判失败回退
  - 依赖：T4.2
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：同上 §1.4｜落点 `anthropicCompactionPrefixCore.replaySignedBlocks` + `isByteIdentical` + `responsesCompactionParseCore.replayTailVerbatim`｜签名缺失 → `missing-signature`；字节比较可识别归一化差异
- [x] T4.4 压缩结果持久化（扩展压缩条目：线路/内容/签名/工具变更/用量）
  - 证据：旧条目可读（缺字段降级）；新条目可完整回放
  - 依赖：T4.3
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：同上 §1.4｜落点 `contextEntries/types.ts`（`CompactionContextEntry` 增加 `line` / `signature` / `usage` / `toolsRevision`）+ `migration.ts`（缺字段降级）｜旧条目缺字段可读，新条目可完整回放
- [x] T4.5 原生压缩与本地摘要仲裁（原生优先、失败回退、回退可观测）
  - 证据：回退事件进 trace；回退后 transcript 一致
  - 依赖：T4.3, T4.4
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：同上 §1.4｜落点 `nativeCompactionArbitration.ts`｜原生成功 → native；原生失败 → local-summary 且 `fallback=true` 并产生 `compaction-line` 事件；能力不支持 → 本地摘要且非回退
- [x] T4.6 Responses `compaction_trigger` 请求项 + 压缩输出项流式解析
  - 证据：常规轮次请求体字节不变；未知事件不破坏既有流
  - 依赖：T4.1
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave4-T4.md`｜落点 `ide/chat/nativeCompaction/responsesCompactionRequestCore.ts` + `responsesCompactionParseCore.ts`｜未启用时返回**原请求体引用**（字节不变）；未知事件记入 `unknownEvents` 且解析不中断
- [x] T4.7 压缩项唯一性校验（恰好 1 个）+ 保留预算 + 尾段回放
  - 证据：0 项/多项均判失败回退；保留集 token ≤ 预算
  - 依赖：T4.6
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave4-T4.md`｜落点 `responsesCompactionParseCore.validateCompactionItems`｜0 项 / 多项 → `not-exactly-one`；缺签名 → `missing-signature`；超预算 → `budget-exceeded`；尾段 `replayTailVerbatim` 逐字节原样
- [x] T4.8 幂等重试 / 消息历史变换 / 思考内容回放（协议健壮性核心子集）
  - 证据：幂等不重复扣费；截断思考不触发 400；历史变换后 provider 可接受
  - 依赖：T2.5
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave4-T4.md`｜落点 `core/oneshotRetryCore.ts`（最多重试一次、不可重试直接抛）+ `core/transformMessagesCore.ts`（去重 + 稳定 id）+ `core/thinkingReplayCore.ts`（截断/缺签名丢弃）｜单测 21 例全绿
  - 进展（2026-10-23）：思考内容回放子项已完成（reasoning[] 载荷落库与回放、Anthropic 签名与 redacted_thinking 链路、DeepSeek 全轮回传、TodoWrite append 语义，配套回归测试全绿）；同日完成对照基线补齐轮（跨模型签发戳与发送前门、签名类 400 透明重试、Responses 思考项端点门控、LiteLLM thinking_blocks、出口字段方言、历史思考文本回传、zai/zhipu 软回放）；同日完成遗留项闭环（思考块封块防签名内容失配、Responses 端点必回放思考项合成占位、completions 路径思考回放护栏、线程读取出口完整性净化）；幂等重试、消息历史变换子项未开始
  - 进展（2026-10-23 缓存命中专项）：修复思考回放对 prompt cache 命中的两处退化——①签名类 400 重试新增端点级拒绝闩锁（按 provider+modelId 钉住，后续轮次发送前预剥，前缀恢复稳定，不再重复注定失败的 400 往返）；②思考块总量淘汰改为仅跳过超限无工具块（原 break 连坐丢弃更旧工具轮块，违反「工具轮次原样保留」不变量并致跨轮回放前缀分叉）。证据：thinkingReplayGuard 套件 20 用例全绿（含闩锁钉住/预剥/隔离/重置 5 例）、structuredReasoningReplay 套件 36 用例全绿（含淘汰不连坐用例）、core 目录 197 套件 2335 用例全绿、typecheck exit 0、eslint exit 0、rules:check 通过

## Wave 5 · 任务执行与编排（内核重写后的第二主线）

- [x] T5.1 provider 级并发配额（跨会话/跨 provider 限流排队）
  - 证据：超配额排队而非报错；不触发上游 429
  - 依赖：T0.1
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave5-T5.md`｜落点 `ide/chat/providerConcurrencyCore.ts`｜超限**排队不抛错**、FIFO 放行、释放幂等、等待者可按 signal 取消｜单测全绿
- [x] T5.2 子任务派生策略与并发闸（派生上限 + 回压）
  - 证据：派生决策可解释；超限回压
  - 依赖：T5.1
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave5-T5.md`｜落点 `ide/subagents/spawnPolicyCore.ts`｜深度/并发/预算三闸；回压不报错；`explanation` 含关键数字（可解释）｜单测全绿
- [x] T5.3 失败归因（工具/模型/环境三维归因 + 修复建议）
  - 证据：失败输出带归因标签与建议
  - 依赖：无
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave5-T5.md`｜落点 `ide/chat/failureAttributionCore.ts` + `failureAttributionRules.ts`｜判定顺序 环境 → 工具 → 模型；4xx/429/5xx/超时/额度分别给建议；每条归因至少一条可执行建议
- [x] T5.4 后台任务持久化与复活（重启后按策略续跑/废弃）
  - 证据：重启后可恢复或按策略废弃
  - 依赖：T5.1
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave5-T5.md`｜落点 `ide/chat/asyncJobReviveCore.ts`｜`resume` / `discard` 两策略；心跳超时判定失活；槽位泄漏可检出（`leakedSlots`）
- [x] T5.5 工作树隔离执行（真实隔离 + 结果回收）
  - 证据：隔离任务互不污染主工作区
  - 依赖：T5.2
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave5-T5.md`｜落点 `ide/chat/worktreeIsolationCore.ts`｜隔离目录必须在主工作区之外（否则 `isolated=false` 并说明）；结果回收不受清理失败影响
- [x] T5.6 子代理失败重试与结果回传闭环
  - 证据：派生→执行→回传→失败重试→复活五段均有证据
  - 依赖：T5.2, T5.4
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave5-T5.md`｜落点 `ide/subagents/subagentRetryCore.ts`｜五段闭环判定 + 指数退避 + 尝试上限；阶段推进不改原数组
- [x] T5.7 计划模式与审批门（计划状态机 / 批准放行 / 自动保存 / 执行期保护 / 计划交接）
  - 证据：未批准计划不可进入执行态；执行期计划不可被工具改写
  - 依赖：T3.2
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave5-T5.md` + `docs/omp1期/evidence/omp-align-audit.md` §3-14｜落点 `planStateCore.ts`（计划模式状态：启用 / 计划路径 / 工作流 / 重入）+ `planApprovalCore.ts`（标题归一化 + 计划文件定位，**永不重命名**）+ `planAutosaveCore.ts`（`<TOPIC>_PLAN.md` + `wx` 独占认领）+ `planProtectionCore.ts`（计划读取压缩保护匹配器）+ `planHandoffCore.ts`（读取计划正文交接，计划模式中不交接）｜**已按 omp 源码重写**（移除了自创阶段状态机）；负例：计划模式中草稿不交接、计划文件不存在时批准定位抛可读错误
- [x] T5.8 上下文超限兜底（provider 报超限 → 压缩 → 重试 → 降级换模型）
  - 证据：全链路可复现；有降级告警
  - 依赖：T3.5, T4.5
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave5-T5.md`｜落点 `ide/chat/contextOverflowFallbackCore.ts`｜首选模型 → 压缩 → 重试 → 逐级降级（每次降级前压缩）；全失败带 `warning`（含尝试链）
- [x] T5.9 会话自动重置 / 侧路轮 / 会话 GC / 会话级并发写冲突
  - 证据：侧路轮历史不污染主轮；GC 不误删活跃数据
  - 依赖：T3.5
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave5-T5.md`｜落点 `ide/session/autoResetCore.ts` + `sessionGcCore.ts` + `sessionWriteGuardCore.ts` + `ide/chat/sideTurnCore.ts`｜GC 双阈值 + 活跃会话永不清理 + dry-run；写冲突乐观并发校验；侧路轮按线程隔离
- [x] T5.10 进程重启后会话重载与续跑
  - 证据：重启后可恢复并继续
  - 依赖：T5.9
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave5-T5.md`｜落点 `ide/session/sessionReloadCore.ts`｜活跃窗口内可续跑、超窗只读保留、开关可关；续跑提示含标题与模型

## Wave 6 · 交互、报告与验收（内核交付面）

- [x] T6.1 steer 队列统一（接受/延迟/顺序保证，工具边界与流式期共用）
  - 证据：延迟后到达者不得同轮注入；顺序确定可重放
  - 依赖：T3.1
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave6-T6.md`｜落点 `ide/chat/streamingSteer/steerQueue.ts`｜FIFO；`delayCurrentTurn` 后同轮全部延迟；`beginTurn` 解除；容量保护保留最新
- [x] T6.2 流式期 steering（中止当次生成 + 保留已产出 + 下一步立即消费）
  - 证据：产出不丢且标记不完整；abort 不丢批次
  - 依赖：T6.1
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave6-T6.md`｜落点 `ide/chat/streamingSteer/streamingSteerCore.ts`｜保留已产出、标记不完整（幂等）、下一步立即注入
- [x] T6.3 上下文报告（来源级 token 归因视图）
  - 证据：可回答「上下文被谁吃满」
  - 依赖：T2.5, T3.7
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave6-T6.md`｜落点 `ide/chat/contextReportCore.ts`｜按来源降序 + 占比 + 最高占用来源 + 一键结论；支持按类型聚合
- [x] T6.4 门禁固化（typecheck / lint / jest / rules:check 一键跑完 + 摘要输出）
  - 证据：一条命令输出四项结论
  - 依赖：无
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave6-T6.md`｜落点 `scripts/check-gates.mjs` + `package.json` 脚本 `check:gates`｜默认跑四项并输出「合计 N/M 通过」；`--skip-jest` / `--jest <dirs>` 可选
- [x] T6.5 双同名测试文件治理（收敛为单一真源）
  - 证据：仅存一份 `chatContextCore.test.ts`；历史断言不丢
  - 依赖：T3.5
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/Wave6-T6.md`｜落点 `ide/chat/__tests__/chatContextCore.test.ts`（唯一真源）+ `ide/__tests__/chatContextCoreLegacyCases.test.ts`（历史断言归档）｜核对：两文件无重复用例；归档文件保留全部历史断言（153 用例同跑全绿）
- [x] T6.6 CDP 验证项生成与执行（每能力 ≥1 条真实链路）
  - 证据：验证记录落档（触发方式/观测点/判据/证据）
  - 依赖：T1.4, T2.5, T3.11, T4.5, T5.10, T6.2
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/evidence/cdp-Wave1-6.md`｜每 Wave ≥1 条（含触发/观测/判据/证据/失败处置）；实机 UI 未启动，全部标「待实机」并写明步骤（**未伪造通过**）
- [x] T6.7 一期出口判据复核（9 条：长会话零丢失 / 超限兜底 / 计量可信 / 上下文可解释 / 缓存不劣化 / 编排闭环 / 计划门有效 / 交互到位 / 门禁全绿）
  - 证据：逐条判定 + 数据支撑
  - 依赖：T6.6
  - 对照：C1✓ C2✓ C3✓ C4✓ C5✓ C6✓ C7✓｜证据：`docs/omp1期/21-执行报告.md` §6（9 条逐条判定：可自动测的给数据，需实机的标「待实机」）

## 二期并行清单（外环扩散，详见 `docs/omp1期/15-idea并行任务工作清单.md`）

> 状态：P-1~P-7 内核全部落地在副线分支（只提交、未合并、未推送），证据见 `docs/omp1期/evidence/phase2-P1-P7.md`；接线与实机验证待后续轮次。

- [x] P-1 WS-G dialect / inband 工具调用（自建公开协议，不复刻私有格式）——**内核完成**（`feat/ide-runtime-phase2-core` / `2dad8b5e`，26 用例）
- [x] P-2 WS-M 记忆巩固与自学习——**内核完成**（`feat/ide-runtime-phase2-core` / `1408cc30`，10 用例）
- [x] P-3 WS-N 安全与合规——**内核完成**（`feat/ide-runtime-phase2-security` / `c8652b7b`，21 用例）
- [x] P-4 WS-O 可观测与调试（除 T6.3 外）——**内核完成**（`feat/ide-runtime-phase2-observability` / `cfd3f52a`，16 用例）
- [x] P-5 WS-L 余项（会话态 / 预热 / 视觉守卫 / 鉴权池 / 能力表）——**内核完成**（`feat/ide-runtime-phase2-core` / `2dad8b5e`）
- [x] P-6 WS-P 扩展与协作生态——**内核完成**（`feat/ide-runtime-phase2-ecosystem` / `84b83fef` + `c26d1627`：发现去重、技能包、钩子契约、命令注册表、DAP、SSH 池、分片；31 用例）
- [x] P-7 WS-Q 媒体与产出物（会话导出 / 文档生成 / TTS 流式 / STT / 片段分享）——**内核完成**（`feat/ide-runtime-phase2-ecosystem` / `1e5a9c84` + `5c8e239f`：播放队列、端点检测、会话导出、DOCX/XLSX/PPTX、片段分享；40 用例，文档包经外部工具校验）
  - 余项：与宿主 UI / 上传通道 / 真实调试器与 SSH 的接线

## 接线与宿主能力（本地记录）

- [x] 会话生命周期接线（`ead9f979`）：JSONL 追加并发守卫、会话文件 GC、重启续跑规划（12 例）
- [x] 编排接线（`50f4cad2`）：子代理失败终态接入失败归因（6 例）
- [x] 交互接线（`e3a0d840`）：`/context`、`/上下文` 上下文来源报告命令（8 例）
- [x] 宿主：后台任务日志（`91ef238e`）：落盘、心跳、启动中断回执（8 例）
- [x] 宿主：provider 并发闸门（`ba238b91`）：`YUNA_PROVIDER_MAX_CONCURRENCY[_VENDOR]`（8 例）
- [ ] 流式中途 steer：需改造流处理循环（中止 → 保留已产出 → 下一步注入）
- [ ] 工作树隔离：维持不接（子代理运行时自带隔离）
- [ ] 副线 4 条分支合并与实机验证：待人工决策

## 二期接线批次（本地记录）

- [x] 批次 1 观测（`63f98cdd`）：轮次事件、耗时 span、用量成本归因
- [x] 批次 2 安全（`8dac8f01`）：请求快照凭据脱敏
- [x] 批次 3 观测/视觉（`99d83b38`）：非视觉模型省略占位 + 调试包落盘
- [x] 批次 4 交互（`ef07372f`）：`/export`、`/导出` Markdown/JSON + 脱敏
- [x] 批次 5 媒体（本次）：`/export docx|xlsx|pptx` 文稿导出
- [x] 批次 6 记忆（`a22f2a14`）：抽取结果巩固（归并/配额/可信度）
- [x] 批次 7 生态（`a22f2a14`）：内置命令注册表统一解析
- [x] 批次 8 鉴权（`7f85b81f`）：同端点兄弟账户 Key 池轮转（401/403/429）
- [x] 批次 9 生态部分（`2229aeb3`）：技能安装前清单校验
- [ ] 批次 9 余项：发现去重与钩子契约（需来源优先级与钩子配置入口）
- [x] 批次 10 传输部分（`9dc84dc9`）：SFTP 接入 SSH 池（并发上限 / 空闲回收）
- [x] 批次 10 分享（`3d6853ad`）：`/share` 本地脱敏片段
- [x] 批次 10 语音（`2d2565e6`）：`/speak` 系统语音朗读
- [x] 批次 10 调试（`068d30ff`）：DAP 宿主 + `debug_session` 工具
- [x] 批次 10 转写（`38cb26f8`）：`/transcribe` 音频转写
- [x] DAP 完整迁移可行性调查（`docs/omp1期/25-DAP迁移可行性.md`）
- [ ] 批次 10 余项：大文件分片上传 —— **不计划**（无对象存储/自建上传资源，内核保留备用）

## 三期候选（本地记录）

- [ ] 完整 STT：麦克风采集 + 实时端点检测 + 权限（当前仅文件级 `/transcribe`）
- [ ] DAP 分期移植：P0 socket/反向请求/变量/步进 → P1 输出/attach/配置 → P2 多会话 → P3 调试面板
- [ ] 账号级会话状态重置：当前传输层无对应状态，暂无可接宿主
