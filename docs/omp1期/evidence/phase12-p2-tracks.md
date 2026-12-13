# 第十二期 增量并行搬运（P1 7 轨 + 高性价比 P2 5 轨）

> 日期：2026-12-13。基线 `vite` `facb1b362`（第十二轮主链已合入）；本批基于此在 `wt13/*` 12 个独立 worktree 并行搬运，合并入 `dev/p16-sync` → `vite`。
> 上游参考：`D:\code\oh-my-pi`（目标 v19.5.1）。明细规格见 `72-第十二期剩余可搬运功能清单.md` 与 `phase12-gap-01..05` 证据。
> 原则：参考实现优先，按下游 Electron/nodestream 架构就近适配；禁 mock/占位。

## 1. 轨道与状态

| 轨 | ID | 能力 | 状态 | 主要落点 |
|---|---|---|---|---|
| 01 | G1-01 | 会话日志冷存储 spill（大字段外置/透明回载/未变复用） | 完成 | `ide/session/sessionColdStoreCore.ts`、`sessionStoreCore/sessionJsonlCore` 接线 |
| 02 | G1-02 | 浏览器工具增强：表单填充、页面对话框、菜单路径、下载归因+扣留 | 完成（Chrome 原生弹窗仅页面侧） | `ide/browser/browserForms|PageDialogs|MenuPath|DownloadAttribution|Withheld`、`playwrightTool` 动作 |
| 03 | G2-02 | serving-engine 9 引擎兼容 + GET-only 端点指纹 + endpointTypes/closestValue | 完成（探测接入点已备，provider 级 type 配置待接） | `aiRuntime/compat/*`、`requestCompatPolicyCore` |
| 04 | G3-01 | 扩展运行时 `startAsyncJob`/`startAgent`/`getContextBreakdown` | 完成（进程内 ctx；跨进程闭包/进度回调留边界） | `ide/extensions/extRuntime*`、`extensionsRpc`、`extManifest` |
| 05 | G3-02 | 子代理 skills/mcp 能力白名单（allowlist/persist/显式路径/`mcp:` 限定） | 完成 | `agents/subagents/capabilityAllowlist|explicitSkills` 及接线 |
| 06 | G3-03 | 协作 host 等待类型 + 计划评审镜像（读侧）+ 续读身份 | 完成（全交互镜像/离开结算留部分） | `collab/*`、`chat/agentInteractionCore`、`CollabSharedSessionView` |
| 07 | G5-01 | 会话分叉树/rewind 图形化 UI（lane/fork、按项回退、Alt+B） | 完成（并排比较/缩略地图留部分） | `features/yuna/components/panel/sessionGraph/**`、`utils/sessionGraph*`、`threads:sessionGraph` |
| 08 | G2-07 | MiniMax tokenizer 族（M1–M3.x，走原生编码，缺失降级近似） | 完成 | `chat/tokenizer/minimaxTokenizerCounter`、catalog/table/facade、`tokenCounterCore` |
| 09 | G3-10 | JSONL/RPC 帧转义 U+0085/U+2028/U+2029 | 完成 | `ai/utils/jsonLineCore` 及 worker/mcp/acp/python 接线 |
| 10 | G4-03 | eval 环境变量透传白名单（names/prefixes，密钥恒阻断） | 完成 | `ide/eval/pythonEnvPassthroughCore`、`pythonWorkerEnvCore`、settings |
| 11 | G5-09 | browser/computer/hashline 工具提示词资产更新 | 完成 | `resources/builtin-prompts/tool/{browser,computer}.md`、`hashlineEditWarningsCore` |
| 12 | G1-06 | shell tape 分解 + jobs 当前步骤（≥5s 慢调用高亮） | 完成（多程序链逐段计时需 worker ShellTrace） | `ide/exec/shellCommandTapeCore`、`asyncJobSnapshotCore`、`AsyncJobCommandTape` |

## 2. 集成与门禁（主仓权威环境）

- 合并：12 轨并入 `dev/p16-sync`，唯一冲突 `pythonWorkerCore.ts`（09 JSONL 与 10 eval env 同文件）已手工解（保留 JSONL 引入、采用 env 重构）。
- `typecheck:serial`：**exit 0**。
- `rules:check`：全部 PASS（含注释脱敏、renderer 无内部标识、127.0.0.1、无渲染常驻 SSE）。
- ESLint：144 个改动 `.ts/.tsx` **exit 0**。
- jest（本轮 42 个改动/新增测试文件）：**402/402 通过**（修正 1 处环境相关 MiniMax 降级用例为注入桩，去除宿主 addon 依赖）。
- 说明：在 worktree（复用 node_modules junction）内跑 tsc 会报 `runtimes/dsh/*` 错误，已核实为工作区缺增量缓存的环境现象（仅改 tokenizer 的 worktree 同报），主仓直跑干净，非本轮引入。

## 3. 实机验收

| 项 | 结果 |
|---|---|
| smoke-13（主仓，隔离端口/userData，mock 模型） | **pass=10 / fail=0 / skip=3 / cleanup=ok**（skip：语言服务未装 / 浏览器扩展未装 / 写工具被自动放行策略覆盖——均为既有环境能力缺口） |
| 双主题 UI 冒烟 `--theme=both` | **26/26 通过**（4 项默认视图未渲染面板 skip：errorBubbleCollapse / streamingTail，明暗各一） |
| 996-ai 真实模型（自然用户提示，RPC 派发） | **成功**：`deepseek-v4.1-flash` 15.9s 返回真实回复（含 reasoning 与正文），`EMPTY=false`；临时 userData（仅本机配置+凭据副本）测后删除，无残留进程/端口 |

> 脱敏：本文件不含内部域名、接口地址或任何密钥。真实测试仅使用临时 userData 副本，未改动生产配置/会话。

## 4. 已知边界（如实登记）

- G1-02：Chrome 原生（窗口级）弹窗接管依赖平台无障碍/窗口服务，下游 Windows 仅覆盖页面内对话框；下载精确归因在未接收扩展 `chrome.downloads` 事件时退化为 origin/打开链兜底。
- G3-01：VS Code 扩展宿主独立进程，闭包级 `startAsyncJob/startAgent` 仅对进程内插件 ctx 提供；渲染侧仅暴露无闭包子集；`startAgent` 跨回合消息回调与 `reportProgress` 未实现。
- G3-03：计划评审仅读侧镜像；guest 中途离开结算 host run 受下游无 TUI run 标题镜像限制未做。
- G5-01：分支并排比较、缩略地图、assistant 内部 thinking/正文/工具调用逐项拆分未做；lane 宽度按固定列，明暗/1024 窄屏最终视觉需人工复核。
- G1-06：多程序链无逐程序起止（worker 无 ShellTrace），仅整链成败；worker 后台作业缺完整命令时回退摘要。
