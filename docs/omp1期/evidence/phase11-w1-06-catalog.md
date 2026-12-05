# 第十一期 W1 · 06-catalog 交付证据

- 工作区：`D:\code\me\yuan-platform-wt11\06-catalog`
- 分支：`p14/06-catalog`
- 基线：`c4b832697`
- 代码提交：`c88dc4e8c`（`feat(omp): 补齐 06-catalog 身份键与能力价格模型`）
- 约束：本轨独占 `aiHelper/ai/provider/discoveredModelMetadataCore.ts` 写权限；04-provider 只读消费。
- 门禁说明：按要求仅写测试、未运行 jest/typecheck/lint/构建，统一由主控执行。

## 1. 改动文件

### 新增

| 文件 | 说明 |
|---|---|
| `src/main/utils/aiRuntime/core/thinkingLadderCore.ts` | 开放档位思考阶梯映射层：档位归一/别名、可用集、向下钳制、默认档、wire id 路由、未验证降级、全局档位桥接 |
| `src/main/utils/aiRuntime/core/providerIdentityKeyCore.ts` | Provider 身份键派生与解析：provider/协议/host/账户/构建版本五段稳定键，URI 编码往返 |
| `src/main/utils/aiRuntime/core/providerPresetRegistry.ts` | Provider 预设映射表与别名归一（开放字符串，不新增封闭类型） |
| `src/main/utils/aiRuntime/core/__tests__/thinkingLadderCore.test.ts` | 思考阶梯映射层单测 |
| `src/main/utils/aiRuntime/core/__tests__/providerIdentityKeyCore.test.ts` | 身份键与预设映射单测 |

### 修改

| 文件 | 说明 |
|---|---|
| `src/main/utils/aiHelper/ai/provider/discoveredModelMetadataCore.ts` | 发现元数据新增长上下文分档、serviceTierCost、pricingStatus、能力标志族、扩展上下文窗口、每模型思考阶梯；parse/normalize/merge 全链路补齐 |
| `src/main/utils/aiHelper/ai/provider/__tests__/discoveredModelMetadataCore.test.ts` | 扩写新增字段解析/归一/合并用例 |
| `src/main/utils/aiRuntime/core/types.ts` | `ModelCapabilities` 追加可选能力标志、扩展上下文、可用档位与强制思考位（仅可选字段） |
| `src/main/utils/aiRuntime/core/modelCapabilities.ts` | 发现元数据能力标志/思考阶梯映射进能力解析结果 |
| `src/main/utils/aiRuntime/core/serviceTierRequestCore.ts` | 新增目录成本倍率覆盖 `serviceTierCostMultiplierWithSource`；请求决策与提示支持覆盖 |
| `src/main/utils/aiRuntime/core/serviceTierCore.ts` | 门面导出新增成本覆盖函数与来源类型 |
| `src/main/utils/aiRuntime/core/__tests__/serviceTierCore.test.ts` | 扩写成本覆盖用例 |
| `src/main/utils/aiRuntime/core/__tests__/modelCapabilities.discovered.test.ts` | 扩写能力标志/思考阶梯映射用例 |
| `src/main/utils/aiRuntime/ide/stats/pricingCatalogCore.ts` | 新增发现单价长上下文选择 `selectDiscoveredPricingForInput` |
| `src/main/utils/aiRuntime/ide/stats/pricingCatalog.ts` | 查询时按输入 token 应用发现长上下文分档 |
| `src/main/utils/aiRuntime/ide/stats/__tests__/pricingCatalogCore.test.ts` | 扩写发现长上下文选择用例 |
| `src/main/utils/aiRuntime/ide/stats/__tests__/pricingCatalogDiscovered.test.ts` | 扩写发现长上下文分档接入用例 |

## 2. 测试清单（只写未运行）

新增/扩写合计约 51 个用例：

| 测试文件 | 用例数 | 覆盖点 |
|---|---:|---|
| `core/__tests__/thinkingLadderCore.test.ts` | 22 | 档位归一/别名/去重/排序；推理开关；直接命中/向下钳制/未知档回退/关闭与强制思考；effortMap 映射与回路；默认档；wire id 路由；未验证降级；全局档位桥接 |
| `core/__tests__/providerIdentityKeyCore.test.ts` | 7 | 大小写/协议/尾斜杠稳定性；账户与构建版本隔离；特殊字符往返；缺失段；空键；provider 别名归一；未知 provider 透传 |
| `aiHelper/.../discoveredModelMetadataCore.test.ts` | 11 | 长上下文分档（按 token 换算、缺腿丢弃）；serviceTierCost 过滤；扩展上下文窗口/价格状态；能力标志族；thinking 对象与数组形态；无信号不产键；新增字段归一与合并 |
| `core/__tests__/serviceTierCore.test.ts` | 3 | 目录倍率覆盖优先；非法/缺失回退 API 默认；请求决策与提示读取覆盖 |
| `core/__tests__/modelCapabilities.discovered.test.ts` | 2 | 能力标志/扩展上下文映射；思考阶梯映射可用档位与强制思考 |
| `ide/stats/__tests__/pricingCatalogCore.test.ts` | 4 | 发现长上下文阈值切换、inclusive 边界、缓存腿回退、空值保护 |
| `ide/stats/__tests__/pricingCatalogDiscovered.test.ts` | 2 | 发现长上下文分档按 token 切换；边界切换 |

## 3. 覆盖任务

| 67 §4 任务 | 落点 | 状态 |
|---|---|---|
| 1. provider 身份键与 thinking 阶梯模型（不采用封闭枚举，建立映射层） | `providerIdentityKeyCore.ts` + `providerPresetRegistry.ts` + `thinkingLadderCore.ts`；`DiscoveredModelMetadata.thinking` 解析与合并；`modelCapabilities` 暴露 `thinkingLadder/supportedEfforts/reasoningRequired` | 完成（契约与映射层；档位为开放字符串） |
| 2. 价格/context 长上下文分级、serviceTierCost | `DiscoveredModelMetadata.longContext/serviceTierCost/pricingStatus/maxContextWindow/contextWindowAuthoritative/longContextWindowUncapped`；`pricingCatalog` 长上下文分档选择；`serviceTierRequestCore` 目录倍率覆盖 | 完成 |
| 3. 能力标志族 | `DiscoveredCapabilityFlags` 九项；`ModelCapabilities` 可选字段；`modelCapabilities` 映射 | 完成 |

类型边界：仅新增可选字段/新增独立类型，未追加任何 19.4.1-only catalog 字段；改动字段均可在 19.4.0 的 catalog 类型中找到。

## 4. 04-provider 消费点

1. **思考阶梯**：读取 `DiscoveredModelMetadata.thinking`（`ThinkingLadderConfig`）或能力解析结果 `resolveModelCapabilities(...).thinkingLadder/supportedEfforts/reasoningRequired`，用于 reasoning 梯度发现与登录后默认模型档位采纳。
2. **身份键**：`deriveProviderIdentityKey` / `parseProviderIdentityKey` 供 thinking 元数据、价格缓存与 serviceTier 缓存按 provider/协议/端点/账户/构建版本隔离。
3. **Provider 别名**：`canonicalProviderType` 把历史别名（如 `google-interactions`、`dashscope`、`kimi-code-global`）归一为规范 id，04 可直接复用，不需新增封闭枚举。
4. **价格/上下文**：读取 `DiscoveredModelMetadata.longContext/serviceTierCost/pricingStatus/maxContextWindow/contextWindowAuthoritative/longContextWindowUncapped`；长上下文发现价已由 `pricingCatalog` 自动按输入 token 切换。
5. **能力标志**：`resolveModelCapabilities(...)` 已透出 `supportsComputerUse/hostedImage/imageModel/webSearchModel/omitMaxOutputTokens/requiresGlyphTokenization/toolSchemasInContext/requiresToolResultImageHoisting/supportsAssistantPrefill` 等可选位。
6. **serviceTier 成本**：`serviceTierCostMultiplierWithSource` 与 `resolveServiceTierForRequest({ serviceTierCost })` 接受 04 传入的目录倍率。

## 5. 未完成 / 风险

1. **未运行门禁**：按要求未执行 jest/typecheck/lint/build；测试与类型结论以主控统一门禁为准。
2. **契约先行**：`providerIdentityKeyCore.ts` 与 `providerPresetRegistry.ts` 为下游消费的映射层契约，本分支尚无 04 侧调用点；不涉及 UI 占位或 mock。
3. **思考阶梯 UI 未改**：本轮只做发现层解析/归一/能力透出，未改 `ModelPickerOptionsPanel` 等 UI；按产品确认后再接入。
4. **serviceTierCost 接线**：核心倍率覆盖与解析已就绪，实际请求链路将 `serviceTierCost` 传入由 04 完成；本轮未改 04 所属请求装配。
5. **长上下文分档口径**：发现源若只给阈值不齐输入/输出腿，按“宁可缺也不错”丢弃；不会产生半截分档。
6. **共享文件编译面**：`core/types.ts` 的 `ModelCapabilities` 仅追加可选字段，未改既有必填与返回类型；合并顺序仍按 06 → 04。
7. **未知档位**：开放档位保留未知字符串并排在已知档位之后，钳制时未知请求回退最低档；消费方需按模型阶梯渲染。

## 6. 提交

- 代码提交：`c88dc4e8c`
- 本证据文件随独立 docs 提交登记（不推送）。
