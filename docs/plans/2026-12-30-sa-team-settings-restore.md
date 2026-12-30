# SA 群聊团队协作设置修复与共享工作区文件夹选择（2026-12-30）

## 问题

1. 群聊设置里的「团队协作（共享任务板）」复选框点击后没有反应：勾选后仍显示未勾选，团队任务标签也不出现。
2. 「团队共享工作区」是手输文本框，用户希望能直接选文件夹。

## 根因

Super Agent 改为加载外部模块后，实际运行的 `osa-server` 源码是 `D:\code\me\yuna-platform-rust\superAgent`（12-20 的 OSA 快照）。该快照早于 SA 团队 v3 实现，缺少团队后端：

- `PATCH /api/chats/:id` 的 `update_group` 不读取 `team_enabled / team_workspace / team_approval_mode`；
- `chat_out` 不返回这三个字段；
- 也没有 `team.rs`、团队工具 schema、群审批直通、团队巡检与定时议程等链路。

因此点击复选框时请求虽然成功，服务端返回的 chat 仍没有 `team_enabled`，受控组件按返回值回写后仍然是未勾选，表现就是「点击无反应」。

## 修复

### 外部模块后端（`D:\code\me\yuna-platform-rust`，提交 `a35b76749`）

- 以 `348658b71^..d0a38c02e^` 的 `rust/osa` 团队功能 diff 为基础，三方合并到外部模块 `superAgent`（外部模块自 12-20 起另有联网、循环守卫等改动，全部保留）。
- 仅 `worker.rs`（WORKER_PROMPT 两段补充并存）与 `ide_bridge.rs`（测试块尾部）有冲突，手工合并保留双方改动。
- 覆盖网络：`team.rs`（1659 行）/ `audit.rs` 新增，`bots.rs`、`server.rs`、`groups.rs`、`router.rs`、`worker.rs`、`approvals.rs`、`routines.rs`、`task*.rs`、`ide_bridge.rs`、`schemas.json` 等 17 个文件。
- `PATCH` 只改工作区时沿用当前 `team_enabled`（`enabled_from_patch` 的既有回归用例生效）。

### 前端（本仓库）

- `TeamSettings.tsx`：共享工作区改为只读路径展示 +「选择文件夹」按钮（调用 IDE `workspace:pickDirectory` 原生文件夹选择器）；增加清除按钮；选择/保存期间全部控件禁用防重复；取消选择不保存。
- `ideRpc.ts`：`{ ok:false, canceled:true }` 视为正常取消而不是错误（WorkspacePicker 同步受益）。
- `styles.css`：新增 `.team-workspace*` 样式，全部用现有 `--*` 变量。
- `locales/en.json`：补齐团队设置新增/既有文案的英文。

## 验证

- Rust：`cargo check --workspace --offline` 通过；`cargo test -p osa --offline -- --test-threads=1`：108 passed，3 个 `board::tests` 为迁移前已存在的 `config.yaml` 缺失失败（与本次无关）。
- 重建并签名模块（`node scripts/build-module.mjs --key … --oad …`），已更新 `yuna-platform-rust/build/superAgent` 与当前启用的模块目录 `C:\Users\1\Documents\yuna-exe\superAgent`；被替换的旧文件保留 `.old-*` 后缀。
- 后端实测（隔离 data 目录）：enable → 仅改工作区保持 enabled → approval mode → bootstrap 读回 → disable 都正确。
- 打包版实例（`yuna.exe` 的 nodeServer `14520` 代理 + 新模块）实测：开启/改工作区/审批/bootstrap/恢复初始状态均正确。
- 浏览器实机（headless Chrome 打开 `http://127.0.0.1:3017/packages/osa/osa.html`，借用打包实例 nodeServer）：从群聊「Yuna、出行助手」打开群设置 → 切换「群聊」标签 → 点团队协作（false→true，出现审批下拉和「团队任务」标签）→ 选择文件夹返回临时目录并保存 → bootstrap 读回 `team_enabled=true / team_workspace=<临时目录> / team_approval_mode=ask` → 关闭团队并清除工作区恢复初始值。
  - 截图：`docs/plans/evidence/2026-12-30-sa-team/群设置-团队协作关闭.png`、`群设置-开启并选择共享工作区.png`。
  - 文件夹选择这一步在无头浏览器里用路由拦截返回目录（系统原生对话框无法在无头环境弹出）；原生选择器调用链与真实按钮走的是同一 `workspace:pickDirectory` 请求。
- 前端 Jest：OSA 包 12 套件 77 例全过（新增 TeamSettings 5 例、ideRpc 取消 1 例）；`typecheck:changed`、ESLint、`lint:changed` 通过。

## 复用 / 后续注意

- 外部模块仓已快进到 `a35b76749`（main），改了团队后端后要同步重建并替换启用的模块目录，否则前端仍对旧模块说话。
- 待观察：`chats_changed` 广播前端 store 仍未处理（团队设置保存后本窗口直接从 PATCH 返回值回写；多窗口同步是既有缺口）。
