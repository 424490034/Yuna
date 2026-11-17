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

import { isDaemonScopeKey } from './scopeCore';

/** 在场标记文件名后缀 */
const PRESENCE_SUFFIX = '.json';

/** 作用域容器的目录名（<userData>/run/daemons） */
const DAEMONS_CONTAINER_NAME = 'daemons';

/** 租约文件名（记录守护进程 PID） */
const LEASE_FILE_NAME = 'lease';

/** 作用域目录回收宽限期（毫秒）：避开正在启动中的作用域 */
const DAEMON_RUNTIME_STALE_GRACE_MS = 5 * 60_000;

/** 读取错误码（非对象或无 code 时返回 undefined） */
function errorCodeOf(error: unknown): string | undefined {
	if (typeof error !== 'object' || error === null || !('code' in error)) {
		return undefined;
	}
	const code: unknown = error.code;
	return typeof code === 'string' ? code : undefined;
}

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

/**
 * 读取作用域租约中仍然存活的守护进程 PID。
 * @param runtimeDir 作用域运行时目录
 * @returns 存活 PID；缺失、损坏或进程已退出时返回 undefined
 */
export function readLiveDaemonLeasePid(runtimeDir: string): number | undefined {
	let parsed: unknown;
	try {
		parsed = JSON.parse(fs.readFileSync(path.join(runtimeDir, LEASE_FILE_NAME), 'utf8'));
	} catch {
		// info 租约缺失或损坏：视为无存活守护进程
		return undefined;
	}
	if (typeof parsed !== 'object' || parsed === null || !('pid' in parsed)) {
		return undefined;
	}
	const pid: unknown = parsed.pid;
	if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) {
		return undefined;
	}
	return isProcessAlive(pid) ? pid : undefined;
}

/**
 * 回收同容器内已无主的项目作用域目录。
 *
 * 只处理 `<userData>/run/daemons` 下、目录名符合作用域键形态的兄弟目录：
 * 当前作用域始终跳过；租约仍存活、仍有客户端在场、或刚被访问过的目录都不删除。
 *
 * @param currentRuntimeDir 当前作用域运行时目录
 * @param log 诊断输出
 */
export function pruneDeadDaemonRuntimeDirs(
	currentRuntimeDir: string,
	log: (message: string) => void = () => undefined,
): void {
	const current = path.resolve(currentRuntimeDir);
	const root = path.dirname(current);
	// info 只清扫固定容器：调用方传入树外目录时不触碰无关邻居
	if (path.basename(root) !== DAEMONS_CONTAINER_NAME) {
		return;
	}
	let entries: fs.Dirent[] = [];
	try {
		entries = fs.readdirSync(root, { withFileTypes: true });
	} catch (error) {
		if (errorCodeOf(error) !== 'ENOENT') {
			log(`failed to scan daemon runtime root ${root}: ${String(error)}`);
		}
		return;
	}
	const now = Date.now();
	for (const entry of entries) {
		if (!entry.isDirectory() || !isDaemonScopeKey(entry.name)) {
			continue;
		}
		const dir = path.join(root, entry.name);
		if (path.resolve(dir) === current) {
			continue;
		}
		try {
			const stat = fs.statSync(dir);
			if (now - stat.mtimeMs < DAEMON_RUNTIME_STALE_GRACE_MS) {
				continue;
			}
			if (readLiveDaemonLeasePid(dir) !== undefined) {
				continue;
			}
			if (hasLiveDaemonPresence(dir)) {
				continue;
			}
			fs.rmSync(dir, { recursive: true, force: true });
		} catch (error) {
			if (errorCodeOf(error) === 'ENOENT') {
				continue;
			}
			log(`failed to prune daemon runtime dir ${dir}: ${String(error)}`);
		}
	}
}
