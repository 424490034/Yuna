# Tasks: AgentManager 聊天功能激活

## Wave 0 — AgentSession API 迁移（用户追加）

- [x] 0.1 新建 apis/aiRuntime/agentSession.ts：5 个 hooks + 类型（useRequest + NodeIPCServerUrl）
- [x] 0.2 useAgentSessionSync 数据源切换为 apis/aiRuntime/agentSession
- [x] 0.3 apiClient.ts 删除迁移后的 agentSession 方法
- [x] 0.4 迁移后 API 层单元测试

## Wave 1 — AgentChatContent 单会话接入（复用 useAgentSessionSync）

- [x] 1.1 AgentChatContent 去掉失效的会话列表/featureType='agent' 逻辑
- [x] 1.2 接入 useAgentSessionSync：prewarm 建会话 / sendMessage 发送 / close 关闭
- [x] 1.3 消息渲染复用现有 ChatMessage 列表 + isGenerating

## Wave 2 — AgentComposer 输入栏接入

- [x] 2.1 AgentChatContent 替换废弃 Inputbar → AgentComposer
- [x] 2.2 适配 AgentComposer sendMessage 契约 → AgentSessionSendMessageRequest
- [x] 2.3 stop/isStreaming 接入

## Wave 3 — 完整性检查（用户追加，禁止简要实现）

- [x] 3.1 残留检查：无废弃 Inputbar/mock setTimeout/featureType='agent' 残留
- [x] 3.2 业务流集成：建会话 → 输入 → 发送 → 流式响应 → 停止 → 关闭会话完整走通
- [x] 3.3 全量验证：tsc/eslint/jest 全绿，AgentComposer 被真实消费
## Wave 4 — 会话链路根因修复（验收发现：新增会话获取端点）

- [ ] 4.1 后端：新增 resolve 端点（agentId+workspacePath → sessionId，复用 generateSessionId 规则）
- [ ] 4.2 后端：NodeIPCServerUrl 新增 AIAgentSessionResolve + handler + 路由注册
- [ ] 4.3 前端：apis/aiRuntime/agentSession.ts 新增 useAgentSessionResolve hook
- [ ] 4.4 前端：AgentChatContent prewarm 前先 resolve 获取 sessionId
- [ ] 4.5 测试：resolve 端点 + 会话链路集成验证
