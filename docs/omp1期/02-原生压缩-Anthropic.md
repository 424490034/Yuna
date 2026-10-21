# 02 — WS-A：Anthropic 原生压缩（设计）

> 任务明细见 [01-工作量总表](./01-工作量总表.md#ws-a-anthropic-原生压缩8-任务--85-人日)。本文只写设计、契约与决策。

## 1. 目标

把「压缩」从**本仓库自己发一次摘要模型调用**升级为**provider 侧压缩**：
请求体与常规轮一致（system/tools/history/thinking 设置同源），只发送待摘要前缀，provider 返回**签名块**，该块原样回放到后续请求。

## 2. 现状锚点

| 位置 | 现状 |
|---|---|
| `ide/chat/chatContextCore.ts` | `compactHistoryForSend` / `compactModelMessagesForStep` 在发送前裁剪与摘要 |
| `ide/chat/ideChatService.ts:1912/1922/2025` | `compactHistoryForSend` 三个调用点（发送前裁剪口径统一入口） |
| `ide/chat/compactionPersistCore.ts` | 压缩结果落库 |
| `ide/session/sessionEntriesCore.ts` | `CompactionEntry` 现有字段不足以承载签名块 → WS-A A5 需扩展 |
| `core/modelFactory.ts` | Anthropic 走 `@ai-sdk/anthropic`；`apiProtocol='anthropic-messages'` |
| `core/anthropicHeaders.ts` | 已有 beta 标志装配入口（web search / interleaved thinking）→ 压缩 beta 标志从此处注入 |

## 3. 设计

### 3.1 能力判定（A1）

判定输入三元组 `(vendorId, apiProtocol, modelId)`，输出 `NativeCompactionSupport`：

```ts
// info 原生压缩能力判定结果
export interface NativeCompactionSupport {
  // info 是否支持服务端压缩
  supported: boolean;
  // info 压缩线路标识
  line: 'anthropic-messages' | 'bedrock-converse' | 'none';
  // info 不可用原因（用于可观测）
  reason?: string;
}
```

判定规则（**禁止按 vendor 粗判**，见风险 R5）：
1. `apiProtocol !== 'anthropic-messages'` → 不支持
2. 官方 Anthropic 端点 + 模型在支持名录内 → 支持
3. 自建代理（`ANTHROPIC_BASE_URL` 重定向）→ 默认不支持，除非该端点显式声明 `remoteCompaction.enabled`
4. Bedrock → 走 `bedrock-converse` 线路（转译同一契约）
5. OpenRouter 等聚合端点 → 不支持（聚合层不暴露该 beta）

### 3.2 压缩请求（A2/A3）

- 端点：`POST {baseUrl}/messages`，头含 `anthropic-beta: compact-2026-09-04`
- 体：与常规轮**同源**（同 system、同 tools、同 thinking 设置），仅历史裁剪到待摘要前缀
- 传输：复用 `core/llmTransportCore.ts` 的重试与错误分类；5xx/429 走既有退避；4xx 直接判失败并回退本地摘要
- 幂等：压缩请求带客户端幂等键，避免重试造成重复压缩块

### 3.3 签名块回放（A4）

- provider 返回的块**按字节原样**保存到 `CompactionEntry`（新增 `provider / content / signature / toolChanges / usedTokens`）
- 后续轮次：把该块作为**前序上下文**原样发出；保留尾段（压缩边界之后的真实消息）**不重写**
- 关键约束：签名块一旦归一化（改空白/改字段顺序）即失效 → 存储与回放路径禁止任何字符串加工

### 3.4 仲裁（A6）

| 情况 | 处置 |
|---|---|
| 能力判定不支持 | 走现有本地摘要（不改动现有链路） |
| 原生压缩请求失败（4xx/网络） | 回退本地摘要 + 记录回退事件 |
| 原生压缩成功但返回块结构异常 | 判失败回退 |
| 原生压缩收益低于地板 | 不触发（与现有 `MIN_PRUNE_TOKENS` 地板一致） |

配置开关：`ide/settings/*` 新增 `nativeCompaction.enabled`（默认探测后自动开，可强制关）。

## 4. 关键决策

| 决策 | 选择 | 理由 |
|---|---|---|
| 是否自建裸 HTTP 客户端 | 是 | 现有 SDK 不支持该 beta；裸 HTTP 是唯一路径 |
| 签名块是否降级为纯文本摘要 | 否（保留签名优先） | 降级可作兜底，但不能作为默认，否则失去缓存与计费一致性 |
| 与本地摘要的关系 | 原生优先，失败回退 | 保证任何环境都不丢上下文 |
| 端点范围 | 官方 Anthropic + 显式声明的端点 | 聚合端点不暴露该 beta，硬试会 400 |

## 5. 风险与应对

| 风险 | 应对 |
|---|---|
| R1 契约细节与账号权限未实测 | A0 探针任务先行（0.5 人日），失败即整线降级 |
| R3 beta 契约可能变更 | 全部请求/响应解析收敛到单一适配文件，契约变更只改该文件 |
| 签名块在落库后失效 | 落库即校验结构；回放前校验签名存在；缺失即回退本地摘要 |

## 6. 验收证据

1. 单元测试：请求体结构、beta 头、前缀切分与真实发送逐字段一致、签名块字节不变、失败回退四组
2. 端到端：配置 Anthropic 协议模型 → 触发压缩 → 观察下一轮请求体含压缩块且历史消息未丢
3. 门禁：`pnpm run typecheck` / `npx jest src/main/utils/aiRuntime/ide/chat/nativeCompaction` / `pnpm run rules:check`
