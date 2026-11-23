/**
 * shell 进程句柄：包装启动代理进程的退出结算、取消与外部信号联动。
 */
import type { LaunchProcess } from '../launch/launchProcessCore';
import type { ShellProcessHandle, ShellProcessResult } from './shellProcessTypes';

/** 真实 shell 进程句柄 */
export class ShellProcessHandleImpl implements ShellProcessHandle {
	readonly #launch: LaunchProcess;
	readonly #command: string;
	readonly #signal: AbortSignal | undefined;
	readonly #onSettled: (() => void) | undefined;
	#abortListener: (() => void) | undefined;
	#cancelPromise: Promise<ShellProcessResult> | undefined;

	/**
	 * @param launch 启动代理进程
	 * @param command 实际执行的命令文本
	 * @param signal 外部取消信号
	 * @param onSettled 结算回调（行缓冲流收尾投递）
	 */
	constructor(
		launch: LaunchProcess,
		command: string,
		signal: AbortSignal | undefined,
		onSettled?: () => void,
	) {
		this.#launch = launch;
		this.#command = command;
		this.#signal = signal;
		this.#onSettled = onSettled;
		if (signal) {
			if (signal.aborted) {
				void this.cancel();
			} else {
				this.#abortListener = (): void => {
					void this.cancel();
				};
				signal.addEventListener('abort', this.#abortListener, { once: true });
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
		};
	}
}
