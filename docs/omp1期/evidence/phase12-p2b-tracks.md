# 第十二期 增量并行搬运（剩余 P2 · 第二批 11 轨）

> 日期：2026-12-13。基线 `vite` `43b782f0f`（第一批 P1+P2 已合入）；本批基于此在 `wt14/*` 11 个独立 worktree 并行搬运，合并入 `dev/p17-sync` → `vite`。
> 上游参考：`D:\code\oh-my-pi`（目标 v19.5.1）。明细规格见 `72-第十二期剩余可搬运功能清单.md`、`phase12-gap-01..05`。
> 原则：参考实现优先、按下游架构就近适配；禁 mock/占位；不可行项标 N-A 或部分并说明。

## 1. 轨道与状态（含部分/未做）

| 轨 | 子项 | 状态 | 主要落点 |
|---|---|---|---|
| 01 | G1-03 导入工具翻译 / G1-04·G5-06 agy+codex.zst 导入 | G1-03 完成；agy/zst 部分（需真实样本） | `ide/session/foreignSessionTool*`、`foreignSessionAgy*`、`foreignSessionCodexDiscoveryCore`、迁移面板 |
| 02 | G5-08 流式连接线/静默 / G1-05 请求实时诊断 | 完成（原始 SSE 字节受限） | `RequestConnectionLine`、`requestTraceCore/Host`、`useStreamingChat`、IPC `request_trace` |
| 03 | G1-07 变更采集隐私边界 / G4-01 LSP 诊断安全门 | 完成 | `chat/commit/fileChangePrivacy`、`settings/operatorWorkspaceDiagnosticsGate`、`lspToolMapping`、`cleanseService` |
| 04 | G2-04 :speed 选择器 / G5-05 @model speed 后缀 / G1-08 output-schema | 核心完成；请求侧/能力数据/最终 yield 接线部分 | `serviceTierSpeedCore`、`modelMentionModifiers`、`headlessOutputSchemaCore`、composer 提及链 |
| 05 | G2-01 thinking-off 探测 / G2-23 双向能力 / G2-05·G2-06 流选项 | 核心+选项完成（Anthropic wire/调用方接线部分） | `thinkingOffProbe`、`thinkingCapabilityCore`、`thinkingDisplayCore`、`fetchWithTransportRetry`、`streamIdleIteratorCore` |
| 06 | G2-03 prompt-cache 配置面 / G2-08 Claude Code 订阅对齐 | 完成（cch attestation 部分） | `cacheRetentionConfigCore`、`claudeCode*`、`claudeOAuth*`、`anthropicApiVersionCore` |
| 07 | G2-09 web 保真 / G2-10 UA+Sec-Fetch | 完成（整页以 fullpage 兜底级） | `webFetch/mathSource|tableSource|codeSource|htmlMarkdownFidelity`、`webShared`、`tool` |
| 08 | G3-04 MCP 体验 / G3-08 扩展配置层级 / G3-09 slash / G3-07·G3-11 | G3-04·G3-08 完成；G3-09 部分；G3-07/G3-11 N-A（下游无对应运行时/渲染面） | `McpClientRuntime`、`mcpConnectLifecycleCore`、`extEnable*`、`composerCommandFrecency` |
| 09 | G3-05 browser-relay 增强 | relayBrowser/Helium + attachment 共享完成；chill/下载/PDF/watchdog N-A（平台/引擎已含/无孤儿模型） | `browserRelayBrowser`、`ext worker/attachments.js`、设置页/引导卡 |
| 10 | G5-02 Jobs / G5-03 用量 / G5-04 step 摘要 / G5-07 内联 slash | 部分（日志跟随/右键/份额/最近步摘要/`/jobs`；任务树/文件变更/plan 上限/逐条摘要未做） | `AsyncJobsPanel`、`SettingsUsageModelShares`、`AgentChatStepSummary`、`composerClientCommands` |
| 11 | G4-02 eval 写入追踪 / G4-04 记忆外放 | 完成（local save 仍主线程） | eval 写入钩子（`_yuna_touch`）+ `evalTouchMergeCore`；`memoryBankWorker`/`memoryScanWorker` |

## 2. 集成与门禁（主仓权威环境）

- 合并 `dev/p17-sync`：10 轨干净，`10-uideep` 与 `08-extmcp` 在 slash 两文件冲突，已解（保留 `/model` `/switch` 与新增 `/jobs` 两者）。
- `typecheck:serial` **exit 0**；`rules:check` 全 PASS。
- ESLint：188 改动文件 **exit 0**（6 条为配置忽略的 `resources/browser-relay/extension/*.js` 警告）。
- jest：45 个改动/新增测试文件 **333/333 通过**（修正 1 处合并交互：`composerClientCommands` 清单测试补 `/jobs`）。

## 3. 实机验收

| 项 | 结果 |
|---|---|
| smoke-13（主仓，隔离端口/userData，mock 模型） | **pass=10 / fail=0 / skip=3 / cleanup=ok**（首跑因冷启动 vite 依赖重优化在渲染探测 60s 抖动，热缓存重试通过） |
| 双主题 UI 冒烟 `--theme=both` | **26/26 通过**（4 项默认视图未渲染面板 skip） |
| 996-ai 真实模型（自然用户提示，RPC 派发） | **成功**：`deepseek-v4.1-flash` 21.2s 返回真实回复（含 reasoning），`EMPTY=false`；临时凭据副本测后删除，无残留进程/端口 |

## 4. 登记（未搬 / N-A / 需决策）

- 未搬（保留）：G1-09 `/tan` 多轮切向卡（TUI 交互，体量大）、G1-10 运行中项目迁移 daemon 协调、G5-10 交付签名链（涉及发布流程/密钥，需产品决策）、G2-11 GLM 跨轮 reasoning（待复核）。
- N-A：G3-06 daemon 健壮性（下游为 nodeServer 架构，无 OMP daemon 协议，按实际判定）；G3-16 metaharness、G3-17 collab-web（历期已排除）。
- 部分/需真实样本：agy SQLite/protobuf 会话、Codex `.jsonl.zst`、G2-04 请求侧降级接线、G5-05 能力数据下发与子代理派发、G1-08 最终 yield 校验、G2-05 Anthropic `updates` wire、Claude `cch` attestation、多条 UI 需实机明暗视觉核对。

> 脱敏：本文件不含内部域名、接口地址或任何密钥。真实测试仅用临时 userData 副本，未改动生产配置/会话。
