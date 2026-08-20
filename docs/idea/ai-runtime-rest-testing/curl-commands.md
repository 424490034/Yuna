# aiRuntime REST 端点 curl 抽查清单

> 用途：不启动测试框架时，手工验证主进程 nodeServer 核心端点是否可用。
> 端口：默认 `13114`（dev 下 13114~13130 自动探测，被占用时递增）。所有占位符统一使用 `{port}`，可直接替换为实际端口。
> 前提：应用已通过 `pnpm start` 启动（日志在 `output.txt`）。
> 说明：curl 与 PowerShell 两种写法等价，按所在终端选用。

## 0. 就绪检查

```bash
# curl
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/control/query -H "Content-Type: application/json" -d "{}"
```

```powershell
# PowerShell
Invoke-WebRequest -Uri "http://localhost:{port}/api/ai/control/query" -Method POST -ContentType "application/json" -Body '{}' -UseBasicParsing
```

期望：`200`，返回运行时状态对象。

## 1. 对话（非流式 + 流式 SSE）

### 非流式对话

```bash
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/app/ai/chat -H "Content-Type: application/json" -d "{\"message\":\"你好，请回复一句话\",\"conversationId\":\"curl-chat-1\",\"stream\":false}"
```

### 流式对话（SSE，curl -N 实时输出）

```bash
curl.exe -N -s -X POST http://localhost:{port}/api/app/ai/chat -H "Content-Type: application/json" -d "{\"message\":\"你好，请回复一句话\",\"conversationId\":\"curl-chat-2\",\"stream\":true}"
```

期望：SSE 事件序列 `event: text-delta` / `event: done`（无模型配置时降级为 `event: error`，结构合法即可）。

## 2. 特殊字符输入（模拟用户输入 `+ / @ # $`）

```bash
# 单独输入 + 合并输入
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/app/ai/chat -H "Content-Type: application/json" -d "{\"message\":\"+ / @ # $ 特殊字符测试\",\"conversationId\":\"curl-chars\",\"stream\":false}"
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/app/ai/translate -H "Content-Type: application/json" -d "{\"text\":\"#include <stdio.h> 用 @ 符号 + 加号测试\",\"target\":\"en\"}"
```

## 3. 对话流状态机

```bash
# 打开流
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/stream/open -H "Content-Type: application/json" -d "{}"
# 中止未知 topic（幂等）
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/stream/abort -H "Content-Type: application/json" -d "{\"topicId\":\"curl-nonexistent\"}"
```

## 4. agent-session 运行时

```bash
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/agent-session/prewarm -H "Content-Type: application/json" -d "{}"
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/agent-session/begin-turn -H "Content-Type: application/json" -d "{\"sessionId\":\"curl-session-1\"}"
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/agent-session/close-session -H "Content-Type: application/json" -d "{\"sessionId\":\"curl-session-1\"}"
```

## 5. 会话与消息

```bash
# 创建会话（特殊字符名）
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/sessions/create -H "Content-Type: application/json" -d "{\"title\":\"TEST_会话_@#\$+\",\"type\":\"chat\"}"
# 会话列表
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/sessions/list -H "Content-Type: application/json" -d "{\"page\":1,\"pageSize\":20}"
# 消息编辑（未知 id 应返回结构化错误而非 500）
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/messages/edit -H "Content-Type: application/json" -d "{\"messageId\":\"nonexistent\",\"content\":\"hello\"}"
```

## 6. 知识库

```bash
# 分组创建（返回顶层字符串 id）
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/knowledge/group/create -H "Content-Type: application/json" -d "{\"name\":\"TEST_分组\"}"
# 知识库创建（type 由渲染层表单决定，通常不传）
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/knowledge/create -H "Content-Type: application/json" -d "{\"name\":\"TEST_知识库\",\"rootPath\":\"D:/tmp_curl_kb\",\"chunkSize\":500,\"chunkOverlap\":50}"
# 知识项添加（source=note，特殊字符内容；返回 { itemId, name }）
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/knowledge/item/add -H "Content-Type: application/json" -d "{\"baseId\":1,\"name\":\"TEST_条目_@#\$\",\"source\":\"note\",\"noteContent\":\"条目内容 + / @ # \$ 特殊字符\"}"
# 知识库搜索（特殊字符查询返回数组）
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/knowledge/search -H "Content-Type: application/json" -d "{\"baseId\":1,\"query\":\"+ / @ # \$\",\"limit\":5}"
```

## 7. 音频 TTS

```bash
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/audio/tts -H "Content-Type: application/json" -d "{\"text\":\"你好，语音合成测试 @ # \$\",\"voiceId\":\"default\"}"
```

期望：未配置 AI API Key 时返回结构化 `401`（`AUTH_ERROR`），配置后返回合成结果；不出现 `500`。

## 8. OCR / 文件处理

```bash
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/ocr/process -H "Content-Type: application/json" -d "{}"
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/file-processor/list-capabilities -H "Content-Type: application/json" -d "{}"
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/code-cli/get-config -H "Content-Type: application/json" -d "{}"
```

期望：空参数返回结构化 `400`（`INVALID_INPUT`），非空参数返回能力/配置结构；均不出现 `500`。

## 9. MCP

```bash
# 服务器列表
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/mcp/list-servers -H "Content-Type: application/json" -d "{}"
# 注册 stdio 服务器
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/mcp/add-server -H "Content-Type: application/json" -d "{\"name\":\"curl_echo\",\"transport\":\"stdio\",\"command\":\"node\",\"args\":[\"tests/rest/helpers/mcpEchoServer.mjs\"]}"
```

## 10. Skill 与 Prompt

```bash
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/skill-manager/list -H "Content-Type: application/json" -d "{}"
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/prompt/create -H "Content-Type: application/json" -d "{\"name\":\"TEST_Prompt_curl\",\"content\":\"curl prompt @ # \$\"}"
```

## 11. 配置杂项

```bash
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/draft/save -H "Content-Type: application/json" -d "{\"id\":\"curl-draft\",\"content\":\"草稿内容 @ # \$\"}"
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/input-history/record -H "Content-Type: application/json" -d "{\"content\":\"输入历史 @ # \$\"}"
curl.exe -s -w "\nHTTP:%{http_code}\n" -X POST http://localhost:{port}/api/ai/quick-phrases/create -H "Content-Type: application/json" -d "{\"content\":\"快捷短语 @ # \$\"}"
```

## 通用排障

- 所有端点返回 `404`：路由未注册（对照 `src/main/utils/nodeServer/consts/router.ts` 与 `server/ai/*` 目录）
- 所有端点返回 `500`：handler 抛异常且非结构化错误——查看 `output.txt` 栈信息，优先修复源码而非绕过
- 校验类错误应为 `400`（`INVALID_INPUT`），认证类错误应为 `401`（`AUTH_ERROR`）
- 修改源码后 vite 可能因 ECONNRESET 崩溃退出，重新运行 `pnpm start` 即可
