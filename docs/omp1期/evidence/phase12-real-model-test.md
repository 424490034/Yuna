# 第十二期真实模型实机测试（996-ai 接入）

> 日期：2026-12-12。工作区：`D:\code\me\yuan-platform-wt12\e2e`（基于 `vite` `e6ad5a4b3`，worker/native 19.5.1）。
> 方式：隔离端口（dev 13220 / CDP 9229 / Inspector 9236）启动 debug IDE 实例；使用**临时 userData**（仅复制本机已配置的 provider/模型/凭据，测试后删除）避免污染生产配置；通过 composer 同源的 chat RPC（`threads:create` → `threads:setModelId` → `chat:send` → `threads:messages`）以真实用户口吻发起对话，读取真实流式回复。
> 脱敏：本文件不含内部域名、接口地址或任何密钥。

## 结果

| 模型（996-ai provider） | 结果 | 关键观测 |
|---|---|---|
| `deepseek-v4.1-flash` | **真实回复成功** | 17.1s 返回；含 reasoning 段与正文「我是 Yuna…我能读代码、改代码、跑命令验证…」；消息 2 条 |
| `glm-5.3-flash` | **真实回复成功** | 38.1s；触发真实工具调用链（`tool_search` 发现 103 个可发现工具并返回结果），证明工具执行面在真实链路可用 |

## 结论
- 集成后的第十二轮代码在**真实模型**下端到端可用：composer/RPC 派发 → provider 鉴权 → 996-ai 推理 → 流式回复/工具调用均正常。
- 真实工具调用面生效（worker 19.5.1 + 集成期改动未阻断工具执行）。
- 测试后无残留 electron 进程/端口；临时 userData（含凭据副本）已删除；未改动生产配置与会话。

> 说明：T02/T06/T01 的**专项**端到端（后台作业跟踪 / 计划租约 / 拒答编排）需在具体模型行为下触发对应路径；本次真实调用已验证整体链路与工具面可用，专项触发留待针对性提示词或 provider 配置。
