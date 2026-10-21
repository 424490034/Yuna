# 06 — WS-E：原生 Tokenizer（设计）

> 任务明细见 [01-工作量总表](./01-工作量总表.md#ws-e-原生-tokenizer8-任务--135-人日)。

## 1. 目标

把「上下文用了多少 token」的判定从**字符启发式估算**升级为**按模型族的精确计数**，并把计数结果缓存化，让压缩触发、预算拟合、计量条三条链路共用同一口径。

## 2. 现状锚点

| 位置 | 现状 |
|---|---|
| `ide/chat/chatContextCore.ts` | `estimateTextTokens`（字符启发式）、`estimateHistoryTokens`、`estimateHistoryTokensAnchored`（provider usage 锚定） |
| `core/outputBudgetCore.ts` | 预算拟合使用估算 + 锚定 |
| `ide/chat/usageStatsCore.ts` | 计量条口径（前缀固定开销、跨 step 累加已修） |
| 依赖 | `gpt-tokenizer@^3.4.0` **已在依赖中**，但仅被 `gateway/routes/messages.ts` 与 openclaw 编排使用，IDE 内核未用 |
| 原生层 | `src/binding.gyp` 单 target（C++/N-API，17 个源文件）；`src/native/shared/` 已有头文件共享目录 |

## 3. 方案对比与选型

| 方案 | 精度 | 成本 | 离线可复现 | 许可风险 | 结论 |
|---|---|---|---|---|---|
| 复用 `gpt-tokenizer`（仅 OpenAI 族） | OpenAI 族精确 | 极低（0.5 人日） | 是 | 无 | **作为第一层保底**（不单独成 WS，纳入 E5） |
| `src/native` 内 C++/N-API 精确计数（公开词表族） | 公开族精确 | 高（13.5 人日） | 需词表落盘 | 低（公开表） | **本期主线**（用户选定） |
| Claude 系精确词表 | 精确 | 极高 | 不可得 | 高（词表非公开） | **不可行**，见 R2 |
| Rust 源码引入（引入 Cargo 工具链） | 精确 | 中高 | 需 Rust 工具链 | 视来源而定 | 本仓库无 Rust 基建（无 `Cargo.toml`），不采纳 |

**选型结论**：在 `src/native` 新增 C++/N-API 计数模块，覆盖**公开可得词表族**；Claude 系维持「provider usage 锚定 + 保守系数」路径（已有 `estimateHistoryTokensAnchored`），并在文档中明确该口径差异。

## 4. 设计

### 4.1 编码族表（E1）

| 族 | 词表来源 | 可得性 | 本期 |
|---|---|---|---|
| `o200k_base` / `cl100k_base` | 公开 tiktoken 表 | 可得 | ✅ 精确 |
| `qwen3` | 公开分词器表 | 可得 | ✅ 精确 |
| `deepseek-v3` | 公开分词器表 | 可得 | ✅ 精确 |
| `kimi-k2` | 公开分词器表 | 可得 | ✅ 精确 |
| `glm5` | 公开分词器表 | 可得 | ✅ 精确 |
| `claude-v3 / v47 / v5` | 非公开 | 不可得 | ❌ 走锚定兜底 |
| 未知模型 | — | — | ❌ 走启发式兜底 |

```ts
// info 编码族标识
export type TokenizerFamily =
  | 'o200k' | 'cl100k' | 'qwen3' | 'deepseek-v3' | 'kimi-k2' | 'glm5' | 'heuristic';

// info 模型 → 编码族映射结果
export interface TokenizerResolution {
  // info 解析出的编码族
  family: TokenizerFamily;
  // info 是否为精确计数
  exact: boolean;
  // info 不可精确时的原因
  reason?: string;
}
```

### 4.2 C++ 计数模块（E2/E4）

- 实现：字节级 BPE（trie 前缀树 + 合并优先级），表文件按族加载
- 导出接口：
  ```cpp
  // info 计数入口：按编码族返回 token 数
  Napi::Value CountTokens(const Napi::CallbackInfo& info);
  // info 表可用性查询
  Napi::Value AvailableFamilies(const Napi::CallbackInfo& info);
  ```
- 加载失败/表缺失 → 抛错，由 TS 门面捕获并降级（**永不因 tokenizer 不可用而阻断会话**）
- 构建：`src/binding.gyp` 的 `sources` 追加新文件；`pnpm run gyp-rebuild` 产出

### 4.3 词表资源（E3）

| 方案 | 体积 | 离线 | 决策 |
|---|---|---|---|
| 构建期脚本下载落盘到 `src/native/resources/tokenizer/`（不进版本库） | 约 2–4MB | 需首次联网 | **采用**（`.gitignore` 登记 + 校验和文件） |
| 表入版本库 | 同上 | 完全离线 | 备选（体积与评审成本高） |

脚本职责：`scripts/build-tokenizer-tables.mjs`——下载 → 校验（SHA-256）→ 转换格式 → 落盘 → 输出清单；缺表时给出明确安装指引。

### 4.4 TS 门面与缓存（E5/F8）

```ts
// info 计数门面输入
export interface CountTokensInput {
  // info 文本内容
  text: string;
  // info 模型标识
  modelId: string;
  // info 消息序号（用于缓存键）
  entryId?: string;
}

// info 计数门面输出
export interface CountTokensResult {
  // info token 数
  tokens: number;
  // info 使用的编码族
  family: TokenizerFamily;
  // info 是否精确
  exact: boolean;
}
```

缓存键：`(family, entryId, 内容指纹)`；内容变更即失效（内容指纹取轻量 hash）。

### 4.5 接入点（E6）

| 接入点 | 改动 |
|---|---|
| `chatContextCore.ts` 的 `estimateTextTokens` / `estimateHistoryTokens` | 改走门面（精确优先，兜底保持原行为） |
| `core/outputBudgetCore.ts` | 预算拟合使用精确值，窗口余量更准 |
| `ide/chat/usageStatsCore.ts` | 计量条使用精确值（provider 报告仍优先） |
| WS-F F8 | 逐消息估算 memo 与门面共用缓存 |

## 5. 风险与应对

| 风险 | 等级 | 应对 |
|---|---|---|
| R2 Claude 系词表不可得 | 极高 | 明确排除该族；用 provider usage 锚定覆盖实际主力模型；对外说明口径差异 |
| 词表体积与打包 | 中 | 资源不进版本库；打包阶段校验表存在性 |
| 表格式与算法细节偏差 | 中 | 与参考实现对拍（E7），误差 ≤1% 方可放行 |
| 原生模块不可用（构建失败/平台差异） | 中 | 门面统一降级到 `gpt-tokenizer` → 启发式，两级兜底 |

## 6. 验收证据

1. 对拍测试：同批文本在 TS 参考实现与原生模块的 token 数误差 ≤1%
2. 单元测试：族解析、缓存命中、表缺失降级、原生抛错降级
3. 端到端：同一长会话在改造前后压缩触发点差异可解释（精确计数使触发更准）
4. 门禁：`pnpm run gyp-rebuild` 成功 + `npx jest src/main/utils/aiRuntime/ide/chat/tokenizer`
