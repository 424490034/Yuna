/**
 * unitTable — 统一守护进程的单位表。
 *
 * 负责身份 `(kind, scope, key)`、查找或创建、连接绑定租约、空闲停止、
 * 上限淘汰、板卡广播、完成/通知投递、持久化与换届准备。
 */

import { randomUUID } from 'node:crypto';

import type { NotifyBatch, NotifyScheduler } from '../../../chat/asyncNotifyCore';
import { errorMessage } from '../errorMessageCore';
import {
	addLease as addLeaseCore,
	dropConnectionLeases as dropConnectionLeasesCore,
	dropLease as dropLeaseCore,
	dropLeasesOf as dropLeasesOfCore,
	enforceCap as enforceCapCore,
	evaluateIdle as evaluateIdleCore,
	type LeaseRecord,
} from './unitLease';

import type { DaemonModule, ModuleTunnel, ModuleUnit } from './module';
import { createModuleLogger } from './moduleLogCore';
import type {
	DaemonEvent,
	DaemonLogs,
	DaemonOp,
	DaemonResults,
	OpenRequest,
	OpenResult,
	UnitRef,
	UnitScope,
	UnitSnapshot,
} from './protocol';
import {
	copyUnitSnapshot,
	DAEMON_RESUME_LEASE_GRACE_MS,
	identityKey,
	isSettledState,
	isTerminalState,
	scopeKey,
} from './protocol';
import type { DaemonStore, StoredUnit } from './store';
import type { UnitConnection, UnitEntry } from './unitEntry';
import {
	completionOf,
	createUnitEntry,
	keepsDaemonAlive,
	notifyOf,
	notifyWaiters,
} from './unitEntry';
import type { LifecycleHost } from './unitLifecycle';
import {
	applyUnitMode,
	createUnit,
	restoreUnits,
	restartUnit,
	stopUnit,
} from './unitLifecycle';
import { isCriticalNotifyLine, UnitNotifyChannel } from './unitNotify';
import {
	NotifyRateLimiter,
	type NotifyRateLimitEmission,
} from './notifyRateLimitCore';

/** 单作用域保留的终态单位数 */
const MAX_TERMINAL_UNITS = 10;

/** 单位表选项 */
export interface UnitTableOptions {
	dir: string;
	store: DaemonStore;
	modules: readonly DaemonModule[];
	resumed: boolean;
	onLivenessChange(): void;
	log?(message: string): void;
	/** notify 批窗定时器注入（测试用） */
	notifyScheduler?: NotifyScheduler;
	/** notify 时钟注入（测试用） */
	notifyNow?: () => number;
	/** 通知限流合并窗口（毫秒，测试用） */
	notifyRateWindowMs?: number;
	/** 通知限流合并阈值（测试用） */
	notifyRateThreshold?: number;
	/** 通知限流定时器注入（测试用） */
	notifyRateScheduler?: NotifyScheduler;
}

/** 订阅记录 */
interface SubscriptionRecord {
	connection: UnitConnection;
	subscriptionId: string;
}

/** 单位通知通道记录 */
interface NotifyChannelRecord {
	channel: UnitNotifyChannel;
	generation: string;
}

/** 通知限流透传元数据 */
interface NotifyRateMeta {
	entry: UnitEntry;
	pattern: string;
}

/** 通知投递载荷 */
interface NotifyDelivery {
	entry: UnitEntry;
	pattern: string;
	lines: string[];
	omitted: number;
	stopped: boolean;
	count: number;
}

/** 按操作取类型 */
type Op<O extends DaemonOp['op']> = Extract<DaemonOp, { op: O }>;

/** 单位表 */
export class UnitTable implements LifecycleHost {
	readonly dir: string;
	readonly store: DaemonStore;
	readonly modules = new Map<string, DaemonModule>();
	readonly units = new Map<string, UnitEntry>();
	readonly byIdentity = new Map<string, UnitEntry>();
	readonly leases = new Map<string, LeaseRecord>();
	readonly connectionLeases = new Map<string, Set<string>>();
	readonly watchers = new Set<UnitConnection>();
	readonly subscriptions = new Map<string, SubscriptionRecord>();
	readonly #starting = new Map<string, Promise<UnitEntry>>();
	readonly #notifyChannels = new Map<string, NotifyChannelRecord>();
	readonly #notifyScheduler: NotifyScheduler | undefined;
	readonly #notifyNow: (() => number) | undefined;
	readonly #notifyLimiter: NotifyRateLimiter<NotifyRateMeta>;
	readonly #onLivenessChange: () => void;
	readonly #log: (message: string) => void;
	readonly #resumed: boolean;
	#holdIdleUntil = 0;
	#shuttingDown = false;

	constructor(options: UnitTableOptions) {
		this.dir = options.dir;
		this.store = options.store;
		this.#resumed = options.resumed;
		this.#notifyScheduler = options.notifyScheduler;
		this.#notifyNow = options.notifyNow;
		this.#notifyLimiter = new NotifyRateLimiter<NotifyRateMeta>(
			(emission) => this.#emitRateSummary(emission),
			{
				windowMs: options.notifyRateWindowMs,
				threshold: options.notifyRateThreshold,
				scheduler: options.notifyRateScheduler,
			},
		);
		this.#onLivenessChange = options.onLivenessChange;
		this.#log = options.log ?? (() => undefined);
		for (const module of options.modules) this.modules.set(module.kind, module);
	}

	/** 模块类型 -> 协议版本 */
	caps(): Record<string, number> {
		const caps: Record<string, number> = {};
		for (const [kind, module] of this.modules) caps[kind] = module.version;
		return caps;
	}

	/** 初始化模块并恢复持久化单位 */
	async start(): Promise<void> {
		for (const module of this.modules.values()) {
			try {
				await module.init?.({
					stateDir: `${this.dir}/modules/${module.kind}`,
					changed: (unitId) => {
						const entry = this.units.get(unitId);
						if (entry) this.changed(entry);
					},
					unit: (scope, key) => this.findModuleUnit(module.kind, scope, key),
				});
			} catch (error) {
				this.#log(`module init failed: ${errorMessage(error)}`);
			}
		}
		if (this.#resumed) {
			this.#holdIdleUntil = Date.now() + DAEMON_RESUME_LEASE_GRACE_MS;
			const timer = setTimeout(() => this.#onLivenessChange(), DAEMON_RESUME_LEASE_GRACE_MS + 50);
			timer.unref?.();
		}
		await restoreUnits(this, this.#resumed);
		for (const entry of this.units.values()) this.evaluateIdle(entry);
	}

	/** 是否有单位需要守护进程保持存活 */
	keepsAlive(): boolean {
		if (Date.now() < this.#holdIdleUntil) return true;
		if (this.#starting.size > 0) return true;
		for (const entry of this.units.values()) {
			if (keepsDaemonAlive(entry)) return true;
		}
		return false;
	}

	/** 列出单位 */
	list(operation: Op<'list'>): DaemonResults['list'] {
		const active: UnitSnapshot[] = [];
		const terminal: UnitSnapshot[] = [];
		for (const entry of this.units.values()) {
			if (operation.kind !== undefined && entry.snapshot.kind !== operation.kind) continue;
			if (operation.scope !== undefined && scopeKey(entry.snapshot.scope) !== scopeKey(operation.scope)) {
				continue;
			}
			const snapshot = copyUnitSnapshot(entry.snapshot);
			if (isTerminalState(snapshot.state)) terminal.push(snapshot);
			else active.push(snapshot);
		}
		active.sort((left, right) => left.createdAt - right.createdAt);
		terminal.sort((left, right) => (right.exitedAt ?? 0) - (left.exitedAt ?? 0));
		return { units: [...active, ...terminal] };
	}

	/** 描述单位 */
	describe(operation: Op<'describe'>): DaemonResults['describe'] {
		const entry = this.#resolve(operation.unit);
		return { unit: copyUnitSnapshot(entry.snapshot), proc: entry.proc };
	}

	/** 订阅板卡事件 */
	watch(connection: UnitConnection): DaemonResults['watch'] {
		this.watchers.add(connection);
		return {};
	}

	/** 查找或创建 */
	async open(connection: UnitConnection, request: OpenRequest): Promise<OpenResult> {
		const key = identityKey(request.kind, request.scope, request.key);
		for (;;) {
			const pending = this.#starting.get(key);
			if (!pending) break;
			await pending.catch(() => undefined);
		}
		let entry = this.byIdentity.get(key);
		let created = false;
		const live = entry !== undefined && !isSettledState(entry.snapshot.state) && entry.snapshot.state !== 'stopping';
		if (!live || request.replace) {
			if (entry) await this.#replaceEntry(entry);
			const creation = createUnit(this, connection, request);
			this.#starting.set(key, creation);
			try {
				entry = await creation;
			} finally {
				if (this.#starting.get(key) === creation) this.#starting.delete(key);
			}
			created = true;
		}
		if (!entry) throw new Error(`failed to create unit ${request.key}`);
		entry.lastUsed = Date.now();
		let lease: string | undefined;
		if (request.lease !== false) lease = this.addLease(entry, connection);
		// 连接在等待创建期间已断开：disconnected 早于本租约执行，按断连回收，避免单位被永久占用。
		if (lease !== undefined && connection.closed) {
			this.#dropConnectionLeases(connection.client.connectionId);
			lease = undefined;
		}
		if (request.awaitReady !== false) {
			// 进程未声明就绪条件时，拉起即完成；模块则以 ready 承诺为准。
			const waitForReady = request.proc ? request.proc.ready !== undefined : true;
			if (waitForReady) {
				const timeout = request.proc?.ready?.timeoutMs ?? 30_000;
				const ready = await this.#waitFor(
					entry,
					() => entry!.snapshot.readyAt !== undefined || isSettledState(entry!.snapshot.state),
					timeout,
				);
				if (!ready && lease) this.dropLease(lease);
				if (!ready) throw new Error(`unit ${request.key} did not become ready`);
			}
		}
		return { unit: copyUnitSnapshot(entry.snapshot), lease, created };
	}

	/** 释放租约 */
	release(connection: UnitConnection, leaseId: string): DaemonResults['release'] {
		const lease = this.leases.get(leaseId);
		if (lease && lease.connection.client.connectionId === connection.client.connectionId) {
			this.dropLease(leaseId);
		}
		return {};
	}

	/** 停止单位 */
	async stop(operation: Op<'stop'>): Promise<DaemonResults['stop']> {
		const entry = this.#resolve(operation.unit);
		if (operation.generation === undefined || operation.generation === entry.snapshot.generation) {
			await stopUnit(this, entry, operation.timeoutMs, 'stopped', true);
		}
		return { unit: copyUnitSnapshot(entry.snapshot) };
	}

	/** 重启单位 */
	async restart(operation: Op<'restart'>): Promise<DaemonResults['restart']> {
		const entry = this.#resolve(operation.unit);
		await restartUnit(this, entry);
		return { unit: copyUnitSnapshot(entry.snapshot) };
	}

	/** 切换模式 */
	async mode(operation: Op<'mode'>): Promise<DaemonResults['mode']> {
		const entry = this.#resolve(operation.unit);
		await applyUnitMode(this, entry, operation.mode);
		return { unit: copyUnitSnapshot(entry.snapshot) };
	}

	/** 读取日志 */
	async logs(operation: Op<'logs'>, signal?: AbortSignal): Promise<DaemonLogs> {
		const entry = this.#resolve(operation.unit);
		if (!entry.procRuntime) {
			return this.#moduleLogs(entry, operation, signal);
		}
		const runtime = entry.procRuntime;
		let cursor = operation.follow ? (operation.cursor ?? 0) : Math.max(0, operation.cursor ?? 0);
		let text = '';
		if (!operation.follow) {
			text = await runtime.readWindow({
				head: operation.head,
				lines: operation.lines,
				grep: operation.grep,
			});
			cursor = entry.snapshot.outputBytes;
		} else {
			const deadline = Date.now() + Math.max(0, operation.timeoutMs);
			while (!signal?.aborted) {
				const chunk = await runtime.readLog(cursor);
				cursor = chunk.cursor;
				if (chunk.text !== '') {
					text = operation.grep ? grepText(chunk.text, operation.grep) : chunk.text;
					break;
				}
				if (isTerminalState(entry.snapshot.state) || Date.now() >= deadline) break;
				await delay(25);
			}
		}
		return {
			text,
			terminalOutput: '',
			cursor: entry.snapshot.outputBytes,
			unit: copyUnitSnapshot(entry.snapshot),
		};
	}

	/** 读取模块单位日志 */
	async #moduleLogs(entry: UnitEntry, operation: Op<'logs'>, signal?: AbortSignal): Promise<DaemonLogs> {
		const log = entry.moduleRuntime?.log;
		if (!log) {
			return {
				text: '',
				terminalOutput: '',
				cursor: entry.snapshot.outputBytes,
				unit: copyUnitSnapshot(entry.snapshot),
			};
		}
		if (!operation.follow) {
			const text = log.text({ lines: operation.lines, head: operation.head, grep: operation.grep });
			return {
				text,
				terminalOutput: '',
				cursor: log.nextCursor(),
				unit: copyUnitSnapshot(entry.snapshot),
			};
		}
		let cursor = Math.max(0, operation.cursor ?? 0);
		let text = '';
		const deadline = Date.now() + Math.max(0, operation.timeoutMs);
		while (!signal?.aborted) {
			const chunk = log.readSince(cursor);
			cursor = chunk.cursor;
			if (chunk.text !== '') {
				text = operation.grep ? grepText(chunk.text, operation.grep) : chunk.text;
				break;
			}
			if (isTerminalState(entry.snapshot.state) || Date.now() >= deadline) break;
			await delay(25);
		}
		return {
			text,
			terminalOutput: '',
			cursor,
			unit: copyUnitSnapshot(entry.snapshot),
		};
	}

	/** 等待就绪或退出 */
	async wait(operation: Op<'wait'>, signal?: AbortSignal): Promise<DaemonResults['wait']> {
		const entry = this.#resolve(operation.unit);
		const deadline = Date.now() + Math.max(0, operation.timeoutMs);
		// 未声明就绪条件的进程拉起即视为就绪；模块以 ready 承诺落点为准。
		const readySatisfied = (candidate: UnitEntry): boolean =>
			candidate.proc && !candidate.proc.ready
				? !isSettledState(candidate.snapshot.state)
				: candidate.snapshot.readyAt !== undefined;
		while (!signal?.aborted) {
			if (operation.for === 'ready' ? readySatisfied(entry) : isTerminalState(entry.snapshot.state)) {
				return { unit: copyUnitSnapshot(entry.snapshot), matched: true };
			}
			if (operation.pattern) {
				const match = await this.#matchPattern(entry, operation.pattern);
				if (match) return { unit: copyUnitSnapshot(entry.snapshot), matched: true, match };
			}
			if (Date.now() >= deadline) break;
			await delay(25);
		}
		return { unit: copyUnitSnapshot(entry.snapshot), matched: false };
	}

	/** 向单位发送数据或信号 */
	send(operation: Op<'send'>): DaemonResults['send'] {
		const entry = this.#resolve(operation.unit);
		if (!entry.procRuntime) throw new Error(`unit ${entry.snapshot.key} does not accept input`);
		if (operation.signal) entry.procRuntime.signal(operation.signal);
		else if (operation.data !== undefined) entry.procRuntime.write(operation.data);
		return { unit: copyUnitSnapshot(entry.snapshot) };
	}

	/** 模块调用 */
	async call(connection: UnitConnection, operation: Op<'call'>): Promise<DaemonResults['call']> {
		const module = this.modules.get(operation.module);
		if (!module?.call) throw new Error(`module ${operation.module} does not accept calls`);
		const entry = operation.unit ? this.#resolve(operation.unit) : undefined;
		const runtime = entry?.moduleRuntime;
		if (entry && (!runtime || runtime.module.kind !== operation.module)) {
			throw new Error(`unit ${entry.snapshot.key} is not a ${operation.module} unit`);
		}
		if (runtime) runtime.calls += 1;
		const logger = runtime ? createModuleLogger(runtime.log) : undefined;
		try {
			const result = await module.call(
				{
					stateDir: `${this.dir}/modules/${module.kind}`,
					changed: (unitId) => {
						const changed = this.units.get(unitId);
						if (changed) this.changed(changed);
					},
					unit: (scope, key) => this.findModuleUnit(module.kind, scope, key),
					log: logger,
				},
				operation.method,
				operation.params,
				connection.client,
				runtime?.unit && entry
					? { snapshot: copyUnitSnapshot(entry.snapshot), unit: runtime.unit }
					: undefined,
			);
			return { result };
		} catch (error) {
			logger?.error(`call ${operation.method} failed: ${errorMessage(error)}`);
			throw error;
		} finally {
			if (runtime) {
				runtime.calls = Math.max(0, runtime.calls - 1);
				if (entry) this.evaluateIdle(entry);
			}
		}
	}

	/** 校验并可隧道化 */
	attachable(ref: UnitRef): UnitSnapshot {
		const entry = this.#resolve(ref);
		if (isSettledState(entry.snapshot.state)) throw new Error(`unit ${entry.snapshot.key} is ${entry.snapshot.state}`);
		return copyUnitSnapshot(entry.snapshot);
	}

	/** 附加隧道 */
	async attach(ref: UnitRef, channel: string | undefined, tunnel: ModuleTunnel): Promise<void> {
		const entry = this.#resolve(ref);
		if (isSettledState(entry.snapshot.state)) throw new Error(`unit ${entry.snapshot.key} is ${entry.snapshot.state}`);
		entry.tunnels.add(tunnel);
		if (entry.procRuntime) {
			const runtime = entry.procRuntime;
			tunnel.start(
				(chunk) => {
					runtime.write(Buffer.from(chunk).toString('utf8'));
				},
				() => {
					entry.tunnels.delete(tunnel);
				},
			);
			return;
		}
		const unit = entry.moduleRuntime?.unit;
		if (!unit) throw new Error(`unit ${entry.snapshot.key} cannot be attached`);
		await unit.attach(tunnel, channel);
		entry.moduleRuntime?.log.append('info', 'tunnel attached');
	}

	/** 登记外部单位 */
	register(connection: UnitConnection, operation: Op<'register'>): DaemonResults['register'] {
		const entry = createUnitEntry({
			id: randomUUID(),
			kind: operation.kind,
			scope: operation.scope,
			key: operation.key,
			label: operation.label,
			policy: { hold: 'persist', idleMs: 0, onIdle: 'stop', restart: 'no', survive: 'none' },
			now: Date.now(),
			supervised: false,
		});
		entry.externalConnection = connection.client.connectionId;
		entry.snapshot.state = 'running';
		entry.snapshot.pids = [operation.pid];
		entry.resolveReady();
		this.install(entry);
		this.changed(entry);
		return { unit: copyUnitSnapshot(entry.snapshot) };
	}

	/** 注销外部单位 */
	unregister(connection: UnitConnection, operation: Op<'unregister'>): DaemonResults['unregister'] {
		const entry = this.#maybeResolve(operation.unit);
		if (!entry || entry.externalConnection === undefined) return { removed: false };
		if (entry.externalConnection !== connection.client.connectionId) {
			throw new Error(`unit ${entry.snapshot.key} belongs to another connection`);
		}
		this.removeEntry(entry);
		return { removed: true };
	}

	/** 订阅完成/通知事件 */
	subscribe(connection: UnitConnection, operation: Op<'subscribe'>): DaemonResults['subscribe'] {
		if (operation.acks) this.ackCompletions(operation.acks);
		for (const owner of operation.owners) {
			this.subscriptions.set(owner, { connection, subscriptionId: operation.subscriptionId });
			for (const entry of this.units.values()) {
				if (entry.owner !== owner) continue;
				for (const pending of entry.pendingCompletions) connection.send(pending);
			}
		}
		return {};
	}

	/** 连接断开 */
	disconnected(connection: UnitConnection): void {
		this.watchers.delete(connection);
		for (const [owner, record] of this.subscriptions) {
			if (record.connection === connection) this.subscriptions.delete(owner);
		}
		const connectionId = connection.client.connectionId;
		this.#dropConnectionLeases(connectionId);
		for (const module of this.modules.values()) {
			try {
				module.disconnected?.(connection.client);
			} catch (error) {
				this.#log(`module disconnect hook failed: ${errorMessage(error)}`);
			}
		}
		for (const entry of [...this.units.values()]) {
			if (entry.externalConnection === connectionId) this.removeEntry(entry);
		}
	}

	/** 换届准备：保留脱离单位，其余停止 */
	async prepareReexec(): Promise<void> {
		for (const entry of [...this.units.values()]) {
			if (isTerminalState(entry.snapshot.state) || entry.snapshot.state === 'stopping') continue;
			if (entry.snapshot.policy.survive === 'detached' && entry.procRuntime) continue;
			await stopUnit(this, entry, 5_000, 'daemon re-exec', true);
		}
	}

	/**
	 * 关闭单位表。
	 * @param includeDetached true 表示显式退出，脱离单位也停止；空闲退出保留脱离单位。
	 */
	async shutdown(includeDetached = false): Promise<void> {
		if (this.#shuttingDown) return;
		this.#shuttingDown = true;
		for (const entry of [...this.units.values()]) {
			const keepDetached = !includeDetached && entry.snapshot.policy.survive === 'detached';
			if (!isTerminalState(entry.snapshot.state) && !keepDetached) {
				await stopUnit(this, entry, 5_000, 'shutdown', false);
			}
			if (!keepDetached) await entry.procRuntime?.close();
		}
		for (const module of this.modules.values()) {
			try {
				await module.dispose?.();
			} catch (error) {
				this.#log(`module dispose failed: ${errorMessage(error)}`);
			}
		}
		this.#notifyLimiter.dispose();
	}

	/** 模板方法：持久化并广播变化 */
	changed(entry: UnitEntry): void {
		this.persist(entry);
		this.broadcast({ ev: 'unit', unit: copyUnitSnapshot(entry.snapshot) });
		notifyWaiters(entry);
		this.#onLivenessChange();
	}

	/** 安装条目 */
	install(entry: UnitEntry): void {
		this.units.set(entry.snapshot.id, entry);
		this.byIdentity.set(
			identityKey(entry.snapshot.kind, entry.snapshot.scope, entry.snapshot.key),
			entry,
		);
	}

	/** 移除身份映射 */
	forgetIdentity(entry: UnitEntry): void {
		const key = identityKey(entry.snapshot.kind, entry.snapshot.scope, entry.snapshot.key);
		if (this.byIdentity.get(key) === entry) this.byIdentity.delete(key);
	}

	/** 移除条目 */
	removeEntry(entry: UnitEntry): void {
		if (entry.idleTimer) clearTimeout(entry.idleTimer);
		if (entry.restartTimer) clearTimeout(entry.restartTimer);
		this.#disposeNotify(entry);
		this.units.delete(entry.snapshot.id);
		this.forgetIdentity(entry);
		this.dropLeasesOf(entry);
		this.store.deleteUnit(entry.snapshot.id);
		this.broadcast({ ev: 'unit', unit: copyUnitSnapshot(entry.snapshot), removed: true });
	}

	/** 丢弃单位全部租约 */
	dropLeasesOf(entry: UnitEntry): void {
		dropLeasesOfCore(this, entry);
	}

	/** 回收断连客户端的租约（带重连宽限） */
	#dropConnectionLeases(connectionId: string): void {
		dropConnectionLeasesCore(this, connectionId);
	}

	/** 成员查找（模块上下文使用） */
	findModuleUnit(kind: string, scope: UnitScope, key: string): ModuleUnit | undefined {
		const entry = this.byIdentity.get(identityKey(kind, scope, key));
		return entry?.moduleRuntime?.unit;
	}

	/** 推送完成事件 */
	publishCompletion(entry: UnitEntry): void {
		const event = completionOf(entry);
		if (!event) return;
		if (entry.pendingCompletions.some((item) => item.completionId === event.completionId)) return;
		entry.pendingCompletions.push(event);
		const subscription = this.subscriptions.get(event.owner);
		subscription?.connection.send(event);
		this.persist(entry);
	}

	/** 回执完成事件 */
	ackCompletions(ids: readonly string[]): void {
		const ack = new Set(ids);
		if (ack.size === 0) return;
		for (const entry of this.units.values()) {
			const remaining = entry.pendingCompletions.filter((event) => !ack.has(event.completionId));
			if (remaining.length === entry.pendingCompletions.length) continue;
			entry.pendingCompletions = remaining;
			this.persist(entry);
		}
	}

	/** 广播事件给观察者 */
	broadcast(event: DaemonEvent): void {
		for (const watcher of this.watchers) {
			if (!watcher.closed) watcher.send(event);
		}
	}

	/** 输出到达（通知与隧道） */
	onOutput(entry: UnitEntry, text: string): void {
		for (const tunnel of entry.tunnels) tunnel.send(text);
		notifyWaiters(entry);
		const pattern = entry.proc?.notify;
		if (!pattern || !entry.owner) return;
		let record = this.#notifyChannels.get(entry.snapshot.id);
		if (!record || record.generation !== entry.snapshot.generation) {
			record?.channel.dispose();
			let channel: UnitNotifyChannel;
			try {
				channel = new UnitNotifyChannel({
					pattern,
					emit: (batch) => this.#emitNotify(entry, pattern, batch),
					scheduler: this.#notifyScheduler,
					now: this.#notifyNow,
				});
			} catch {
				// 表达式非法时放弃通知通道，普通输出与等待者不受影响。
				return;
			}
			record = { channel, generation: entry.snapshot.generation };
			this.#notifyChannels.set(entry.snapshot.id, record);
		}
		record.channel.push(text);
	}

	/** 投递一批通知给订阅方（同目标同文本按窗口合并计数） */
	#emitNotify(entry: UnitEntry, pattern: string, batch: NotifyBatch): void {
		const target = `${entry.snapshot.id}\u0000${entry.owner ?? ''}`;
		const fresh: string[] = [];
		for (const line of batch.lines) {
			const admitted = this.#notifyLimiter.admit({
				target,
				text: line,
				error: isCriticalNotifyLine(line),
				meta: { entry, pattern },
			});
			if (admitted) fresh.push(line);
		}
		// 无新增可发且非停止批次时不投递空事件
		if (fresh.length === 0 && !batch.stopped) return;
		this.#sendNotify({
			entry,
			pattern,
			lines: fresh,
			omitted: batch.omitted,
			stopped: batch.stopped,
			count: fresh.length,
		});
	}

	/** 投递限流汇总通知：同键重复只发一条并携带真实合并数 */
	#emitRateSummary(emission: NotifyRateLimitEmission<NotifyRateMeta>): void {
		const { entry, pattern } = emission.meta;
		this.#sendNotify({
			entry,
			pattern,
			lines: [emission.text],
			omitted: 0,
			stopped: false,
			count: emission.count,
		});
	}

	/** 构造并投递通知事件给归属订阅方 */
	#sendNotify(delivery: NotifyDelivery): void {
		const event = notifyOf(
			delivery.entry,
			delivery.pattern,
			delivery.lines,
			delivery.omitted,
			delivery.stopped,
		);
		if (!event) return;
		event.count = delivery.count;
		const subscription = this.subscriptions.get(event.owner);
		subscription?.connection.send(event);
	}

	/** 结算并补发单位未满批窗的通知 */
	flushNotify(entry: UnitEntry): void {
		const record = this.#notifyChannels.get(entry.snapshot.id);
		if (!record) return;
		this.#notifyChannels.delete(entry.snapshot.id);
		try {
			record.channel.finish();
		} catch (error) {
			this.#log(`unit notify flush failed: ${errorMessage(error)}`);
		}
	}

	/** 丢弃单位通知通道 */
	#disposeNotify(entry: UnitEntry): void {
		const record = this.#notifyChannels.get(entry.snapshot.id);
		if (!record) return;
		this.#notifyChannels.delete(entry.snapshot.id);
		record.channel.dispose();
	}

	/** 安装模块（供扩展与测试） */
	addModule(module: DaemonModule): void {
		this.modules.set(module.kind, module);
	}

	/** 内部：添加租约 */
	addLease(entry: UnitEntry, connection: UnitConnection): string {
		return addLeaseCore(this, entry, connection);
	}

	/** 内部：移除租约 */
	dropLease(leaseId: string): void {
		dropLeaseCore(this, leaseId);
	}

	/** 内部：评估空闲停止 */
	evaluateIdle(entry: UnitEntry): void {
		evaluateIdleCore(this, entry);
	}

	/** 内部：上限淘汰 */
	async enforceCap(kind: string, scope: UnitScope, cap: number | undefined): Promise<void> {
		await enforceCapCore(this, kind, scope, cap);
	}

	/** 空闲停止回调 */
	async stopForIdle(
		entry: UnitEntry,
		timeoutMs: number,
		reason: string,
		flush: boolean,
	): Promise<void> {
		await stopUnit(this, entry, timeoutMs, reason, flush);
	}

	/** 空闲宽限截止时刻 */
	holdIdleUntil(): number {
		return this.#holdIdleUntil;
	}

	/** 是否正在关闭 */
	isShuttingDown(): boolean {
		return this.#shuttingDown;
	}
	/** 记录诊断 */
	log(message: string): void {
		this.#log(message);
	}

	/** 替换旧条目 */
	async #replaceEntry(entry: UnitEntry): Promise<void> {
		await stopUnit(this, entry, 2_000, 'replaced', true);
		this.removeEntry(entry);
	}

	/** 持久化 */
	persist(entry: UnitEntry): void {
		const runtime = entry.moduleRuntime;
		let moduleState: unknown = runtime?.state;
		try {
			const liveState = runtime?.unit?.snapshot?.();
			if (liveState !== undefined) moduleState = liveState;
		} catch {
			moduleState = runtime?.state;
		}
		const stored: StoredUnit = {
			snapshot: copyUnitSnapshot(entry.snapshot),
			proc: entry.proc,
			moduleState,
			pendingCompletions: entry.pendingCompletions,
		};
		this.store.saveUnit(stored);
		this.pruneHistory(entry.snapshot.scope);
	}

	/**
	 * 按作用域裁剪终态历史。
	 * 每个作用域仅保留最近的无待确认终态单位，仍被待确认完成事件引用的单位不参与裁剪。
	 */
	pruneHistory(scope: UnitScope): void {
		const target = scopeKey(scope);
		const terminal = [...this.units.values()]
			.filter(
				(entry) =>
					isTerminalState(entry.snapshot.state) &&
					scopeKey(entry.snapshot.scope) === target &&
					entry.pendingCompletions.length === 0,
			)
			.sort((left, right) => (right.snapshot.exitedAt ?? 0) - (left.snapshot.exitedAt ?? 0));
		for (const entry of terminal.slice(MAX_TERMINAL_UNITS)) {
			void entry.procRuntime?.close();
			this.removeEntry(entry);
		}
	}

	/** 解析单位引用 */
	#resolve(ref: UnitRef): UnitEntry {
		const entry = this.#maybeResolve(ref);
		if (!entry) throw new Error(`unknown unit: ${typeof ref === 'string' ? ref : ref.key}`);
		return entry;
	}

	/** 尝试解析单位引用 */
	#maybeResolve(ref: UnitRef): UnitEntry | undefined {
		if (typeof ref === 'string') {
			return this.units.get(ref);
		}
		return this.byIdentity.get(identityKey(ref.kind, ref.scope, ref.key));
	}

	/** 等待条件 */
	async #waitFor(entry: UnitEntry, condition: () => boolean, timeoutMs: number): Promise<boolean> {
		const deadline = Date.now() + Math.max(0, timeoutMs);
		while (!condition()) {
			if (Date.now() >= deadline) return false;
			await new Promise<void>((resolve) => {
				const timer = setTimeout(resolve, 25);
				entry.waiters.add(() => {
					clearTimeout(timer);
					resolve();
				});
			});
		}
		return true;
	}

	/** 在日志中匹配正则 */
	async #matchPattern(entry: UnitEntry, pattern: string): Promise<string | undefined> {
		const runtime = entry.procRuntime;
		if (!runtime) return undefined;
		let regex: RegExp;
		try {
			regex = new RegExp(pattern, 'u');
		} catch {
			return undefined;
		}
		const chunk = await runtime.readLog(0);
		const match = regex.exec(chunk.text);
		return match?.[0];
	}
}

/** 延迟 */
function delay(ms: number): Promise<void> {
	return new Promise<void>((resolve) => {
		setTimeout(resolve, ms);
	});
}

/** 关键字过滤 */
function grepText(text: string, keyword: string): string {
	return text
		.split('\n')
		.filter((line) => line.includes(keyword))
		.join('\n');
}
