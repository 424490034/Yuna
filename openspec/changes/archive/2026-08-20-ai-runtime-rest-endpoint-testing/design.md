# Design: aiRuntime REST 端点功能测试（高层设计）

## 一、测试架构决策

1. **纯 REST 直测，不依赖 UI**：所有测试通过 `http://localhost:{port}/api/*` POST 请求发起（nodeServer Express），SSE 端点用流式读取验证事件序列。
2. **测试载体**：Node.js 脚本（jest，符合项目测试规范）+ 辅助 curl 命令清单。脚本负责可重复回归；curl 清单供人工快速抽查。
3. **端口发现**：从应用配置/`getServePort()` 来源动态获取端口，测试脚本支持环境变量覆盖。
4. **前置条件**：应用已启动且 nodeServer 监听中；模型 Provider 已配置（对话类用例需要）。运行日志输出至 `D:\code\me\yuan-platform\output.txt`，失败用例需对照日志定位。

## 二、测试分层

| 层 | 内容 | 验证点 |
|---|---|---|
| L1 端点存活 | 全部范围内端点逐一探测 | 路由存在、非 404、鉴权/错误格式符合 `{success,error}` 约定 |
| L2 参数边界 | 特殊字符输入集（单独/合并） | 参数解析、转义、无崩溃、错误码正确 |
| L3 业务功能 | 各功能正常流 | SSE 事件序列、会话持久化、审批流转、知识库 CRUD+检索、翻译、OCR、TTS/STT、MCP、文件处理、trace |
| L4 状态机 | 流状态 `pending→streaming→(awaiting-approval)→done/error/aborted` | abort、审批暂停恢复、compact、error 传播 |

## 三、特殊字符测试输入集（核心设计）

- 单字符：`+` `/` `@` `#` `$`
- 组合：`++` `//@` `@{}` `#{}` `${}` `$()` `` `cmd` ``、URL 编码攻击串 `%2B%40%23%24%2F`、SQL/JS/Shell 注入样串
- 单独输入：每个字符独立作为完整消息/参数
- 指令合并：特殊字符嵌入正常指令前后中（如 `翻译+这段#英文$keep`、`/cmd@file#tag$v`）
- 边界：空串、纯空白、超长（>10k）、emoji+特殊字符混合、markdown/代码块包裹特殊字符

该输入集作为共享 fixture，跨端点复用（对话/翻译/知识库搜索/TTS/OCR/会话标题 rename）。

## 四、范围裁剪（沿用 proposal）

- 排除定制化 Agent 部分功能（subagent/feature-agent/aiKK/openclaw）
- 排除图片/视频/音乐生成全链路
- 排除桌面环境依赖入口

## 五、风险与假设

- 假设应用可在测试机上正常启动并完成模型配置；无法配置模型时，对话类用例降级为「错误路径验证」（如无模型时返回结构化 error）。
- 部分端点有副作用（删除知识库/清空会话），脚本需用独立测试数据并在结束后清理。
- SSE 断言以事件序列与终止事件（done/error）为准，不做逐 token 内容比对。
