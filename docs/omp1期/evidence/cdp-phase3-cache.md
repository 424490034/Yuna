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

## 深挖第二轮：全链路残余隐患（静态审计 + 边界场景实测，2026-10-28）

**审计方式**：只读代理 10 项清单逐一取证 + CDP 边界探针 6 场景实测（长工具链/并发双线程/长输出追问/异常输入/快速连续中止/信号汇总，19.2 分钟全绿）。

**再修复 6 项（`23c5ba44`+`c161ac3c`，验收 PASS）**：

| # | 隐患 | 修复 |
| --- | --- | --- |
| F1 | 工具执行无限挂（pause 关 idle + hard 默认 0，挂死工具=整轮永久挂起） | 工具挂钟：pause 窗口纯墙钟 30min（env YUNA_AGENT_TOOL_WATCHDOG_MS/0 关闭），到点 'tool' 原因中止 |
| F2 | salvage/续写轮零字节退化（firstChunk 看门狗不重装→900s 才判决且不计网关冷却→挂死网关反复每轮白等 15min） | rearmFirstChunk() 四类流重建点重装；salvage 零字节计入 recordGatewayZeroByteTimeout |
| F3 | Retry-After 无上限（网关 429 返回 1h→单轮建连拖小时级） | parseRetryAfterMs 与 60s 上限取 min（双消费点同源） |
| F4 | drop-continue 流重建路径漏接 onKeepalive（心跳流被误杀） | 五路径接线齐全（一行补齐+契约测试锚定） |
| F5 | data 帧 `{"type":"ping"}` 心跳被静默丢弃（活连接 900s 被误杀） | 解析器产出保活 raw part，keepalive 预算识别（普通无 choices 帧语义不变） |
| F6 | AIRUNTIME_SERVER_ERROR 下划线形态不命中 salvage transient regex | `server[ _]error` 补齐 |

**实测新证据**：多步工具链 8 次 doStream 串行 57s 无停滞且 compReuse=hit 全程保持；并发双线程事件按 threadId 隔离零串线；长输出 4296 字追问精确回看第三章标题；快速连续中止×3 全部干净收敛（中止对账兜底真实生效）；idle/first-event timeout 全场景 0 次。

**备案 4 项（已全部修复，2026-10-28 第二轮，`a51a57a1`+`cccd43bb`，验收 PASS）**：

| # | 备案隐患 | omp 语义 | 修复 |
| --- | --- | --- | --- |
| R1 | 重试乘法无轮级墙钟（最坏 ~8h 空转） | 重试不延长调用方时限（hint 设置时 SDK 重试归零） | roundHardTimeoutMs 缺省 0→**1h**（armHard 纯墙钟，hardMs≥idle 抬升；env/设置域/0 关闭保留） |
| R2 | FIRST_CHUNK_MS=0 双关连带关 headers timeout | env=0 关「看门狗」，请求级超时独立推导（SDK 缺省仍生效） | headers timeout 恒 max(300s, idle) 兜底，0 仅关流首包看门狗；YUNA_API_TIMEOUT_MS 优先不变 |
| R3 | 失败轮 usage 静默丢失 | a9ff7cbdb3：中止 attempt 携带 partial usage 照常入账（全零兜底） | onStepFinish 实时累计 → recordTurnErrorUsage（purpose='turn-error'，recorded 防双计）接线 12 处收尾点；缓存聚合排除不污染 cacheRate |
| R4 | 轮内压缩计入主流 idle 预算（上沿连坐） | 每请求独立流看门狗 | 轮内压缩 pause/resume try/finally 包裹（工具挂钟 30min 兜底；/compact 手动命令有运行中守卫独立作用域） |

**CDP 观测新发现**：新线程首轮 compReuse=miss:slot-miss（217KB 系统提示每线程首建，槽位缓存策略有优化空间——未立项）。

## 原 T1-T3 备案

- T1 脚本报 0 字为轮转读取时序（turn 结束后信封轮转），以主进程日志 chars 口径为准（chars=3034 实证无中断）
- 逐线程 threadMetrics=null：usage 事件按 dataDir（C:/Users/Public）外落、当前线程事件待落账；全局聚合指标已在位（cacheRate=87.19%），机制完整
- GFM 表格对齐：DOM 实证为内联 style（`style="text-align: center"`）——C.8 的 `[align]` CSS 为冗余兜底无害
