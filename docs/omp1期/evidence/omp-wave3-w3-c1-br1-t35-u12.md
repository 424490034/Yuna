# 六期第三批并行实现记录（W3/C1、BR1、T3/T5、U1/U2）

> 执行日期：2026-11-16
> 集成分支：`port/omp-phase6-7`
> 并行分支：`port/omp-w6-w3c1`、`port/omp-w6-br1`、`port/omp-w6-t35`、`port/omp-w6-u12`
> 上游基线：`887509b77e`

## 1. 范围

| 流 | 任务 | 交付 |
|---|---|---|
| W/C | W3 + C1 | 等待结算事件驱动唤醒、1.5s 合并投递、注入前后缓存断点稳定 |
| BR | BR1 | 浏览器快速读共享预算、卡死页 3s fail-fast、reload/goto 恢复 |
| T | T3 + T5 | read 长尾语法按需文档、find 截止部分返回与取消区分 |
| U | U1 + U2 | 辅助服务开关/仅当前 provider、judge 硬超时/冷却/耗尽凭证跳过 |

## 2. 实现摘要

### W3 事件驱动唤醒

- `waitKernelRun` 新增 `WaitWakeSource`、`messageSignal`、`isFullySettled`：事件优先、轮询兜底，检查间隙到达的唤醒用标记锁存。
- `asyncJobManagerCore` 新增线程级 `subscribeJobs`，结算/取消即时通知等待方，dispose 清理订阅。
- 首个目标结算后保留 1.5s 合并窗口；全部目标结算立即收口；同结果由 ledger 去重。
- 服务等待、超时、中止语义保持不变。

### C1 断点跨钩子

- 尾部注入区扩展为：tool 后注入，或 assistant 后带已知注入信封（`<task-step-report>`、`<system-notice>`、`<advisor-notes>`）的 user 块。
- 真实轮首 user 紧跟 assistant 不再误判为注入；现有普通多轮对话断点集合不变。
- 注入形态候选保留尾断点、decimation 锚点、注入区不变量锚位与默认 stable-prefix，按预算去重取用。
- wire dump：注入前断点 `[0]`，注入后 `[0,3,4]`，共享断点 `[0]`，锚点前前缀字节一致。

### BR1 浏览器快速读

- 新增 `browserReadBudget`：AsyncLocalStorage 运行域，observe/screenshot/read 共用剩余预算。
- 新增 `browserQuickRead`：3s 判定期 + 500ms 独立探针；确认无响应后返回 `unresponsive` 并给出 reload/goto/关闭标签恢复指引。
- `browserCommandPending` 支持共享截止时间、零预算立即失败、`unresponsive` 分类。
- `browserControl` 按 host+tab 隔离无响应目标；导航/刷新/关闭解除隔离。
- `playwrightTool` 新增 `reload` 动作；observe/screenshot 接入快速读。

### T3 长尾读取按需化

- 新增 `xd://read/sources`、`xd://read/urls` 文档主题与 `read-sources.md`。
- `read` 工具描述只保留入口；SQLite/归档/jq/可执行/视频/SVG/冲突选择器与 write 目标迁至按需文档。
- `proc://`、`ssh://`、`issue://`、`pr://`、`mr://` 的长尾子路径/查询/上限语法聚合到 `xd://read/urls`。
- xd:// 不可达时回退内联必要说明，避免入口缺失。

### T5 find 截止部分返回

- deadline 与调用方 signal 分离；截止切断验证时返回已验证命中、`partial` 与 verified/passages 计数。
- 判官调用与中止信号竞速，迟到结果不再改写已返回统计；worker 全部停止后再抛错。
- 调用方取消沿用原始原因，不再误报超时；截止且零命中才报错并提示缩小 path/改用 grep。

### U1 辅助服务开关

- 新增共享策略 `agent.auxiliaryModelPolicy`：`allow | session-provider | off`，judge 与 auxiliary 两类独立控制。
- 设置目录、settings RPC 归一、行为分区设置卡、中英文 i18n 全链路接通。
- judge 关闭不发判定请求；仅当前 provider 时跨 provider 辅助请求不发起；主轮链路不回归。
- 覆盖 auto-thinking、find 判官、记忆抽取/召回、续跑判官、旁路审阅等辅助入口。

### U2 judge 超时/冷却/耗尽凭证

- 复用既有硬超时与超时冷却；新增网关耗尽凭证 502 识别（`upstream_credentials_exhausted`）。
- 该类 502 只发一次、不进入重试；`buildModelHttpError` 标记不可重试并保留错误标识。
- `JudgmentRunner` 新增 `unavailable-fallback`：候选进入 5 分钟冷却并计入熔断；普通 502 仍按瞬态重试。
- find 判官同样进入耗尽冷却；鉴权轮转不把该 502 误判为账户失败。

## 3. 验证结果

### 3.1 aiRuntime 全量

命令：`npx jest src/main/utils/aiRuntime --runInBand --forceExit`

- 测试套件：1303 passed、3 skipped / 1303 of 1306
- 用例：13558 passed、14 skipped / 13572

### 3.2 设置页

命令：`npx jest src/renderer/packages/ide/src/features/yuna/components/settings --runInBand --forceExit`

- 测试套件：79 passed / 79
- 用例：365 passed / 365

### 3.3 门禁

| 项目 | 结果 |
|---|---|
| `pnpm run typecheck` | 通过 |
| 改动文件 `npx eslint` | 通过，0 error |
| `pnpm run rules:check` | 通过，注释溯源 10654 文件无违规 |
| `pnpm run docs:lint` | 通过 |

## 4. 残余风险

- W3：消息到达唤醒沿用现有 steer 信号；IRC 总线直投唤醒属 W4 投递动态范围，本次未改。
- C1：消息断点预算被头部断点压到 1~2 时，次要候选可能让位；主锚点已验证保留。wire dump 为确定性构造，未跑真实 provider 会话。
- BR1：显式 `tabId` 仍是粗粒度匹配；PDF 导出采用预算超时而非 3s 独立探针；外部 browser capability worker 仍按其内部逻辑执行。
- T3：xd:// 关闭时会把长尾文档内联回 read 描述，该模式下每请求字节上升。
- T5：截止且零命中现在抛错，后续新增直接调用方需处理拒绝。
- U1：本仓“联网辅助”无独立辅助 LLM 调用链，未纳入开关；辅助角色 `off` 回落会话模型，judge `off` 完全不发判定请求。
- U2：仅识别 502 + `upstream_credentials_exhausted` 信封；其他网关耗尽文案不在本次范围。
- 新增两个设置卡已过组件测试与主题合规扫描，未做 Electron 明暗主题实机截图核对。

## 5. 下一步

- 第四批建议：W4/W5/W6、BR2~BR5、T1 余项与 T6、U3~U7、V2~V7。
- 需要补真实链路证据：W3 唤醒延迟、C1 真实 provider 命中率、BR1 卡死页恢复、T5 截止部分返回、U2 网关耗尽冷却。
- W3 实测 p95 已补：见 [omp-mainline-audit-closure.md](./omp-mainline-audit-closure.md) §4（p95=0.0439ms / 50 次）。
