# Task 3: ApiGateway 服务器层（Elysia）

## 目标目录

所有文件放入 `src/main/utils/aiRuntime/gateway/` 下。

## 参考源

`d:\code\cherry-studio\src\main\features\apiGateway/` 的对应文件，适配到 yuan-platform。

## 文件清单

### 3.1 errors.ts

- **源**: `d:\code\cherry-studio\src\main\features\apiGateway\errors.ts`
- 多方言错误处理（anthropic/openai/google/rest）
- 4 个 error handler + 1 个根 gatewayErrorHandler
- 适配: 移除 `@shared/data/api/errors` 的 DataApiError 引用（改为本地定义），移除 `@main/core/platform` 的 isDev 引用（使用 process.env.NODE_ENV）

### 3.2 middleware/auth.ts

- **源**: `d:\code\cherry-studio\src\main\features\apiGateway\middleware\auth.ts`
- authorizeApiRequest（x-api-key | Bearer, timing-safe 比较）
- 适配: 将 `@application` 的 PreferenceService 改为直接读取配置（简化版，从环境变量或固定配置读取）

### 3.3 routes/messages.ts

- **源**: `d:\code\cherry-studio\src\main\features\apiGateway\routes\messages.ts`
- POST /v1/messages, POST /v1/messages/count_tokens
- 适配: 引用 proxyStream 和 schemas 路径改为 `../proxyStream` 和 `./schemas`

### 3.4 routes/chat.ts

- **源**: `d:\code\cherry-studio\src\main\features\apiGateway\routes\chat.ts`
- POST /v1/chat/completions

### 3.5 routes/responses.ts

- **源**: `d:\code\cherry-studio\src\main\features\apiGateway\routes\responses.ts`
- POST /v1/responses

### 3.6 routes/models.ts

- **源**: `d:\code\cherry-studio\src\main\features\apiGateway\routes\models.ts`
- GET /v1/models

### 3.7 routes/schemas.ts

- **源**: `d:\code\cherry-studio\src\main\features\apiGateway\routes\schemas.ts`
- Zod body 校验 schema（ChatCompletionBodySchema, ResponsesBodySchema, MessagesBodySchema, CountTokensBodySchema, GeminiGenerateContentBodySchema）

### 3.8 proxyStream.ts ⚠️ 核心适配

- **源**: `d:\code\cherry-studio\src\main\features\apiGateway\proxyStream.ts`
- processMessage()：核心请求→流→响应引擎
- **关键适配**: cherry-studio 使用 `AiStreamManager.streamPrompt()`，yuan-platform 应改为调用 `SystemAiAgent.streamChat()`（位于 `src/main/utils/aiRuntime/agents/SystemAiAgent.ts`）
- 移除 `@main/ai/streamManager` 的 SseListener 引用，改为本地实现或简化
- 移除 `@main/ai/types` 的 CallOverrides 引用
- 移除 `@shared/data/types/provider` 的 Provider 引用
- 移除 `reasoningCache.ts` 和 `openrouter.ts` 的引用（这些文件不需要）
- 适配 adapters 引用路径为 `./adapters`

### 3.9 app.ts

- **源**: `d:\code\cherry-studio\src\main\features\apiGateway\app.ts`
- buildApp()：组装路由、CORS、错误处理
- 适配: 移除 `@elysia/openapi` 引用（如果不需要注释掉），移除 `@shared/data/api/errors` 引用
- 移除 knowledgeRoutes、geminiRoutes（这些路由暂时不需要）

### 3.10 server.ts

- **源**: `d:\code\cherry-studio\src\main\features\apiGateway\server.ts`
- ApiGateway 类：Elysia HTTP 服务器 listen/stop
- 适配: 移除 `@application` 引用，server 改为直接配置 port/host

### 3.11 ApiGatewayService.ts

- **源**: `d:\code\cherry-studio\src\main\features\apiGateway\ApiGatewayService.ts`
- 生命周期管理：按需启停，关联 Agent 配置
- 适配: 移除 `@application`、`@data/services/AgentService`、`@main/core/lifecycle`、`@main/core/concurrency` 等 cherry-studio 特有引用
- 简化为一个独立的 Service 类，通过 start/stop/isRunning 控制

### 3.12 utils/models.ts

- **源**: `d:\code\cherry-studio\src\main\features\apiGateway\utils\models.ts`
- getModels(), resolveGatewayModelAddress()
- 适配: 移除 `@data/services/ModelService`、`@data/services/ProviderService`、`@shared/` 等引用
- 简化为本地 mock 或简化实现

## 不复制

- 测试文件（`__tests__/` 目录）
- `routes/gemini.ts`、`routes/knowledge.ts`、`routes/knowledgeSchemas.ts`（暂时不需要）
- `reasoningCache.ts`、`openrouter.ts`（暂时不需要）

## 验证

运行 `npx tsc --noEmit --pretty 2>&1` 检查类型错误，确保所有 import 路径正确。
