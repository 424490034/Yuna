# 七期运行时联调报告

- 生成时间：2026-11-20T08:27:42.742Z
- 工作区：C:\Users\1\AppData\Local\Temp\yuna-phase7-integration-eHdIMU
- 用例：11，通过 11，失败 0

| 用例 | 结果 | 耗时 | 说明 |
|---|---|---|---|
| eval.run.js | PASS | 29ms | JS 输出包含 42 |
| eval.run.python | PASS | 59ms | Python 输出包含 42 |
| downloads.start | PASS | 212ms | 下载 64 KiB 并校验文件大小 |
| spotlight.query | PASS | 1ms | 本地查询命中 hello.txt |
| predict.lifecycle | PASS | 2ms | 启动、补全、反馈、同步、停止 |
| launch.process | PASS | 980ms | 进程输出包含 launch-ok |
| launch.pty | PASS | 1462ms | PTY 写入、读取、调整尺寸、停止 |
| ovnfs.workspace | PASS | 488ms | worktree 后端准备、读取、释放 |
| webkit.install | PASS | 1001ms | 夹具宿主安装并探测可用 |
| readonly.status | PASS | 0ms | Tiny 列表与专业工具状态可读 |
| runtime.health | PASS | 1ms | 九个运行域 health 均返回成功 |
