# 第十二期实机冒烟（smoke-13）证据

> 日期：2026-12-12。工作区：`D:\code\me\yuan-platform-wt12\e2e`（分支 `p15/e2e`，基于 `vite` `e6ad5a4b3`）。
> 引擎：worker/native 19.5.1（复用 00-upgrade 构建产物）。运行方式：`node scripts/smoke-13/run.mjs`（自起 Electron 实例，隔离端口 dev≈13114 / CDP 9226 / Inspector 9233，自动清理）。
> 说明：本机冷启动较慢（openclaw 插件链接 + Chromium network service 重启，初始化约 60s），临时将 `waitForApp`/`waitForRoot`/`run.mjs` 就绪探测由 60s 放宽至 180s 后执行（测试夹具临时改动，未提交，跑完已还原）。

## 结果

`summary: pass=10 fail=0 skip=3 cleanup=ok`（EXIT=0，耗时 66.7s）。

| 步骤 | 结果 |
|---|---|
| 01 启动 | PASS（就绪 cdp=9226 serve=13114） |
| 02 首轮 | PASS（SMOKE13-FIRST-OK） |
| 03 流式 | PASS（流式增量可见） |
| 04 搜索 | PASS（命中 1 条） |
| 05 Git | PASS（仓库正常，改动=2） |
| 06 设置 | PASS（读写一致，设置页可见） |
| 07 LSP | SKIP（未安装/启用 TypeScript 语言服务，环境项） |
| 08 终端 | PASS（会话回显正常） |
| 09 relay | SKIP（浏览器 relay 扩展未安装，环境项） |
| 10 审批 | SKIP（写工具被自动放行策略覆盖，环境项） |
| 11 压缩 | PASS（压缩标记落盘，会话可用） |
| 12 长会话 | PASS（6 轮，线程消息 31 条） |
| 13 退出 | PASS（窗口关闭，CDP 端口 9226 释放） |

原始报告：[phase12-smoke-13-report.json](./phase12-smoke-13-report.json)。

## 结论
集成后的 `vite`（19.5.1 + 本轮 10 轨搬运 + 4 项集成期项 + 技术债清零）在真实 Electron 实例中**启动、首轮对话、流式、搜索、Git、设置、终端、压缩、长会话、退出**全链路正常；3 个 skip 均为环境依赖缺口（语言服务/浏览器扩展/自动放行策略），与历期验收口径一致。无残留进程/端口。
