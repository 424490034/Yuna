/**
 * unitLifecycle — 单位的创建、拉起、停止、重启与恢复。
 *
 * 进程与模块的运行时差异留在这里；单位表负责身份、租约、
 * 空闲和对外操作，二者通过表提供的少量内部方法协作。
 */

import { randomUUID } from 'node:crypto';
import fs from 'node:fs';

import { killProcessTree } from '../processTree';
import type { DaemonModule, ModuleClient, ModuleUnit } from './module';
import { createModuleLog, createModuleLogger } from './moduleLogCore';
import type { OpenRequest, ProcSpec } from './protocol';
import { defaultProcPolicy, isTerminalState } from './protocol';
import { ProcRuntime } from './procRuntime';
import type { DaemonStore, StoredUnit } from './store';
import type { UnitConnection, UnitEntry } from './unitEntry';
import { createUnitEntry } from './unitEntry';

/** 重启退避基线（毫秒） */
const RESTART_BACKOFF_BASE_MS = 1_000;

/** 重启退避上限（毫秒） */
const RESTART_MAX_DELAY_MS = 30_000;

/** 主动停止的原因集合（不触发完成事件） */
const INTENTIONAL_STOP = new Set([
	'stopped',
	'idle',
	'replaced',
	'evicted',
	'restarted',
	'shutdown',
	'daemon re-exec',
]);

/** 单位名格式 */
const UNIT_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** 单位表提供给生命周期函数的内部能力 */
export interface LifecycleHost {
	readonly dir: string;
	readonly modules: Map<string, DaemonModule>;
	readonly store: DaemonStore;
	changed(entry: UnitEntry): void;
	onOutput(entry: UnitEntry, text: string): void;
	flushNotify(entry: UnitEntry): void;
	install(entry: UnitEntry): void;
	removeEntry(entry: UnitEntry): void;
	forgetIdentity(entry: UnitEntry): void;
	dropLeasesOf(entry: UnitEntry): void;
	publishCompletion(entry: UnitEntry): void;
	evaluateIdle(entry: UnitEntry): void;
	enforceCap(kind: string, scope: OpenRequest['scope'], cap: number | undefined): Promise<void>;
	findModuleUnit(kind: string, scope: OpenRequest['scope'], key: string): ModuleUnit | undefined;
	log(message: string): void;
}

/** 创建单位 */
export async function createUnit(
	host: LifecycleHost,
	connection: UnitConnection,
	request: OpenRequest,
): Promise<UnitEntry> {
	if (request.proc) return createProcUnit(host, request, request.proc);
	const module = host.modules.get(request.kind);
	if (!module) throw new Error(`unknown unit kind: ${request.kind}`);
	return createModuleUnit(host, connection, request, module);
}

/** 创建进程单位 */
async function createProcUnit(
	host: LifecycleHost,
	request: OpenRequest,
	proc: ProcSpec,
): Promise<UnitEntry> {
	if (!UNIT_KEY_PATTERN.test(request.key)) {
		throw new Error('unit key must be 1-64 letters, numbers, dots, underscores, or hyphens');
	}
	if (proc.pty) throw new Error('PTY units are not supported by this daemon host');
	try {
		if (!fs.statSync(proc.cwd).isDirectory()) throw new Error(`not a directory: ${proc.cwd}`);
	} catch (error) {
		throw new Error(
			`invalid unit cwd ${proc.cwd}: ${error instanceof Error ? error.message : String(error)}`,
		);
	}
	if (proc.ready?.log) {
		try {
			new RegExp(proc.ready.log, 'u');
		} catch (error) {
			throw new Error(
				`invalid readiness regex: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}
	const policy = { ...defaultProcPolicy(proc, request.policy?.hold), ...request.policy };
	if (policy.hold === 'detached') policy.survive = 'detached';
	await host.enforceCap('proc', request.scope, policy.cap);
	const entry = createUnitEntry({
		id: randomUUID(),
		kind: 'proc',
		scope: request.scope,
		key: request.key,
		label: request.label ?? request.key,
		policy,
		now: Date.now(),
		owner: request.owner,
		proc,
		supervised: true,
	});
	entry.procRuntime = await ProcRuntime.create({
		dir: host.dir,
		snapshot: entry.snapshot,
		proc,
		callbacks: {
			changed: () => host.changed(entry),
			output: (text) => host.onOutput(entry, text),
			settled: (exitCode, reason) => settleProcUnit(host, entry, exitCode, reason),
		},
	});
	entry.resolveReady();
	host.install(entry);
	await entry.procRuntime.start();
	return entry;
}

/** 创建模块单位 */
async function createModuleUnit(
	host: LifecycleHost,
	connection: UnitConnection,
	request: OpenRequest,
	module: DaemonModule,
): Promise<UnitEntry> {
	const policy = { ...module.policy(request.params), ...request.policy };
	await host.enforceCap(module.kind, request.scope, policy.cap);
	const entry = createUnitEntry({
		id: randomUUID(),
		kind: module.kind,
		scope: request.scope,
		key: request.key,
		label: request.label ?? request.key,
		policy,
		now: Date.now(),
		owner: request.owner,
		supervised: false,
	});
	entry.moduleRuntime = {
		module,
		params: request.params,
		calls: 0,
		readySettled: false,
		client: connection.client,
		log: createModuleLog(),
	};
	host.install(entry);
	try {
		await openModuleUnit(host, entry, request.params);
	} catch (error) {
		host.removeEntry(entry);
		throw error;
	}
	return entry;
}

/** 打开或重新打开模块单位 */
export async function openModuleUnit(
	host: LifecycleHost,
	entry: UnitEntry,
	params: unknown,
): Promise<void> {
	const runtime = entry.moduleRuntime;
	if (!runtime) return;
	const module = runtime.module;
	const stateDir = `${host.dir}/modules/${module.kind}`;
	fs.mkdirSync(stateDir, { recursive: true });
	const logger = createModuleLogger(runtime.log);
	logger.info(`open ${module.kind}/${entry.snapshot.key}`);
	const unit = await module.open(
		{
			stateDir,
			changed: () => host.changed(entry),
			unit: (scope, key) => host.findModuleUnit(module.kind, scope, key),
			log: logger,
		},
		{
			unitId: entry.snapshot.id,
			scope: entry.snapshot.scope,
			key: entry.snapshot.key,
			params,
			proc: entry.proc,
			client: runtime.client,
		},
	);
	runtime.unit = unit;
	unit.bindLogger?.(logger);
	entry.snapshot.label = unit.label;
	entry.snapshot.pids = unit.pids();
	unit.ready
		.then(() => {
			entry.snapshot.state = 'ready';
			entry.snapshot.readyAt = Date.now();
			runtime.readySettled = true;
			entry.resolveReady();
			logger.info('ready');
			host.changed(entry);
		})
		.catch((error: unknown) => {
			entry.snapshot.state = 'failed';
			entry.snapshot.exitReason = error instanceof Error ? error.message : String(error);
			runtime.readySettled = true;
			entry.resolveReady();
			logger.error(`ready failed: ${entry.snapshot.exitReason}`);
			host.changed(entry);
		});
	void unit.exited.then((exit) => {
		if (entry.moduleRuntime !== runtime) return;
		const exitLine = `exited${exit.reason ? `: ${exit.reason}` : ''}`;
		if (exit.exitCode === 0) logger.info(exitLine);
		else logger.error(exitLine);
		entry.snapshot.state = exit.exitCode === 0 ? 'exited' : 'failed';
		entry.snapshot.exitedAt = Date.now();
		entry.snapshot.exitCode = exit.exitCode;
		entry.snapshot.exitReason = exit.reason;
		entry.snapshot.pids = [];
		host.forgetIdentity(entry);
		host.dropLeasesOf(entry);
		if (!entry.suppressCompletion) host.publishCompletion(entry);
		entry.resolveReady();
		host.changed(entry);
		host.evaluateIdle(entry);
	});
	host.changed(entry);
}

/** 停止单位 */
export async function stopUnit(
	host: LifecycleHost,
	entry: UnitEntry,
	timeoutMs: number,
	reason: string,
	flush: boolean,
): Promise<void> {
	if (isTerminalState(entry.snapshot.state) || entry.snapshot.state === 'stopping') return;
	if (entry.idleTimer) {
		clearTimeout(entry.idleTimer);
		entry.idleTimer = undefined;
	}
	if (entry.restartTimer) {
		clearTimeout(entry.restartTimer);
		entry.restartTimer = undefined;
	}
	entry.suppressCompletion = true;
	entry.snapshot.state = 'stopping';
	entry.snapshot.idleAt = undefined;
	for (const tunnel of entry.tunnels) tunnel.close();
	entry.tunnels.clear();
	const runtime = entry.moduleRuntime;
	if (runtime?.unit) {
		runtime.log.append('info', `stopping: ${reason}`);
		// 换届时保留模块快照，普通停止清空，避免下次重启复活已停止单位
		let preserved: unknown;
		if (reason === 'daemon re-exec') {
			try {
				preserved = runtime.unit.snapshot?.();
			} catch {
				preserved = undefined;
			}
		}
		if (flush) {
			try {
				await runtime.unit.flush?.();
			} catch (error) {
				host.log(`module flush failed: ${errorMessage(error)}`);
			}
		}
		try {
			await runtime.unit.stop(reason);
		} catch (error) {
			host.log(`module stop failed: ${errorMessage(error)}`);
		}
		runtime.unit = undefined;
		runtime.state = preserved;
	}
	if (entry.procRuntime) await entry.procRuntime.stop(timeoutMs, reason);
	if (!isTerminalState(entry.snapshot.state)) {
		entry.snapshot.state = 'exited';
		entry.snapshot.exitedAt = Date.now();
		entry.snapshot.exitReason = reason;
	}
	entry.snapshot.pids = [];
	host.forgetIdentity(entry);
	host.dropLeasesOf(entry);
	entry.resolveReady();
	host.changed(entry);
}

/** 重启单位 */
export async function restartUnit(host: LifecycleHost, entry: UnitEntry): Promise<void> {
	await stopUnit(host, entry, 2_000, 'restarted', false);
	entry.snapshot.state = 'starting';
	entry.snapshot.exitReason = undefined;
	entry.snapshot.exitCode = undefined;
	entry.snapshot.exitedAt = undefined;
	entry.snapshot.readyAt = undefined;
	entry.suppressCompletion = false;
	entry.snapshot.restartCount += 1;
	if (entry.procRuntime) await entry.procRuntime.start();
	else if (entry.moduleRuntime) await openModuleUnit(host, entry, entry.moduleRuntime.params);
	host.install(entry);
	host.changed(entry);
}

/** 切换生命周期模式 */
export async function applyUnitMode(
	host: LifecycleHost,
	entry: UnitEntry,
	mode: 'persist' | 'session' | 'detached',
): Promise<void> {
	const policy = entry.snapshot.policy;
	if (mode === 'detached') {
		if (policy.survive !== 'detached') {
			entry.snapshot.policy = { ...policy, hold: 'detached', survive: 'detached' };
			await restartUnit(host, entry);
		} else {
			entry.snapshot.policy = { ...policy, hold: 'detached' };
			host.changed(entry);
		}
	} else {
		if (policy.hold === 'detached' && mode === 'session') {
			throw new Error(`detached unit ${entry.snapshot.key} must remain persistent`);
		}
		entry.snapshot.policy = { ...policy, hold: mode === 'persist' ? 'persist' : 'leases' };
		host.changed(entry);
	}
	host.evaluateIdle(entry);
}

/** 进程结算：按策略重启或进入终态 */
function settleProcUnit(
	host: LifecycleHost,
	entry: UnitEntry,
	exitCode: number | undefined,
	reason: string | undefined,
): void {
	host.flushNotify(entry);
	const intentional = reason !== undefined && INTENTIONAL_STOP.has(reason);
	if (isTerminalState(entry.snapshot.state)) {
		host.forgetIdentity(entry);
		host.dropLeasesOf(entry);
		if (!intentional) host.publishCompletion(entry);
		host.changed(entry);
		host.evaluateIdle(entry);
		return;
	}
	const failed = entry.snapshot.state === 'failed';
	const policy = entry.snapshot.policy;
	const shouldRestart = policy.restart === 'always' || (policy.restart === 'on-failure' && failed);
	if (!shouldRestart) {
		host.forgetIdentity(entry);
		host.dropLeasesOf(entry);
		host.publishCompletion(entry);
		host.changed(entry);
		host.evaluateIdle(entry);
		return;
	}
	entry.snapshot.state = 'restarting';
	entry.snapshot.restartCount += 1;
	entry.snapshot.exitReason = reason;
	const attempt = Math.max(1, entry.snapshot.restartCount);
	const delay = Math.min(RESTART_MAX_DELAY_MS, RESTART_BACKOFF_BASE_MS * 2 ** (attempt - 1));
	host.changed(entry);
	const timer = setTimeout(() => {
		entry.restartTimer = undefined;
		if (entry.snapshot.state !== 'restarting') return;
		if (entry.procRuntime) void entry.procRuntime.start();
	}, delay);
	timer.unref?.();
	entry.restartTimer = timer;
}

/** 恢复持久化记录 */
export async function restoreUnits(host: LifecycleHost, resumed: boolean): Promise<void> {
	for (const stored of host.store.loadUnits()) {
		if (stored.snapshot.kind === 'external') {
			host.store.deleteUnit(stored.snapshot.id);
			continue;
		}
		if (stored.proc) await restoreProcUnit(host, stored);
		else await restoreModuleUnit(host, stored, resumed);
	}
}

/** 恢复进程单位 */
async function restoreProcUnit(host: LifecycleHost, stored: StoredUnit): Promise<void> {
	const proc = stored.proc;
	if (!proc) return;
	const snapshot = stored.snapshot;
	const entry = createUnitEntry({
		id: snapshot.id,
		kind: 'proc',
		scope: snapshot.scope,
		key: snapshot.key,
		label: snapshot.label,
		policy: snapshot.policy,
		now: snapshot.createdAt,
		owner: snapshot.owner,
		proc,
		supervised: true,
	});
	entry.snapshot = { ...snapshot, leases: 0 };
	entry.pendingCompletions = stored.pendingCompletions ? [...stored.pendingCompletions] : [];
	entry.procRuntime = await ProcRuntime.create({
		dir: host.dir,
		snapshot: entry.snapshot,
		proc,
		callbacks: {
			changed: () => host.changed(entry),
			output: (text) => host.onOutput(entry, text),
			settled: (exitCode, reason) => settleProcUnit(host, entry, exitCode, reason),
		},
	});
	const alive = snapshot.policy.survive === 'detached' && isPidAlive(snapshot.pids[0]);
	if (alive) {
		entry.procRuntime.adopt();
	} else {
		if (isPidAlive(snapshot.pids[0])) killProcessTree(snapshot.pids[0]);
		entry.snapshot.state = 'exited';
		entry.snapshot.exitedAt = Date.now();
		entry.snapshot.exitReason = 'previous daemon exited';
		entry.snapshot.pids = [];
	}
	entry.resolveReady();
	host.install(entry);
	host.changed(entry);
}

/** 恢复模块单位 */
async function restoreModuleUnit(
	host: LifecycleHost,
	stored: StoredUnit,
	resumed: boolean,
): Promise<void> {
	const snapshot = stored.snapshot;
	const module = host.modules.get(snapshot.kind);
	if (!(resumed && module?.restore && stored.moduleState !== undefined)) {
		snapshot.state = 'exited';
		snapshot.exitedAt = Date.now();
		snapshot.exitReason = 'previous daemon exited';
		snapshot.pids = [];
		host.store.saveUnit(stored);
		installRestoredTerminal(host, stored);
		return;
	}
	try {
		const unit = await module.restore!(
			{
				stateDir: `${host.dir}/modules/${module.kind}`,
				changed: () => undefined,
				unit: () => undefined,
			},
			{ unitId: snapshot.id, scope: snapshot.scope, key: snapshot.key, proc: undefined },
			stored.moduleState,
		);
		if (!unit) throw new Error('module declined restore');
		const entry = installRestoredUnit(host, stored, module, unit);
		entry.snapshot.state = 'ready';
		entry.snapshot.readyAt = Date.now();
		entry.resolveReady();
		host.changed(entry);
		return;
	} catch (error) {
		host.log(`module restore failed: ${errorMessage(error)}`);
		snapshot.state = 'exited';
		snapshot.exitedAt = Date.now();
		snapshot.exitReason = 'previous daemon exited';
		snapshot.pids = [];
		host.store.saveUnit(stored);
		installRestoredTerminal(host, stored);
	}
}

/** 安装模块恢复成功后的条目 */
function installRestoredUnit(
	host: LifecycleHost,
	stored: StoredUnit,
	module: DaemonModule,
	unit: ModuleUnit,
): UnitEntry {
	const snapshot = stored.snapshot;
	const entry = createUnitEntry({
		id: snapshot.id,
		kind: snapshot.kind,
		scope: snapshot.scope,
		key: snapshot.key,
		label: snapshot.label,
		policy: snapshot.policy,
		now: snapshot.createdAt,
		owner: snapshot.owner,
		supervised: false,
	});
	entry.snapshot = { ...snapshot, pids: unit.pids(), leases: 0 };
	entry.pendingCompletions = stored.pendingCompletions ? [...stored.pendingCompletions] : [];
	const log = createModuleLog();
	log.append('info', `restored ${module.kind}/${snapshot.key}`);
	unit.bindLogger?.(createModuleLogger(log));
	entry.moduleRuntime = {
		module,
		unit,
		params: undefined,
		state: stored.moduleState,
		calls: 0,
		readySettled: true,
		client: { connectionId: 'restore', pid: process.pid, build: 'restore' },
		log,
	};
	host.install(entry);
	return entry;
}

/** 安装无法恢复的终态条目（保留日志与快照） */
function installRestoredTerminal(host: LifecycleHost, stored: StoredUnit): void {
	const snapshot = stored.snapshot;
	const entry = createUnitEntry({
		id: snapshot.id,
		kind: snapshot.kind,
		scope: snapshot.scope,
		key: snapshot.key,
		label: snapshot.label,
		policy: snapshot.policy,
		now: snapshot.createdAt,
		owner: snapshot.owner,
		supervised: false,
	});
	entry.snapshot = { ...snapshot, leases: 0 };
	entry.pendingCompletions = stored.pendingCompletions ? [...stored.pendingCompletions] : [];
	entry.resolveReady();
	host.install(entry);
	host.changed(entry);
}

/** 判断 pid 是否存活 */
function isPidAlive(pid: number | undefined): boolean {
	if (!pid) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** 提取错误消息 */
function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** 模块客户端类型导出（供表构造稳定连接） */
export type { ModuleClient };
