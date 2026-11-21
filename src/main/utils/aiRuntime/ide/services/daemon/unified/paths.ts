/**
 * paths — 统一守护进程的运行时路径、端点与凭据。
 *
 * 每用户一个实例：默认目录位于用户数据目录下，测试可通过
 * `YUNA_DAEMON_DIR` 覆盖；`YUNA_DAEMON_TCP` 可切换到回环 TCP。
 */

import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { DAEMON_DIR_ENV, DAEMON_TCP_ENV } from './protocol';

/** 守护进程端点 */
export type DaemonEndpoint =
	| { kind: 'pipe'; path: string }
	| { kind: 'unix'; path: string }
	| { kind: 'tcp'; host: string; port: number };

/** 解析守护进程目录（环境变量优先） */
export function resolveDaemonDir(userDataDir: string): string {
	const override = process.env[DAEMON_DIR_ENV];
	if (override && override.trim() !== '') return path.resolve(override.trim());
	return path.join(userDataDir, 'daemon');
}

/** 确保运行时目录存在 */
export function ensureDaemonDir(dir: string): void {
	fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
}

/** 凭据文件 */
export function daemonTokenPath(dir: string): string {
	return path.join(dir, 'token');
}

/** 单实例锁文件 */
export function daemonLockPath(dir: string): string {
	return path.join(dir, 'daemon.lock');
}

/** 换届交接记录 */
export function daemonHandoverPath(dir: string): string {
	return path.join(dir, 'handover.json');
}

/** 单位与元数据存储 */
export function daemonStorePath(dir: string): string {
	return path.join(dir, 'daemon.json');
}

/** 守护进程 pid 文件（退出收敛兜底） */
export function daemonPidPath(dir: string): string {
	return path.join(dir, 'daemon.pid');
}

/** 单位日志目录 */
export function unitLogDir(dir: string, unitId: string): string {
	return path.join(dir, 'units', unitId);
}

/** 模块状态目录 */
export function moduleStateDir(dir: string, kind: string): string {
	return path.join(dir, 'modules', kind);
}

/** 目录短哈希（命名管道与过长 Unix 路径共用） */
function dirDigest(dir: string): string {
	return createHash('sha1').update(path.resolve(dir)).digest('hex').slice(0, 16);
}

/**
 * 解析端点。
 * @param dir 运行时目录
 * @returns 端点描述
 */
export function resolveDaemonEndpoint(dir: string): DaemonEndpoint {
	const tcp = process.env[DAEMON_TCP_ENV];
	if (tcp && tcp.trim() !== '') {
		const colon = tcp.lastIndexOf(':');
		const host = colon > 0 ? tcp.slice(0, colon) : '127.0.0.1';
		const port = Number(tcp.slice(colon + 1));
		if (!Number.isInteger(port) || port <= 0 || port > 65535) {
			throw new Error(`invalid ${DAEMON_TCP_ENV}: ${tcp}`);
		}
		return { kind: 'tcp', host, port };
	}
	if (process.platform === 'win32') {
		return { kind: 'pipe', path: `\\\\.\\pipe\\yuna-daemon-${dirDigest(dir)}` };
	}
	const socketPath = path.join(dir, 'daemon.sock');
	// 部分平台对 Unix socket 路径长度有限制，过长时落到短临时目录。
	if (socketPath.length > 100) {
		return { kind: 'unix', path: path.join(os.tmpdir(), `yuna-daemon-${dirDigest(dir)}.sock`) };
	}
	return { kind: 'unix', path: socketPath };
}

/** 删除 Unix 端点残留 */
export function removeStaleEndpoint(endpoint: DaemonEndpoint): void {
	if (endpoint.kind !== 'unix') return;
	try {
		fs.rmSync(endpoint.path, { force: true });
	} catch {
		// 残留清理失败不阻塞启动；监听会暴露真实错误。
	}
}

/** 读取凭据（不存在时返回 undefined） */
export function readDaemonToken(dir: string): string | undefined {
	try {
		const token = fs.readFileSync(daemonTokenPath(dir), 'utf8').trim();
		return token === '' ? undefined : token;
	} catch {
		return undefined;
	}
}

/** 读取或创建凭据（`wx` 保证并发写只有一个成功） */
export async function readOrCreateDaemonToken(dir: string): Promise<string> {
	ensureDaemonDir(dir);
	const tokenPath = daemonTokenPath(dir);
	for (let attempt = 0; attempt < 50; attempt += 1) {
		const existing = readDaemonToken(dir);
		if (existing) return existing;
		const token = randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '');
		try {
			await fs.promises.writeFile(tokenPath, token, { mode: 0o600, flag: 'wx' });
			return token;
		} catch (error) {
			const code = errorCode(error);
			// 文件已由并发方创建：短暂让出事件循环，等对方写完再读。
			if (code === 'EEXIST' || code === 'EISDIR') {
				await new Promise<void>((resolve) => {
					setTimeout(resolve, 10);
				});
				continue;
			}
			throw error;
		}
	}
	throw new Error(`failed to initialize daemon token at ${tokenPath}`);
}

/** 写 pid 文件 */
export function writeDaemonPid(dir: string, pid: number): void {
	try {
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(daemonPidPath(dir), String(pid), 'utf8');
	} catch {
		// pid 文件仅用于退出兜底，写入失败不应阻止守护进程启动。
	}
}

/** 读取 pid 文件 */
export function readDaemonPid(dir: string): number | undefined {
	try {
		const value = Number(fs.readFileSync(daemonPidPath(dir), 'utf8').trim());
		return Number.isSafeInteger(value) && value > 0 ? value : undefined;
	} catch {
		return undefined;
	}
}

/** 删除 pid 文件 */
export function removeDaemonPid(dir: string): void {
	try {
		fs.rmSync(daemonPidPath(dir), { force: true });
	} catch {
		// 清理失败不阻塞退出。
	}
}

/** 提取错误码 */
export function errorCode(error: unknown): string | undefined {
	if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
	const code: unknown = error.code;
	return typeof code === 'string' ? code : undefined;
}
