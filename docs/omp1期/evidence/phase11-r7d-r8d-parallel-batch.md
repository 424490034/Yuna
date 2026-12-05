# Phase 11 · R7D/R8D 第四批并行验收（10 任务）

> 集成分支：`dev/p14-sync`，基线 `ea150a1c1`，合并后 HEAD `5027fd24b`。
> 范围：MCP 自主安装、技能门禁、relay/resume、shell trace、提交 hunk、collab v3、设置校验、代码块行号、插件更新守卫。
> 约束：功能分支不推送；UI 仅使用 yuna 共享类与 `--void-*` 令牌。

## 1. 任务与结果

| # | 分支 | 内容 | 提交 | 结论 |
|---:|---|---|---|---|
| 1 | `p14/r7d-01-mcp-admin` | 审批档 MCP 自主安装/卸载工具 | `beb88d4f2` | 已合并 |
| 2 | `p14/r7d-02-mcp-install-ui` | MCP 市场安装确认与 scope 展示 | `a7e9b46c0` | 已合并 |
| 3 | `p14/r7d-03-skill-script-gate` | 技能包脚本/可执行安装审批门禁 | `4fda552d0` | 已合并 |
| 4 | `p14/r7d-04-relay-resume` | 浏览器 relay pastSessions/resume | `11f970322` | 已合并 |
| 5 | `p14/r7d-05-shell-trace` | bash RunTrace exited/movedCwd/errexit | `6a0e07396` | 已合并 |
| 6 | `p14/r8d-01-commit-hunks` | 提交信息归一化 + hunk 选择校验 | `5a093ad32` | 已合并 |
| 7 | `p14/r7d-06-collab-frames` | collab v3 writeToken/followUp 帧 | `320471da8` | 已合并 |
| 8 | `p14/r8d-02-settings-validate` | 设置数值字段校验与恢复默认 | `adaf464aa` | 已合并 |
| 9 | `p14/ui6-01-code-lines` | 代码块行号与自动换行切换 | `dc0f11dfe` | 已合并 |
| 10 | `p14/r7d-07-plugin-update-guard` | 插件自动更新版本守卫 | `2e04cd536` | 已合并 |

## 2. 合并期修复

- 10 个分支顺序合并；`ui6` 与设置校验在 i18n 同尾插入冲突，保留两组 key。
- 技能 zip 解析器 `destroy` 兼容修复：`parser.destroy?.()`。
- MCP 安装确认测试适配 antd 中文按钮自动空格。
- MCP 管理工具返回体补索引签名；MCP 命令元字符正则改为字符集函数，去掉控制字符正则。
- 注释规范修复 2 处；修复提交：`94b69dab6`、`cf7f54336`、`5027fd24b`。

## 3. 门禁结果

- 定向 Jest：34 套件通过、1 套件跳过；314 用例通过、5 跳过、0 失败。
- 修复后追加 MCP admin 16 用例通过。
- `pnpm run typecheck`：通过。
- `pnpm run lint`：0 error；15 个既有/局部 warning。
- `pnpm run rules:check`：通过。
- `pnpm run check:wiring`：通过。
- `pnpm run check:fast`：通过（docs/rules/i18n/lint:changed）。
- `pnpm run build`：通过（renderer/main/daemon/preload/worker 全部构建）。
- CSS 括号校验：`open=6393 close=6393`。

## 4. 行为要点

- MCP 管理：新增 `builtin.mcp-admin` 的 `mcp_install`/`mcp_uninstall` 审批档；校验名称/transport/command/url/scope，拒绝 `-y/--yes`、脚本参数与凭证落审计；写配置→握手→刷新工具，失败回滚。
- MCP 市场：安装前确认包名、完整 npm 包、命令预览、实际 scope；取消不请求，安装中禁用防重复，失败保留重试。
- 技能门禁：识别脚本/命令/可执行/安装钩子，默认拒绝自动执行；显式批准后才安装；解包前路径穿越与完整性校验，失败回滚。
- Relay：新增 pastSessions 列表、open{resume}、未知/过期会话回退与旧版降级。
- Shell trace：结果 details 增加 `exited`、`movedCwd`、`errexit`；仅记录可观测的纯 `cd/pushd` 与显式 `set -e`。
- 提交：NFC/空白归一、7 类 type、scope 格式、subject/正文长度、Fixes 去重；hunk 行范围/索引重叠与越界在提交前拒绝。
- Collab：v3 writeToken/followUp 帧编解码、协商门槛、token 脱敏、去重/过期拒绝；v1 行为不变。
- 设置：数值字段 min/max/default/整数校验，内联错误阻止保存，单字段恢复默认。
- 代码块：行号与自动换行纯图标开关，复制仍为原始代码。
- 插件：自动更新只升级；降级、同版本、非法/缺失版本、未信任来源均阻断；notify 只报告。

## 5. 未完成与风险

- 未启动 Electron 实机核对明暗主题、MCP 确认弹窗、设置错误提示、代码块 gutter 与实际审批弹窗。
- MCP admin 生产审批依赖既有 `McpToolAdapter.needsApproval`；stdio `isTrusted:false` 可能停在 `pending-trust`，`-y` 拒绝可能让部分 npx 首次安装阻塞。
- MCP 市场后端无 scope 参数，实际固定写入宿主全局；UI 仅展示真实 scope，未伪造项目级安装。
- 技能门禁未覆盖 ClawHub 原生 CLI 路径与旧 SkillManager 页面；JS/TS/`prepare` 可能误报，`expectedIntegrity` 仅 zip 生效。
- Relay `pastSessions` 依赖随包 relay 支持；原生主机仍拒绝会话模式，过期默认 7 天。
- Shell trace 只覆盖纯字面量 `cd/pushd` 与显式 `set -e`，不模拟完整 shell 语义。
- 提交校验收紧为 subject 72 字符、7 类 type、小写 scope、正文单行 100；外部宽松调用会被拒绝。
- Collab host 业务层尚未消费 followUp 执行/持久化写权限；渲染层 collab 类型可能忽略 v3 帧；token 比较为自定义定长实现。
- 设置 `workpoolMaxConcurrency`/`providerMaxConcurrency` 持久化白名单缺失（既有问题）；自定义上限需产品确认。
- 代码块行号按逻辑行渲染，自动换行时折行与行号可能不齐；Shiki 路径需实机核对。
- 插件预发布比较修复会影响手动升级预览；真实 `listUpdates` 已先过滤，执行层守卫为兜底。
- 未推送；本批 `r7d-*`、`r8d-*`、`ui6-*` worktree 仍保留。
