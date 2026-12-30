# IDE 并行安全语义与 PTC 硬预算实机验收记录

- 日期：2026-12-30
- 工作区：独立 worktree，分支 `feat/ide-dsh-parallel`
- 调试入口：`pnpm run start:debug:ide`
- 隔离端口：`PORT=3317`、`YUNA_DEBUG_CDP_PORT=9333`、`YUNA_DEBUG_INSPECT_PORT=9344`
- 独立用户数据：`node_modules/.cache/yuna-debug-userdata-ide-3317`（验收后清理）
- 模型：`deepseek-v4.1-flash`（真实账号配置，真实模型请求）
- 页面驱动：Electron 渲染页 CDP，Chromium Playwright 连接；通过页面输入框与发送按钮操作

## 验收场景

### 1. 标准模式：同一步三文件读取

输入：

> 请同时读取工作区里的 alpha.md、beta.md、gamma.md 三个文件，核对每个文件里的 token；只读取，不要修改任何文件。最后用一行列出三个 token。

结果：

- 会话 `thread-1798605741081-9aba88` 的助手消息包含 3 个 `read` 工具部件，均在同一 `step`。
- 页面最终回复：`alpha-token-41 beta-token-57 gamma-token-73`。
- 运行日志记录该轮 `toolCalls=3`，三个读取在同一毫秒级窗口完成提交。
- 文件未被修改。

### 2. 标准模式：两个独立文件同一编辑步骤

输入：

> 请同时修改 alpha.md 和 beta.md：把 alpha.md 里的 alpha-token-41 改成 alpha-token-410，把 beta-token-57 改成 beta-token-570。两个文件互不依赖，可以一次并行处理；不要改动 gamma.md。改完告诉我修改结果。

结果：

- 同一助手消息的 `step=1` 中出现两个 `edit` 工具部件，均成功；输入分别为 patch 文本形式的 `alpha.md` 与 `beta.md` 编辑。
- 页面最终回复分别列出 `alpha.md` 与 `beta.md` 的修改结果，并确认 `gamma.md` 未改动。
- 落盘核对：`alpha.md` 为 `alpha-token-410`，`beta.md` 为 `beta-token-570`，`gamma.md` 保持 `gamma-token-73`。

### 3. 标准模式：生成中停止，随后继续

- 发出“详细说明三个文件并比较”的请求，约 0.9 秒后点击页面“停止生成”。
- 页面显示“本回合已中止（未产生正文）/已中止，部分产出已保留”，没有报错覆盖其它消息。
- 随后在同一会话发送“只读取 alpha.md 并告诉我其中 token”，正常完成并回答 `alpha-token-410`。
- 说明流式停止后会话可继续使用，现有消息内容与文件状态未被破坏。

### 4. PTC 模式：程序内并发读取

- 设置页将“新会话默认模式”切到“PTC 模式”，新建会话。
- 首次执行因 Windows 沙箱无法获得工作区父目录权限失败（环境问题，不是代码问题）。按本机权限诊断流程修复 worktree 根目录访问控制后重试。
- 输入：

> 请用一段程序一次性读取 alpha.md、beta.md、gamma.md，汇总三个 token；只读不改。

- 会话 `thread-1798607013749-455513` 中助手调用 `run_code` 成功，代码包含 `Promise.all` 并发调用三次 `tools.read`。
- 页面回复给出 `alpha-token-410`、`beta-token-570`、`gamma-token-73`，合计 `1053`；文件未改动。

## 自动化检查

- 相关 Jest：8 个套件、95 个用例全部通过。
- `pnpm run typecheck:changed`：通过。
- `pnpm run lint:changed`：通过。
- `pnpm run rules:changed`：通过。

## 边界说明

- 默认 PTC 调用总额度为 2048（120 秒 × 1024/分钟）；真实模型验收覆盖正常运行路径，不人为跑满 2048 次调用；预算计数、超限不派发、整程序中止、错误文本与清理路径均由 Jest 锁定。
- 清理：停止隔离调试实例，确认 3317/9333/9344 释放；删除验收文件、临时用户数据与日志。工作区权限修复的恢复记录保留在工作区旁的 `yuan-platform-wt-ide-parallel-acl-recovery` 目录。
