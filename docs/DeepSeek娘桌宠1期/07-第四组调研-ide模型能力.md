# 07 - 第四组调研：ide 模型能力替代 DeepSeek 专属功能

> 结论先行：**花费统计/看板可基于 ide 现有用量事件体系落地，无需引入 DeepSeek 价目口径以外的外部依赖**；余额/天气与 ide 模型能力无关，属独立增量。

## 1. 关键发现：ide 用量事件体系已齐备

| 能力 | 位置 | 说明 |
| --- | --- | --- |
| 用量事件流 | `aiRuntime/ide/chat/usageStatsService.ts` → `readIdeUsageEvents()` | `IdeUsageEvent { at, modelId, threadId?, input?, output?, cacheRead?, cacheWrite?, mode?, purpose? }`，滚动保留 30 天 / 20000 条 |
| 逐会话缓存指标 | 同文件 `ThreadCacheMetrics` | turn 事件聚合，hitRate = cacheRead/input |
| 事件落账点 | ideChatService.ts 3 处 `recordUsageEvent`（:14839/:16504/:18195） | 正常轮 / 缓存预热 / 失败轮（purpose: turn-error） |
| 线程 token 用量 | 快照 `IdeChatThread.tokenUsage`、`agentSessions[].usage`、子任务 `usage` | 侧栏徽标已在消费 |

**结论：一期技术债中「Token 用量统计」的阻塞（时序未核实）已解除**——`work-end` 事件可按 threadId 过滤 `readIdeUsageEvents()` 聚合出本轮 input/output/cacheRead/cacheWrite，完成气泡可显示「消耗 X tokens」。

## 2. 逐项评估

| 原库功能 | ide 替代可行性 | 方案 | 优先级建议 |
| --- | --- | --- | --- |
| 完成气泡 token 消耗 | ✅ 高 | work-end 事件附带按 threadId 聚合的 usage（桥内调 readIdeUsageEvents 过滤） | 高（低成本） |
| 会话/本轮费用 pill | ⚠️ 中 | 需模型价目表（按 modelId 查单价）→ 项目无内置价目源；需新增价目配置（可复用 knowledge/配置存储） | 中 |
| 分时段花费看板 | ⚠️ 中 | usage 事件含时间戳，小时/日聚合纯前端可实现；依赖价目表 | 中（体量大） |
| 峰谷计价/节假日 | ❌ 低 | DeepSeek 专属口径，通用化意义弱 | 不做 |
| 💰 余额按钮 | ❌ 无关 | ide 无钱包体系；接第三方 API 需用户自配 Key | 低（可做成通用「API 余额」扩展） |
| ☁️ 天气按钮 | ✅ 高（与模型无关） | 新增 nodeServer 路由 fetch wttr.in + WWO 码本地映射（纯增量） | 中 |

## 3. 建议路线

1. **立即可做**：work-end 附带 token 聚合（无外部依赖，一次改动）
2. **需价目配置**：费用 pill + 看板（先做价目设置：modelId → 输入/输出/缓存 单价，用户可配）
3. **独立增量**：天气按钮（无依赖）
4. **不做**：峰谷计价、余额
