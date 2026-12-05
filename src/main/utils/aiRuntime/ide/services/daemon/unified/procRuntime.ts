/**
 * procRuntime — 受监管进程单位的运行时。
 *
 * 负责拉起、捕捉输出、就绪握手、停止与换届监控；身份、租约、
 * 空闲、重启判定仍由单位表决定，本模块只执行进程层动作。
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

import { killProcessTree, terminateProcessTree } from '../processTree';
import { probePortBindable, type PortBindProbe } from './portProbe';
import {
	DAEMON_OUTPUT_PATTERN_FLAGS,
	type DaemonSignal,
	type ProcSpec,
	type UnitSnapshot,
} from './protocol';
import { unitLogDir } from './paths';
import { openUnitLog, type UnitLog } from './unitLog';

/** 就绪轮询间隔（毫秒） */
const READY_POLL_INTERVAL_MS = 100;

/** 就绪滚动缓冲上限（字符） */
const READINESS_BUFFER_CHARS = 64 * 1024;

/** 运行回调 */
export interface ProcRuntimeCallbacks {
	/** 快照变化（持久化与广播） */
	changed(): void;
	/** 输出到达（通知、等待者） */
	output(text: string): void;
	/** 进程结束 */
	settled(exitCode: number | undefined, reason: string | undefined): void;
}

/** 构造参数 */
export interface ProcRuntimeOptions {
	dir: string;
	snapshot: UnitSnapshot;
	proc: ProcSpec;
	callbacks: ProcRuntimeCallbacks;
}

/** 受监管进程运行时 */
export class ProcRuntime {
	readonly #dir: string;
	readonly #snapshot: UnitSnapshot;
	readonly #proc: ProcSpec;
	readonly #callbacks: ProcRuntimeCallbacks;
	#log: UnitLog;
	#child: ChildProcess | undefined;
	#detached: boolean;
	#launch = 0;
	#stopRequested = false;
	#stopReason: string | undefined;
	#logReady: boolean;
	#portReady: boolean;
	#readinessBuffer = '';
	#readyPattern: RegExp | undefined;
	#monitorTimer: NodeJS.Timeout | undefined;
	#exited = false;

	private constructor(options: ProcRuntimeOptions, log: UnitLog, detached: boolean) {
		this.#dir = options.dir;
		this.#snapshot = options.snapshot;
		this.#proc = options.proc;
		this.#callbacks = options.callbacks;
		this.#log = log;
		this.#detached = detached;
		this.#logReady = !options.proc.ready?.log;
		this.#portReady = options.proc.ready?.port === undefined;
		this.#readyPattern = options.proc.ready?.log
			? new RegExp(options.proc.ready.log, DAEMON_OUTPUT_PATTERN_FLAGS)
			: undefined;
	}

	/** 打开日志并创建运行时 */
	static async create(options: ProcRuntimeOptions): Promise<ProcRuntime> {
		const detached = options.snapshot.policy.survive === 'detached';
		const log = await openUnitLog(options.dir, options.snapshot.id);
		return new ProcRuntime(options, log, detached);
	}

	/** 当前进程列表 */
	pids(): number[] {
		const pid = this.#snapshot.pids[0];
		return pid === undefined ? [] : [pid];
	}

	/** 是否有存活进程 */
	isAlive(): boolean {
		const pid = this.#snapshot.pids[0];
		if (pid === undefined) return false;
		try {
			process.kill(pid, 0);
			return true;
		} catch {
			return false;
		}
	}

	/** 写入标准输入 */
	write(data: string): boolean {
		const child = this.#child;
		if (!child?.stdin || child.stdin.destroyed) return false;
		child.stdin.write(data);
		return true;
	}

	/** 投递信号（按进程树） */
	signal(signal: DaemonSignal): void {
		const pid = this.#snapshot.pids[0];
		if (pid === undefined) return;
		if (signal === 'SIGTERM' || signal === 'SIGINT') {
			terminateProcessTree(pid);
			return;
		}
		try {
			process.kill(pid, signal);
		} catch {
			// 进程已退出：无需投递。
		}
	}

	/** 读取日志 */
	async readLog(cursor: number): Promise<{ text: string; cursor: number }> {
		return this.#log.readFrom(cursor);
	}

	/** 按窗口读取日志 */
	async readWindow(options: { head: boolean; lines: number; grep?: string }): Promise<string> {
		return this.#log.read(options);
	}

	/** 强制终止 */
	kill(): void {
		killProcessTree(this.#snapshot.pids[0]);
	}

	/** 拉起本代进程 */
	async start(): Promise<void> {
		this.#launch += 1;
		const launch = this.#launch;
		this.#stopRequested = false;
		this.#stopReason = undefined;
		this.#exited = false;
		this.#snapshot.generation = randomUUID();
		this.#snapshot.state = this.#proc.ready ? 'starting' : 'running';
		this.#snapshot.startedAt = Date.now();
		this.#snapshot.exitedAt = undefined;
		this.#snapshot.exitCode = undefined;
		this.#snapshot.exitReason = undefined;
		this.#snapshot.pids = [];
		this.#snapshot.readyAt = undefined;
		this.#snapshot.readyMatch = undefined;
		this.#snapshot.outputBytes = 0;
		this.#snapshot.supervised = true;
		this.#logReady = !this.#proc.ready?.log;
		this.#portReady = this.#proc.ready?.port === undefined;
		this.#readinessBuffer = '';
		this.#syncReadyPending();
		this.#callbacks.changed();

		const portConflict = await this.#precheckPort();
		// 预检期间可能已被停止或被新一代启动接管，此时不再拉起进程。
		if (launch !== this.#launch || this.#stopRequested || this.#exited) return;
		if (portConflict !== undefined) {
			this.#snapshot.state = 'failed';
			this.#snapshot.exitedAt = Date.now();
			this.#snapshot.exitReason = portConflict;
			this.#callbacks.changed();
			this.#callbacks.settled(undefined, this.#snapshot.exitReason);
			return;
		}

		const args = [this.#proc.application, ...this.#proc.args];
		const env = { ...this.#proc.env };
		let child: ChildProcess;
		try {
			child = this.#spawn(args, env);
		} catch (error) {
			this.#snapshot.state = 'failed';
			this.#snapshot.exitedAt = Date.now();
			this.#snapshot.exitReason = error instanceof Error ? error.message : String(error);
			this.#callbacks.changed();
			this.#callbacks.settled(undefined, this.#snapshot.exitReason);
			return;
		}
		this.#child = child;
		this.#snapshot.pids = child.pid ? [child.pid] : [];
		if (!child.pid) {
			this.#snapshot.state = 'failed';
			this.#snapshot.exitReason = 'spawn returned no pid';
			this.#callbacks.changed();
			this.#callbacks.settled(undefined, this.#snapshot.exitReason);
			return;
		}
		this.#callbacks.changed();
		if (this.#detached) this.#monitorDetached(launch);
		else {
			child.stdout?.on('data', (chunk: Buffer) => this.#onOutput(launch, chunk.toString('utf8')));
			child.stderr?.on('data', (chunk: Buffer) => this.#onOutput(launch, chunk.toString('utf8')));
			this.#probeReady(launch);
		}
		child.on('exit', (code) => {
			this.#settle(launch, code ?? undefined, this.#stopReason);
		});
		child.on('error', (error) => {
			this.#settle(launch, undefined, error.message);
		});
	}

	/** 停止本代进程 */
	async stop(timeoutMs: number, reason: string): Promise<void> {
		this.#stopRequested = true;
		this.#stopReason = reason;
		this.#snapshot.state = 'stopping';
		this.#callbacks.changed();
		const pid = this.#snapshot.pids[0];
		if (pid === undefined) {
			this.#finishStop(reason);
			return;
		}
		terminateProcessTree(pid);
		const deadline = Date.now() + Math.max(0, timeoutMs);
		while (Date.now() < deadline) {
			if (!this.#isPidAlive(pid)) break;
			await new Promise<void>((resolve) => {
				setTimeout(resolve, 50);
			});
		}
		if (this.#isPidAlive(pid)) {
			killProcessTree(pid);
			this.#snapshot.pids = [];
			this.#snapshot.exitReason = `force killed: ${reason}`;
		}
		this.#finishStop(reason);
	}

	/** 接管一个仍在运行的脱离进程（守护进程换届或崩溃恢复） */
	adopt(): void {
		this.#detached = true;
		this.#exited = false;
		this.#launch += 1;
		this.#snapshot.supervised = true;
		this.#monitorDetached(this.#launch);
	}

	/** 释放日志与监控 */
	async close(): Promise<void> {
		clearInterval(this.#monitorTimer);
		this.#monitorTimer = undefined;
		this.#child = undefined;
		await this.#log.close();
	}

	/** 进程是否存活 */
	#isPidAlive(pid: number): boolean {
		try {
			process.kill(pid, 0);
			return true;
		} catch {
			return false;
		}
	}

	/** 停止收口 */
	#finishStop(reason: string): void {
		if (!this.#exited) {
			this.#exited = true;
			this.#snapshot.state = 'exited';
			this.#snapshot.exitedAt = Date.now();
			if (this.#snapshot.exitReason === undefined) this.#snapshot.exitReason = reason;
			this.#callbacks.changed();
			this.#callbacks.settled(this.#snapshot.exitCode, this.#snapshot.exitReason);
		}
	}

	/** 拉起进程 */
	#spawn(args: string[], env: Record<string, string>): ChildProcess {
		const [command, ...rest] = args;
		if (this.#detached) {
			const logDir = unitLogDir(this.#dir, this.#snapshot.id);
			fs.mkdirSync(logDir, { recursive: true });
			const logFd = fs.openSync(path.join(logDir, 'output.log'), 'a');
			try {
				const child = spawn(command, rest, {
					cwd: this.#proc.cwd,
					env,
					detached: true,
					windowsHide: true,
					stdio: ['ignore', logFd, logFd],
				});
				// 脱离单位不持有宿主句柄：守护进程换届/退出时由 pid 继续存活。
				child.unref();
				return child;
			} finally {
				fs.closeSync(logFd);
			}
		}
		return spawn(command, rest, {
			cwd: this.#proc.cwd,
			env,
			// POSIX 上自成进程组，停止时可整组回收。
			detached: process.platform !== 'win32',
			windowsHide: true,
			stdio: ['pipe', 'pipe', 'pipe'],
		});
	}

	/** 监控脱离进程 */
	#monitorDetached(launch: number): void {
		clearInterval(this.#monitorTimer);
		this.#monitorTimer = setInterval(() => {
			if (launch !== this.#launch || this.#exited) {
				clearInterval(this.#monitorTimer);
				return;
			}
			if (!this.#isPidAlive(this.#snapshot.pids[0] ?? 0)) {
				this.#settle(launch, undefined, 'detached process exited');
				return;
			}
			void this.#readDetachedTail(launch);
		}, 250);
		this.#monitorTimer.unref?.();
	}

	/** 读取脱离进程新增日志 */
	async #readDetachedTail(launch: number): Promise<void> {
		try {
			const file = path.join(unitLogDir(this.#dir, this.#snapshot.id), 'output.log');
			const stat = await fs.promises.stat(file);
			if (stat.size <= this.#snapshot.outputBytes) return;
			const handle = await fs.promises.open(file, 'r');
			try {
				const length = Math.min(stat.size - this.#snapshot.outputBytes, 256 * 1024);
				const buffer = Buffer.alloc(length);
				const { bytesRead } = await handle.read(buffer, 0, length, this.#snapshot.outputBytes);
				if (launch === this.#launch && bytesRead > 0) {
					this.#onOutput(launch, buffer.subarray(0, bytesRead).toString('utf8'));
				}
			} finally {
				await handle.close();
			}
		} catch {
			// 日志尚未出现或已轮转：下一轮再读。
		}
	}

	/** 输出到达 */
	#onOutput(launch: number, text: string): void {
		if (launch !== this.#launch || text === '') return;
		// 脱离进程直接把输出写进日志文件；此处只推进游标，不能再追加一次。
		if (!this.#detached) this.#log.append(text);
		this.#snapshot.outputBytes += Buffer.byteLength(text, 'utf8');
		this.#readinessBuffer = (this.#readinessBuffer + text).slice(-READINESS_BUFFER_CHARS);
		if (!this.#logReady && this.#readyPattern) {
			const match = this.#readyPattern.exec(this.#readinessBuffer);
			if (match) {
				this.#logReady = true;
				this.#snapshot.readyMatch = match[0];
				this.#maybeReady();
			}
		}
		this.#callbacks.output(text);
	}

	/** 启动前探测就绪端口能否绑定，占用或无权绑定时快速失败 */
	async #precheckPort(): Promise<string | undefined> {
		const ready = this.#proc.ready;
		const port = ready?.port;
		if (port === undefined) return undefined;
		const host = ready?.host ?? '127.0.0.1';
		let probe: PortBindProbe;
		try {
			probe = await probePortBindable(host, port);
		} catch {
			// 探测自身失败时不阻断启动，交由启动后的就绪探测继续判定。
			return undefined;
		}
		if (probe.status === 'free' || probe.status === 'unknown') {
			// 端口空闲或无法确认占用：放行启动，避免误阻断合法进程。
			return undefined;
		}
		if (probe.status === 'occupied') {
			return `refused to start: ready port ${host}:${port} is already in use (${probe.code}); stop the process using this port or choose another port`;
		}
		return `refused to start: ready port ${host}:${port} is not bindable (${probe.code}: ${probe.message}); grant permission or choose another port`;
	}

	/** 就绪探测 */
	#probeReady(launch: number): void {
		const ready = this.#proc.ready;
		if (!ready?.port) {
			this.#maybeReady();
			return;
		}
		const host = ready.host ?? '127.0.0.1';
		const port = ready.port;
		if (port === undefined) return;
		const timer = setInterval(() => {
			if (launch !== this.#launch || this.#exited || this.#snapshot.state !== 'starting') {
				clearInterval(timer);
				return;
			}
			const socket = net.connect({ host, port });
			socket.setTimeout(500);
			socket.once('connect', () => {
				socket.destroy();
				this.#portReady = true;
				this.#maybeReady();
				clearInterval(timer);
			});
			socket.once('timeout', () => socket.destroy());
			socket.once('error', () => socket.destroy());
		}, READY_POLL_INTERVAL_MS);
		timer.unref?.();
		if (ready.timeoutMs > 0) {
			const timeout = setTimeout(() => clearInterval(timer), ready.timeoutMs);
			timeout.unref?.();
		}
	}

	/** 满足就绪条件时切换状态 */
	#maybeReady(): void {
		if (this.#snapshot.state !== 'starting') return;
		this.#syncReadyPending();
		if (!this.#logReady || !this.#portReady) {
			this.#callbacks.changed();
			return;
		}
		this.#snapshot.state = 'ready';
		this.#snapshot.readyAt = Date.now();
		this.#callbacks.changed();
	}

	/** 同步未满足条件 */
	#syncReadyPending(): void {
		const pending: ('log' | 'port')[] = [];
		if (this.#proc.ready?.log && !this.#logReady) pending.push('log');
		if (this.#proc.ready?.port && !this.#portReady) pending.push('port');
		this.#snapshot.readyPending = pending.length > 0 ? pending : undefined;
	}

	/** 进程结束 */
	#settle(launch: number, exitCode: number | undefined, reason: string | undefined): void {
		if (launch !== this.#launch || this.#exited) return;
		this.#exited = true;
		clearInterval(this.#monitorTimer);
		this.#monitorTimer = undefined;
		this.#child = undefined;
		this.#snapshot.exitedAt = Date.now();
		this.#snapshot.exitCode = exitCode;
		const failed = !this.#stopRequested && (exitCode === undefined || exitCode !== 0);
		this.#snapshot.state = failed ? 'failed' : 'exited';
		this.#snapshot.exitReason = reason ?? (failed ? 'process failed' : undefined);
		this.#snapshot.pids = this.#snapshot.pids.length > 0 && this.isAlive() ? this.#snapshot.pids : [];
		this.#callbacks.changed();
		this.#callbacks.settled(exitCode, this.#snapshot.exitReason);
	}
}
