## 架构决策

### 总体策略

本次变更涉及 7 个功能领域，采用**分领域独立设计、共享基础设施**的策略。所有新工具复用 aiRuntime 现有的 ToolRegistry / ToolApproval / StreamManager 基础设施，不引入新的核心抽象层。

### 1. RAG 知识库工具接入

**决策**：直接复用 `src/main/utils/ai/tools/repository/` 已有的 EmbeddingService / ReindexService / searchKnowledge，封装为 aiRuntime 内置工具。

- `kb__search`：调用 `searchKnowledge()`，支持 hybrid/vector/keyword 三种模式，参数对齐知识库配置
- `kb__read`：分页读取知识库文档（8000 字/页），复用知识库 chunk 存储
- `kb__manage`：封装 ReindexService 的 add/delete/refresh 操作
- **Embedding 模型选择 UI**：在 `KnowledgeOperateForm.tsx` 的高级配置区新增 Embedding 模型选择器（从 Provider 账户列表筛选支持 embedding 的模型）、向量维度输入、Rerank 模型选择器

**数据流**：用户选择 embedding 模型 → 存储 `embeddingModelId`（`providerKey/modelId`） → EmbeddingService 通过 `resolveRuntimeConfigForAccount` 解析配置 → 调用 AI SDK `embedMany()`

### 2. 上下文压缩 compact

**决策**：在 `contextCompressor.ts` 新增 compact 路径，与现有 trim 路径并行。

- `decideCompression` 扩展：超阈值时返回 `shouldCompact: true` + 需要摘要的消息范围
- compact 执行：提取被裁剪消息 → 构建 summary prompt → 调用当前模型生成摘要 → 用 `{ role: 'system', content: summary }` 替代
- 事件链：compact-start → 调用模型 → compact-complete（或 compact-error）→ StreamManager 广播
- 触发时机：在 AiRuntimeCore 的 streamChat 前置检查中，当 `decideCompression` 返回 `shouldCompact` 时执行

**与 Steer 的交互**：compact 完成后通过 StreamManager 广播 compact-complete chunk，渲染端 UI 展示"上下文已压缩"提示

### 3. Channels 全链路打通

**决策**：以最小改动打通现有架构，不重构。

**修复路径**（6 处断路）：
1. **适配器注册**：在 `ChannelAdapterRegistry.init()` 中注册四个适配器工厂
2. **入站消息处理器**：在 init 中调用 `setInboundHandler()`，将消息路由到 aiRuntime 的 streamChat
3. **Webhook 接线**：`channelWebhookHandler` 调用 `ChannelMessageHandler.handleIncoming()`
4. **AI Runtime 对接**：`ChannelNormalizer.toYuanUIMessages()` 输出接入 AiRuntimeCore
5. **OutboundChunkCollector 接通**：AI 流式输出 → collector → adapter.send()
6. **清理冲突**：删除孤儿文件 `ChannelAdapter.ts`（EventEmitter 版），保留 `types.ts` 中的抽象基类

**与 OpenClaw Channels 的关系**：本期仅打通 Native Channels（UI 连接的这套），OpenClaw Channels 独立系统不在本次范围。后续可评估合并。

### 4. Steer 主流转向

**决策**：在 StreamManager 新增 `steer(topicId, message)` 方法。

- **注入点**：aiRuntimeCore 的 stopConditions 钩子已有 `steerYield` 预留位置。steer 消息追加到当前 turn 的 pending 消息队列，在下一个 tool-call 边界被注入
- **不中断流**：steer 不调用 abort，而是通过 `AiRuntimeCore` 内部的 message queue 追加指令
- **IPC 接口**：新增 nodeServer 路由 `/ai/stream/steer`，渲染端通过 useRequest 调用
- **UI**：对话页面新增"快速引导"输入框（类似子智能体的 steer UI）

### 5. Slash 命令扩展

**决策**：前后端两层注册系统。

- **渲染端**：`ChatInput.tsx` 重构为 SlashCommandRegistry，支持内置命令和插件注册
- **主进程**：部分命令（/compact、/usage）需要后端数据，通过 nodeServer 路由获取
- **命令清单**：
  - `/new`、`/reset`、`/clear`（保留现有）
  - `/compact`（触发 compact 压缩）
  - `/context`（查看上下文 token 用量）
  - `/usage`（查看本次会话 token 消耗统计）

### 6. 本地推理 Worker

**决策**：独立 Worker 进程，通过 nodeServer 通信。

- **Embedding Worker**：`@xenova/transformers` + Qwen3-Embedding 模型，Worker 进程加载模型并暴露 embed 接口
- **OCR Worker**：PaddleOCR（`ppu-paddle-ocr`），Worker 进程执行 OCR 推理
- **集成**：EmbeddingService 检测 `embeddingModelId === 'local'` 时路由到本地 Worker；OCR 结果作为图片附件的文本提取
- **生命周期**：Worker 懒加载（首次使用时启动），空闲超时自动退出释放内存

### 7. Agent 自治工具

**决策**：作为 aiRuntime 内置工具注册，defer 策略各异。

| 工具 | defer | 审批 | 说明 |
|------|-------|------|------|
| `cron` | auto | 是 | 定时任务管理，需要审批避免恶意调度 |
| `notify` | auto | 否 | 系统通知，使用 Electron Notification API |
| `config` | auto | 是 | 读写 Agent 配置，需要审批避免覆盖关键设置 |
| `report_artifacts` | never | 否 | 声明交付文件，仅为元数据标记 |

## 方案选型

| 决策点 | 选择 | 理由 |
|--------|------|------|
| RAG 搜索调用方式 | 直接调用现有 searchKnowledge | 避免重复实现，已有 FTS5 + 向量 + RRF 混合搜索 |
| compact 模型选择 | 复用当前对话模型 | 无需额外配置，用户已选择的模型即可生成摘要 |
| Channels 对接目标 | aiRuntime（非 OpenClaw Gateway） | UI 操作的是 Native Channels，保持一致性 |
| steer 实现层 | StreamManager + stopConditions | 利用已有预留位置，最小改动 |
| 本地 embedding 框架 | @xenova/transformers | 浏览器/Node 兼容，模型生态丰富 |
| OCR 引擎 | PaddleOCR | 中文识别效果好，cherry-studio 也用此方案 |

## 数据流

```
用户操作 → 渲染端 → nodeServer → aiRuntime
                                ├─ RAG: kb__search → searchKnowledge → EmbeddingService → 向量搜索
                                ├─ Compact: decideCompression → 模型摘要 → summary 替换
                                ├─ Steer: StreamManager.steer → stopConditions → 消息注入
                                └─ Channels: webhook → handleIncoming → streamChat → collector → 渠道
```
