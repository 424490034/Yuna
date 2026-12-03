/**
 * unitEntry — 单位表条目的内部结构与连接视图。
 *
 * 快照是对外可序列化视图，条目还持有运行时、租约、空闲定时器、
 * 隧道和待投递事件；两者只在单位表内部转换。
 */

import { randomUUID } from 'node:crypto';

import type { DaemonModule, ModuleClient, ModuleTunnel, ModuleUnit } from './module';
import type { ModuleLog } from './moduleLogCore';
import type {
	DaemonCompletionEvent,
	DaemonEvent,
	DaemonNotifyEvent,
	ProcSpec,
	UnitPolicy,
	UnitScope,
	UnitSnapshot,
} from './protocol';
import { isSettledState, isTerminalState } from './protocol';
import type { ProcRuntime } from './procRuntime';

/** 控制连接视图 */
export interface UnitConnection {
	readonly client: ModuleClient;
	readonly closed: boolean;
	send(event: DaemonEvent): void;
}

/** 模块运行时 */
export interface ModuleRuntime {
	module: DaemonModule;
	unit?: ModuleUnit;
	params: unknown;
	state?: unknown;
	calls: number;
	readySettled: boolean;
	/** 首次打开该单位的客户端，重开时沿用 */
	client: ModuleClient;
	/** 单位统一日志缓冲区 */
	log: ModuleLog;
}

/** 单位条目 */
export interface UnitEntry {
	snapshot: UnitSnapshot;
	proc?: ProcSpec;
	procRuntime?: ProcRuntime;
	moduleRuntime?: ModuleRuntime;
	externalConnection?: string;
	leases: Set<string>;
	lastUsed: number;
	idleTimer?: NodeJS.Timeout;
	/** 崩溃重启定时器 */
	restartTimer?: NodeJS.Timeout;
	idleNotBefore?: number;
	/** 完成事件归属者 */
	owner?: string;
	pendingCompletions: DaemonCompletionEvent[];
	waiters: Set<() => void>;
	tunnels: Set<ModuleTunnel>;
	ready: Promise<void>;
	resolveReady: () => void;
	moduleOpened?: Promise<void>;
	/** 主动停止时抑制完成事件 */
	suppressCompletion?: boolean;
}

/** 新建快照参数 */
export interface NewUnitInit {
	id: string;
	kind: string;
	scope: UnitScope;
	key: string;
	label: string;
	policy: UnitPolicy;
	now: number;
	owner?: string;
	proc?: ProcSpec;
	supervised: boolean;
}

/** 新建条目 */
export function createUnitEntry(init: NewUnitInit): UnitEntry {
	let resolveReady = (): void => undefined;
	const ready = new Promise<void>((resolve) => {
		resolveReady = resolve;
	});
	const snapshot: UnitSnapshot = {
		id: init.id,
		kind: init.kind,
		scope: init.scope,
		key: init.key,
		label: init.label,
		generation: randomUUID(),
		state: 'starting',
		pids: [],
		createdAt: init.now,
		startedAt: init.now,
		restartCount: 0,
		outputBytes: 0,
		owner: init.owner,
		leases: 0,
		policy: { ...init.policy },
		command: init.proc ? [init.proc.application, ...init.proc.args].join(' ') : undefined,
		cwd: init.proc?.cwd,
		supervised: init.supervised,
	};
	return {
		snapshot,
		proc: init.proc,
		leases: new Set(),
		lastUsed: init.now,
		owner: init.owner,
		pendingCompletions: [],
		waiters: new Set(),
		tunnels: new Set(),
		ready,
		resolveReady,
	};
}

/** 取单位当前租约数 */
export function leaseCount(entry: UnitEntry): number {
	return entry.leases.size;
}

/** 是否终态 */
export function isEntryTerminal(entry: UnitEntry): boolean {
	return isTerminalState(entry.snapshot.state);
}

/** 是否需要让守护进程保持存活 */
export function keepsDaemonAlive(entry: UnitEntry): boolean {
	if (entry.externalConnection !== undefined) return false;
	if (isSettledState(entry.snapshot.state)) return false;
	return entry.snapshot.policy.hold !== 'detached';
}

/** 标记等待者并重新检查 */
export function notifyWaiters(entry: UnitEntry): void {
	for (const waiter of entry.waiters) waiter();
}

/** 构造完成事件 */
export function completionOf(entry: UnitEntry): DaemonCompletionEvent | undefined {
	if (!entry.owner) return undefined;
	return {
		ev: 'completed',
		completionId: `${entry.snapshot.id}:${entry.snapshot.generation}`,
		owner: entry.owner,
		unit: { ...entry.snapshot, pids: [...entry.snapshot.pids] },
	};
}

/** 构造输出通知事件 */
export function notifyOf(
	entry: UnitEntry,
	pattern: string,
	lines: string[],
	omitted: number,
	stopped: boolean,
): DaemonNotifyEvent | undefined {
	if (!entry.owner) return undefined;
	return {
		ev: 'notify',
		owner: entry.owner,
		unit: { ...entry.snapshot, pids: [...entry.snapshot.pids] },
		pattern,
		lines,
		omitted,
		stopped,
	};
}

/** 模块客户端视图 */
export function moduleClientOf(connection: UnitConnection): ModuleClient {
	return connection.client;
}
