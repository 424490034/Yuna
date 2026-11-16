# 六期 BR6 浏览器指标记录

> 执行日期：2026-11-17
> 分支：`port/omp-w6-br67`（集成分支 `308450e03` 切出）
> 上游基线：`887509b77e`

## 1. 范围

| 任务 | 交付 |
|---|---|
| BR6 | 浏览器命令指标：打开、截图、observe、fail-fast、孤儿数可回读；observability span；S5 前后对比；不采集页面内容 |

## 2. 实现摘要

- 新增 `browserMetrics`：按 `open / screenshot / observe / command` 四类累计次数、成功数、快速失败数、累计/最大/最近耗时，并按固定错误分类累计 fail-fast。
- `browserControl.awaitBrowserCommandResult` 在回执、超时、窗口销毁、取消与早退失败路径统一落账；`navigate/reload/goBack/goForward` 计入打开，`screenshotPage` 计入截图，`readPage` 计入 observe。
- 新增 `getBrowserCommandMetrics()`：返回操作指标 + 孤儿概况（陈旧目标、无响应目标、未结算命令、窗口绑定），孤儿目标按 host+tab 去重。
- observability span：每次操作写入 `browser.operation`，属性仅含 `browser.operation`、`browser.outcome`、`browser.duration_ms`、`browser.fail_fast_reason` 与固定 `tags`；trace 偏好关闭时不创建 span。
- 指标通过既有 `/ide/browser/rpc` 的 `getMetrics` 动作回读，渲染侧可经同一通道获取。
- 隐私约束：指标结构不接收 URL、标题、页面正文、回执正文或标签内容，只保留数值与固定分类。

## 3. S5 场景前后对比

S5 覆盖：打开、截图、observe、卡死页面、关闭；对比项为延迟、坐标、fail-fast、孤儿。

| 指标 | 改前 | 改后（确定性控制通道场景） |
|---|---|---|
| 打开计数 | 无（仅待回执/占用等即时诊断） | `open.count=1`，最近耗时 15ms |
| 截图计数 | 无 | `screenshot.count=1`，最近耗时 10ms |
| observe 计数 | 无 | `observe.count=1`，最近耗时 20ms |
| fail-fast 分类 | 仅有错误码，无累计 | 按 `no-window / unresponsive / stale-target / busy / rejected` 各 1，总数 5 |
| 卡死页 fail-fast | 3s 判定期 + 500ms 探针（无计数） | 命中 `unresponsive`，耗时 ≥3000ms，孤儿 `total=1` |
| 孤儿回读 | 仅即时大小（stale/unresponsive 分开） | `orphans.total` 按目标去重；恢复后归零 |
| 页面内容 | — | 快照 JSON 不含 URL、标题、正文或回执正文 |

## 4. 验证结果

| 项目 | 结果 |
|---|---|
| `npx jest src/main/utils/aiRuntime/ide/browser/__tests__/browserControl.metrics.test.ts --runInBand --forceExit` | 1 套件 / 5 用例通过 |
| 既有 `browserControl.test.ts`、`browserControl.busy.test.ts`、`browserControl.quickRead.test.ts` | 通过 |
| 改动文件 `npx eslint` | 通过 |
| `pnpm run typecheck` | 见提交门禁记录 |
| `pnpm run rules:check` | 见提交门禁记录 |

## 5. 残余风险

- 指标为进程内累计，进程退出即清空；跨重启对比需重新采样或接入持久化 sink。
- 孤儿口径是宿主内陈旧/无响应目标与未结算命令，不覆盖外部 Relay 浏览器的陈旧空白标签（该数据仍由 relay 状态接口提供）。
- span 仅在 trace 偏好开启时创建，关闭时只保留进程内计数。
