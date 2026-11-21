/**
 * daemonEntry — 统一守护进程入口脚本。
 *
 * 由客户端以独立 Node 子进程拉起（Electron 下带 `ELECTRON_RUN_AS_NODE`），
 * 读取运行时目录后监听本地端点；已有实例持锁时本进程立即退出。
 */

import { startDaemonFromEnvironment } from './server';

/** 默认构建标识 */
const DEFAULT_BUILD = '0.0.0';

/** 启动并等待退出 */
async function main(): Promise<void> {
	const build = process.env.YUNA_DAEMON_BUILD ?? DEFAULT_BUILD;
	await startDaemonFromEnvironment(build);
}

void main().catch((error: unknown) => {
	process.stderr.write(`[daemon] fatal: ${error instanceof Error ? error.message : String(error)}\n`);
	process.exitCode = 1;
});
