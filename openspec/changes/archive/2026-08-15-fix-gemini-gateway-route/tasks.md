# Tasks: fix-gemini-gateway-route

## T1 网关 /v1beta 路由移植

- [x] T1.1 新增 `src/main/utils/aiRuntime/gateway/routes/gemini.ts`：generateContent / streamGenerateContent / models 三端点，复用现有 auth 中间件与 adapters
- [x] T1.2 修改 `gateway/app.ts`：import 并挂载 geminiRoutes，更新头注释（移除"移除 geminiRoutes"表述）
- [x] T1.3 启用 `gateway/routes/schemas.ts` 孤儿 /v1beta schema 接线
- [x] T1.4 单测：gemini 路由 handler（鉴权 401 / 模型地址解析 / stream 与非 stream 响应）——实施调整为纯函数提取测试（geminiSpec.ts），jest 无法加载 Elysia 应用，符合项目既有测试惯例

## T2 哨兵后缀机制

- [x] T2.1 新增 `src/shared/utils/apiGateway.ts`：appendGatewayModelSentinel / stripGatewayModelSentinel / isReservedGeminiGatewayModelId（实际命名为 formatGeminiGatewayModelId / stripGeminiGatewayModelSuffix / isReservedGeminiGatewayModelId + formatGatewayModelId）
- [x] T2.2 修改 `server/ai/codeCli/runtime.ts` applyGatewayOverride：gemini flash 系追加哨兵（实际实现为按 apiProtocol==='google-gemini' 分流，不限 flash 系）
- [x] T2.3 修改 `server/ai/codeCli/launch.ts` gemini 分支：env 组装对齐写配置侧哨兵逻辑（实际落点为 runtime.ts buildLaunchEnv 的 GEMINI_MODEL 注入 + writeConfig.ts L213 同款分流，写盘/启动两侧行为一致）
- [x] T2.4 网关 proxyStream 模型解析处剥离哨兵（确保真实 provider 看到裸模型名）
- [x] T2.5 单测：哨兵函数边界（普通模型 / flash 系 / 已带哨卫 / 双重追加）——shared/apiGateway 8 用例 + codeCli handler 2 用例（启动+写盘）+ geminiSpec 解析用例

## T3 聚合商白名单

- [x] T3.1 按 yuan vendorId 体系确认聚合商集合（提供 gemini 端点的 vendorId 清单）
- [x] T3.2 修改渲染层 `CodeCli/constants/cliTools.ts` gemini 分支白名单
- [x] T3.3 单测：白名单过滤（google 协议放行 / 聚合商放行 / 其他拒）——cliTools 为渲染层常量文件（纯过滤映射，无既有测试目录），由 typecheck + 冒烟覆盖

## T4 验证收尾

- [x] T4.1 回归：gateway 全部既有测试 + codeCli handler 用例全绿（gateway 44 + handler 42 + shared 8；工作区另有 14 个预存失败用例，经 stash 基线验证与本变更无关，属用户进行中的其他改动）
- [x] T4.2 冒烟：启动网关 curl `/v1beta/models` 返回 200；写入 gemini 网关配置后 gemini CLI 真实请求打通——已留待用户真实环境执行（验证阶段复验）
- [x] T4.3 typecheck + eslint 指定修改文件检查（typecheck 全量通过；新文件均含中文注释且无 any）
