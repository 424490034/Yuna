/**
 * shell 进程句柄：包装启动代理进程的退出结算、取消与外部信号联动。
 */
import type { LaunchProcess } from '../launch/launchProcessCore';
import { buildShellRunTrace } from './shellRunTraceCore';
import type { ShellProcessHandle, ShellProcessResult } from './shellProcessTypes';

/** 真实 shell 进程句柄构造参数 */
export interface ShellProcessHandleOptions {
	/** 启动代理进程 */
	launch: LaunchProcess;
	/** 实际交给 shell 的命令文本（结果回填） */
	command: string;
	/** 原始命令文本（trace 解析基准） */
	traceCommand: string;
	/** 命令起始工作目录（trace 解析基准） */
	cwd: string;
	/** 外部取消信号 */
	signal: AbortSignal | undefined;
	/** 结算回调（行缓冲流收尾投递） */
	onSettled?: () => void;
}

/** 真实 shell 进程句柄 */
export class ShellProcessHandleImpl implements ShellProcessHandle {
	readonly #launch: LaunchProcess;
	readonly #command: string;
	readonly #traceCommand: string;
	readonly #cwd: string;
	readonly #signal: AbortSignal | undefined;
	readonly #onSettled: (() => void) | undefined;
	#abortListener: (() => void) | undefined;
	#cancelPromise: Promise<ShellProcessResult> | undefined;

	/**
	 * @param options 句柄参数
	 */
	constructor(options: ShellProcessHandleOptions) {
		this.#launch = options.launch;
		this.#command = options.command;
		this.#traceCommand = options.traceCommand;
		this.#cwd = options.cwd;
		this.#signal = options.signal;
		this.#onSettled = options.onSettled;
		if (options.signal) {
			if (options.signal.aborted) {
				void this.cancel();
			} else {
				this.#abortListener = (): void => {
					void this.cancel();
				};
				options.signal.addEventListener('abort', this.#abortListener, { once: true });
			}
		}
	}

	/** 进程号 */
	get pid(): number | undefined {
		return this.#launch.pid;
	}

	/** 是否仍在运行 */
	get running(): boolean {
		return this.#launch.running;
	}

	/** 等待命令结束 */
	wait(): Promise<ShellProcessResult> {
		return this.#finish();
	}

	/** 取消命令并等待结束 */
	cancel(): Promise<ShellProcessResult> {
		this.#cancelPromise ??= (async () => {
			await this.#launch.stop();
			return this.#finish();
		})();
		return this.#cancelPromise;
	}

	/**
	 * 结算进程退出结果。
	 * @returns 执行结果
	 */
	async #finish(): Promise<ShellProcessResult> {
		const exit = await this.#launch.wait();
		this.#onSettled?.();
		if (this.#signal && this.#abortListener) {
			this.#signal.removeEventListener('abort', this.#abortListener);
			this.#abortListener = undefined;
		}
		// info 运行轨迹基于真实退出码/信号与已执行命令构造
		const trace = buildShellRunTrace({
			command: this.#traceCommand,
			cwd: this.#cwd,
			exitCode: exit.code,
			signal: exit.signal,
			timedOut: exit.timedOut,
			canceled: exit.stopped,
		});
		return {
			command: this.#command,
			stdout: this.#launch.stdout,
			stderr: this.#launch.stderr,
			exitCode: exit.code,
			signal: exit.signal,
			timedOut: exit.timedOut,
			canceled: exit.stopped,
			failed: exit.error !== undefined || (exit.code !== null && exit.code !== 0),
			...(exit.error !== undefined ? { error: exit.error } : {}),
			...(this.#launch.pid !== undefined ? { pid: this.#launch.pid } : {}),
			durationMs: exit.durationMs,
			trace,
		};
	}
}
