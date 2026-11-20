# 七期运行时联调报告

- 生成时间：2026-11-20T16:42:21.753Z
- 工作区：C:\Users\1\AppData\Local\Temp\yuna-phase7-integration-ZKBaRc
- 用例：17，通过 17，失败 0

| 用例 | 结果 | 耗时 | 说明 |
|---|---|---|---|
| eval.run.js | PASS | 138ms | JS 输出包含 console 文本与 42 |
| eval.run.python | PASS | 120ms | Python 输出包含 42 |
| downloads.start | PASS | 203ms | 下载 64 KiB 并校验文件大小 |
| spotlight.query | PASS | 2ms | 本地查询命中 hello.txt |
| predict.lifecycle | PASS | 2ms | 启动、补全、反馈、同步、停止 |
| launch.process | PASS | 979ms | 进程输出包含 launch-ok |
| launch.pty | PASS | 1537ms | PTY 写入、读取、调整尺寸、停止 |
| ovnfs.workspace | PASS | 525ms | worktree 后端准备、读取、释放 |
| webkit.install | PASS | 979ms | 夹具宿主安装并探测可用 |
| readonly.status | PASS | 0ms | Tiny 列表与专业工具状态可读 |
| runtime.health | PASS | 1ms | 九个运行域 health 均返回成功 |
| tiny.download | PASS | 10ms | 本地目录下载、安装、列出、删除 Tiny 模型 |
| proTools.submit | PASS | 323ms | 专业工具任务提交与取消 |
| research.run | PASS | 51ms | Research 真实命令、状态与存储 |
| browser.engine.sim | PASS | 1ms | 浏览器引擎回退与 Tern 工具分发模拟通过 |
| ovnfs.native.sim | PASS | 2ms | OVNFS 原生后端选择、读写与释放模拟通过 |
| feature.gates | PASS | 0ms | 默认关闭时五个写入口均被门禁拒绝 |
