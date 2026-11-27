/**
 * unitLease — 连接绑定租约、空闲停止与同类单位上限淘汰。
 *
 * 核心规则：`hold: leases` 单位在最后一个租约和在途工作结束后
 * 按 `idleMs` 停止；忙碌单位不会被空闲停止或淘汰。
 */

import { randomUUID } from 'node:crypto';

import { errorMessage } from '../errorMessageCore';
import type { UnitScope } from './protocol';
import { DAEMON_RESUME_LEASE_GRACE_MS, scopeKey } from './protocol';
import type { UnitConnection, UnitEntry } from './unitEntry';

/** 忙碌复查间隔（毫秒） */
const BUSY_RECHECK_MS = 1_000;

/** 租约记录 */
export interface LeaseRecord {
	entry: UnitEntry;
	connection: UnitConnection;
}

/** 租约与空闲所需的表能力 */
export interface LeaseHost {
	readonly units: Map<string, UnitEntry>;
	readonly leases: Map<string, LeaseRecord>;
	readonly connectionLeases: Map<string, Set<string>>;
	holdIdleUntil(): number;
	isShuttingDown(): boolean;
	changed(entry: UnitEntry): void;
	evaluateIdle(entry: UnitEntry): void;
	stopForIdle(entry: UnitEntry, timeoutMs: number, reason: string, flush: boolean): Promise<void>;
	log(message: string): void;
}

/** 添加租约 */
export function addLease(host: LeaseHost, entry: UnitEntry, connection: UnitConnection): string {
	const leaseId = randomUUID();
	host.leases.set(leaseId, { entry, connection });
	entry.leases.add(leaseId);
	const connectionId = connection.client.connectionId;
	const set = host.connectionLeases.get(connectionId) ?? new Set<string>();
	set.add(leaseId);
	host.connectionLeases.set(connectionId, set);
	entry.snapshot.leases = entry.leases.size;
	host.evaluateIdle(entry);
	host.changed(entry);
	return leaseId;
}

/** 移除租约 */
export function dropLease(host: LeaseHost, leaseId: string): void {
	const record = host.leases.get(leaseId);
	if (!record) return;
	host.leases.delete(leaseId);
	host.connectionLeases.get(record.connection.client.connectionId)?.delete(leaseId);
	const entry = record.entry;
	entry.leases.delete(leaseId);
	entry.snapshot.leases = entry.leases.size;
	entry.lastUsed = Date.now();
	try {
		entry.moduleRuntime?.unit?.released?.(record.connection.client);
	} catch {
		// 模块释放钩子失败不影响租约回收。
	}
	host.evaluateIdle(entry);
	host.changed(entry);
}

/** 丢弃单位全部租约 */
export function dropLeasesOf(host: LeaseHost, entry: UnitEntry): void {
	for (const leaseId of [...entry.leases]) dropLease(host, leaseId);
}

/**
 * 丢弃断连客户端的全部租约。
 * 断连不是主动释放：受影响单位先登记重连宽限，宽限结束前不进入空闲停止。
 * @param host 表能力
 * @param connectionId 断连客户端标识
 */
export function dropConnectionLeases(host: LeaseHost, connectionId: string): void {
	// 重连宽限截止时刻
	const graceUntil = Date.now() + DAEMON_RESUME_LEASE_GRACE_MS;
	for (const leaseId of [...(host.connectionLeases.get(connectionId) ?? [])]) {
		// 该租约对应的单位（可能已被并发移除）
		const entry = host.leases.get(leaseId)?.entry;
		if (entry) entry.idleNotBefore = Math.max(entry.idleNotBefore ?? 0, graceUntil);
		dropLease(host, leaseId);
	}
	host.connectionLeases.delete(connectionId);
}

/** 是否忙碌 */
export function isBusy(entry: UnitEntry): boolean {
	const runtime = entry.moduleRuntime;
	if (!runtime) return false;
	if (runtime.calls > 0) return true;
	try {
		return runtime.unit?.busy() ?? false;
	} catch {
		return false;
	}
}

/** 评估空闲停止 */
export function evaluateIdle(host: LeaseHost, entry: UnitEntry): void {
	const policy = entry.snapshot.policy;
	const eligible =
		!host.isShuttingDown() &&
		policy.hold === 'leases' &&
		entry.leases.size === 0 &&
		entry.externalConnection === undefined &&
		!isSettled(entry) &&
		entry.snapshot.state !== 'stopping' &&
		entry.snapshot.state !== 'starting';
	if (!eligible) {
		if (entry.idleTimer) clearTimeout(entry.idleTimer);
		entry.idleTimer = undefined;
		entry.snapshot.idleAt = undefined;
		return;
	}
	if (isBusy(entry)) {
		if (entry.idleTimer) clearTimeout(entry.idleTimer);
		entry.snapshot.idleAt = undefined;
		entry.idleTimer = setTimeout(() => {
			entry.idleTimer = undefined;
			host.evaluateIdle(entry);
		}, BUSY_RECHECK_MS);
		entry.idleTimer.unref?.();
		return;
	}
	if (entry.idleTimer) return;
	const at = Math.max(
		Date.now() + Math.max(0, policy.idleMs),
		host.holdIdleUntil(),
		entry.idleNotBefore ?? 0,
	);
	entry.idleNotBefore = undefined;
	entry.snapshot.idleAt = at;
	entry.idleTimer = setTimeout(() => {
		entry.idleTimer = undefined;
		entry.snapshot.idleAt = undefined;
		if (entry.leases.size > 0 || isSettled(entry)) return;
		void host
			.stopForIdle(entry, 2_000, 'idle', policy.onIdle === 'flush-stop')
			.catch((error: unknown) => host.log(`idle stop failed: ${errorMessage(error)}`));
	}, Math.max(0, at - Date.now()));
	entry.idleTimer.unref?.();
}

/** 同类单位上限淘汰 */
export async function enforceCap(
	host: LeaseHost,
	kind: string,
	scope: UnitScope,
	cap: number | undefined,
): Promise<void> {
	if (cap === undefined || cap <= 0) return;
	const scopeText = scopeKey(scope);
	for (;;) {
		const live = [...host.units.values()].filter(
			(entry) =>
				entry.snapshot.kind === kind &&
				scopeKey(entry.snapshot.scope) === scopeText &&
				!isSettled(entry) &&
				entry.snapshot.state !== 'stopping',
		);
		if (live.length < cap) return;
		const victim = live
			.filter((entry) => entry.leases.size === 0 && !isBusy(entry))
			.sort((left, right) => left.lastUsed - right.lastUsed)[0];
		if (!victim) return;
		await host.stopForIdle(victim, 2_000, 'evicted', true);
	}
}

/** 是否终态或重启中 */
function isSettled(entry: UnitEntry): boolean {
	return (
		entry.snapshot.state === 'exited' ||
		entry.snapshot.state === 'failed' ||
		entry.snapshot.state === 'restarting'
	);
}
