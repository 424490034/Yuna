# 七期运行时联调报告

- 生成时间：2026-11-20T08:54:29.546Z
- 工作区：C:\Users\1\AppData\Local\Temp\yuna-phase7-integration-AcXesT
- 用例：14，通过 14，失败 0

| 用例 | 结果 | 耗时 | 说明 |
|---|---|---|---|
| eval.run.js | PASS | 28ms | JS 输出包含 42 |
| eval.run.python | PASS | 55ms | Python 输出包含 42 |
| downloads.start | PASS | 210ms | 下载 64 KiB 并校验文件大小 |
| spotlight.query | PASS | 2ms | 本地查询命中 hello.txt |
| predict.lifecycle | PASS | 1ms | 启动、补全、反馈、同步、停止 |
| launch.process | PASS | 982ms | 进程输出包含 launch-ok |
| launch.pty | PASS | 1469ms | PTY 写入、读取、调整尺寸、停止 |
| ovnfs.workspace | PASS | 506ms | worktree 后端准备、读取、释放 |
| webkit.install | PASS | 977ms | 夹具宿主安装并探测可用 |
| readonly.status | PASS | 0ms | Tiny 列表与专业工具状态可读 |
| runtime.health | PASS | 1ms | 九个运行域 health 均返回成功 |
| tiny.download | PASS | 8ms | 本地目录下载、安装、列出、删除 Tiny 模型 |
| proTools.submit | PASS | 320ms | 专业工具任务提交与取消 |
| feature.gates | PASS | 0ms | 默认关闭时五个写入口均被门禁拒绝 |
