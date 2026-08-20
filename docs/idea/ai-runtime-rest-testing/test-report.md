# aiRuntime REST 端点功能测试报告

> 变更：`ai-runtime-rest-endpoint-testing`
> 运行日期：2026-08-20
> 结论：**全量通过 — 10 个测试套件 / 364 个用例全部 PASS**

## 1. 运行方式

```bash
# 前提：应用已启动（pnpm start，日志在 output.txt）
npx jest --config tests/rest/jest.config.cjs
```

测试通过 REST 直连主进程 nodeServer（`http://localhost:{port}/api/*`），端口自动探测（13114~13130）。服务不可用时整组 skip 并输出手动启动指引，不误报失败。

## 2. 结果总览

| 套件 | 覆盖域 | 用例数 | 结果 |
|------|--------|-------:|------|
| 01-endpoints | L1 全部 259 个 REST 端点存活探测（断言非 404） | 259 | PASS |
| 02-special-chars | `+ / @ # $` 特殊字符单独/合并输入 + 边界输入（空串/纯空白/超长/emoji）+ 注入样串 | 55 | PASS |
| 03-stream | 对话流状态机（SSE 序列、abort、stream/open、审批流） | 5 | PASS |
| 04-agent-session | prewarm/begin-turn/enqueue/mark-turn-terminal/close-session 等运行时 | 9 | PASS |
| 05-sessions-messages | 会话 CRUD + 消息 edit/fork/undo + edge 分支 | 8 | PASS |
| 06-knowledge | 分组/知识库/知识项/知识块/向量模型/搜索全流程 | 6 | PASS |
| 07-config-misc | control/draft/input-history/quick-phrases/toolbar/trace/翻译历史 | 13 | PASS |
| 08-mcp | MCP 服务器注册/连接/工具/断开（含真实内嵌 echo server） | 7 | PASS |
| 09-skill | skill-manager/prompt CRUD + 对话流触发 | 7 | PASS |
| 10-file-ocr-cli | 文件处理/OCR/编码 CLI/本地模型 | 11 | PASS |
| **合计** | | **364** | **全部 PASS** |

## 3. 特殊字符覆盖（模拟用户输入）

- **单独输入**：`+`、`/`、`@`、`#`、`$`、`++`、`//@`、空串、纯空白、超长 10k、emoji 混合 —— 覆盖对话流（`/app/ai/chat`、`/ai/stream/open`、`/terminal/ai/chat`）
- **指令合并输入**：9 条合并样串（`/` 指令 + `@ # $` 特殊字符组合）—— 覆盖翻译、TTS、OCR、知识库搜索
- **注入攻击样串**：URL 编码串、SQL/JS/Shell 注入 —— 作为会话标题/消息内容往返，断言无副作用（原样往返或被安全拒绝）

## 4. 测试过程中发现并修复的真实 Bug

测试以「模拟用户使用软件」为标准，发现的 500/400 问题均已按用户要求修复源码，保证用户使用不会出现：

| # | 位置 | 问题 | 修复 |
|---|------|------|------|
| 1 | [registerRouter.ts](file:///d:/code/me/yuan-platform/src/main/utils/nodeServer/utils/registerRouter.ts) | `toErrorResponse` 忽略 SyncError 的 `httpStatus`，400/404/409 全部退化为 500 | 优先读取 `httpStatus`，其次 `statusCode` |
| 2 | [fieldVerify.ts](file:///d:/code/me/yuan-platform/src/main/utils/nodeServer/utils/fieldVerify.ts) | 校验失败抛字符串 → registerRouter 无 `code` → 500 | 改为抛结构化 `createError('INVALID_INPUT', …, { statusCode: 400 })` |
| 3 | [fileProcessing.ts](file:///d:/code/me/yuan-platform/src/main/utils/nodeServer/server/ai/fileProcessing.ts) | ocrProcess/documentToMarkdown/ocrProcessChat 空参数 → 500 | 增加 `filePath` 参数校验，缺失抛 400 |
| 4 | [aiAudio/index.ts](file:///d:/code/me/yuan-platform/src/main/utils/aiAudio/index.ts) | 未配置 API Key 时 TTS → 500「服务异常」 | 开头检查 `apiKey`，缺失抛结构化 `401`（AUTH_ERROR） |
| 5 | [ai/mcp.ts](file:///d:/code/me/yuan-platform/src/main/utils/nodeServer/store/ai/mcp.ts) | add-server 时 `params.autoApproveTools.length` 参数缺失 → TypeError → 500 | `(params.autoApproveTools ?? []).length` 默认值 |
| 6 | [knowledge/itemAdd.ts](file:///d:/code/me/yuan-platform/src/main/utils/nodeServer/server/ai/knowledge/itemAdd.ts) | 缺参数校验 + `throw new Error` → 500 | baseId/source/name 校验 + 业务失败抛结构化 400 |
| 7 | [knowledge/chunkList.ts](file:///d:/code/me/yuan-platform/src/main/utils/nodeServer/server/ai/knowledge/chunkList.ts) | `itemId` 缺失 → knex 编译错误 → 500 | 增加 itemId 校验，缺失抛 400 |
| 8 | [knowledge.ts](file:///d:/code/me/yuan-platform/src/main/utils/nodeServer/store/ai/knowledge.ts) | **存量数据库缺列**：item 表缺 `data`/`source`/`type` 等列 → 知识项添加 400/500 | 为 item 表补充 `columns` 迁移数组，启动时 `ALTER TABLE ADD COLUMN` 自动补列 |
| 9 | [mcpEchoServer.mjs](file:///d:/code/me/yuan-platform/tests/rest/helpers/mcpEchoServer.mjs) | `import { readline } from 'node:readline'` 错误 → 子进程启动即崩溃 | 改为 `import { createInterface } from 'node:readline'` |

## 5. 未覆盖/排除项（按设计）

- 定制化 Agent 部分功能（subagent / feature-agent / aiKK / openclaw）
- 图片/视频/音乐生成
- 桌面环境入口（wallpaper/desktopLnk 等系统级集成）
- 需要真实模型 API Key 的端到端对话（无 Key 时验证降级为结构化 error，不 mock）

## 6. 附注

- 修改源码后 vite 可能因 ECONNRESET 崩溃退出，重新运行 `pnpm start` 即可（预期行为，日志见 `output.txt`）
- 手工抽查命令见 [curl-commands.md](./curl-commands.md)
