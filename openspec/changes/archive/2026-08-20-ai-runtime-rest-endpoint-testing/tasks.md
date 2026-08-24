# Tasks: aiRuntime REST 端点功能测试

> 状态：全部完成（2026-08-20）。测试报告见 `docs/idea/ai-runtime-rest-testing/test-report.md`，curl 清单见 `docs/idea/ai-runtime-rest-testing/curl-commands.md`。

## T1 测试基础设施
- [x] 1.1 搭建测试脚本骨架：端口发现（环境变量覆盖）、HTTP/SSE 请求封装、特殊字符 fixture 集（单独/合并两类）、结果断言工具
- [x] 1.2 建立 L1 端点存活探测清单（范围内全部 REST 端点）并输出首轮探测报告

## T2 特殊字符输入测试（核心）
- [x] 2.1 对话流端点（/app/ai/chat、/ai/stream/open、/terminal/ai/chat）：`+ / @ # $` 单独输入 + 指令合并输入，验证 SSE 正常终止（done）、无异常 error 事件
- [x] 2.2 翻译端点（/app/ai/translate）：同一 fixture 集，验证译文返回与错误处理
- [x] 2.3 知识库搜索（/ai/knowledge/search）与 rename/create 标题类端点：特殊字符注入与持久化往返
- [x] 2.4 TTS/STT（/ai/audio/*）、OCR（/ai/ocr/process-chat）：特殊字符文本不崩溃
- [x] 2.5 会话管理（/ai/sessions/*、/edge/ai/messages/*）：特殊字符消息编辑/fork/rename
- [x] 2.6 注入防护专项：URL 编码攻击串、SQL/JS/Shell 注入样串跨端点回归

## T3 对话与流功能测试
- [x] 3.1 SSE 事件全类型验证：text-delta/think/tool-call/tool-result/tool-error/tool-approval-request/token-usage/tool-exec-*/tool-input-*/done/error/compact
- [x] 3.2 流状态机：abort（/ai/stream/abort、/edge/ai/chat/abort）、审批暂停恢复（dispatch-approval）、error 传播
- [x] 3.3 Agent 会话运行时：prewarm/begin-turn/enqueue-user-message（steer）/mark-turn-terminal/close-session/resolve
- [x] 3.4 消息分支：parentAnchorId 分支、/ai/messages/{edit,fork,undo-edit}、/edge/ai/messages/{createSibling,setActiveBranch}

## T4 支撑功能测试
- [x] 4.1 知识库全流程：group/item CRUD、reindex、progress、chunk、vector-model（含 /test）
- [x] 4.2 审批策略：/ai/approval-policy/manage 持久化
- [x] 4.3 配置类：/ai/control、/ai/openclawControl、/ai/feature、/ai/web-search 读写
- [x] 4.4 MCP：list/add/connect/list-tools/abort-tool/builtin 系列
- [x] 4.5 文件处理：/ai/file-processor 作业 start/status/cancel、document-to-markdown
- [x] 4.6 编码 CLI：/ai/code-cli 配置读写、check-version、resolve-provider
- [x] 4.7 草稿/输入历史/快捷短语/工具栏配置读写
- [x] 4.8 Trace：开关、getTraceId、span 查询、clean
- [x] 4.9 翻译历史：add/list/delete/clear/export

## T5 收尾
- [x] 5.1 汇总测试报告（通过/失败/已知问题），失败项对照 output.txt 日志定位
- [x] 5.2 整理 curl 快速抽查命令清单
