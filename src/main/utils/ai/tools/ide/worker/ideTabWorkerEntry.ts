// info 标签页 worker 独立入口（打包为独立产物，供上游按 URL 约定拉起）
// info 上游拉起标签页 worker 的约定是 `new URL("./tab-worker-entry.ts", import.meta.url)`：
// info 打包产物里该路径需真实存在，故打包脚本额外产出同名入口文件（dist/tab-worker-entry.ts），
// info 由它转发到本模块。
// info 本模块不在 IDE worker 入口的派发路径上（那条路径用于电脑操作 worker）：
// info 置位 workerHostEntry 会把浏览器切到需要 daemon broker 的共享浏览器路径（不可用），
// info 故走「同名入口文件」这条不触碰全局标志位的路径。

import { parentPort } from 'node:worker_threads';

import { installWorkerInbox } from '@oh-my-pi/pi-utils/worker-host';

// info 父进程可能在 worker handler 绑定前已同步投递 init：
// info 先装缓冲收件箱再求值上游标签页 worker 模块，保证 init 不丢
if (parentPort) {
  installWorkerInbox(parentPort);
}

// info 上游标签页 worker 模块求值即接管父端口消息处理
await import('@oh-my-pi/pi-coding-agent/tools/browser/tab-worker-entry');
