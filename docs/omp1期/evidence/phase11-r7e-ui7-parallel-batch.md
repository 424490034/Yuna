# Phase 11 · R7E/UI7 第五批并行验收（10 任务）

> 集成分支：`dev/p14-sync`，基线 `94410423d`，合并后 HEAD `c1ae5822f`。
> 范围：MCP 自主档、ClawHub 门禁、collab host v3、relay 会话、设置持久化、代码行号、shell trace、插件升级原因、MCP 指标、会话摘要。
> 约束：功能分支不推送；UI 仅使用 yuna 共享类与 `--void-*` 令牌。

## 1. 任务与结果

| # | 分支 | 内容 | 提交 | 结论 |
|---:|---|---|---|---|
| 1 | `p14/r7e-01-mcp-autonomous` | MCP 自主安装白名单全自主档 | `760fc3949` | 已合并 |
| 2 | `p14/r7e-02-skill-clawhub-gate` | ClawHub 原生 CLI 脚本门禁 | `91d3d1dff` | 已合并 |
| 3 | `p14/r7e-03-collab-host-followup` | collab host 消费 v3 followUp/写权限 | `dadbc1e18` | 已合并 |
| 4 | `p14/r7e-04-relay-native-session` | relay 原生宿主 pastSessions/resume | `e6820e629` | 已合并 |
| 5 | `p14/r7e-05-settings-persist` | 行为设置并发字段持久化 | `94caac0c2` | 已合并 |
| 6 | `p14/ui7-01-code-wrap-gutter` | 代码块折行时行号匹配 | `b60855e68` | 已合并 |
| 7 | `p14/r7e-06-shell-trace-chain` | shell RunTrace 命令链解析 | `8135d227a` | 已合并 |
| 8 | `p14/r7e-07-plugin-upgrade-reason` | 插件升级预览跳过原因 | `b896c8bf5` | 已合并 |
| 9 | `p14/r7e-08-mcp-latency` | MCP server 延迟/错误指标 | `e09eb01eb` | 已合并 |
| 10 | `p14/ui7-02-session-summary` | 会话列表相对时间/状态/用量 | `3e1ff07ba` | 已合并 |

## 2. 合并期修复

- 10 个分支顺序合并，无冲突。
- 规则门禁发现 9 处注释“对齐”触发溯源词，统一改为“匹配”（`2dd57c44f`）。
- 全量 lint 发现 MCP 指标冗余 `Boolean`，已移除（`c1ae5822f`）。

## 3. 门禁结果

- 定向 Jest：25 套件 / 278 用例通过，0 失败。
- `pnpm run typecheck`：通过。
- `pnpm run lint`：0 error；15 个既有/局部 warning。
- `pnpm run rules:check`：通过。
- `pnpm run check:wiring`：通过。
- `pnpm run check:fast`：待文档提交前复跑（本轮已通过 docs/rules/i18n/lint）。
- `pnpm run build`：通过（renderer/main/daemon/preload/worker 全部构建）。
- CSS 括号校验：`open=6401 close=6401`。

## 4. 行为要点

- MCP 自主档：默认关闭；开启后仅包管理器命令且全部包名命中白名单免审，未命中仍审批；审计记录审批方式且不含凭证。
- ClawHub：安装前 `inspect` 预检脚本/可执行/安装钩子，默认拒绝，显式批准才执行；完整性校验/路径穿越/失败回滚；CLI 无法预检返回 unsupported。
- Collab host：按 guest 隔离写权限与 followUp 去重/过期；v3 协商后才接受；host 拒绝回滚传输层去重；渲染层识别 v3 帧且令牌不入状态。
- Relay：原生宿主支持持久会话列表、resume、未知/过期回退与旧版降级；启动参数安全传递。
- 设置：workpool/provider 并发等数值字段纳入保存/加载/清洗/默认链路；主进程白名单补齐。
- 代码块：折行后按逻辑行实测高度撑开 gutter，折行共享同一行号；复制仍为原始代码。
- Shell trace：安全解析 `cd dir &&/;`、pushd/popd、链中 `set -e/+e`；变量/通配/命令替换不记录。
- 插件升级：预览行返回 upgrade/reinstall/downgrade/invalid/missing/untrusted 原因；降级/非法禁用确认。
- MCP 指标：运行时记录最近/平均耗时、成功/失败计数、脱敏最近错误；设置页展示延迟与错误徽标。
- 会话摘要：列表行展示相对更新时间、状态、可用 token 总量；无用量显示占位。

## 5. 未完成与风险

- 未启动 Electron 实机核对明暗主题、代码 gutter 折行、插件原因徽标、MCP 指标徽标、会话摘要窄面板布局。
- MCP 自主档白名单无 UI 入口；IDE chat 独立 MCP 曝光链路可能仍按源策略放行，需确认；`node/python` 等非包管理器命令不免审。
- ClawHub 预检依赖 `inspect --files --json` 输出；真实 CLI 版本不符会全部拒绝；`SkillService.installFromClawhub` 未接预检；批准入口未覆盖主渲染器旧 SkillManager。
- Collab host 投递依赖 chat wiring；writeToken 仅 create RPC 传入无 UI；未配置时拒绝所有 followUp；偏好 steer 队列。
- Relay 原生宿主启动参数 `--yuna-browser-resume` 尚未被主进程消费，端到端恢复需应用侧接线；开发环境降级中继。
- 设置非法超上限值现在回落默认；新增 agent 键会扩展 cfg/provenance 默认键集。
- 代码 gutter 依赖 DOM 测量/ResizeObserver，Shiki 异步高亮与窗口分栏需实机确认。
- Shell trace 为保守近似：`cd sub; false` 仍记录目录变化；`&&`/`||` 后续未知成败时放弃整链记录。
- 插件 untrusted 原因仅按登记/来源类型判定，未做签名实体校验。
- MCP 指标若外部宿主不透传 `toolMetrics`，设置页显示占位；每次工具调用多一次状态事件。
- 会话摘要相对时间不按分钟自增；无费用字段，仅 token 总量。
- 未推送；本批 `r7e-*`、`ui7-*` worktree 仍保留。
