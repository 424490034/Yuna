# W2 Rust + P1 内核批次验收（2026-12-03）

> 分支 `dev/p14-sync`；本批合并后门禁：typecheck、rules:check、check:wiring、check:fast 通过；本批相关 Jest **35 套件 / 333 用例**通过。
> 子代理只写代码/测试，未运行任何检查；主控统一门禁。

## 1. Rust W2（11-rust）

| 项 | 结果 |
|---|---|
| loader | `createRequire(.node)`、导出能力 fail-loud、版本探测；不依赖 `import.meta.dir` |
| R1 diff | nodeServer POST + 主进程桥 + 渲染 useRequest；jsdiff 回退 |
| R2 token | `countTokens` + 模型→编码映射；gpt-tokenizer 回退 |
| R3 grep | openclaw grep 走原生，结构兼容；旧递归回退 |
| R4 glob | openclaw glob 走原生，gitignore/排序/上限；globby 回退 |
| 灰度 | `YUNA_NATIVE_DIFF/TOKEN/FS` 默认关，异常/开关关自动回退 |
| 修复 | `glob recursive` 改为仅 `**` 模式递归（`3c7b971a7`） |

## 2. P1 内核

| 项 | 结果 |
|---|---|
| 02 尾注污染 | 模型文本无 marker；details 走旁路 `tool_render_details`；旧历史回放剥离 |
| 01 恢复 | chatRpc 真消费 `restored-subagents`/`continuingSubagents`；失败尾裁剪；dsh 签名守卫 |
| 08 数据面 | knex/openclaw SQLite 初始化接版本门+BUSY；aiu 主回合/团队/网关透传；审批落账；NULL≠0 |
| 03 MCP | MRTR resolver/mediaSink 注入；mount/unmount 路由；插件依赖安装；grant 停放/恢复已接 `ideChatService` |
| 04/07 | handoff 超时设置接 `runSummaryModelRequest`；reasoning 梯度持久化/消费；split 死代码删除；retained 保守语义 |
| 修复 | aiu 主回合透传、handoff 接线、MCP grant 接线（`3c7b971a7`） |

## 3. 仍存在的 P2

- MCP elicitation 统一队列已注入，但渲染层尚未订阅/提交，未接线前会超时 cancel。
- grant 停放为进程内内存，跨进程恢复需上层持久化。
- 01 `summaryRetryOwnershipCore`、02 `toolRuntimeSettingsCore`/`isCompatibleWorkerJobId` 仍无生产调用。
- Rust 渲染 UI 同步路径未迁移；grep 大文件窗口/`files_with_matches` 映射与旧实现有已知偏差。
- retainedPrompts 保守实现保留但无生产调用，需接线或标注挂起。

## 4. 下一批

- 09-peripheral：browser relay `pastSessions/resume`、SDK wire（非内核优先）。
- 10-delivery：P0-13 LSP tsserver 退出识别、版本单一来源、冒烟/回滚。
- 68 R7 立即项与 69 UI 排版（按 Sir 范围继续）。
