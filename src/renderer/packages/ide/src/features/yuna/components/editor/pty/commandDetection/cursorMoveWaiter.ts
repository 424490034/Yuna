/**
 * cursorMoveWaiter：等待终端光标移动（或超时）。
 * conpty 重印完成以光标移动为信号，校正逻辑据此决定何时检查标记漂移。
 */

import type { Terminal } from '@xterm/xterm';

/** 默认超时（毫秒） */
const DEFAULT_TIMEOUT_MS = 1000;

/** 光标移动等待器（可释放，释放后立即完成等待） */
export class CursorMoveWaiter {
	/** 轮询计时器 */
	private timer: ReturnType<typeof setInterval> | undefined;

	/** 当前等待的完成回调 */
	private resolveCurrent: (() => void) | undefined;

	/**
	 * 等待光标自调用起发生移动，或超时。
	 * @param timeoutMs 超时毫秒数
	 */
	wait(terminal: Terminal, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<void> {
		const cursorX = terminal.buffer.active.cursorX;
		const cursorY = terminal.buffer.active.cursorY;
		let totalDelay = 0;
		return new Promise<void>((resolve) => {
			this.resolveCurrent = resolve;
			const finish = (): void => {
				this.clear();
			};
			this.timer = setInterval(() => {
				if (cursorX !== terminal.buffer.active.cursorX || cursorY !== terminal.buffer.active.cursorY) {
					finish();
					resolve();
					return;
				}
				totalDelay += 10;
				if (totalDelay > timeoutMs) {
					finish();
					resolve();
				}
			}, 10);
		});
	}

	/** 清除计时器（不主动 resolve，由计时回调或 dispose 处理） */
	private clear(): void {
		if (this.timer !== undefined) {
			clearInterval(this.timer);
			this.timer = undefined;
		}
		this.resolveCurrent = undefined;
	}

	/** 释放：若仍在等待则立即完成 */
	dispose(): void {
		const resolve = this.resolveCurrent;
		this.clear();
		resolve?.();
	}
}
