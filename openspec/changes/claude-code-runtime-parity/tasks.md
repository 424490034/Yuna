## Wave 1: CRITICAL（C1-C3）

- [ ] 1.1 C2: `agentSessionWarmup.ts` 实现 ConnectionConfig 双层签名（rebuildSignature + liveSignature），分离重连维度和热更新维度
- [ ] 1.2 C2: 新建 `__tests__/connectionConfig.test.ts` 验证签名计算和变更检测
- [ ] 1.3 C3: `settingsBuilder.ts` 实现 API Key round-robin 轮转 + 会话亲和
- [ ] 1.4 C3: 更新 `settingsBuilder.test.ts` 验证 Key 轮转
- [ ] 1.5 C1: 新建 `promptBuilder.ts` 实现分层组合系统提示词（角色/工作区/运行时/语言/安全）
- [ ] 1.6 C1: `settingsBuilder.ts` 集成 PromptBuilder 替换硬编码模板（保留 fallback）
- [ ] 1.7 C1: 新建 `__tests__/promptBuilder.test.ts` 验证分层组合
- [ ] 1.8 运行 jest 验证 Wave 1

## Wave 2: HIGH（H1-H6）

- [ ] 2.1 H1: `agentSessionWarmup.ts` 将 `fingerprintCredentials` 集成到预热 key 计算
- [ ] 2.2 H6: `agentSessionWarmup.ts` 实现 turn-scoped model 锁定（connectionModelId）
- [ ] 2.3 H5: `ClaudeCodeStreamAdapter.ts` 补齐 task_updated/task_notification 事件 + 完整字段映射
- [ ] 2.4 H2: `ClaudeCodeStreamAdapter.ts` 新增 normalizeToolResult 适配器（mcp_tool_result/web_search_tool_result）
- [ ] 2.5 H3: `ClaudeCodeRuntimeDriver.ts` 新增 prepareChatMessages 附件路由
- [ ] 2.6 H4: `ClaudeCodeRuntimeDriver.ts` 新增模型视觉能力检测
- [ ] 2.7 更新对应测试文件
- [ ] 2.8 运行 jest 验证 Wave 2

## Wave 3: MEDIUM（M1-M9）

- [ ] 3.1 M1: `ClaudeCodeStreamAdapter.ts` 新增 JSON responseFormat 处理
- [ ] 3.2 M2: `ClaudeCodeStreamAdapter.ts` 构建 providerMetadata
- [ ] 3.3 M3: `ClaudeCodeStreamAdapter.ts` 新增 MCP 非文本内容规范化
- [ ] 3.4 M4: `ClaudeCodeStreamAdapter.ts` 应用 parentToolCallId 子代理关联
- [ ] 3.5 M5: `settingsBuilder.ts` 主动发现 workspace `.claude/skills`
- [ ] 3.6 M6: `agentTools.ts` 改为按 sessionId 管理多 ToolPolicySnapshot + 热更新
- [ ] 3.7 M7: `ClaudeCodeStreamAdapter.ts` 报告 MCP init 连接问题
- [ ] 3.8 M8: `ClaudeCodeRuntimeDriver.ts` redirect 拒绝带附件消息
- [ ] 3.9 M9: `queryOptions.ts` 默认开启 includePartialMessages
- [ ] 3.10 更新对应测试
- [ ] 3.11 运行 jest 验证 Wave 3

## Wave 4: LOW（L1-L5）

- [ ] 4.1 L1: `ClaudeCodeRuntimeDriver.ts` 不可用附件警告注入
- [ ] 4.2 L2: `mcp-bridge/createSdkMcpServerInstance.ts` toSdkTool 补齐 id/type 清理
- [ ] 4.3 L3: `settingsBuilder.ts` MCP 缓存预热后持续 reconcile
- [ ] 4.4 L4: `ClaudeCodeRuntimeDriver.ts` resume-token 事件推送
- [ ] 4.5 L5: `ClaudeCodeRuntimeDriver.ts` result 消息 session_id 提取
- [ ] 4.6 更新对应测试
- [ ] 4.7 运行 jest 验证 Wave 4

## 验收

- [ ] 5.1 `pnpm run typecheck` 通过
- [ ] 5.2 `pnpm run lint`（修改文件）通过
- [ ] 5.3 `pnpm test`（claudeCode 相关）全通过
- [ ] 5.4 验证无参考实现代码/注释/命名复制
