# 第十一期 P1-02 渲染尾注污染修复

> 工作区：`D:\code\me\yuan-platform-wt11\fix-02`
> 分支：`p14/fix-02-marker`；基线：`f4edbe7df`
> 问题：verify-b P1-10 —— `<!--yuna-tool-details:base64-->` 尾注被写入模型可见工具结果文本，真实 19.4.0 edit `checkoutNotice` 会触发，污染模型上下文并占 token。
> 约束：未运行 pnpm/npm/node/npx/bun/jest/tsc/eslint/build/start；未改 `ideChatService.ts`、`defaultSettingsCatalogCore.ts`、`mcp/types.ts`、`discoveredModelMetadataCore.ts`、lock 文件及 66/67/69。

---

## 1. 结论

- 新消息的工具模型文本只包含用户/模型可读文本，不再生成 `yuna-tool-details` 尾注。
- 渲染细节通过两条旁路送达 UI：
  1. 结构化工具块新增可选字段 `renderDetails`（随会话历史持久化）；
  2. 实时事件 `tool_render_details`（按 `toolCallId` 关联，支持先于/晚于 `tool_result` 到达）。
- 历史消息中的旧尾注仍由渲染层解码展示；模型回放路径会剥离旧尾注，避免继续污染上下文。
- 无渲染细节时行为零变化（不新增字段、不产生事件、模型文本原样）。

## 2. 通道设计

```text
工具执行（原生 edit/bash 或代理 toModelOutput）
  ├─ 模型文本：仅 content 文本 + 截断/翻页等模型可读提示
  ├─ 旁路登记：registerToolRenderDetails(toolCallId, details)
  └─ 实时事件：pushToolRenderDetailsEvent → tool_render_details

结构化消息构建器 fillResult(toolCallId)
  └─ takeToolRenderDetails(toolCallId) → part.renderDetails（可选字段，落库）

渲染层
  ├─ 历史/结构化：part.renderDetails 优先，缺失回退旧尾注 readToolRenderDetails(part.result)
  └─ 实时：tool_render_details → LiveToolBlock.renderDetails → buildRenderDetailSegments

模型回放
  └─ toolResultOutput / stripEditDiffFenceFromModelMessages 剥离旧尾注
```

`toolCallId` 兼容 `tool_invoke` 的 `::工具名` 后缀：登记/事件统一使用外部 id，结构化消息与 UI 卡片可直接关联。

## 3. 改动文件

| 文件 | 类型 | 说明 |
|---|---|---|
| `src/shared/ide/toolRenderDetailsChannel.ts` | 新增 | 渲染细节进程内旁路登记/取回（TTL + 上限）、`tool_render_details` 事件常量、tool_invoke id 归一 |
| `src/main/utils/ai/tools/ide/proxy/toolRenderDetailsPush.ts` | 新增 | 渲染细节独立事件推送（惰性导入 ideChatService，fire-and-forget） |
| `src/main/utils/ai/tools/ide/proxy/ideToolResultDetails.ts` | 修改 | 模型文本只保留截断/翻页提示，移除渲染尾注编码 |
| `src/main/utils/ai/tools/ide/proxy/ideToolProxies.ts` | 修改 | `toModelOutput` 保持干净；按 toolCallId 登记细节并推送事件 |
| `src/main/utils/aiRuntime/ide/chat/ideNativeTools.ts` | 修改 | 原生 edit/bash 不再把尾注拼进返回文本；按 SDK toolCallId 登记细节并推送事件 |
| `src/main/utils/aiRuntime/ide/chat/structuredAssistantCore.ts` | 修改 | 工具块新增可选 `renderDetails`；`fillResult` 从旁路取回；解析时畸形字段单丢 |
| `src/main/utils/aiRuntime/ide/chat/chatHistoryReplayCore.ts` | 修改 | 模型回放剥离旧渲染尾注（文本与失败文本） |
| `src/renderer/.../utils/agentStructuredMessage.ts` | 修改 | 结构化工具块类型/校验支持 `renderDetails` |
| `src/renderer/.../utils/agentChatSegments.ts` | 修改 | 结构化路径优先读 `renderDetails`，缺失回退旧尾注；导出细节段构建器 |
| `src/renderer/.../utils/liveAgentBlocks.ts` | 修改 | 实时工具块支持 `renderDetails`，独立事件按 toolCallId 关联并渲染 |
| `src/renderer/.../hooks/useStreamingChat.ts` | 修改 | 处理 `tool_render_details` 事件 |
| `src/renderer/.../hooks/useTeamSession.ts` | 修改 | 团队会话同步处理 `tool_render_details` 事件 |
| `src/renderer/.../types/ipcTypes.ts` | 修改 | 新增 `tool_render_details` 事件类型 |

## 4. 测试清单（已写，未运行）

| 测试文件 | 用例覆盖 |
|---|---|
| `src/main/utils/ai/tools/ide/proxy/__tests__/ideToolResultDetailsRenderMarker.test.ts` | edit checkoutNotice / bash access+changes 不进入模型文本且不生成尾注；模型可读截断提示保留；无相关字段原样返回 |
| `src/main/utils/ai/tools/ide/proxy/__tests__/ideToolProxiesRenderDetailsChannel.test.ts` | `toModelOutput` 模型输出无尾注；edit/bash 细节登记到旁路；无细节零变化；`tool_invoke` 后缀按外部 id 登记 |
| `src/main/utils/aiRuntime/ide/chat/__tests__/structuredRenderDetailsChannel.test.ts` | `fillResult` 回收旁路细节写入 `renderDetails`、模型文本干净；无登记零变化；旧尾注历史载荷保留供渲染层解码 |
| `src/main/utils/aiRuntime/ide/chat/__tests__/ideNativeTools.test.ts` | 原生 edit 渲染细节走旁路：返回文本无尾注、细节按 toolCallId 可取回 |
| `src/main/utils/aiRuntime/ide/__tests__/chatHistoryReplayCore.test.ts` | 历史渲染尾注在模型回放前剥离 |
| `src/renderer/.../utils/agentChatSegmentsToolDetails.test.ts` | 新增 `renderDetails` 字段路径：edit 提示行、bash 影响行与文件卡；无细节零变化；旧尾注仍可解码展示 |
| `src/renderer/.../utils/__tests__/liveAgentBlocks.test.ts` | `tool_render_details` 按 toolCallId 关联（晚于 tool_result 也生效）并渲染提示行，无尾注泄漏 |

## 5. 兼容性与未完成 / 风险

1. **历史消息**：旧 `part.result` 中的尾注仍可解码展示；模型回放剥离尾注。若旧数据走非结构化 XML 路径，未新增剥离点（本次覆盖结构化持久化主路径）。
2. **实时事件顺序**：事件先于/晚于 `tool_result` 均可，LiveToolBlock 按 toolCallId 更新；若事件在工具块创建前到达会被忽略（执行层保证在 tool_call 之后推送）。
3. **旁路登记上限**：TTL 5 分钟、最多 512 条，异常路径未消费的登记会自动淘汰。
4. **非 IDE 聊天/旧运行时**：代理 `toModelOutput` 已保持模型文本干净；若其 UI 不消费 `tool_render_details`，仅失去细节展示，不影响模型上下文。
5. **门禁**：按指令未运行任何代码检查/构建/安装；由主控统一执行 typecheck / rules / wiring / Jest。

## 6. 主控接线点

- 无新增外部接线：事件走既有 `pushIdeChatEvent` 通道，结构化字段随既有 assistant 载荷落库/回读。
- 主控需统一跑：typecheck、`pnpm run rules:check`、`check:wiring`、相关 Jest 套件、`check:fast`。
