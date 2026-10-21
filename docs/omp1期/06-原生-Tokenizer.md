# 06 — WS-E：Tokenizer 计量层（设计 · 开源优先版）

> 任务明细见 [01-工作量总表](./01-工作量总表.md#ws-e-tokenizer-计量层9-任务--98-人日)。选型依据与核实过程见 [18-Tokenizer选型修订](./18-Tokenizer选型修订.md)；选型义务见 [governance §3.1](../rules/governance.md) 与 [idea-preflight §1.3](../rules/idea-preflight.md)。
> **本设计已按「自建与自主实现优先使用已有 npm / 开源库」修订**：不自研分词器，自建范围仅剩**校准层**。

---

## 1. 目标

把「上下文用了多少 token」的判定从**字符启发式估算**升级为**分层精确计量**，并把结果缓存化，让压缩触发、预算拟合、计量条三条链路共用同一口径。

## 2. 四层计量架构

| 层 | 实现 | 覆盖 | 精度 | 网络 | 许可 |
|---|---|---|---|---|---|
| L1 本地精确 | `gpt-tokenizer@3.4.0`（本仓已装，包内已带 `o200k_base` / `cl100k_base` 表） | OpenAI 族 | 精确 | 无 | MIT |
| L1' 本地精确 | `tokenizers@0.23.2`（HuggingFace N-API，Apache-2.0，win32 预编译）+ 各家官方 HF `tokenizer.json` | Qwen3 / DeepSeek-V3 / Kimi-K2 / GLM5 | 精确 | 仅首次取表 | Apache-2.0 + 各模型许可 |
| L2 官方精确 | `POST /v1/messages/count_tokens`（Anthropic 官方，免费、独立限流、支持全部活跃模型） | Claude 族 | 官方精确 | 需 key | 官方服务 |
| L3 本地近似 | `bpe-lite@0.5.2`（MIT，内置社区逆向 Claude 表 + 字节修正） | Claude 族 | 中位误差 ≈5.7% | 无 | MIT |
| L4 **本仓自建** | 校准层：用真实 provider usage 在线标定 L3 的系统偏差 | 全部 | 目标 ≤3%（锚定段 ≤2%） | 无 | — |

**自建范围声明**：仅 L4 校准层为自建，**不实现 BPE、不复制任何非公开词表**。

## 3. 关键设计点

### 3.1 族 → 方案路由（T2.1）

```ts
// info 编码族标识
export type TokenizerFamily =
  | 'o200k' | 'cl100k' | 'qwen3' | 'deepseek-v3' | 'kimi-k2' | 'glm5'
  | 'claude' | 'unknown';

// info 计量层级
export type CountTier = 'local-exact' | 'official-api' | 'local-approx' | 'calibrated';

// info 解析结果
export interface TokenizerResolution {
  // info 编码族
  family: TokenizerFamily;
  // info 计量层级
  tier: CountTier;
  // info 精确标记
  exact: boolean;
  // info 降级原因（可观测）
  reason?: string;
}
```

路由规则：
1. OpenAI 族 → L1（`gpt-tokenizer`，零网络）
2. 国产四族 → L1'（`tokenizers` + 官方表；表缺失 → 降级 L4）
3. Claude 族 → L2 优先（预算临界/抽样校验时调用官方端点）；日常全量计数走 L3；L3 缺失 → L4
4. 未知族 → L4（保守估算，宁高不低）

> **Claude 4.7+ 使用新 tokenizer，同文本比早期模型多约 30% token** → 校准层必须**按 `modelId` 分桶**，不可跨代复用系数（`IdeUsageEvent.modelId` 已提供该维度）。

### 3.2 计数接口（T2.2）

```ts
// info 计数输入
export interface CountTokensInput {
  // info 文本内容
  text: string;
  // info 模型标识
  modelId: string;
  // info 协议标识
  apiProtocol?: string;
  // info 条目标识（用于缓存键）
  entryId?: string;
}

// info 计数输出
export interface CountTokensResult {
  // info token 数
  tokens: number;
  // info 实际使用的计量层级
  tier: CountTier;
  // info 编码族
  family: TokenizerFamily;
  // info 是否精确
  exact: boolean;
}
```

实现约束：
- L1/L1'/L3 均为**同步纯调用**（本地），异常一律捕获并降级，**永不阻断会话**
- L2 为**异步按需调用**，必须带超时与限流；失败降级 L3 → L4
- 所有层共用同一入口，调用方不感知层级差异

### 3.3 词表与分发（T2.3）

| 族 | 词表来源 | 分发方式 |
|---|---|---|
| OpenAI | `gpt-tokenizer` 包内 `.tiktoken`（已随依赖安装） | 打包阶段拷贝进产物 |
| 国产四族 | 各家官方 HF `tokenizer.json` | 构建期下载 + SHA-256 校验 → 落 `resources/tokenizer/` → 随包分发 |
| Claude（L3） | `bpe-lite` 包内内置 | 随依赖分发 |

原则：不把大体积表提交进版本库；构建期可复现（校验和 + 固定版本）；缺表时给出明确安装指引并自动降级。

### 3.4 缓存与校准（T2.4 / T0.3）

- 缓存键：`(family, tier, entryId, 内容指纹, 校准版本)`；内容变更即失效
- 校准层：以 `IdeUsageEvent`（含 `modelId` + `threadId` + 真实 `inputTokens`）为反馈，按 `modelId` 分桶在线标定字符→token 系数与消息框架常数
- 校准生效条件：同桶样本数 ≥ 阈值；不足时用保守系数（宁可高估触发压缩）
- 结构化消息（JSON / 工具定义）按结构节点计数，不按纯字符

### 3.5 官方端点接入（T2.6）

- 复用既有传输层（`core/llmTransportCore.ts`）与凭据来源，不新建通道
- 调用时机：**按需**（预算临界判定、发送前预检、抽样校验），**不做全量计数**
- 已知约束：server tools（web search / fetch / code execution / tool search）、MCP connector、`image`/`document` 的 `url` 源会返回 `invalid_request_error`（需 base64）→ 调用前过滤
- 失败降级：L2 → L3 → L4，并记录降级事件

### 3.6 三链路接入（T2.5）

| 接入点 | 改动 |
|---|---|
| `chatContextCore.ts` 的 `estimateTextTokens` / `estimateHistoryTokens` | 改走门面；provider 报告仍优先 |
| `core/outputBudgetCore.ts` | 预算拟合使用精确值，窗口余量更准 |
| `ide/chat/usageStatsCore.ts` | 计量条使用精确值 |

## 4. 关键决策

| 编号 | 决策 | 理由 |
|---|---|---|
| E1 | 不自研 BPE，改用 `gpt-tokenizer` + `tokenizers` | 成熟库已覆盖边界问题（编码边界、资源上限、版本兼容），自建只覆盖主路径 |
| E2 | Claude 族优先走**官方 `count_tokens` API** | 官方精确、免费、全系模型支持；优于社区近似 |
| E3 | `bpe-lite` 仅作 L3 兜底并加护栏 | 新包、单维护者、含社区逆向表（许可与准确性有争议）→ 不作唯一来源，必须与 L4 校准联动 |
| E4 | 校准层按 `modelId` 分桶 | 吸收 Claude 4.7+ 的 30% 代际差 |
| E5 | 原生 C++ 计数模块降级为**可选性能优化** | 集成现成库已满足精度要求；原生仅在实测成为瓶颈时再上 |
| E6 | 任何层不可用都必须降级，不得抛错中断会话 | 计量是辅助能力，不得成为会话阻断点 |

## 5. 风险与应对

| 风险 | 应对 |
|---|---|
| R2 Claude 词表非公开 | 已由 L2 官方端点 + L3 社区近似 + L4 校准三层覆盖，无需非公开资产 |
| `bpe-lite` 维护风险（单维护者、star 少） | 仅作 L3 兜底；接口隔离在门面内，可随时替换为其它实现 |
| `tokenizers` 体积 66MB 与原生分发 | 声明于 `package.json` 并过 `check:dependency-placement`；打包阶段确认预编译可用 |
| 官方端点限流/失败 | 按需调用 + 超时 + 降级链；不参与主链路必经路径 |
| 校准样本不足导致偏差 | 样本阈值未达时用保守系数；偏差超阈值触发告警并停用校准 |

## 6. 验收证据

1. 对拍：同批文本在 `gpt-tokenizer`（TS 参考）与门面输出误差 ≤1%
2. 精度：Claude 族连续 20 轮真实会话，估算与 provider 报告偏差 ≤3%（锚定段 ≤2%）
3. 降级：逐个模拟 L1/L1'/L2/L3 不可用 → 仍能产出估算且不抛错
4. 门禁：`pnpm run typecheck` / `npx jest src/main/utils/aiRuntime/ide/chat/tokenizer` / `pnpm run rules:check` / `pnpm run check:dependency-placement`
