# 第十一期 W1 · 04-provider 交付证据

> 工作区：`D:\code\me\yuan-platform-wt11\04-provider`；分支 `p14/04-provider`；基线 `c4b832697`。
> 范围：按 `67-第十一期并行搬运计划.md` §4 04-provider 任务卡执行。
> 约束：本轨不运行 pnpm / jest / tsc / eslint / build / install；测试仅编写，统一由主控门禁执行。

---

## 1. 改动文件

### 1.1 默认压缩阈值 690K 封顶（任务 1）

- `src/main/utils/aiRuntime/ide/chat/modelCompactionThresholdCore.ts`
  - 新增 `DEFAULT_THRESHOLD_CEILING_TOKENS = 690_000`；
  - 默认窗口档位表路径在宽窗口按 `min(floor(有效窗口×比例), 690000)` 封顶；
  - 结果新增可选 `ceilingApplied`；
  - 显式配置（`fixedTokens` / `threshold`）与窗口未知回退路径不封顶，保持用户已调优触发点。
- `src/main/utils/aiRuntime/ide/chat/__tests__/modelCompactionThresholdCore.test.ts`
  - 更新 1M 窗口期望为 690000；新增 200K 不封顶、显式 `fixedTokens=800000` 不受封顶用例。

### 1.2 OAuth 安全与生命周期（任务 2）

- `src/main/utils/aiHelper/ai/provider/omp/secureCompare.ts`（新增）
  - `timingSafeEqualBytes` / `timingSafeEqualString`：长度差并入 diff、遍历较长输入全部字节，纯 XOR，不依赖 `node:crypto`。
- `src/main/utils/aiHelper/ai/provider/omp/oauthFlow.ts`
  - `parseOmpCallbackInput`：完整 URL / 原生 scheme / 查询串 / 裸授权码解析；
  - `resolveOmpOAuthCallback`：恒定时间 state 比较；`access_denied` 且 state 匹配 = `canceled`；state 不匹配的错误回调 = `ignored`（防伪造取消）；授权码 state 不匹配 = `failed{code:'state_mismatch'}`；
  - `awaitOmpOAuthCallback`：默认 300000ms 超时（失败语义，非取消），支持 `AbortSignal` 取消；
  - `runOmpSignOut`：hook 抛错仍无条件移除本地凭据并回传 `signOutError`；无凭据 `removed=false` 且不调 hook。
- `src/main/utils/aiHelper/ai/provider/omp/types.ts`
  - 新增 `OmpSignOutCredential` / `OmpSignOutOptions` / `OmpSignOutResult` / `OmpSignOutHook`；
  - `OmpProviderDefinition` 新增可选 `deviceBound` / `signOut` / `connectedName`。
- `src/main/utils/aiHelper/ai/provider/omp/index.ts`
  - 导出新增安全比较、回调解析/等待、登出编排与相关类型。
- 测试：`src/main/utils/aiHelper/ai/provider/omp/__tests__/secureCompare.test.ts`、`src/main/utils/aiHelper/ai/provider/omp/__tests__/oauthCallbackSecurity.test.ts`（新增）。

> 说明：本轨只补 OAuth 安全语义与纯函数编排，未改动 `ompProvider.ts` 的登录/登出接线；现有登录仍返回 `oauth_not_configured`，接线留给后续 consumer（见 §4）。

### 1.3 `summaryMaxTokens` / `handoffTimeoutSeconds` 设置（任务 3，注册在本轨）

- `src/main/utils/aiRuntime/prompt/compactionSettings.ts`
  - `CompactionSettings` 新增可选 `summaryMaxTokens` / `handoffTimeoutSeconds`；
  - 新增 `resolveSummaryMaxTokens`：未设置 → `min(0.8×reserve, 16384)`；显式设置 → 直接采用并 clamp 到摘要模型 maxTokens；
  - 新增 `resolveHandoffTimeoutMs`：0/undefined/非法 → 0（关闭）；正秒数 → 毫秒。
- `src/main/utils/aiRuntime/ide/settings/defaultSettingsCatalogCore.ts`
  - 注册 `compaction.summaryMaxTokens`（number，默认 0=自动，非负整数归一）；
  - 注册 `compaction.handoffTimeoutSeconds`（number，默认 0=关闭，非负整数归一）。
- 测试：`src/main/utils/aiRuntime/prompt/__tests__/compactionSettingsBudget.test.ts`（新增）、`defaultSettingsCatalogCore.test.ts`（追加）。
- 消费留给 07（本轨只注册/提供解析纯函数）。

### 1.4 reasoning 梯度对象发现（任务 4，默认模型采纳 No-Go）

- `src/main/utils/aiHelper/ai/provider/reasoningLadderCore.ts`（新增）
  - `DiscoveredReasoningLadder`（`efforts/defaultEffort/requiresEffort/source`）；
  - `extractDiscoveredReasoningLadder`：扁平方言优先于对象形态；`reasoning:true`=native、`false`=不支持；兼容 `[{effort}]` 项；非法输入不抛错。
- `src/main/utils/aiHelper/ai/provider/listModelsTypes.ts`
  - `ModelListItem` 新增可选 `reasoningLadder`。
- `src/main/utils/aiHelper/ai/provider/listModelsParse.ts`
  - 三种协议解析均附加 `reasoningLadder`（无梯度不产生键）。
- `src/main/utils/aiHelper/ai/provider/omp/catalogMerge.ts`
  - `OmpCatalogModelEntry` 新增 `reasoningLadder`；合并时本次优先、缺失沿用历史。
- 测试：`src/main/utils/aiHelper/ai/provider/__tests__/reasoningLadderDiscovery.test.ts`（新增）。
- **未改 `discoveredModelMetadataCore.ts`**（06 独占，仅只读消费）。梯度暂落在 `ModelListItem` / `OmpCatalogModelEntry` 顶层，待 06 schema 收敛。

> 登录后默认模型采纳：`412e55c17f` 不在 19.4.0（仅 19.4.1），按 **CT-12 默认模型 No-Go** 未实现。

### 1.5 P2 可做范围（任务 5）

- `src/main/utils/aiRuntime/core/tokenCounterCore.ts`
  - `TOKENIZER_FAMILY_ENCODINGS` 显式登记 `gemini4/gemma3/gemma4/llama4/minimax/muse`，无 native rank 表时显式降级 `o200k`（近似，不声称精确）。
- `src/main/utils/aiRuntime/ide/chat/__tests__/tokenCounterCore.test.ts`
  - 更新族集合锚定并新增近似族降级用例。
- **devin service tier 未做**：需 types/core/request/inherit/settings/catalog/gateway 全链路同步，按证据“不可拆半”暂缓。
- **限流粒度未新增实现**：与 01/05 错误分类重叠，本轨仅登记一致性核对。

---

## 2. 测试清单（仅编写，不运行）

| 文件 | 覆盖 |
|---|---|
| `ide/chat/__tests__/modelCompactionThresholdCore.test.ts` | 690K 封顶、不封顶分支、显式配置不封顶 |
| `prompt/__tests__/compactionSettingsBudget.test.ts` | summary 预算未设置/显式/clamp、handoff 0 与正秒 |
| `ide/settings/defaultSettingsCatalogCore.test.ts` | 两个新设置默认值与归一 |
| `omp/__tests__/secureCompare.test.ts` | 等长/不等长/超长/Unicode 恒定时间比较 |
| `omp/__tests__/oauthCallbackSecurity.test.ts` | state 不匹配、access_denied 取消/伪造忽略、超时、取消、signOut 失败仍移除 |
| `provider/__tests__/reasoningLadderDiscovery.test.ts` | 对象/嵌套/扁平优先/native/requiresEffort/非法；listModelsParse 与目录合并接线 |
| `ide/chat/__tests__/tokenCounterCore.test.ts` | 新 tokenizer 族显式降级 o200k |

---

## 3. 覆盖任务对照

| 67 §4 04-provider 条目 | 状态 |
|---|---|
| 1. 默认压缩阈值 690K 封顶 | 完成 |
| 2. OAuth 恒定时间 state / access_denied 取消 / 回调超时 / signOut | 完成（安全语义与纯函数编排；登录接线未改） |
| 3. `summaryMaxTokens` / `handoffTimeoutSeconds` 设置与消费 | 注册与解析完成；消费留 07 |
| 4. reasoning 梯度对象发现 | 完成；默认模型采纳按 No-Go 未实现 |
| 5. P2 tokenizer 新族 / devin / 限流粒度 | tokenizer 新族登记完成；devin 与限流粒度按可做范围暂缓 |

---

## 4. 06 / 07 消费点

### 06-catalog（PR-04，合并早于本轨）

- 将 `src/main/utils/aiHelper/ai/provider/reasoningLadderCore.ts` 的 `DiscoveredReasoningLadder` 并入 `DiscoveredModelMetadata`，并在 `parse/normalize/mergeDiscoveredModelMetadata` 透传，使梯度进入持久化元数据；
- 或在 06 的 schema 落地后，让 `listModelsParse` 改为写入 `metadata.reasoningLadder`，并移除本轨的顶层字段（二者保持一致即可）；
- 目录消费方可读 `OmpCatalogModelEntry.reasoningLadder`（当前已可用）作为过渡。

### 07-agent-memory

- 压缩摘要生成处调用 `resolveSummaryMaxTokens({ reserveTokens, configured: settings.summaryMaxTokens, modelMaxTokens })`；
- handoff 生成处用 `resolveHandoffTimeoutMs(settings.handoffTimeoutSeconds)` 设置墙钟超时，超时归类 `failed` 并回落下一压缩方法（与用户取消区分）；
- 读取设置键 `compaction.summaryMaxTokens` / `compaction.handoffTimeoutSeconds`（本轨已注册）；
- 阈值消费沿用 `resolveModelCompactionThreshold` 即自动获得 690K 封顶，无需额外常量。

---

## 5. 未完成 / 风险

1. **OAuth 登录/登出接线未改**：`ompProvider.ts` 仍为 `oauth_not_configured` 存根；`runOmpSignOut` 为纯编排，需后续 consumer 注入本地凭据移除回调与 provider hook。
2. **reasoning 梯度位置**：受“不改 `discoveredModelMetadataCore.ts`”边界约束，梯度落在 `ModelListItem` / `OmpCatalogModelEntry` 顶层；06 合并后需按 schema 收敛，避免双位置长期并存。
3. **默认模型采纳 No-Go**：`412e55c17f` 仅 19.4.1，未实现 `adoptDefaultModel`。
4. **devin service tier 未做**：跨 6 处链路，拆半会让 `isServiceTierFamily` 校验穿透。
5. **限流粒度未新增**：与 01/05 重叠，按证据只做一致性核对。
6. **测试未运行**：按指令仅编写，tsc/eslint/jest 由主控统一门禁执行。
7. **settings 默认语义**：`summaryMaxTokens` 用 0 表示未设置（上游为 undefined），`resolveSummaryMaxTokens` 已将 0/非正视为未设置。

---

## 6. 提交

- 代码/测试/证据主提交：`6d386ad65cc1c8aa6a9e2e18c60332f84055eb0a`
  - message：`feat(omp): 补齐 04-provider OAuth 与阈值设置`
- 本行 sha 回填为紧随其后的 docs 提交，HEAD 以 `git log` 为准。
