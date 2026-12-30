# SA 外部模块后端一致性排查（2026-12-30）

## 方法

以外部模块当前版本（`D:\code\me\yuna-platform-rust`，已含团队后端提交 `a35b76749`）对照
内嵌 `rust/osa` 被删除前（`d0a38c02e^`）的最终版本，按文件树做 `git diff --no-index`，
逐项确认剩余差异是外部模块自 12-20 之后的主动增强，还是主仓已有但外部模块漏掉的功能。

## 结论

### 1. 团队协作之外的后端功能

代码树对照后，除外部模块自身的新增能力外，只剩一个主仓已有而外部模块未合入的改动：

- `fix(ide): 修复工具装配与统计链路并收敛浏览器操作频率`（`13e6b4e9a`，12-22）给
  `crates/osa/src/prompts/computer_body.txt` 加了 6 行浏览器控频 / 退避 / 429 风控止损提示：
  操作间隔 1–2 秒、翻页 3–5 秒、不要高频刷新/连点、遇 429/403/风控页立即停止并 `ask_human`。
- 外部模块分支（12-20 快照）没有这段；这是团队功能之外唯一的缺口。
- 已补回并提交 `18beda1f2`（`fix(superAgent): 恢复浏览器控频与风控止损提示词`），
  重新构建、签名并替换启用的模块目录，二进制内已确认包含该提示文案。

其余剩余差异均为外部模块 12-20 之后的增强，不是丢失：

- `auth.rs`：宿主一次性令牌 `SUPER_AGENT_HOST_TOKEN` 校验（外部模块加载器需要）；
- `ide_bridge.rs`：web.search / web.fetch 桥接；
- `router.rs` / `worker.rs`：工具循环熔断、轮次超时、未知工具收敛、空回复兜底等；
- `tools.rs`：联网工具别名归一；
- `docs.rs` / `library.rs` / `prompts/router.txt`：Super Agent Docs 文案与未知工具纠偏提示；
- `skills.json`：资讯助手模板改为 web_search / fetch_url。

### 2. API 路由与数据库

- `server.rs` 在团队移植后与 12-25 内嵌版本逐字一致，所有前端调用的 `/osa/api/*` 路由都在。
- `team::migrate` 在 `modules_migrate` 中，`install_modules`（团队工具注册）在 startup 调用。
- 用仅有 `config.yaml` 的全新数据目录启动新模块：自动建库、补齐 `team_enabled / team_workspace /
  team_approval_mode` 列，创建群聊后 PATCH 开启团队、只改工作区保持开启，bootstrap 读回一致（FRESH OK）。

### 3. 顺带修复的前端既有缺口

- 后端改团队设置时广播的 `chats_changed` 帧，前端 store 未处理（内嵌旧版前端同样没有处理）：
  本窗口保存靠 PATCH 返回值回写，多窗口间不会实时同步。已在 `store.ts` 补上 `chats_changed`
  → `refreshLists()`，多窗口现在会随服务端广播刷新群聊字段。
- 外部模块的 `computer_body.txt` 与内嵌版现有差异只剩外部模块自身有意更新的提示词/命名（已对齐
  主仓的控频提示）；不再有功能代码差异。

## 结果

完成本次补丁后，外部模块相较内嵌 `rust/osa` 最后一版：`crates/osa/src` 下剩余差异均为外部模块
12-20 之后的主动增强或文档改名，无主仓已有功能丢失。
