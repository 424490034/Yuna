# Proposal: aiRuntime REST 端点功能测试

## 一、问题背景

`src/main/utils/aiRuntime` 是主进程 AI 运行时核心，承载对话流式（SSE）、会话管理、审批、知识库、翻译、OCR、本地推理、MCP、网关、文件处理等大量功能。这些功能全部通过 nodeServer（Express REST）暴露，天然支持脱离 UI 用 REST 端点进行端到端测试。目前缺少系统性的 REST 层功能测试，无法在改动后快速回归验证。

用户明确要求：测试内容以前端用户输入内容为主，重点覆盖特殊字符输入（`+ / @ # $` 等），分别测试「单独输入文本」与「指令合并输入」两类场景，并总结尽可能多的测试点。

## 二、目标

1. 覆盖 `src/main/utils/aiRuntime` 所有功能点的 REST 端点测试（定制化 Agent 的部分功能除外）。
2. 建立特殊字符输入（`+ / @ # $` 及衍生组合）的边界测试集，含单独输入与指令合并两类。
3. 通过 REST 端点（curl / 脚本）直接对 `http://localhost:{port}/api/*` 进行测试，可结合运行日志 `output.txt` 辅助排查。

## 三、范围（In Scope）

- 对话与流：`/ai/stream/open`、`/ai/stream/abort`、`/app/ai/chat`（AppAIChat）、`/terminal/ai/chat`
- Agent 会话运行时：`/ai/agent-session/*`（prewarm/begin-turn/enqueue-user-message/dispatch-approval/mark-turn-terminal/close-session/resolve）
- 审批策略：`/ai/approval-policy/manage`
- 会话管理：`/ai/sessions/*`、`/edge/ai/sessions/*`、`/edge/ai/messages/*`、`/terminal/ai/sessions/*`
- 知识库：`/ai/knowledge/*` 全套（含 item/chunk/group/vector-model）
- 翻译：`/app/ai/translate`、`/translate/history/*`、`/translate/export`
- 语音：`/ai/audio/{tts,stt,enhancePrompt}`
- 配置类：`/ai/control/*`、`/ai/openclawControl/*`、`/ai/feature/*`、`/ai/web-search/*`
- MCP：`/mcp/*`
- Skill / Prompt：`/skill-manager/*`、`/prompt/*`
- 本地模型：`/ai/local-model/*`
- 文件处理：`/ai/file-processor/*`、OCR `/ai/ocr/*`
- 编码 CLI：`/ai/code-cli/*`
- 消息与输入：`/ai/messages/*`、`/ai/draft/*`、`/ai/input-history/*`、`/ai/quick-phrases/*`、`/ai/toolbar/config/*`
- Trace：`/system/global/*/trace*`、`/ai/sessions/getTraceId`
- SSE 事件类型全量验证（text-delta/think/tool-call/tool-result/tool-error/tool-approval-request/token-usage/tool-exec-*/tool-input-*/done/error/compact）

## 四、非目标（Out of Scope）

- **定制化 Agent 的部分功能**：`agents/` 下各功能 Agent 的提示词/工具行为细节、`/ai/subagent/*` 子智能体管理面、`/ai/feature-agent/*`、`/ai/aiKK/*` 桌宠系统、`/openclaw/*` 外部运行时
- **图片/视频/音乐生成**：`/ai/image/*`、`/ai/video/*`、`/ai/music/*`、`/ai/media/*`（用户明确排除）
- 桌面/壁纸 AI 入口（`/desktop/ai/*`、`/wallpaper/ai/*`，依赖桌面环境）
- UI 层测试（本变更仅 REST 层）

## 五、测试输入设计核心（用户要求）

1. **单独输入文本**：`+`、`/`、`@`、`#`、`$`、`++`、`//@`、`#tag`、`$var`、`@user`、`/cmd`、空串、超长串、纯特殊字符、中英混合特殊字符
2. **指令合并输入**：特殊字符与正常指令混合，如 `帮我翻译+@file.txt #中文 $dry`、`/summary + 关键词@全部`、markdown/代码块包含特殊字符、JSON/XML 载荷注入
3. 同一组输入跨端点复用：对话流、翻译、知识库搜索、TTS 文本、OCR process-chat 等，验证各端点对特殊字符的解析/转义/注入防护一致性
