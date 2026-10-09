/**
 * unixPtyHeuristics：非 Windows 平台命令启发式。
 * 命令起始标记直接落在光标处，执行标记落在回车处，不做额外校正。
 */

import type { Terminal } from '@xterm/xterm';
import type { CommandDetectionHost, IHandleCommandOptions, PtyHeuristics } from './heuristicsTypes';

/** 非 Windows 平台启发式策略 */
export class UnixPtyHeuristics implements PtyHeuristics {
	constructor(
		private readonly terminal: Terminal,
		private readonly host: CommandDetectionHost,
	) {}

	/** 命令开始：起始标记落在光标处（支持复用传入标记），清空上一次的执行标记与收集标记 */
	handleCommandStart(options?: IHandleCommandOptions): void {
		const current = this.host.currentCommand;
		current.commandStartX = this.terminal.buffer.active.cursorX;
		current.commandStartMarker = options?.marker || this.terminal.registerMarker(0);

		// info 执行标记必须晚于命令起始，重新开始命令时先清除
		current.commandExecutedMarker?.dispose();
		current.commandExecutedMarker = undefined;
		current.commandExecutedX = undefined;
		for (const marker of this.host.commandMarkers) {
			marker.dispose();
		}
		this.host.commandMarkers.length = 0;

		this.host.fireCommandStarted(current.commandStartMarker);
	}

	/** 命令执行：执行标记落在回车处，命令行取提示符输入模型推导结果 */
	handleCommandExecuted(): void {
		const current = this.host.currentCommand;
		current.commandExecutedMarker = this.terminal.registerMarker(0);
		current.commandExecutedX = this.terminal.buffer.active.cursorX;

		// info 必要标记缺失时仅登记标记，不触发执行事件
		if (!current.commandStartMarker || !current.commandExecutedMarker || current.commandStartX === undefined) {
			return;
		}

		// info ghost text 为自动补全建议，命令行须在 ghost text 之前截断
		current.command =
			this.host.promptGhostTextIndex > -1
				? this.host.promptInputValue.substring(0, this.host.promptGhostTextIndex)
				: this.host.promptInputValue;
		this.host.fireCommandExecuted(current);
	}

	/** 无资源需释放 */
	dispose(): void {
		/* 无资源 */
	}
}
