/**
 * lock — 单实例文件锁。
 *
 * 每用户只允许一个守护进程。锁以独占创建实现；持有者退出后
 * 残留锁按 pid 存活探测回收，避免崩溃后永久无法启动。
 */

import fs from 'node:fs';

import { daemonLockPath, errorCode } from './paths';

/** 锁句柄 */
export interface DaemonLock {
	release(): void;
}

/** 记录内容 */
interface LockRecord {
	pid: number;
	at: number;
}

/** 读取锁记录 */
function readRecord(file: string): LockRecord | undefined {
	try {
		const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
		if (typeof parsed !== 'object' || parsed === null) return undefined;
		if (!('pid' in parsed) || typeof parsed.pid !== 'number' || !('at' in parsed)) return undefined;
		return { pid: parsed.pid, at: typeof parsed.at === 'number' ? parsed.at : 0 };
	} catch {
		return undefined;
	}
}

/** 进程是否存活 */
function isProcessAlive(pid: number): boolean {
	if (!Number.isSafeInteger(pid) || pid <= 0) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return errorCode(error) === 'EPERM';
	}
}

/** 删除陈旧锁 */
function clearStaleLock(file: string): boolean {
	const record = readRecord(file);
	if (!record) return true;
	if (isProcessAlive(record.pid)) return false;
	try {
		fs.rmSync(file, { force: true });
		return true;
	} catch {
		return false;
	}
}

/**
 * 尝试获取锁。
 * @param dir 运行时目录
 * @param retryMs 重试窗口（毫秒）
 * @returns 锁句柄；其他实例持有时为 undefined
 */
export async function acquireDaemonLock(dir: string, retryMs: number): Promise<DaemonLock | undefined> {
	const file = daemonLockPath(dir);
	const deadline = Date.now() + Math.max(0, retryMs);
	for (;;) {
		try {
			const fd = fs.openSync(file, 'wx');
			fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() } satisfies LockRecord));
			fs.closeSync(fd);
			let released = false;
			return {
				release: () => {
					if (released) return;
					released = true;
					try {
						fs.rmSync(file, { force: true });
					} catch {
						// 释放失败不抛出：进程退出后锁仍会被回收。
					}
				},
			};
		} catch (error) {
			if (errorCode(error) !== 'EEXIST') throw error;
			if (clearStaleLock(file)) continue;
			if (Date.now() >= deadline) return undefined;
			await new Promise<void>((resolve) => {
				setTimeout(resolve, 25);
			});
		}
	}
}
