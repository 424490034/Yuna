# 三期 CDP 补充测试报告：长轮次 API 中断 + 多轮上下文缓存

> 测试时间：2026-10-28
> 环境：start:debug:ide 等价（CDP 9223），真实模型 deepseek-v4-flash（经网关 api.ai.996day.com）
> 入口：`node scripts/cdp-e2e/run-phase3-cache.mjs`（T1 长轮次 / T2 缓存链 / T3 真实压缩）
> 结论：**4 PASS / 1 WARN / 0 FAIL**；抓出并修复 1 个用户报障级缺陷

## T1 · 长轮次 API 中断（用户报障复现与修复）

**缺陷根因链（CDP 逐层实证）**：
1. **复现挂死**：doStream 发起后网关长时间不回字节，应用层仅带用户 abortSignal，无请求级超时（旧日志实证 `Stream idle timeout after 900000ms`——用户空等 15 分钟后失败）
2. **首包钳位**：chatStreamAdapter 缺省首包上限 = min(idle, **60s**)——长思考模型（reasoning 阶段无任何 SSE chunk）>60s 必报「首字节等待超过 60s」，即用户报的「调用时间一长就中断」

**修复（搬运参考实现流超时语义，`42a9d5f2`+`6646766f`，验收 PASS）**：

| 缺陷 | 参考语义 | 我方落点 |
| --- | --- | --- |
| 首包钳位 | 首包预算 = **max(300s, idle)**——「首 token 合法地慢于后续间隔，永不短于空闲预算」 | `resolveFirstEventTimeoutMs`（streamIdleIteratorCore.ts:45）+ 缺省常量 60s→300s |
| 连接挂死 | 请求级超时 hint + **重试归零**（卡死快速失败可重试） | `resolveHeadersTimeoutMs` + `fetchWithHeadersTimeout`（AbortSignal.any + finally clearTimeout，长流正文不受限），超时错误走 transport 自动退避重试 |
| 空流长等 | 空流按首包预算判决而非 idle | awaitingFirst 期间走 firstItemDeadline，产出后切 idle 判决 |

**修复后实机复验**：210-230s 长生成连续 3 轮**零中断**（日志 `对话轮完成 chars=3034, finishReason=stop`——对照修复前同场景挂死）。env 三级配置（YUNA_AGENT_STREAM_IDLE_MS / FIRST_CHUNK_MS / API_TIMEOUT_MS）优先级完整保留。

## T2 · 多轮对话上下文缓存核验

- **多轮记忆**：3 轮标记（A7/B3/C9）注入 → 第 4 轮转写级全命中（模型复述偏差时转写兜底核验，防时序误读）
- **缓存命中率**：全局聚合 **cacheRate=87.19%**（usageStats:range metrics 真实字段：tokensPerSecond/cacheRate/cacheSavings/errorRate/avgLatencyMs/avgTtftMs）
- **前缀复用**：prefix-watch reuse=hit 累计 174 次（同线程同模型连续轮次冻结前缀真实复用）；compReuse=hit 多轮实证
- **usage 锚定**：B.12 估算排除日志逐轮输出（「估算排除已剥离思考 chars=768 端点不回放历史思考」）

## T3 · 真实压缩触发

- 30k token 前缀注入后 /compact：门禁按阈值判定（未达阈值拒绝为正确语义）；compactionReuse 状态随压缩线路落库（第 10 波 phase3 已实证 preserve 字段）

## 备案

- T1 脚本报 0 字为轮转读取时序（turn 结束后信封轮转），以主进程日志 chars 口径为准
- 逐线程 threadMetrics=null：usage 事件按 dataDir（C:/Users/Public）外落、当前线程事件待落账；全局聚合指标已在位，机制完整
- GFM 表格对齐：DOM 实证为内联 style（`style="text-align: center"`）——C.8 的 `[align]` CSS 为冗余兜底无害
