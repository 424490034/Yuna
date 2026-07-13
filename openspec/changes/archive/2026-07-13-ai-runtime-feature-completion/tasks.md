## 任务清单

### 1. RAG 知识库工具接入 aiRuntime

- [x] 1.1 新增 `kb__search` 内置工具：封装 `searchKnowledge()`，支持 hybrid/vector/keyword 搜索模式参数，返回 JSON 结果
- [x] 1.2 新增 `kb__read` 内置工具：分页读取知识库文档内容（8000 字/页），支持 grep 模式
- [x] 1.3 新增 `kb__manage` 内置工具：封装 ReindexService 的 add/delete/refresh 操作
- [x] 1.4 将三个工具注册到 `core/tools/builtins/index.ts` 导出列表并配置 defer/审批策略
- [x] 1.5 补全 `KnowledgeOperateForm.tsx` 的 Embedding 模型选择 UI（从 Provider 账户列表筛选 embedding 模型）
- [x] 1.6 补全 `KnowledgeOperateForm.tsx` 的向量维度和 Rerank 模型选择 UI

### 2. 上下文压缩 compact

- [x] 2.1 扩展 `CompressionDecision` 类型，增加 `shouldCompact` 和 `compactRange` 字段
- [x] 2.2 实现 `compactMessages()` 核心函数：提取旧消息 -> 构建 summary prompt -> 调用模型生成摘要 -> 返回 summary 消息
- [x] 2.3 在 `contextCompressor.ts` 的压缩决策中增加 compact 路径（超阈值时优先 compact 而非 trim）
- [x] 2.4 定义 compact 事件类型（compact-start / compact-complete / compact-error）并在 StreamManager 增加广播能力
- [x] 2.5 在 AiRuntimeCore streamChat 前置检查中接入 compact 触发逻辑
- [x] 2.6 渲染端处理 compact chunk，展示"上下文已压缩"提示

### 3. Channels 全链路打通

- [x] 3.1 在 `ChannelAdapterRegistry.init()` 中注册四个适配器工厂（Discord/Telegram/Feishu/WeChat）
- [x] 3.2 删除孤儿文件 `ChannelAdapter.ts`（EventEmitter 版抽象基类）
- [x] 3.3 实现 `setInboundHandler()` 调用，将入站消息路由到 aiRuntime streamChat
- [x] 3.4 连接 webhook 入口：`channelWebhookHandler` -> `ChannelMessageHandler.handleIncoming()`
- [x] 3.5 接通 `ChannelNormalizer.toYuanUIMessages()` 到 AiRuntimeCore 输入格式
- [x] 3.6 接通 `OutboundChunkCollector`：AI 流式输出 -> collector -> adapter.send()
- [x] 3.7 实例化 `FlushController` 并接入 OutboundChunkCollector 的节流控制
- [x] 3.8 补全 Agent 绑定下拉框：从后端拉取可用 Agent 列表填充 SelectBox
- [x] 3.9 添加渠道连接/断开控制按钮和健康检查状态展示
- [x] 3.10 实现 `/compact` 渠道命令对接实际上下文压缩逻辑（替换硬编码返回）

### 4. 测试与验证

- [x] 4.1 RAG 工具集成测试：创建知识库 -> 索引 -> kb__search 搜索验证
- [x] 4.2 compact 单元测试：模拟超阈值消息 -> 验证摘要生成和替换
- [x] 4.3 Channels 端到端测试：webhook 模拟 -> 消息处理 -> AI 响应 -> 渠道发送
- [x] 4.4 TypeScript 类型检查和 ESLint 检查全部通过（针对修改文件）
