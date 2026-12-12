/**
 * lspServerProcess — 通用 LSP 语言服务器的子进程生命周期。
 *
 * 与既有 TS 通道（LspService 的 worker 模式）平行：本模块只管进程本身，
 * 不解析 JSON-RPC（由连接层消费 stdout / stderr 流），
 * 职责为 spawn、崩溃检测、主动终止与空闲回收。
 */
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
// info 显式取 node:timers：jest 的 jsdom 环境下全局 setTimeout 返回数字而非 Node Timeout，
// info 直接用全局实现会因缺少 unref 抛错（曾导致子进程成为孤儿）
import { setTimeout as nodeSetTimeout } from 'node:timers';
import { aiLogger } from '../../../logger';
import { buildVirtualEnvOverlay } from './lspVirtualEnv';

/** 空闲回收阈值（毫秒；语言服务器冷启动代价高，与 TS 通道同样放宽至 10 分钟） */
export const LSP_IDLE_TIMEOUT_MS = 10 * 60 * 1000;

/** 守护器空闲 TTL 与子进程空闲回收之间的安全余量（毫秒） */
export const LSP_DAEMON_ALIGN_MARGIN_MS = 60 * 1000;

/**
 * 根据守护器空闲 TTL 计算子进程空闲回收阈值。
 * 子进程阈值严格晚于 TTL，保证守护器先回收复用条目、避免误判子进程崩溃。
 * @param daemonIdleTtlMs 守护器空闲保留阈值
 * @param keepAliveIntervalMs 空闲心跳间隔（毫秒）
 * @returns 计算后的子进程空闲回收阈值
 */
export function alignServerIdleTimeoutMs(daemonIdleTtlMs: number, keepAliveIntervalMs = 0): number {
	const ttl = Math.max(0, daemonIdleTtlMs);
	// info 余量至少覆盖一个标准回收周期，心跳更长时按两倍心跳窗口放宽
	const margin = Math.max(LSP_DAEMON_ALIGN_MARGIN_MS, Math.max(0, keepAliveIntervalMs) * 2);
	return ttl + margin;
}

/** 终止宽限期（毫秒；先请求退出，超时后强杀进程树） */
export const LSP_TERMINATE_GRACE_MS = 3_000;

/** 语言服务器启动参数 */
export interface LspServerSpec {
	/** server 唯一标识（用于日志与状态记录） */
	serverId: string;
	/** 可执行文件（绝对路径或 PATH 中的命令名） */
	command: string;
	/** 命令参数 */
	args: string[];
	/** 子进程工作目录 */
	cwd?: string;
	/** 附加环境变量（与当前进程环境合并） */
	env?: Record<string, string>;
	/** workspace/configuration 回包设置（按 section 键） */
	settings?: Record<string, unknown>;
	/** 单服务器请求超时覆盖（毫秒；缺省用 LSP_REQUEST_TIMEOUT_MS） */
	requestTimeoutMs?: number;
	/** 空闲回收阈值覆盖（毫秒；缺省用 LSP_IDLE_TIMEOUT_MS，测试可调小） */
	idleTimeoutMs?: number;
	/** initialize 握手硬 deadline 覆盖（毫秒；缺省用 LSP_STARTUP_MAX_MS，测试可调小） */
	startupTimeoutMs?: number;
	/** 项目加载静默窗口覆盖（毫秒；测试可调小） */
	projectLoadSilentMs?: number;
	/** 项目加载无进度静默窗口覆盖（毫秒；测试可调小） */
	projectLoadQuietMs?: number;
	/** 项目加载等待上限覆盖（毫秒；测试可调小） */
	projectLoadTimeoutMs?: number;
}

/** 进程退出信息 */
export interface LspServerExitInfo {
	/** 退出码（被信号终止时为 null） */
	code: number | null;
	/** 终止信号（正常退出时为 null） */
	signal: NodeJS.Signals | null;
	/** 是否为上层主动终止（false 表示异常退出，需按崩溃处理） */
	expected: boolean;
}

/** 进程生命周期回调 */
export interface LspServerProcessHandlers {
	/** 进程退出回调（主动终止与崩溃各触发一次） */
	onExit?: (info: LspServerExitInfo) => void;
	/** stderr 输出回调（逐块，用于错误诊断） */
	onStderr?: (text: string) => void;
	/** stdout 提前关闭回调（end 正常关闭 / error 读取失败；主动终止时不触发） */
	onStdoutClosed?: (reason: 'end' | 'error') => void;
}

/** 单个语言服务器子进程（一次性生命周期：启动 → 运行 → 终止） */
export class LspServerProcess {
	/** 启动参数 */
	private readonly spec: LspServerSpec;
	/** 生命周期回调 */
	private readonly handlers: LspServerProcessHandlers;
	/** 子进程句柄（退出后置空） */
	private child: ChildProcess;
	/** 上层是否已请求终止（用于区分主动退出与崩溃） */
	private expectedExit = false;
	/** 是否已退出（保证退出回调只触发一次） */
	private exited = false;
	/** 空闲回收定时器 */
	private idleTimer: NodeJS.Timeout | null = null;
	/** 日志器 */
	private readonly logger = aiLogger;

	/** 启动子进程并挂接事件 */
	constructor(spec: LspServerSpec, handlers: LspServerProcessHandlers = {}) {
		this.spec = spec;
		this.handlers = handlers;
		this.child = this.spawnChild();
		try {
			this.scheduleIdleTimer();
		} catch (err) {
			// info 计时器异常不得让已启动的子进程失去引用（否则成为孤儿进程），故仅记录
			this.logger.error(`[ide-lsp] ${spec.serverId} 空闲计时初始化失败: ${String(err)}`);
		}
	}

	/** 子进程标准输出（供连接层读取协议帧） */
	get stdout(): Readable | null {
		return this.child.stdout;
	}

	/** 子进程标准输入（供连接层写入协议帧） */
	get stdin(): Writable | null {
		return this.child.stdin;
	}

	/** 子进程标准错误（供错误诊断） */
	get stderr(): Readable | null {
		return this.child.stderr;
	}

	/** 子进程 pid（未启动或已退出为 undefined） */
	get pid(): number | undefined {
		return this.child.pid;
	}

	/** 进程是否仍在运行 */
	isRunning(): boolean {
		return !this.exited && this.child.pid !== undefined;
	}

	/** 记录一次活动并重置空闲计时（连接层每次收发消息后调用） */
	touch(): void {
		if (this.exited) {
			return;
		}
		this.scheduleIdleTimer();
	}

	/** 主动终止子进程（先请求退出，宽限期后强杀进程树） */
	async terminate(): Promise<void> {
		const child = this.child;
		if (this.exited || child.pid === undefined) {
			return;
		}
		this.expectedExit = true;
		this.clearIdleTimer();
		// info 先挂退出监听再发信号，避免进程快速退出时漏掉事件导致永久等待
		const exited = new Promise<void>((resolve) => {
			child.once('exit', () => resolve());
		});
		try {
			child.kill();
		} catch {
			// 进程可能已自行退出，忽略
		}
		const graceful = await Promise.race([
			exited.then(() => true),
			this.delay(LSP_TERMINATE_GRACE_MS).then(() => false),
		]);
		if (graceful) {
			return;
		}
		this.killTree(child);
		// info 强杀后仍设上限等待，避免极端情况下本方法永久挂起
		await Promise.race([exited, this.delay(LSP_TERMINATE_GRACE_MS)]);
	}

	/** 进程退出时的同步终止（不等待宽限期，供父进程退出钩子调用） */
	killNow(): void {
		if (this.exited || this.child.pid === undefined) {
			return;
		}
		this.expectedExit = true;
		this.clearIdleTimer();
		try {
			// info 先同步终止直系进程，保证退出钩子内必定生效；进程树清理再尽力而为
			this.child.kill();
		} catch {
			// 进程可能已自行退出，忽略
		}
		this.killTree(this.child);
	}

	/** 组装子进程环境：激活项目 Python 虚拟环境并覆盖优先于配置环境 */
	private spawnEnv(): NodeJS.ProcessEnv {
		// info 生效工作目录缺失时子进程沿用宿主 cwd，虚拟环境探测同样以它为锚点
		const overlay = buildVirtualEnvOverlay(this.spec.cwd ?? process.cwd());
		if (overlay) {
			return { ...process.env, ...this.spec.env, ...overlay };
		}
		return this.spec.env ? { ...process.env, ...this.spec.env } : process.env;
	}

	/** 启动子进程并挂接退出 / 错误 / stderr 事件 */
	private spawnChild(): ChildProcess {
		const child = spawn(this.spec.command, this.spec.args, {
			// info POSIX 下独立进程组便于整组终止；Windows 依赖 taskkill /T 处理子进程树
			detached: process.platform !== 'win32',
			windowsHide: true,
			stdio: ['pipe', 'pipe', 'pipe'],
			cwd: this.spec.cwd,
			env: this.spawnEnv(),
		});
		child.on('error', (err) => {
			this.logger.error(`[ide-lsp] ${this.spec.serverId} 进程启动失败: ${err.message}`);
			this.handleExit(null, null);
		});
		child.on('exit', (code, signal) => {
			this.handleExit(code, signal);
		});
		child.stderr?.on('data', (chunk: Buffer) => {
			this.handlers.onStderr?.(chunk.toString());
		});
		// info stdout 关闭意味着协议读取端已失效；进程可能仍存活，需由上层按失败处理
		child.stdout?.on('end', () => {
			this.handleStdoutClosed('end');
		});
		child.stdout?.on('error', (err: Error) => {
			this.logger.error(`[ide-lsp] ${this.spec.serverId} stdout 读取失败: ${err.message}`);
			this.handleStdoutClosed('error');
		});
		this.logger.info(`[ide-lsp] ${this.spec.serverId} 进程已启动: pid=${child.pid ?? 'unknown'}`);
		return child;
	}

	/** stdout 提前关闭处理（主动终止或已退出时忽略） */
	private handleStdoutClosed(reason: 'end' | 'error'): void {
		if (this.exited || this.expectedExit) {
			return;
		}
		this.handlers.onStdoutClosed?.(reason);
	}

	/** 退出处理（首个退出事件生效，后续忽略） */
	private handleExit(code: number | null, signal: NodeJS.Signals | null): void {
		if (this.exited) {
			return;
		}
		this.exited = true;
		this.clearIdleTimer();
		const expected = this.expectedExit;
		if (!expected) {
			this.logger.error(`[ide-lsp] ${this.spec.serverId} 进程异常退出: code=${code} signal=${signal}`);
		}
		this.handlers.onExit?.({ code, signal, expected });
	}

	/** 启动或重置空闲回收计时器 */
	private scheduleIdleTimer(): void {
		this.clearIdleTimer();
		const timeout = this.spec.idleTimeoutMs ?? LSP_IDLE_TIMEOUT_MS;
		this.idleTimer = nodeSetTimeout(() => {
			this.logger.info(`[ide-lsp] ${this.spec.serverId} 空闲超时，回收进程`);
			void this.terminate();
		}, timeout);
		// info 空闲计时器不应阻止主进程退出
		if (typeof this.idleTimer.unref === 'function') {
			this.idleTimer.unref();
		}
	}

	/** 清除空闲回收计时器 */
	private clearIdleTimer(): void {
		if (this.idleTimer) {
			clearTimeout(this.idleTimer);
			this.idleTimer = null;
		}
	}

	/** 强杀进程树（Windows 用 taskkill /T，POSIX 用进程组信号，均失败则直接 kill） */
	private killTree(child: ChildProcess): void {
		if (child.pid === undefined) {
			return;
		}
		if (process.platform === 'win32') {
			try {
				// info 异步 error 事件需显式监听，避免成为未处理的 error 事件导致主进程崩溃
				spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }).on(
					'error',
					() => undefined
				);
				return;
			} catch {
				// 回退到直接 kill
			}
		} else {
			try {
				process.kill(-child.pid, 'SIGKILL');
				return;
			} catch {
				// 进程组不存在，回退到直接 kill
			}
		}
		try {
			child.kill('SIGKILL');
		} catch {
			// 进程已退出，忽略
		}
	}

	/** 延时（用于终止宽限期，避免散落裸 setTimeout） */
	private delay(ms: number): Promise<void> {
		return new Promise((resolve) => {
			const timer = nodeSetTimeout(resolve, ms);
			if (typeof timer.unref === 'function') {
				timer.unref();
			}
		});
	}
}
