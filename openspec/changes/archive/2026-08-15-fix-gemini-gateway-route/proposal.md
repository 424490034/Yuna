# Proposal: fix-gemini-gateway-route

## Why

深度对比检测发现致命断链：Gemini CLI 网关模式必然 404。三方代码互相矛盾——

- 网关侧 `gateway/app.ts` 只挂载 `/v1` 四条路由，无 `/v1beta`（plan-mode-parity 变更移植时以"暂时不需要"为由裁掉了 geminiRoutes）
- 写配置侧 `configBuilders/gemini.ts:36` 网关模式强制 `GOOGLE_GENAI_API_VERSION=v1beta`
- 枚举侧 `GATEWAY_CAPABLE_CLI_TOOLS` 包含 GEMINI_CLI

用户选"Gemini CLI + 网关模式"后，配置写入 `127.0.0.1:23333` + v1beta，gemini SDK 请求 `/v1beta/models/*:generateContent` → 404。另有两处轻微降级与 gemini 链路直接相关，一并修复：聚合商白名单缺失（P2-2）、网关哨兵后缀缺失（P2-3）。

## What Changes

### 网关侧（src/main/utils/aiRuntime/gateway/）

- `routes/gemini.ts`（新增）— /v1beta 路由本体（generateContent / streamGenerateContent / models 列表），适配 yuan 的 SystemAiAgent.streamChat 调用方式
- `routes/schemas.ts`（修改）— 启用孤儿 /v1beta schema 接线
- `app.ts`（修改）— import 并挂载 geminiRoutes，更新头注释

### 共享层（src/shared/）

- `utils/apiGateway.ts`（新增）— 网关模型哨兵函数（isReservedGeminiGatewayModelId / 后缀追加与剥离），参照通用实现改写

### CodeCli 侧（src/main/utils/nodeServer/server/ai/codeCli/ + aiRuntime/codeCli/）

- `runtime.ts`（修改）— applyGatewayOverride 接入哨兵后缀逻辑（现 L127-143 直接拼 `providerId:model`）
- `launch.ts`（修改）— gemini 分支 launch env 组装时追加 flash 哨兵注入

### 渲染层（src/renderer/.../CodeCli/constants/）

- `cliTools.ts`（修改）— CLI_TOOL_PROVIDER_MAP gemini 分支扩展聚合商白名单（aihubmix/dmxapi/new-api/cherryin 等按 yuan vendorId 体系）

## 不修改（YAGNI 裁剪）

- estimateGeminiRequestTokens：token 估算，yuan 网关其他路由均无此层
- VertexAI / OpenAI 兼容端点支持：yuan provider 体系不涉及
- 流式 adapters：GeminiMessageConverter/GeminiSseFormatter/AiSdkToGeminiSse 已存在，无需动

## Impact

- 影响文件：7 个（2 新增 5 修改），集中在 gateway 与 codeCli 两模块
- 风险：低——adapters 层已就绪，路由移植有 chat/responses 既有改造模式可循
- 验证：单测（路由 handler/哨兵函数/白名单过滤）+ 网关启动 curl /v1beta 冒烟 + 既有 186 用例回归
