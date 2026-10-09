/**
 * windowsPtyHeuristics：Windows / conpty 平台命令启发式。
 * conpty 会重印屏幕导致标记漂移，本策略在命令开始后轮询向下扫描提示符来校正
 * 起始标记，并收集光标移动标记以校正执行位置；命令完结后再按命令行文本重定位。
 * 依赖上游约定的提示符形态识别，判定为尽力而为的猜测。
 */

import type { IMarker, Terminal } from '@xterm/xterm';
import { detectPrompt } from './promptDetection';
import { cloneMarker } from './partialTerminalCommand';
import { createRunOnceTask, type RunOnceTask } from './runOnceTask';
import { CursorMoveWaiter } from './cursorMoveWaiter';
import { fireBufferLineDelete, rescanExecutedMarker } from './windowsCommandRescan';
import { shouldDisableConptyCorrection } from './shellIntegrationGate';
import type { CommandDetectionHost, PtyHeuristics } from './heuristicsTypes';
import type { ITerminalCommand } from './terminalCommand';

/** 起始标记校正常量 */
const MAX_CHECK_LINE_COUNT = 10;
const ADJUST_INTERVAL_MS = 20;
const MAXIMUM_POLL_COUNT = 10;

/** Windows / conpty 平台启发式 */
export class WindowsPtyHeuristics implements PtyHeuristics {
	/** 光标移动监听槽 */
	private cursorMoveListener: { dispose(): void } | undefined;

	/** 起始标记校正任务 */
	private adjustTask: RunOnceTask | undefined;

	/** 已扫描行数 */
	private scannedLineCount = 0;

	/** 已轮询次数 */
	private pollCount = 0;

	/** 光标移动等待器 */
	private readonly waiter = new CursorMoveWaiter();

	constructor(
		private readonly terminal: Terminal,
		private readonly host: CommandDetectionHost,
	) {}

	/** 尺寸变化：行数增加时等待 conpty 重印并校正视口内命令的标记 */
	preHandleResize(e: { cols: number; rows: number }): void {
		const baseY = this.terminal.buffer.active.baseY;
		const rowsDifference = e.rows - this.host.dimensions.rows;
		if (rowsDifference <= 0) {
			return;
		}
		void this.waiter.wait(this.terminal).then(() => {
			// info 内容可能下移的行数上限为滚动区行数
			const shiftedCount = Math.min(rowsDifference, baseY);
			for (let i = this.host.commands.length - 1; i >= 0; i--) {
				const command = this.host.commands[i];
				if (!command.marker || command.marker.line < baseY || command.commandStartLineContent === undefined) {
					break;
				}
				const line = this.terminal.buffer.active.getLine(command.marker.line);
				if (!line || line.translateToString(true) === command.commandStartLineContent) {
					continue;
				}
				const shiftedLine = this.terminal.buffer.active.getLine(command.marker.line - shiftedCount);
				if (shiftedLine?.translateToString(true) !== command.commandStartLineContent) {
					continue;
				}
				// info 借助缓冲区行删除事件移动标记（内部 API，缺失时安全跳过）
				fireBufferLineDelete(this.terminal, baseY, shiftedCount);
			}
		});
	}

	/** 命令开始：起始标记先落在提示符起点的克隆处，再轮询校正到真实提示符行；富检测时序列位置可信，直接登记不再猜测 */
	handleCommandStart(): void {
		const current = this.host.currentCommand;
		current.commandStartX = this.terminal.buffer.active.cursorX;
		this.host.commandMarkers.length = 0;

		// info 富命令检测已置位：序列位置已可信，跳过 conpty 校正轮询（设计 4.6 规则 4）
		if (shouldDisableConptyCorrection(this.host.isRichCommandDetection)) {
			current.commandStartMarker = current.promptStartMarker
				? cloneMarker(this.terminal, current.promptStartMarker)
				: this.terminal.registerMarker(0);
			if (current.commandStartMarker) {
				const line = this.terminal.buffer.active.getLine(current.commandStartMarker.line);
				if (line) {
					current.commandStartLineContent = line.translateToString(true);
				}
			}
			this.host.fireCommandStarted(current.commandStartMarker);
			return;
		}

		const initialMarker = (current.commandStartMarker = current.promptStartMarker
			? cloneMarker(this.terminal, current.promptStartMarker)
			: this.terminal.registerMarker(0));
		current.commandStartX = 0;

		// info 命令开始序列可能早于提示符渲染，需向下轮询扫描校正起始标记
		this.scannedLineCount = 0;
		this.pollCount = 0;
		if (initialMarker) {
			this.adjustTask = createRunOnceTask(
				() => this.tryAdjustCommandStartMarker(initialMarker),
				ADJUST_INTERVAL_MS,
			);
			this.adjustTask.schedule();
		} else {
			this.flushPendingHandleCommandStartTask();
		}
	}

	/** 向下扫描提示符并校正起始标记；未命中时按轮询上限继续或收尾 */
	private tryAdjustCommandStartMarker(start: IMarker): void {
		const buffer = this.terminal.buffer.active;
		let scanned = this.scannedLineCount;
		while (scanned < MAX_CHECK_LINE_COUNT && start.line + scanned < buffer.baseY + this.terminal.rows) {
			// info 光标已越过最后一条命令时才继续向下找提示符
			const last = this.host.commands.at(-1);
			const lastAbs = (last?.endMarker?.line ?? last?.marker?.line) ?? -1;
			if (!last || buffer.baseY + buffer.cursorY > lastAbs) {
				const text = buffer.getLine(start.line + scanned)?.translateToString(true) ?? '';
				const prompt = detectPrompt(text, this.host.promptTerminator);
				if (prompt) {
					const current = this.host.currentCommand;
					current.commandStartMarker = this.terminal.registerMarker(0) ?? undefined;
					if (prompt.likelySingleLine === true && current.commandStartMarker) {
						current.promptStartMarker?.dispose();
						current.promptStartMarker = cloneMarker(this.terminal, current.commandStartMarker);
						const lastCommand = this.host.commands.at(-1);
						if (lastCommand && current.commandStartMarker.line !== lastCommand.endMarker?.line) {
							lastCommand.endMarker?.dispose();
							lastCommand.endMarker = cloneMarker(this.terminal, current.commandStartMarker);
						}
					}
					current.commandStartX = prompt.prompt.length;
					this.flushPendingHandleCommandStartTask();
					return;
				}
			}
			scanned++;
		}
		if (scanned < MAX_CHECK_LINE_COUNT) {
			this.scannedLineCount = scanned;
			this.pollCount++;
			if (this.pollCount < MAXIMUM_POLL_COUNT) {
				this.adjustTask?.schedule();
				return;
			}
		}
		this.flushPendingHandleCommandStartTask();
	}

	/** 收尾命令开始：停止轮询、收集光标移动标记、记录起始行文本并触发开始事件 */
	private flushPendingHandleCommandStartTask(): void {
		if (this.adjustTask) {
			// info 令最后一次轮询立即执行，确保校正已尽力完成
			this.pollCount = MAXIMUM_POLL_COUNT;
			this.adjustTask.flush();
			this.adjustTask = undefined;
		}

		if (!this.host.currentCommand.commandExecutedMarker) {
			this.setCursorMoveListener();
		}

		const current = this.host.currentCommand;
		if (current.commandStartMarker) {
			const line = this.terminal.buffer.active.getLine(current.commandStartMarker.line);
			if (line) {
				current.commandStartLineContent = line.translateToString(true);
			}
		}
		this.host.fireCommandStarted(current.commandStartMarker);
	}

	/** 命令执行：用收集到的光标移动标记校正起始/执行位置；富检测时序列即可信位置，直接落标记 */
	handleCommandExecuted(): void {
		if (this.adjustTask) {
			this.flushPendingHandleCommandStartTask();
		}
		this.cursorMoveListener?.dispose();
		this.cursorMoveListener = undefined;
		const current = this.host.currentCommand;
		// info 富命令检测已置位：C 序列到达时光标即执行位置，不再依赖光标移动标记推断（设计 4.6 规则 4）
		if (shouldDisableConptyCorrection(this.host.isRichCommandDetection)) {
			current.commandExecutedMarker = this.terminal.registerMarker(0);
			current.commandExecutedX = this.terminal.buffer.active.cursorX;
			this.host.fireCommandExecuted(current);
			return;
		}
		this.evaluateCommandMarkers();
		current.commandExecutedX = this.terminal.buffer.active.cursorX;
		this.host.fireCommandExecuted(current);
	}

	/** 命令完结前：执行事件缺失时用收集标记补执行（如补全场景） */
	preHandleCommandFinished(): void {
		if (this.host.currentCommand.commandExecutedMarker) {
			return;
		}
		if (this.host.commandMarkers.length === 0) {
			const current = this.host.currentCommand;
			if (!current.commandStartMarker) {
				current.commandStartMarker = this.terminal.registerMarker(0);
			}
			if (current.commandStartMarker) {
				this.host.commandMarkers.push(current.commandStartMarker);
			}
		}
		this.evaluateCommandMarkers();
	}

	/** 命令完结后：按命令行文本重定位执行位置；富检测时序列位置可信，不做重定位 */
	postHandleCommandFinished(): void {
		// info 富命令检测已置位：标记由序列直接落位，文本重定位反而可能偏移（设计 4.6 规则 4）
		if (shouldDisableConptyCorrection(this.host.isRichCommandDetection)) {
			return;
		}
		rescanExecutedMarker(this.terminal, this.host.currentCommand);
	}

	/** 命令入库前：clear / cls 视为清空视口（旧版 conpty 无 CSI J 支持） */
	handleBeforeCommandFinished(command: ITerminalCommand): void {
		const text = command.command.trim().toLowerCase();
		if (text !== 'clear' && text !== 'cls') {
			return;
		}
		this.adjustTask?.cancel();
		this.adjustTask = undefined;
		this.host.clearCommandsInViewport();
		this.host.currentCommand.isInvalid = true;
		this.host.fireCurrentCommandInvalidated();
	}

	/** 用收集到的光标移动标记校正起始与执行位置 */
	private evaluateCommandMarkers(): void {
		if (this.host.commandMarkers.length === 0) {
			return;
		}
		this.host.commandMarkers = this.host.commandMarkers.sort((a, b) => a.line - b.line);
		const current = this.host.currentCommand;
		current.commandStartMarker = this.host.commandMarkers[0];
		if (current.commandStartMarker) {
			const line = this.terminal.buffer.active.getLine(current.commandStartMarker.line);
			if (line) {
				current.commandStartLineContent = line.translateToString(true);
			}
		}
		current.commandExecutedMarker = this.host.commandMarkers[this.host.commandMarkers.length - 1];
		this.host.fireCommandExecuted(current);
	}

	/** 设置光标移动监听：收集去重后的标记供执行位置校正 */
	private setCursorMoveListener(): void {
		this.cursorMoveListener?.dispose();
		this.cursorMoveListener = this.terminal.onCursorMove(() => {
			const markers = this.host.commandMarkers;
			if (markers.length === 0 || markers[markers.length - 1].line !== this.terminal.buffer.active.cursorY) {
				const marker = this.terminal.registerMarker(0);
				if (marker) {
					markers.push(marker);
				}
			}
		});
	}

	/** 释放资源 */
	dispose(): void {
		this.adjustTask?.cancel();
		this.adjustTask = undefined;
		this.cursorMoveListener?.dispose();
		this.cursorMoveListener = undefined;
		this.waiter.dispose();
	}
}
