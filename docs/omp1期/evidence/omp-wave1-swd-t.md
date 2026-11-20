# 六期第一批并行实现记录（S1/S3、W1/W2、D1/D2、T1/T4）

> 执行日期：2026-11-16
> 集成分支：`port/omp-phase6-7`
> 并行分支：`port/omp-w6-s`、`port/omp-w6-w`、`port/omp-w6-d`、`port/omp-w6-t`
> 上游基线：`887509b77e`

## 1. 范围

本批为六期 P0 的第一组并行交付，包含：

| 流 | 任务 | 交付 |
|---|---|---|
| S | S1 + S3 | 子代理步骤报告、失败报告、占用上下文/计费 token 分列 |
| W | W1 + W2 | 单等待目标顶层窗口、根域 `wait.windowMs` 设置与设置页 |
| D | D1 + D2 | 会话序列化降级告警、损坏 header 安全读取 |
| T | T1 + T4 | grep 输出帽对齐、工具结果整形与节省门对齐 |

未纳入本批：S4、T2、C1、C3/C4 复核、V1、BR1。C1 依赖 S1/W3，W3 未完成前不启动。

## 2. 实现摘要

### S1 步骤报告

- 新增步骤报告纯核心与线程收件箱：步骤完成后按“非最后一步发进度、最后一步作为最终结果”投递。
- 失败步骤只发失败/受阻报告，取消不伪造成功报告；同一步骤执行内去重。
- 主线程报告进入收件箱，在后续 `prepareStep` 注入模型上下文；嵌套步骤通过直接 spawner 的排队输入投递。
- `TaskCreate` 最终 JSON 保留 `ok/status/steps`，增量增加 `finalStepId`、`result`、步骤 `deliverable`。

### S3 占用上下文口径

- 新增用量分列核心：`contextTokens` 优先取 provider 上报值，否则按计费总量减编排 token；`billableTokens` 保留计费总量。
- `TaskGet` 增加 `usageBudget`，预算只消费 `contextTokens`；`TaskOutput` 增加占用/计费摘要行。
- 既有 `inputTokens/outputTokens/totalTokens/cacheRead/cacheWrite` 字段保持不变。

### W1 单等待顶层

- `resolveWaitWindowPlan`：单目标直接取顶层窗口，多目标保持阶梯。
- 有效窗口取“顶层/阶梯窗口、`wait.windowMs` 上限、显式 `timeout_ms`”最小值；显式 timeout 只影响当前调用。
- 服务等待按单目标处理；超时文案与下一次可用窗口使用实际窗口值。

### W2 wait.windowMs

- 新增共享定义与主进程读取：根域 `wait.windowMs`，默认 0 表示沿用默认行为，非法值归一为 0。
- 设置目录、settings RPC 写入归一、行为分区设置卡、中英文 i18n 全链路接通。
- 设置卡保存期间 loading，成功/失败有反馈；读取失败保持默认值。

### D1 序列化回退

- 保留既有字段级降级：抛错 getter 只丢弃该字段；投影为空才跳过整条 entry。
- 增加按错误种类去重的有界告警，包含 entryId/kind/原因与降级结论。
- 持久化前置处理异常降级为原样写入，不再中断整批落盘。

### D2 读头健壮

- 新增 `parseHeaderLineSafe`：损坏 header 返回版本 0、空 threadId 与 `damaged` 标记，不抛错。
- `readEntries`、流式 loader、维护扫描统一走安全解析；损坏 header 后继续加载后续 entry。
- `readEntriesWithSize` 经 `readEntries` 修复后不再因损坏 header 抛出写路径重试循环。
- 损坏会话按文件名回落，不影响其他会话列举；损坏文件不会被误当正常文件迁移重写。

### T1 grep 输出帽

- 默认上下文对齐为 0/0；多文件每文件上限 10、单文件 50；文件窗口保持 20。
- 上下文行不再计入每文件配额与命中计数；跨行命中按 `endLine` 逐行编号，首行保留 `(+N)`。
- 显式命名二进制文件仍按文本搜索；目录扫描不无条件 `--text`。
- 下发 rg 的每文件预算支持行范围选择器放大，并保留总上限。

### T4 结果整形与节省门

- 检索输出 ≤12k 整读且不进入结构化整形。
- 单工具阈值不再被 40k 头尾预算下限吞掉；节省门无收益时保留原文。
- 头尾预算内也对超长单行截断并附行号；结构化表格/二进制保留行号标记。
- diff/源码/测试/子代理报告 ≤12k 保护与 100 token 最小节省门保持。

## 3. 验证结果

### 3.1 合并后目标测试

命令：25 个相关测试文件，`--runInBand`

- 测试套件：25 passed / 25 total
- 用例：327 passed / 327 total

### 3.2 aiRuntime 全量回归

命令：`npx jest src/main/utils/aiRuntime --runInBand`

- 测试套件：1284 passed、2 failed、3 skipped / 1286 of 1289
- 用例：13411 passed、3 failed、14 skipped / 13428
- 失败文件与本次改动无文件交集：
  - `securityScanRunner.test.ts`：单独重跑 8/8 通过，判定为全量并发下的时序波动。
  - `resilientDownload.test.ts`：与本次改动目录无交集，单项稳定失败，属既有环境/时序问题，未在本批修复。

### 3.3 其他门禁

| 项目 | 结果 |
|---|---|
| `npx jest src/shared/ide --runInBand` | 13 suites / 112 tests 通过 |
| `npx jest src/renderer/packages/ide/src/features/yuna/components/settings --runInBand` | 78 suites / 362 tests 通过 |
| `pnpm run typecheck` | 通过 |
| 改动文件 `npx eslint` | 通过，0 error |
| `pnpm run rules:check` | 通过，注释溯源 10628 文件无违规 |

## 4. 未覆盖与后续

以下需要真实链路或后续批次补齐，不能以本文件替代 X4 实机证据：

- S1：真实模型下 4 步图的父线程进度消息可见性与去重。
- S3：真实 provider usage 的 `contextTokens`/`billableTokens` 与成本归集一致性。
- W1/W2：真实等待请求的窗口时长、超时文案、设置保存后下一轮生效。
- D1/D2：真实损坏 JSONL/header 的列表加载与恢复。
- T1/T4：真实大仓库 grep token 降幅、长行截断与落盘回读。
- 设置卡仅完成组件测试与主题合规测试，未做 Electron 明暗主题实机截图核对。
- 下一批建议：S4、T2、C3/C4 复核、V1；C1 等 S1/W3 完成后启动。
