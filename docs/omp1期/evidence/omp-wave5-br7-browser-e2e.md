# 六期 BR7 浏览器端到端验收记录

> 执行日期：2026-11-17
> 分支：`port/omp-w6-br67`（集成分支 `308450e03` 切出）
> 上游基线：`887509b77e`

## 1. 范围

| 任务 | 交付 |
|---|---|
| BR7 | 浏览器端到端验收：本地页面 + 卡死页 + 取消 + 重启；延迟、坐标、孤儿全部通过；补测试与证据，不新增未接线功能 |

## 2. 验收场景

| 场景 | 链路 | 结果 |
|---|---|---|
| 本地页面 | 控制通道 `navigate → readPage → screenshotPage → closeTab` 自动回执 | 4 步全部成功；打开/observe/截图各计 1 次；打开最近耗时 ≥20ms；孤儿 0 |
| 本地页面（工具层） | `screenshot → click_at → drag → snapshot` | 2400×1200 截图缩放为 2000×1000；点击 (700,300) → 视口 (840,360)；拖拽 (200,100)/(1600,800) → (240,120)/(1920,960)；observe 返回标题与 `heading "Hello"` |
| 卡死页 | 读取挂起 + 独立探针无响应，3s 判定期后 fail-fast | 返回 `unresponsive` 与 reload/navigate 指引；observe 最近耗时 ≥3000ms；孤儿 `total=1` |
| 卡死页恢复 | `reload` 后重新 observe | reload 成功解除隔离；observe 恢复；孤儿归零 |
| 取消 | 读取挂起时退出清理 | 立即返回 `window-destroyed`；待回执 1 → 0；fail-fast 计数 +1 |
| 重启 | 取消后重建窗口并执行 `getActiveTab` | 命令成功；指标 `since` 不变、command 计数 +1；孤儿 0 |
| 高频开关 | 20 次 `navigate → closeTab` | 打开计数 +20、关闭计数 +20；陈旧/无响应/待回执/窗口绑定全部为 0 |

## 3. 延迟与坐标数据

- 控制通道正常路径：打开 20ms、observe 20ms、截图 20ms（测试注入回执延迟，用于验证延迟落账）。
- 卡死页：3s 判定期内不误杀；确认无响应后按 `unresponsive` 快速返回；工具层实测断言 <6000ms。
- 截图坐标：长边 2400→2000 等比缩放，点击与拖拽按截图帧还原到视口坐标，和 mouse 调用一致。

## 4. 验证结果

| 项目 | 结果 |
|---|---|
| `npx jest browserControl.e2e.test.ts playwrightTool.e2e.test.ts --runInBand --forceExit` | 2 套件 / 6 用例通过 |
| `npx jest src/main/utils/aiRuntime/ide/browser/__tests__ src/main/utils/nodeServer/server/ideAsync/__tests__/browserRpc.test.ts --runInBand --forceExit` | 39 套件 / 288 用例通过 |
| 改动文件 `npx eslint` | 通过，0 error |
| `pnpm run typecheck` | 通过（exit 0） |
| `pnpm run rules:check` | 通过，注释溯源扫描 10691 文件无违规 |

> 真实 Playwright/本机浏览器与真实卡死页补测见 [omp-mainline-audit-closure.md](./omp-mainline-audit-closure.md) §7；本文的受控页面替身用例保留为确定性回归。

## 5. 残余风险

- 端到端验收运行在确定性控制通道与受控页面替身上，不启动真实 Electron 窗口；真实设备上的渲染层差异仍需实机回归。
- 卡死页判定依赖独立探针；探针本身不可用时会退化为预算超时路径。
- 重启验证覆盖进程内窗口重建；跨应用重启后的指标基线需重新采样。
