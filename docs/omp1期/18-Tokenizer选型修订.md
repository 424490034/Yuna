# 18 — Tokenizer 选型修订（优先开源，替代"自建分词器"）

> 修订对象：`06-原生-Tokenizer.md`（WS-E）、`design.md` T0.3 / T2.1 / T2.2 / T2.3、`14` 的 D-1 裁定。
> 修订原则：**先穷尽开源与官方能力，自建只保留"校准层"**；不可公开获取的资产用官方 API 或社区逆向表 + 本仓校准兜底，不复制非公开词表。

---

## 1. 直接结论

| 族 | 精确方案 | 开源依赖 | 网络 | 许可 | 维护风险 |
|---|---|---|---|---|---|
| OpenAI（o200k / cl100k） | ✅ 精确 | **`gpt-tokenizer@3.4.0`（本仓已有）**，包内已带 `.tiktoken` 表 | 无 | MIT | 低 |
| Claude（Anthropic 族） | ✅ **官方 API 精确** | 无（直连 `POST /v1/messages/count_tokens`） | 需 | 官方服务 | 无 |
| Claude（本地离线近似） | ⚠️ 近似 | `bpe-lite@0.5.2`（MIT，内置社区逆向表 + 字节修正） | 无 | MIT | 中（新包，star 少） |
| Qwen3 / DeepSeek-V3 / Kimi-K2 / GLM5 | ✅ 精确 | `tokenizers@0.23.2`（HuggingFace N-API，Apache-2.0，win32 预编译）+ 各家官方 HF `tokenizer.json` | 首次取表 | Apache-2.0 / 各模型许可 | 低 |

**自建的只剩一层**：用真实 provider usage 做的**校准层**（修正社区近似表的系统性偏差），不再自建 BPE 分词器。

---

## 2. 关键事实（已核实）

| # | 事实 | 依据 |
|---|---|---|
| F1 | Anthropic **官方提供 token 计数端点** `POST /v1/messages/count_tokens`：免费、独立限流（Build 档 5000 RPM）、支持**全部活跃模型**、返回 `input_tokens` | Anthropic 官方文档《Token counting》 |
| F2 | Claude 4.7 及以后模型使用**新 tokenizer**，同文本比早期模型**多约 30% token**；必须按目标 model id 计数，不可跨代复用 | 同上 |
| F3 | 官方 npm `@anthropic-ai/tokenizer`（Apache-2.0，周下载 15 万）**仅对 Claude 3 之前准确**，官方明确写明"Claude 3 起不再准确，仅粗略近似，建议依赖 response 的 usage" | 官方包 README |
| F4 | `bpe-lite@0.5.2`（MIT，7.8MB 含词表，零依赖）内置社区逆向的 Claude 65k BPE 表（源自 `Xenova/claude-tokenizer`）+ 手工字节修正；其自测基准（对 `claude-haiku-4-5`，120 样本分层语料，含阿拉伯语/符号/emoji/数字等恶劣样本）：**5% 内 46.5%、10% 内 62.3%±8.8%、平均绝对误差 9.4%、中位 5.7%、最大 42.9%** | 包内基准数据（其对照包 `ai-tokenizer` 在 Claude 上更差：10% 内仅 37.7%） |
| F5 | `tokenizers@0.23.2` 为 HuggingFace 官方 Node 绑定（Rust N-API，Apache-2.0，**含 win32-x64-msvc 预编译**，66MB），可加载任意 HF `tokenizer.json` | npm 元数据 |
| F6 | 本仓现状：`gpt-tokenizer@3.4.0` **已在 package.json 且已安装**（包内已带 `o200k_base.tiktoken` 3.5MB / `cl100k_base.tiktoken` 1.6MB）；`@huggingface/tokenizers` 仅作为**传递依赖**存在于 node_modules，未声明 | 本仓实测 |
| F7 | 官方端点限制：server tools（web search/fetch/code execution/tool search）、MCP connector、`image`/`document` 的 `url` 源会返回 `invalid_request_error`（需 base64）；返回值为 estimate，与实际可能有小差异 | Anthropic 官方文档 |

---

## 3. 修订后的分层架构

```
第 1 层 本地精确（零网络）        OpenAI 族 → gpt-tokenizer（已有）
                                 国产四族 → tokenizers + HF 官方 tokenizer.json
第 2 层 官方精确（按需联网）      Claude 族 → POST /v1/messages/count_tokens
                                 用法：预算临界 / 发送前预检 / 抽样校验（不做全量计数）
第 3 层 本地近似（零网络兜底）    Claude 族 → bpe-lite（社区逆向表 + 字节修正）
第 4 层 本仓校准层（自建，唯一自建部分）
                                 用 IdeUsageEvent 的真实 usage（modelId + threadId 维度）
                                 在线标定第 3 层的系统偏差 → 目标整体误差 ≤3%
```

**校准层的必要性**（不重复造轮子的部分）：
- 第 3 层在恶劣语料上误差可达 40%+，但对**代码/结构化文本**这类主流工作负载误差中位约 5.7%
- 第 4 层用真实 usage 反馈把系统偏差压掉，并按 `modelId` 分桶（F2 的 30% 代际差必须分桶）
- 校准信号已就位：`IdeUsageEvent`（`ide/chat/usageStatsService.ts:25`）已含 `modelId` + `threadId` + `cacheRead/cacheWrite`；`usageObserver` 已被 `ideChatService` 消费

---

## 4. 任务与工时修订

| 任务 | 原方案 | 修订后 | 工时变化 |
|---|---|---|---|
| T0.3 | 校准估算器（从零设计口径） | 校准**层**（修正第 3 层偏差）+ 第 2 层官方端点接入方案 | 1.0 → 0.5 |
| T2.1 | 编码族表 + 能力探测 | 编码族表扩展为「族 → 方案选择（第 1/2/3 层）」+ 能力探测 | 0.5 → 0.5 |
| T2.2 | **自研 C++ BPE 计数模块（3.0 人日）** | 改为**集成现成 npm**：`gpt-tokenizer`（OpenAI 族）+ `tokenizers`（国产四族）；C++ 原生模块降级为**可选性能优化**（非必需） | 3.0 → 0.8 |
| T2.3 | 构建期下载词表 + SHA 校验 | OpenAI 族**随已装依赖零下载**；国产四族从 HF 取官方表 + SHA 校验 + 随包分发；Claude 逆向表随 `bpe-lite` 零下载 | 3.0 → 1.2 |
| T2.4 | TS 门面 + 缓存 | 不变（门面内部按族路由到不同实现） | 1.5 → 1.5 |
| T2.5 | 三链路接入 | 不变 | 1.5 → 1.5 |
| 新增 | — | T2.6 官方 `count_tokens` 端点接入（复用 `llmTransportCore`，按需调用 + 限流 + 失败降级） | +0.8 |
| **WS-E 合计** | **13.5 人日** | **≈9.8 人日** | **−3.7** |

**额外收益**：① 消除自研 BPE 的正确性风险（对齐改为"与开源实现对拍"）；② 消除词表下载的外网依赖；③ Claude 族获得**官方精确**通道（优于参考实现所用的社区近似）。

---

## 5. 依赖引入与风险（已裁定 · 2026-10-21）

| 依赖 | 许可 | 体积 | 风险 | 建议 |
|---|---|---|---|---|
| `gpt-tokenizer@3.4.0` | MIT | 已装（6.7MB 表） | 无 | ✅ **裁定：直接用**（已在 package.json，L1） |
| `tokenizers@0.23.2` | Apache-2.0 | 66MB（原生二进制） | 新增 N-API 原生依赖；需处理各平台预编译与打包 | ✅ **裁定：引入**（覆盖国产四族精确计数，L1'），须在 `package.json` 显式声明并过 `check:dependency-placement`，打包阶段确认预编译分发 |
| `bpe-lite@0.5.2` | MIT | 7.8MB | 新包（2026 新发布、维护者单人、社区逆向表有许可与准确性争议） | ✅ **裁定：引入但加护栏**（L3 近似层）：仅作近似，必须与 L4 校准联动；若合规不接受社区逆向表，则该层退化为纯校准估算 |
| Anthropic `count_tokens` API | 官方服务 | 无 | 需 key + 网络 + RPM 限制；server tools 类请求报错 | ✅ **裁定：接入**（L2，按需调用而非全量：预算临界 / 发送前预检 / 抽样校验） |

---

## 6. 结论对"搬运原则"的影响

原裁定「Claude 计数 → 对等开发：自建校准估算器」**升级为**：

> **优先开源 + 官方 API**：OpenAI 族复用已装 `gpt-tokenizer`；国产四族用 `tokenizers` + 官方 HF 表；Claude 族优先走**官方 `count_tokens` API**（精确），本地以 `bpe-lite` 近似兜底；**本仓自建仅保留校准层**（用真实 usage 修正系统偏差），并按 `modelId` 分桶以吸收 Claude 4.7+ 的新 tokenizer 代际差。

仍属"对等开发"的仅校准层，且不涉及任何非公开词表的复制。

---

## 7. 规则化（已落库）

本修订体现的通用原则已写入仓库流程规则，对后续所有变更生效：

| 规则 | 位置 | 要点 |
|---|---|---|
| 自建与自主实现优先使用已有 npm / 开源库 | [`docs/rules/governance.md` §3.1](../../rules/governance.md) | 动手前必须先给候选库清单与对比；允许自研的**充要条件**四条；结论须可验证并留痕 |
| 搬运方式判定新增「优先开源库」口径 | [`docs/rules/idea-preflight.md` §1.3](../../rules/idea-preflight.md) | 对照基线表「搬运方式」列须写 `复用开源库（包名@版本）` 或 `自研（附候选库不可用理由）`；选型对比表模板为必填项 |

> 结论：成熟库已覆盖大量边界问题（异常语义、并发、平台差异、资源上限、编码边界、版本兼容）；自建通常只覆盖主路径，边界缺陷在生产才暴露，返工成本高于集成成本 —— 因此**先穷尽开源，把自建留给开源确实覆盖不到的部分**。
