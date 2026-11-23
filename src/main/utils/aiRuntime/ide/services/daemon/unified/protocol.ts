/**
 * protocol — 统一守护进程协议的常量、派生工具与公共导出。
 *
 * 单位类型见 `unitTypes`，控制面类型见 `wireTypes`；本文件保持
 * 既有 `./protocol` 导入面不变，供服务端、客户端与 P8-05~07 复用。
 */

import type { ProcSpec, UnitPolicy, UnitScope, UnitSnapshot } from './unitTypes';
import { scopeKey } from './protocolHelpers';

export * from './unitTypes';
export * from './wireTypes';
export { scopeKey } from './protocolHelpers';

/** 协议版本（仅在控制面不兼容变更时递增） */
export const DAEMON_PROTOCOL_VERSION = 1;

/** 隐藏命令行选择器：以守护进程身份运行 */
export const DAEMON_WORKER_ARG = '__yuna_worker_daemon';

/** 可选的回环 TCP 监听地址（`host:port`） */
export const DAEMON_TCP_ENV = 'YUNA_DAEMON_TCP';

/** 运行时目录覆盖（隔离测试与多实例消费） */
export const DAEMON_DIR_ENV = 'YUNA_DAEMON_DIR';

/** 由换届守护进程设置：存在即表示从持久化记录恢复 */
export const DAEMON_RESUME_ENV = 'YUNA_DAEMON_RESUME';

/** 就绪与等待正则的行锚定标记 */
export const DAEMON_OUTPUT_PATTERN_FLAGS = 'mu';

/** 恢复单位等待客户端重连的空闲宽限（毫秒） */
export const DAEMON_RESUME_LEASE_GRACE_MS = 15_000;

/** 项目作用域 */
export function projectScope(dir: string): UnitScope {
	return { kind: 'project', dir };
}

/** 全局作用域 */
export const GLOBAL_SCOPE: UnitScope = { kind: 'global' };

/** 单位身份键 */
export function identityKey(kind: string, scope: UnitScope, key: string): string {
	return `${kind}\u0000${scopeKey(scope)}\u0000${key}`;
}

/** 是否终态 */
export function isTerminalState(state: UnitSnapshot['state']): boolean {
	return state === 'exited' || state === 'failed';
}

/** 是否已结算（终态或重启中） */
export function isSettledState(state: UnitSnapshot['state']): boolean {
	return isTerminalState(state) || state === 'restarting';
}

/** 单位进程的默认策略 */
export function defaultProcPolicy(proc: ProcSpec, hold: UnitPolicy['hold'] | undefined): UnitPolicy {
	const detached = hold === 'detached';
	return {
		hold: hold ?? 'leases',
		idleMs: 0,
		onIdle: 'stop',
		restart: 'no',
		// 本实现以重新拉起完成换届，普通进程无法跨进程保留管道，只承诺脱离单位存活。
		survive: detached ? 'detached' : proc.pty ? 'exec' : 'none',
	};
}

/** 解析构建标识 `VERSION+stamp` */
export function parseDaemonBuild(build: string): { version: string; stamp: number } {
	const plus = build.indexOf('+');
	if (plus < 0) return { version: build, stamp: 0 };
	const stamp = Number(build.slice(plus + 1));
	return {
		version: build.slice(0, plus),
		stamp: Number.isSafeInteger(stamp) && stamp > 0 ? stamp : 0,
	};
}

/**
 * 比较两个构建标识：先比较版本号数值段，再比较时间戳。
 * @param left 左侧构建
 * @param right 右侧构建
 * @returns 正数表示左侧更新
 */
export function compareDaemonBuilds(left: string, right: string): number {
	const a = parseDaemonBuild(left);
	const b = parseDaemonBuild(right);
	const leftParts = a.version.split('.').map((part) => Number.parseInt(part, 10) || 0);
	const rightParts = b.version.split('.').map((part) => Number.parseInt(part, 10) || 0);
	const length = Math.max(leftParts.length, rightParts.length);
	for (let index = 0; index < length; index += 1) {
		const delta = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
		if (delta !== 0) return Math.sign(delta);
	}
	return Math.sign(a.stamp - b.stamp);
}

/** 复制快照，隔离数组字段 */
export function copyUnitSnapshot(snapshot: UnitSnapshot): UnitSnapshot {
	return {
		...snapshot,
		pids: [...snapshot.pids],
		readyPending: snapshot.readyPending ? [...snapshot.readyPending] : undefined,
		policy: { ...snapshot.policy },
	};
}
