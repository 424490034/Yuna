# Task 2: ApiGateway 适配器层

## 目标目录

所有文件放入 `src/main/utils/aiRuntime/gateway/adapters/` 下。

## 复制源

从 `d:\code\cherry-studio\src\main\features\apiGateway\adapters/` 复制以下文件到 `src/main/utils/aiRuntime/gateway/adapters/`：

### 1. interfaces.ts

- 源: cherry-studio 的 adapters/interfaces.ts
- 目标: `src/main/utils/aiRuntime/gateway/adapters/interfaces.ts`
- 适配: 将 `@shared/data/types/message` 的 CherryUIMessage 引用改为直接使用 `ai` 包的 UIMessage 类型；将 `@shared/` 的 Provider 类型改为本地定义或内联

### 2. converters/ 目录

- `AnthropicMessageConverter.ts` — 将 Anthropic Messages API 格式转为 UIMessage[]
- `OpenAiMessageConverter.ts` — 将 OpenAI chat/completions 格式转为 UIMessage[]
- `OpenAiResponsesMessageConverter.ts` — 将 OpenAI responses API 格式转为 UIMessage[]
- `GeminiMessageConverter.ts` — 将 Gemini API 格式转为 UIMessage[]
- `providerOptionsMapper.ts` — 提供者选项映射函数
- `jsonSchemaToZod.ts` — JSON Schema 转 Zod schema
- `index.ts` — 导出

### 3. stream/ 目录

- `BaseStreamAdapter.ts` — 流适配器基类
- `AiSdkToAnthropicSse.ts` — AI SDK 流 → Anthropic SSE 格式
- `AiSdkToOpenAiSse.ts` — AI SDK 流 → OpenAI SSE 格式
- `AiSdkToOpenAiResponsesSse.ts` — AI SDK 流 → OpenAI Responses SSE 格式
- `AiSdkToGeminiSse.ts` — AI SDK 流 → Gemini SSE 格式

### 4. formatters/ 目录

- `AnthropicSseFormatter.ts` — Anthropic SSE 格式化
- `OpenAiSseFormatter.ts` — OpenAI SSE 格式化
- `OpenAiResponsesSseFormatter.ts` — OpenAI Responses SSE 格式化
- `GeminiSseFormatter.ts` — Gemini SSE 格式化

### 5. factory/ 目录

- `MessageConverterFactory.ts` — 消息转换器工厂
- `StreamAdapterFactory.ts` — 流适配器工厂

### 6. index.ts — 重新导出

## Import 路径适配规则

这些适配器是纯数据转换层，不依赖元平台业务代码。需要适配的 import：

1. `@shared/data/types/message` → 改为引用 `ai` 包的 `UIMessage` 类型（如果 CherryUIMessage 只是 UIMessage 的别名，直接使用 UIMessage；如果包含额外字段，在当前目录下创建 `types.ts` 定义本地类型）
2. `@shared/data/types/provider` → 检查 Provider 类型，在本地 `types.ts` 中定义
3. `@ai-sdk/provider-utils` → 保持原样（已安装）
4. `ai` → 保持原样（已安装）
5. `@anthropic-ai/sdk/resources/messages` → 保持原样（已安装）
6. `@ai-sdk/openai` → 保持原样（已安装）
7. `@ai-sdk/anthropic` → 保持原样（已安装）
8. `@ai-sdk/google` → 保持原样（已安装）
9. `@ai-sdk/provider` → 保持原样（已安装）
10. `zod` → 保持原样（已安装）

## 不复制

- 测试文件（`__tests__/` 目录）
- 不修改业务逻辑，仅处理 import 路径适配

## 验证

复制完成后，运行 `npx tsc --noEmit --pretty 2>&1` 检查类型错误，确保所有 import 路径正确。
