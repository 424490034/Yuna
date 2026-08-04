## ADDED Requirements

### Requirement: ChatWriteContext 提供暂停生成
系统 SHALL 提供 `pause` 方法，调用 `useChatStore.abortRun()` 暂停当前 AI 回复生成。

#### Scenario: 暂停生成
- **WHEN** ChatComposer 调用 `chatWrite.pause()`
- **THEN** `useChatStore.abortRun()` 被调用
- **THEN** 当前流式输出停止

### Requirement: ChatWriteContext 提供创建新上下文
系统 SHALL 提供 `startNewContext` 方法，调用 `useChatStore.newSession()` 创建新的聊天上下文。

#### Scenario: 创建新上下文
- **WHEN** ChatComposer 调用 `await chatWrite.startNewContext()`
- **THEN** `useChatStore.newSession()` 被调用
- **THEN** 当前会话切换到新会话

### Requirement: ChatWriteContext 提供编辑消息
系统 SHALL 提供 `editMessage` 方法，接收 `messageId` 和 `parts`，将编辑后的消息提交。

#### Scenario: 编辑消息
- **WHEN** ChatComposer 调用 `await chatWrite.editMessage('msg-1', parts)`
- **THEN** 消息 `msg-1` 的内容被更新为新的 `parts`

### Requirement: ChatWriteContext 提供派生重发
系统 SHALL 提供 `forkAndResend` 方法，接收 `messageId` 和 `parts`，从该消息派生并重新发送。

#### Scenario: 派生重发
- **WHEN** ChatComposer 调用 `await chatWrite.forkAndResend('msg-1', parts)`
- **THEN** 从消息 `msg-1` 派生新消息并发送
- **THEN** 可选参数 `reasoningEffort` 和 `fastMode` 被传递到发送请求