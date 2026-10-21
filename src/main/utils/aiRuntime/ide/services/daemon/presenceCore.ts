/**
 * presenceCore — 客户端在场标记。
 *
 * 客户端（应用主进程）在作用域目录写入自己的标记文件；守护进程在判定
 * 「是否可以空闲退出」时检查这些标记：只要还有一个存活的客户端在场，
 * 守护进程就不退出（它监管的受管服务也随之存活）。
 */

import fs from 'node:fs';
import path from 'node:path';

import { randomUUID } from 'node:crypto';

/** 在场标记文件名后缀 */
const PRESENCE_SUFFIX = '.json';

/**
 * 判定进程是否存活。
 * @param pid 进程标识
 * @returns 是否存活
 */
export function isProcessAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (err) {
		const code = (err as NodeJS.ErrnoException).code;
		// info EPERM 表示进程存在但当前用户无权发信号
		return code === 'EPERM';
	}
}

/**
 * 在场目录路径。
 * @param runtimeDir 作用域运行时目录
 * @returns 在场目录路径
 */
export function presenceDir(runtimeDir: string): string {
	return path.join(runtimeDir, 'clients');
}

/**
 * 注册客户端在场标记。
 * @param runtimeDir 作用域运行时目录
 * @param pid 客户端进程标识
 * @returns 注销函数
 */
export function registerDaemonPresence(
	runtimeDir: string,
	pid: number = process.pid,
): { close: () => void } {
	const dir = presenceDir(runtimeDir);
	fs.mkdirSync(dir, { recursive: true });
	const file = path.join(dir, `${pid}-${randomUUID()}${PRESENCE_SUFFIX}`);
	fs.writeFileSync(file, JSON.stringify({ pid }), 'utf8');
	return {
		close: () => {
			try {
				fs.rmSync(file, { force: true });
			} catch {
				// info 标记已被清理：注销操作视为完成
			}
		},
	};
}

/**
 * 判定作用域内是否还有存活客户端。
 * @param runtimeDir 作用域运行时目录
 * @returns 是否存在存活客户端
 */
export function hasLiveDaemonPresence(runtimeDir: string): boolean {
	let entries: string[] = [];
	try {
		entries = fs.readdirSync(presenceDir(runtimeDir));
	} catch {
		// info 在场目录尚不存在：视为无客户端在场
		return false;
	}
	for (const entry of entries) {
		if (!entry.endsWith(PRESENCE_SUFFIX)) {
			continue;
		}
		try {
			const raw = JSON.parse(
				fs.readFileSync(path.join(presenceDir(runtimeDir), entry), 'utf8'),
			) as { pid?: unknown };
			if (typeof raw.pid === 'number' && isProcessAlive(raw.pid)) {
				return true;
			}
		} catch {
			// info 标记损坏：视为已失效，继续检查下一条
		}
	}
	return false;
}

/**
 * 清理已失效的在场标记。
 * @param runtimeDir 作用域运行时目录
 */
export function pruneDeadDaemonPresence(runtimeDir: string): void {
	const dir = presenceDir(runtimeDir);
	let entries: string[] = [];
	try {
		entries = fs.readdirSync(dir);
	} catch {
		// info 在场目录尚不存在：无需清理
		return;
	}
	for (const entry of entries) {
		if (!entry.endsWith(PRESENCE_SUFFIX)) {
			continue;
		}
		const file = path.join(dir, entry);
		try {
			const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as { pid?: unknown };
			if (typeof raw.pid !== 'number' || !isProcessAlive(raw.pid)) {
				fs.rmSync(file, { force: true });
			}
		} catch {
			// info 标记损坏：直接移除
			fs.rmSync(file, { force: true });
		}
	}
}
