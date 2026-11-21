/**
 * supervisor — Electron 侧的守护进程监督器与退出收敛。
 *
 * 客户端按需拉起守护进程；应用退出时先请求 `shutdown`（停止全部单位），
 * 超时后按 pid 强制回收，保证不留下孤儿进程。
 */

import { killProcessTree } from '../processTree';
import { createUnifiedDaemonClient } from './client';
import type { DaemonClient } from './protocol';
import {
	readDaemonPid,
	removeDaemonPid,
	resolveDaemonDir,
} from './paths';

/** 监督器选项 */
export interface DaemonSupervisorOptions {
	userDataDir: string;
	build: string;
	/** 守护进程入口脚本 */
	entryPath: string;
	connectTimeoutMs?: number;
}

/** 监督器 */
export interface DaemonSupervisor {
	/** 取得（必要时创建）客户端 */
	client(): DaemonClient;
	/** 确认守护进程可连接 */
	ensureRunning(): Promise<void>;
	/** 关闭客户端并停止守护进程 */
	dispose(): Promise<void>;
}

/** 创建监督器 */
export function createDaemonSupervisor(options: DaemonSupervisorOptions): DaemonSupervisor {
	const dir = resolveDaemonDir(options.userDataDir);
	const exe = [process.execPath, options.entryPath];
	let client: DaemonClient | undefined;
	const getClient = (): DaemonClient => {
		client ??= createUnifiedDaemonClient({
			dir,
			build: options.build,
			exe,
			connectTimeoutMs: options.connectTimeoutMs,
		});
		return client;
	};
	return {
		client: getClient,
		ensureRunning: async () => {
			const active = getClient();
			await active.request({ op: 'ping' });
		},
		dispose: async () => {
			client?.close();
			client = undefined;
			await shutdownDaemon(dir);
		},
	};
}

/**
 * 停止指定运行时目录下的守护进程。
 * @param dir 运行时目录
 * @param timeoutMs 等待退出的上限
 * @returns 是否已确认退出
 */
export async function shutdownDaemon(dir: string, timeoutMs = 5_000): Promise<boolean> {
	const pid = readDaemonPid(dir);
	if (pid === undefined || !isAlive(pid)) {
		removeDaemonPid(dir);
		return true;
	}
	// 同进程（测试或嵌入式宿主）不按 pid 强杀：那会杀掉调用方自己。
	const sameProcess = pid === process.pid;
	const client = createUnifiedDaemonClient({ dir, build: 'shutdown', connectTimeoutMs: 1_000 });
	try {
		await client.request({ op: 'shutdown' });
	} catch {
		// 主动请求失败时按 pid 兜底。
	} finally {
		client.close();
	}
	const deadline = Date.now() + Math.max(0, timeoutMs);
	while (Date.now() < deadline) {
		if (!isAlive(pid)) {
			removeDaemonPid(dir);
			return true;
		}
		await delay(50);
	}
	if (sameProcess) return false;
	if (isAlive(pid)) killProcessTree(pid);
	for (let attempt = 0; attempt < 40; attempt += 1) {
		if (!isAlive(pid)) break;
		await delay(50);
	}
	removeDaemonPid(dir);
	return !isAlive(pid);
}

/** 进程是否存活 */
function isAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** 延迟 */
function delay(ms: number): Promise<void> {
	return new Promise<void>((resolve) => {
		setTimeout(resolve, ms);
	});
}
