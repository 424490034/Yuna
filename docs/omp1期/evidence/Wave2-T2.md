# Wave 2 · 计量层证据（T2.1 ~ T2.6）

> 变更：`2026-10-21-ide-kernel-runtime-phase1`｜Wave 2（T2.1 ~ T2.6）
> 设计依据：`design.md` §1 Wave 2 对照基线表、§1.1 开源选型对比表、§1.2 计量层定稿口径
> 搬运方式：复用开源库（`gpt-tokenizer@3.4.0` / `@huggingface/tokenizers@0.2.0` / `bpe-lite@0.5.2`）+ Anthropic 官方 `count_tokens` 端点；自研仅 L4 校准层

---

## 1. 交付物

| 文件 | 行数 | 职责 |
|---|---|---|
| `ide/chat/tokenizer/tokenizerTypes.ts` | 89 | 公共契约：五级计量层级、编码族、计数上下文与结论、后端接口、降级原因 |
| `ide/chat/tokenizer/tokenizerCatalog.ts` | 138 | 编码族表与五级路由（族 → 目标层级 + 降级链） |
| `ide/chat/tokenizer/gptTokenizerCounter.ts` | 82 | OpenAI 族本地精确后端（`gpt-tokenizer`，o200k/cl100k 编码选择） |
| `ide/chat/tokenizer/hfTokenizerCounter.ts` | 165 | 国产四族本地精确后端（`@huggingface/tokenizers` + 官方 HF 词表） |
| `ide/chat/tokenizer/tokenizerTableCore.ts` | 221 | 词表资源：目录解析、清单、SHA-256 校验、安装指引、加载缓存 |
| `ide/chat/tokenizer/localApproximationCore.ts` | 211 | 本地近似层（`bpe-lite` 逆向表 + 字符级兜底） |
| `ide/chat/tokenizer/anthropicCountTokensCore.ts` | 246 | 官方计数端点：过滤规则、降级记账、后端工厂 |
| `ide/chat/tokenizer/anthropicCountTokensRequest.ts` | 246 | 官方计数端点请求层：URL 规整、请求构造、失败分类、限流闸、超时、响应解析 |
| `ide/chat/tokenizer/calibrationCore.ts` | 196 | L4 校准层：系数分桶、样本采集、锚点增量估算 |
| `ide/chat/tokenizer/tokenizerEstimateCache.ts` | 113 | 版本化估算缓存（内容指纹失效） |
| `ide/chat/tokenizer/tokenizerFacade.ts` | 236 | 计量门面：五级路由、降级链、缓存、官方端点开关、校准回流 |
| `ide/chat/tokenizer/tokenizerMessageCore.ts` | 156 | 模型消息计量（文本走门面，图片按平铺规则计价） |
| `scripts/build-tokenizer-tables.mjs` | 239 | 词表构建脚本：下载 + SHA-256 校验 + 原子落盘 + 离线复现 + 缺表指引 |
| `ide/chat/tokenizer/__tests__/*`（10 个文件） | — | 单测 119 例 |

接线点（三条链路）：

| 链路 | 落点 | 接入方式 |
|---|---|---|
| ① 上下文估算 | `ide/chat/chatContextCore.ts`（`estimateTextTokens` / `estimateHistoryTokens` / `estimateHistoryTokensAnchored` / `deriveNonMessagePrefixTokens`） | 新增可选计量上下文；提供 `modelId` 时走门面，缺省回退字符级启发式（冷启动不高估） |
| ② 输出预算拟合 | `core/outputBudgetWiring.ts` + `ide/chat/ideOutputBudgetCore.ts` | `OutputBudgetFacts` / `IdeSendOutputBudgetInput` 新增 `modelId`；提供时计数器走门面，消息文本走 `tokenizerMessageCore`（图片仍按平铺计价） |
| ③ 计量条 | `ide/chat/ideChatService.ts`（`context_usage` 事件、`prepareStep` 轮内用量、thinking 窗口估算、输出预算调用） | 轮内构造 `tokenContext`（modelId + vendorId）并透传到四处估算点 |

---

## 2. 逐任务对照检查（C1 ~ C7）

### T2.1 编码族表与能力探测

| # | 检查项 | 结论 | 依据 |
|---|---|---|---|
| C1 | 触发条件与参考一致 | ✓ | 族判定：厂商 id 优先，其次模型 id 关键字（`gpt-` / `o1,o3,o4` / `claude-` / `qwen` / `deepseek` / `kimi` / `glm`），未知归 `unknown` |
| C2 | 输入输出口径一致 | ✓ | 路由结论含族、目标层级、后端 id、是否联网、降级链五项，字段口径固定 |
| C3 | 边界与失败语义一致 | ✓ | 未知族直接进校准层（保守，不乐观）；每族降级链显式声明 |
| C4 | 持久化形态一致 | ✓ | 路由为纯函数产物，无落库 |
| C5 | 与本仓既有模块无重复实现 | ✓ | 族判定复用 `tokenizerTableCore.resolveTokenizerFamily`（单一实现） |
| C6 | 非公开资产等效实现 | ✓ | 不涉及 |
| C7 | 单测覆盖正常路径 + 负例 | ✓ | 覆盖七族判定、厂商优先、四族路由、未知族降级、路由表完整性（12 例） |

### T2.2 计数实现（优先开源库）

| # | 检查项 | 结论 | 依据 |
|---|---|---|---|
| C1 | 触发条件与参考一致 | ✓ | OpenAI 族走 `gpt-tokenizer`（o200k/cl100k 按模型代际选择）；国产四族走 `@huggingface/tokenizers` + 官方 HF 表 |
| C2 | 输入输出口径一致 | ✓ | 逐段计数求和；OpenAI 族与 `gpt-tokenizer` 官方 `countTokens` 逐字相等（单测断言） |
| C3 | 边界与失败语义一致 | ✓ | 词表缺失 / 模块不可用 / 解析失败 → 后端 `isAvailable=false` 或抛可识别错误，由门面降级到近似层；不静默失败 |
| C4 | 持久化形态一致 | ✓ | 词表落 `node_modules/.cache/yuna/tokenizer-tables`（不入版本库），SHA-256 校验 |
| C5 | 与本仓既有模块无重复实现 | ✓ | 既有 `gateway/routes/messages.ts` 仍用 `gpt-tokenizer`（同库同源），未另建分词实现 |
| C6 | 非公开资产等效实现 | ✓ | 不复制任何非公开词表；国产族用官方公开 `tokenizer.json` |
| C7 | 单测覆盖正常路径 + 负例 | ✓ | 覆盖：编码选择、与官方计数一致、缺表判不可用并抛可识别错误、词表缓存复用、清单一致性（43 例） |

### T2.3 词表资源与打包

| # | 检查项 | 结论 | 依据 |
|---|---|---|---|
| C1 | 触发条件与参考一致 | ✓ | 参考运行时构建期随包分发；本仓按需下载 + 校验 + 落缓存目录 |
| C2 | 输入输出口径一致 | ✓ | 清单含族 / 文件名 / URL / SHA-256；目录可用 `YUAN_TOKENIZER_TABLE_DIR` 覆盖 |
| C3 | 边界与失败语义一致 | ✓ | 下载超时 60s、重试 2 次、原子改名；失败按族报告并继续其它族，末行汇总并以退出码 1 表示存在失败族 |
| C4 | 持久化形态一致 | ✓ | 词表不入版本库（位于 `node_modules/.cache`）；`--offline` + `YUAN_TOKENIZER_TABLE_SOURCE` 支持离线复现 |
| C5 | 与本仓既有模块无重复实现 | ✓ | 清单与运行时校验同源（单测断言脚本与 TS 清单一致） |
| C6 | 非公开资产等效实现 | ✓ | 仅取官方公开词表 |
| C7 | 单测覆盖正常路径 + 负例 | ✓ | 覆盖目录解析、清单一致性、SHA-256 校验、缺表判定、族 → 路径解析（43 例中的词表部分） |

### T2.4 TS 门面 + 版本化估算缓存

| # | 检查项 | 结论 | 依据 |
|---|---|---|---|
| C1 | 触发条件与参考一致 | ✓ | 门面按族路由；缓存键含模型 id、层级与内容指纹 |
| C2 | 输入输出口径一致 | ✓ | 计数结论含 `tokens` / `level` / `exact` / `degradeReason` |
| C3 | 边界与失败语义一致 | ✓ | 任一层失败自动降级；`minLevel` 不满足时标注 `level-not-reachable`；缓存版本变更整表失效 |
| C4 | 持久化形态一致 | ✓ | 缓存为进程内存态（LRU 上限 512），无落库 |
| C5 | 与本仓既有模块无重复实现 | ✓ | 独立门面模块，未在既有文件内复制计数逻辑 |
| C6 | 非公开资产等效实现 | ✓ | 不涉及 |
| C7 | 单测覆盖正常路径 + 负例 | ✓ | 覆盖：精确路由、近似降级、未知族降级、缺表降级、缓存命中/内容失效、官方端点成功/失败降级、校准回流（16 例） |

### T2.5 接入三条链路

| # | 检查项 | 结论 | 依据 |
|---|---|---|---|
| C1 | 触发条件与参考一致 | ✓ | 三条链路的调用点与时机不变，仅计数实现改走门面 |
| C2 | 输入输出口径一致 | ✓ | 输出仍为 token 数；层级信息在门面结论中可观测 |
| C3 | 边界与失败语义一致 | ✓ | 缺省上下文时回退既有字符级口径（既有行为零变化）；provider 报告仍优先 |
| C4 | 持久化形态一致 | ✓ | 无落库形态变化 |
| C5 | 与本仓既有模块无重复实现 | ✓ | 三处共用同一门面（`tokenizerFacade`），未各写一份计数 |
| C6 | 非公开资产等效实现 | ✓ | 不涉及 |
| C7 | 单测覆盖正常路径 + 负例 | ✓ | 覆盖：估算与门面一致、缺省上下文回退启发式、图片固定档、预算拟合三态（8 例） |

### T2.6 官方 `count_tokens` 端点接入

| # | 检查项 | 结论 | 依据 |
|---|---|---|---|
| C1 | 触发条件与参考一致 | ✓ | 按需调用（预算临界 / 发送前预检 / 抽样校验），不做全量计数 |
| C2 | 输入输出口径一致 | ✓ | 取 `input_tokens`；缺失或非法判失败 |
| C3 | 边界与失败语义一致 | ✓ | 4xx 判失败不重试、429/5xx/网络异常/超时统一降级到近似层并带 `degradeReason`；限流闸实例内共享（最小间隔 1000ms） |
| C4 | 持久化形态一致 | ✓ | 无落库 |
| C5 | 与本仓既有模块无重复实现 | ✓ | 独立请求层模块（URL 规整、失败分类、限流闸可单测） |
| C6 | 非公开资产等效实现 | ✓ | 复用官方公开端点契约 |
| C7 | 单测覆盖正常路径 + 负例 | ✓ | 覆盖：URL 规整、请求构造、响应解析、状态码分类、限流、过滤 server tools / MCP connector / url 源块、过滤后为空判失败、4xx/429/5xx/超时降级（29 例） |

---

## 3. 门禁输出

| 门禁 | 命令 | 结果 |
|---|---|---|
| 单测（计量层） | `npx jest src/main/utils/aiRuntime/ide/chat/tokenizer` | **10 套件 / 119 用例全绿** |
| 双同名回归 | `npx jest src/main/utils/aiRuntime/ide/__tests__/chatContextCore.test.ts src/main/utils/aiRuntime/ide/chat/__tests__/chatContextCore.test.ts` | **2 套件 / 153 用例全绿**（与阶段 0 基线一致） |
| 输出预算回归 | `npx jest src/main/utils/aiRuntime/ide/chat/__tests__/ideOutputBudgetCore.test.ts` | 全绿 |
| 类型检查 | `pnpm run typecheck` | 退出码 0 |
| ESLint（改动文件） | `pnpm run lint:changed` | 退出码 0 |
| 规则门禁 | `pnpm run rules:check` | 通过（依赖放置检查：新增依赖放置正确） |
| 词表构建脚本 | `node scripts/build-tokenizer-tables.mjs --verify-only` | 正常退出并逐族报告缺表状态（本机外网受限，国产四族词表未安装 → 该族走近似层） |

---

## 4. 登记项（不改本轮范围）

| # | 事项 | 说明 | 处置 |
|---|---|---|---|
| 1 | 国产四族官方词表 URL 部分不可达 | `kimi` 给定仓库根目录无 `tokenizer.json`；`glm` 给定仓库受限 | 脚本按族报告失败并继续；该族自动降级到近似层。**待人工决策**：确认各族的官方词表仓库地址后更新清单 |
| 2 | 词表缓存目录在打包态位于 asar 内不可写 | 生产运行时应指向用户数据目录 | 待 Wave 6 打包验收时统一处理 |
| 3 | `@huggingface/tokenizers@0.2.0` 为纯 JS 实现 | 与初版「Rust N-API + 66MB」假设不同 | 已在 `design.md` §1.1 按实测修订（体积 0.3MB、无原生构建风险） |
| 4 | 本机外网无法直连词表源站 | 词表安装需在可联网环境执行一次 | 记入执行报告「待人工决策」 |
