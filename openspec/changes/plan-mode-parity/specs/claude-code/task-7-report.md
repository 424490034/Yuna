# Task 7: SystemAiAgent 策略路由 — 实现报告

## 状态: DONE

## 变更摘要

修改 `src/main/utils/aiRuntime/agents/SystemAiAgent.ts`，为 `streamChat()` 方法添加 `permissionMode` 参数，实现 Plan 模式到 `ClaudeCodeAgent` 的智能路由。

## 具体变更

### 1. 新增 imports

- `ClaudeCodeAgent` from `../runtimes/claudeCode/ClaudeCodeAgent`
- `deriveRouteFacts` from `../runtimes/claudeCode/settingsBuilder`

### 2. 新增参数

在 `streamChat()` 方法签名末尾添加可选参数 `permissionMode?: string`。

### 3. 路由逻辑

在方法体开头插入 Plan 模式路由检查：

- **`permissionMode === 'plan'`**：创建 `ClaudeCodeAgent` 实例，构造 `ClaudeCodeChatParams`，调用 `claudeCodeAgent.streamChat()`，通过类型断言适配返回类型
- **`permissionMode === 'default'` 或 `undefined`**：保持原有 `this.core.streamChat()` 路径，行为不变

### 4. 参数映射

当路由到 `ClaudeCodeAgent` 时，参数映射如下：

| SystemAiAgent 参数      | ClaudeCodeChatParams 字段        | 说明                           |
| ----------------------- | -------------------------------- | ------------------------------ |
| `userMessage`           | `userMessage`                    | 用户消息                       |
| `systemPrompt`          | `systemPrompt`                   | 系统提示词                     |
| `runtimeConfigOverride` | `sessionSettings.routeFacts`     | 通过 `deriveRouteFacts()` 构建 |
| `runtimeConfigOverride` | `override`                       | 模型、baseUrl、apiKey 覆盖     |
| `signal`                | `abortSignal`                    | 中止信号                       |
| —                       | `sessionSettings.cwd`            | `process.cwd()`                |
| —                       | `sessionSettings.permissionMode` | `'plan'`                       |

### 5. 返回类型适配

`ClaudeCodeAgent.streamChat()` 返回 `ClaudeCodeChatResult`（`streamResult: ReadableStream<UIMessageChunk>`），与现有 `AiRuntimeCore.streamChat()` 返回的 `StreamTextResult` 类型不同。通过 `as unknown as` 类型断言适配为现有返回类型。Plan 模式调用方通过 `collectResult()` 消费结果，不直接操作 `fullStream`。

## 验证

- **TypeScript 类型检查**: 通过（6 个预存错误均在未修改的其他文件中）
- **ESLint**: 通过（exit code 0）
- **VS Code 诊断**: 0 个错误/警告

## 报告文件路径

`d:\code\me\yuan-platform\openspec\changes\plan-mode-parity\specs\claude-code\task-7-report.md`
