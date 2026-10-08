/**
 * commandDetectionCapability：命令检测能力本体。
 * 管理命令与标记状态、命令生命周期、查询接口与平台启发式调度；
 * 不直接监听终端事件，由本地驱动（localCommandDriver）在等价时机调用其入口。
 */

import type { IMarker, Terminal } from '@xterm/xterm';
import { DisposableStore, Emitter, type IDisposable } from './localEmitter';
import { PromptInputModel, PromptInputState } from './promptInputModel';
import { isFullTerminalCommand, type ITerminalCommand } from './terminalCommand';
import { PartialTerminalCommand, cloneMarker } from './partialTerminalCommand';
import { buildCommandSnapshot, resolveCommandForLine } from './commandQuery';
import type { CommandDetectionHost, PtyHeuristics, TerminalDimensions } from './heuristicsTypes';
import { UnixPtyHeuristics } from './unixPtyHeuristics';
import { WindowsPtyHeuristics } from './windowsPtyHeuristics';
import { applyCommandConfidence, isWindowsPlatform, removeCommandsInViewport } from './commandDetectionInternals';
import type { CommandLifecycle, CommandMarkerEvent, TerminalCommandSnapshot } from './types';

/** 命令检测能力本体接口 */
export interface CommandDetectionCapability extends IDisposable {
	/** 已完成命令（按完成顺序） */
	readonly commands: readonly ITerminalCommand[];
	/** 按缓冲区绝对行号取已完成命令；无归属命令返回 undefined */
	getCommandForLine(line: number): ITerminalCommand | undefined;
	/** 按缓冲区绝对行号组装命令快照（含进行中命令）；无归属命令返回 undefined */
	getSnapshotForLine(line: number): TerminalCommandSnapshot | undefined;
	/** 当前是否处于命令行输入态 */
	isInputState(): boolean;
	/** 当前光标绝对行 */
	absCursorLine(): number;
	/** 进行中命令的起始行；无进行中命令返回 undefined */
	currentStartLine(): number | undefined;
	/** 回填最近识别到的提示符整行文本（校正命令起始列） */
	notePromptText(text: string): void;
	/** 检测到新提示符：完结上一条并开启新命令 */
	beginCommand(): void;
	/** 视为命令执行（回车） */
	executeCommand(): void;
	/** 光标重印/清屏：失效视口内命令 */
	invalidateCurrentCommand(): void;
	/** 终端尺寸变化 */
	resize(e: { cols: number; rows: number }): void;
	/** 清屏序列（CSI J） */
	eraseInDisplay(params: (number | number[])[]): void;
	/** 设置续行提示符 */
	setContinuationPrompt(value: string): void;
	/** 设置 shell 类型 */
	setShellType(value: string | undefined): void;
	/** 设置提示符终结符 */
	setPromptTerminator(value: string | undefined): void;
}

/** 创建入参 */
export interface CreateCommandDetectionOptions {
	/** 读取当前工作目录 */
	getCwd: () => string;
}

/** 创建命令检测能力本体 */
export function createCommandDetectionCapability(
	terminal: Terminal,
	options: CreateCommandDetectionOptions,
): CommandDetectionCapability {
	const store = new DisposableStore();
	const onStart = new Emitter<CommandMarkerEvent>();
	const onStartChanged = new Emitter<void>();
	const onExecuted = new Emitter<CommandMarkerEvent>();
	const onFinished = new Emitter<CommandMarkerEvent>();
	const onInvalidated = new Emitter<void>();
	const lifecycle: CommandLifecycle = {
		onCommandStart: onStart.event,
		onCommandStartChanged: onStartChanged.event,
		onCommandExecuted: onExecuted.event,
		onCommandFinished: onFinished.event,
	};
	const model = new PromptInputModel(terminal, lifecycle);

	/** 已完成命令 */
	const commands: ITerminalCommand[] = [];
	/** 进行中命令 */
	let current = new PartialTerminalCommand(terminal);
	/** 光标移动期间收集的标记 */
	let commandMarkers: IMarker[] = [];
	/** 提示符终结符（动态提示符识别用；缺省不影响常规提示符） */
	let promptTerminator: string | undefined;
	/** 当前终端尺寸 */
	let dimensions: TerminalDimensions = { cols: terminal.cols, rows: terminal.rows };

	/** 当前光标绝对行 */
	const absCursorLine = (): number => terminal.buffer.active.baseY + terminal.buffer.active.cursorY;

	/** 移除视口内已完成命令 */
	const clearCommandsInViewport = (): void => {
		removeCommandsInViewport(terminal, commands);
	};

	const host: CommandDetectionHost = {
		get currentCommand() { return current; },
		get commands() { return commands; },
		get dimensions() { return dimensions; },
		get commandMarkers() { return commandMarkers; },
		set commandMarkers(value) { commandMarkers = value; },
		get promptTerminator() { return promptTerminator; },
		get promptInputValue() { return model.value; },
		get promptGhostTextIndex() { return model.ghostTextIndex; },
		clearCommandsInViewport,
		fireCommandStarted(marker) { onStart.fire({ marker }); },
		fireCommandExecuted(command) { applyCommandConfidence(command); onExecuted.fire({}); },
		fireCurrentCommandInvalidated() { onInvalidated.fire(); },
	};

	const heuristics: PtyHeuristics = isWindowsPlatform()
		? new WindowsPtyHeuristics(terminal, host)
		: new UnixPtyHeuristics(terminal, host);

	/** 命令开始：标记已落在光标行时仅更新列，否则交平台启发式 */
	const handleCommandStart = (): void => {
		current.cwd = options.getCwd();
		if (current.commandStartMarker?.line === terminal.buffer.active.cursorY) {
			current.commandStartX = terminal.buffer.active.cursorX;
			onStartChanged.fire();
			return;
		}
		heuristics.handleCommandStart();
	};

	/** 命令执行：交平台启发式登记执行位置，并记录执行时刻 */
	const handleCommandExecuted = (): void => {
		heuristics.handleCommandExecuted();
		current.markExecutedTime();
	};

	/** 命令完结：补执行、校正标记、入库并触发结束事件 */
	const handleCommandFinished = (): void => {
		// info 无进行中命令时不处理（避免首条提示符产生伪命令）
		if (current.commandStartMarker === undefined) {
			return;
		}
		if (!current.commandExecutedMarker) {
			handleCommandExecuted();
		}
		current.markFinishedTime();
		heuristics.preHandleCommandFinished?.();
		if (current.commandStartMarker === undefined) {
			return;
		}
		current.commandFinishedMarker = terminal.registerMarker(0);
		heuristics.postHandleCommandFinished?.();
		const newCommand = current.promoteToFullCommand(options.getCwd(), undefined, false);
		if (newCommand) {
			heuristics.handleBeforeCommandFinished?.(newCommand);
			commands.push(newCommand);
			onFinished.fire({ marker: current.commandFinishedMarker });
		}
		current = new PartialTerminalCommand(terminal);
	};

	/** 提示符开始：调整上一条命令结束标记并登记本次提示符起始标记 */
	const handlePromptStart = (): void => {
		const lastCommand = commands.at(-1);
		if (
			lastCommand?.endMarker &&
			lastCommand.executedMarker &&
			lastCommand.endMarker.line === lastCommand.executedMarker.line &&
			lastCommand.executedMarker.line < terminal.buffer.active.baseY + terminal.buffer.active.cursorY
		) {
			lastCommand.endMarker = cloneMarker(terminal, lastCommand.executedMarker, 1);
		}
		current.promptStartMarker =
			!current.wasCleared && lastCommand?.endMarker
				? cloneMarker(terminal, lastCommand.endMarker)
				: terminal.registerMarker(0) ?? undefined;
		current.wasCleared = false;
	};

	return {
		commands,
		getCommandForLine(line: number): ITerminalCommand | undefined {
			const found = resolveCommandForLine(commands, current, line);
			return found && isFullTerminalCommand(found) ? found : undefined;
		},
		getSnapshotForLine(line: number): TerminalCommandSnapshot | undefined {
			const found = resolveCommandForLine(commands, current, line);
			if (!found) {
				return undefined;
			}
			return buildCommandSnapshot({
				command: found,
				buffer: terminal.buffer.active,
				currentCursorLine: absCursorLine(),
				cwd: options.getCwd(),
			});
		},
		isInputState(): boolean {
			return model.stateValue === PromptInputState.Input;
		},
		absCursorLine,
		currentStartLine(): number | undefined {
			return current.commandStartMarker?.line;
		},
		notePromptText(text: string): void {
			model.setLastPromptLine(text);
		},
		beginCommand(): void {
			handleCommandFinished();
			handlePromptStart();
			handleCommandStart();
		},
		executeCommand(): void {
			handleCommandExecuted();
		},
		invalidateCurrentCommand(): void {
			clearCommandsInViewport();
			current.isInvalid = true;
			onInvalidated.fire();
		},
		resize(e: { cols: number; rows: number }): void {
			heuristics.preHandleResize?.(e);
			dimensions = { cols: e.cols, rows: e.rows };
		},
		eraseInDisplay(params: (number | number[])[]): void {
			if (params.length >= 1 && params[0] === 2) {
				const scrollOnErase = (terminal.options as { scrollOnEraseInDisplay?: boolean }).scrollOnEraseInDisplay;
				if (!scrollOnErase) {
					clearCommandsInViewport();
				}
				current.wasCleared = true;
			}
		},
		setContinuationPrompt(value: string): void {
			model.setContinuationPrompt(value);
		},
		setShellType(value: string | undefined): void {
			model.setShellType(value);
		},
		setPromptTerminator(value: string | undefined): void {
			promptTerminator = value;
		},
		dispose(): void {
			store.dispose();
			heuristics.dispose();
			model.dispose();
			onStart.dispose();
			onStartChanged.dispose();
			onExecuted.dispose();
			onFinished.dispose();
			onInvalidated.dispose();
		},
	};
}
