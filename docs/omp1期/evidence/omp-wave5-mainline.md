# 六期第五批并行实现记录（S2/S5/S8、C2/C5/C6/C7、D3~D7、T7~T9、BR6/BR7、X2~X5）

> 执行日期：2026-11-16
> 集成分支：`port/omp-phase6-7`
> 并行分支：`port/omp-w6-s258`、`port/omp-w6-c2567`、`port/omp-w6-d357`、`port/omp-w6-t789`、`port/omp-w6-br67`、`port/omp-w6-x25`
> 上游基线：`887509b77e`

## 1. 范围

| 流 | 任务 | 交付 |
|---|---|---|
| S | S2 + S5 + S8 | 步骤进度持久化、子代理完成唤醒/投递去重、步骤图心跳/总超时/取消 |
| C | C2 + C5 + C6 + C7 | snapcompact 分相、压缩模型选择、投机 lead、上下文缓存逐轮指标 |
| D | D3~D7 | 空闲维护 epoch、目录恢复、原生续跑、日期 cwd journal、会话验收 |
| T | T7 + T8 + T9 | 文件索引并行有序、LSP watcher 客户端化、工具检索验收 |
| BR | BR6 + BR7 | 浏览器指标、浏览器端到端验收 |
| X | X2~X5 | 指标核对、门禁矩阵、实机证据、文档索引 |

## 2. 实现摘要

### S2/S5/S8

- S2：新增 `task-steps` 进度 entry（prompts/sent/sentStepIds），按会话分支折叠回放；恢复只补未发送步骤，旧会话无 entry 兼容。
- S5：子代理完成回调、结算订阅、`completionDelivered` 持久标记；父代理忙时入队、空闲唤醒；同任务只投递一次，重启不重复；`wait_agent` 接入事件唤醒。
- S8：步骤心跳看门狗、心跳超时失败传播、总超时/外部取消取消全部在跑与待跑步骤；取消后不再拉起新步骤。

### C2/C5/C6/C7

- C2：压缩相位核心（prepare/snapcompact/session.rewrite）、归档输入与发送投影分相并让出事件循环、统一节省账目、整份 JSONL 重写标记。
- C5：`selectNativeCompactionTarget` 当前模型优先、专用覆盖、失败回退记录完整；持久层不再自算释放量。
- C6：投机 lead 按窗口派生，32k floor / 200k 比例 / 1M cap；本地方法优先时不触发额外真实请求。
- C7：`buildTurnContextMetrics` 逐轮缓存读写、上下文占用/窗口、压缩前后；usage、chat span、`chat.turn.end` 与 `/context` 同源。

### D3~D7

- D3：空闲维护代际（epoch/isCurrent），新活动/取消/刷新/销毁作废旧任务；宿主串行任务队列与串行焦点切换。
- D4：目录缺失/移动回落到当前工作区根，`WorkspaceWalkCache.rebaseRoot` 换代并只重建一次。
- D5：原生续跑收敛到 `chatContinuationCore`，截断空尾直接续跑原 prompt，不新增用户消息、不改写上一轮。
- D6：日期/cwd journal 基线未知不盲记，跨日/移动 cwd 只追加一次，恢复不重放旧日期。
- D7：S1/S3 组合场景验收（写失败、读头降级、目录恢复、截断续跑、journal）。

### T7~T9

- T7：目录稳定消费、同波并发读取、按队列序产出；慢目录预读；路径去重；FsScanCache 失效代数与在途合并。
- T8：LSP watcher 按 glob 基准目录编译、深/浅 glob、去重、缺失目录等待、忽略目录过滤、句柄超限降级、批量失效文件索引。
- T9：S1/S4 工具检索验收（首结果、去重、截断 token、写回拒绝、find 截止 partial）。

### BR6/BR7

- BR6：`browserMetrics` 累计 open/screenshot/observe/command 次数、成功/快速失败、耗时与孤儿；`browser.operation` span 不含 URL/标题/正文；`getMetrics` 可回读。
- BR7：控制通道与工具层端到端：本地页面导航/读/截图/关闭、卡死页 3s fail-fast 后 reload 恢复、取消清理、重启指标连续、20 次开关孤儿归零、2400×1200 缩放 2000×1000、坐标一致。

### X2~X5

- X2：指标核对纯函数与 `metrics:audit` RPC；压缩评估/等待唤醒计数器；浏览器命令指标；重复轮次 id 拦截。
- X3：`scripts/check-gates.mjs` 扩展为 typecheck/lint/jest/性能/rules/docs 门禁，失败输出门禁名、命令与失败文件；新增 `check:gates:phase6`。
- X4：S1~S6 前后对比文档；改造前真实数值取自 `omp-baseline-full.json`，改造后明确标注待补，未编造。
- X5：README/36/37 验收索引与风险登记 R13。

## 3. 验证结果

### 3.1 aiRuntime 全量

命令：`npx jest src/main/utils/aiRuntime --runInBand --forceExit`

- 测试套件：1345 passed、3 skipped / 1345 of 1348
- 用例：13911 passed、14 skipped / 13925
- 全量 0 failed。

### 3.2 设置页与异步任务面板

- 81 suites / 371 tests 通过。

### 3.3 门禁

| 项目 | 结果 |
|---|---|
| `pnpm run typecheck` | 通过 |
| 改动文件 `npx eslint` | 通过，0 error（scripts 为忽略警告） |
| `pnpm run rules:check` | 通过，注释溯源 10715 文件无违规 |
| `pnpm run docs:lint` | 通过 |
| `node scripts/check-gates.mjs --jest scripts/omp-baseline --skip-perf` | 5/5 通过 |

## 4. 本批集成修复

- C7 保留 `chat.turn.end` 的 `costUsd` 与 `finishReason` 旧字段，避免既有观测消费者与源码契约断言回归。
- 安全扫描超时改为“先停子代理、持久化完成后再切 failed”，修复 `securityScanRunner` 超时用例竞态。
- `resilientDownload` 进度测试改为三段分片，确保存在“已下载但未完成”的速度/ETA 样本。

## 5. 残余风险

- S2：已发送未完成步骤按上游语义不重放；最后一步已发送时可能没有最终交付物。
- S5：未投递队列不持久化；进程崩溃只保证已投递任务不重复。
- S8：心跳默认关闭，运行时仅在派发/结算边界上报；worker 级心跳未接线。
- C2：p95≤20ms 为分相薄片+事件循环采样单测，非真实 60M 字符压测；归档渲染仍在工具进程。
- C5：专用配置不可用回退依赖模型名录判定。
- C6：原生可用性门控用开关+API Key 近似。
- C7：回读不含历史旧事件；仅 `/context` 文本，未做 UI 实机核对。
- D3~D7：工程改名后旧目录桶历史会话不自动出现在新目录侧栏；目录迁移去重为进程内。
- T7/T8：真实 NFS/SMB 与真实语言服务器未复测；预读仅目录列表。
- BR6/BR7：端到端使用受控页面替身，未启动真实 Electron 窗口；指标为进程内累计。
- X4：改造后 S1~S6 全部未采集，明确待补。
- 新增/修改设置卡与异步任务面板未做 Electron 明暗主题实机截图核对。

## 6. 下一步

- 主线收口：S9/S10、C8、X4 真实改造后证据补采。
- 进入扩展包：WS-E（MCP/技能/插件）、WS-L（LSP/SSH/DAP）、WS-M（记忆/顾问/审查）、WS-P（计划/提示/命令）等。
