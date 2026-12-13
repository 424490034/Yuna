/**
 * commandDetectionCapability：命令检测能力本体。
 * 管理命令与标记状态、命令生命周期、查询接口与平台启发式调度；
 * 不直接监听终端事件，由本地驱动（localCommandDriver）在等价时机调用其入口。
 */

import type { IMarker, Terminal } from '@xterm/xterm';
import { DisposableStore, Emitter, type Event, type IDisposable } from './localEmitter';
import { PromptInputModel, PromptInputState } from './promptInputModel';
import type { PromptInputModelState } from './promptInputTypes';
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
	/** 按序号取已完成命令（支持负序号，-1 为最新一条）；越界返回 undefined */
	getCommandByIndex(index: number): ITerminalCommand | undefined;
	/** 当前是否处于命令行输入态 */
	isInputState(): boolean;
	/** 提示符输入模型状态（上游 promptInputModel.state） */
	getPromptInputState(): PromptInputState;
	/** 提示符输入模型当前输入文本（上游 promptInputModel.value） */
	getPromptInputValue(): string;
	/** 提示符输入模型变化事件（上游 promptInputModel.onDidChangePromptInput） */
	onDidChangePromptInput: Event<PromptInputModelState>;
	/** 进行中命令文本（上游 cmdDetection.executingCommand 等价；无进行中命令返回 undefined） */
	currentCommandText(): string | undefined;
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
	/** 设置提示符终结符（lastLine 为提示符最后一行原文，用于校正命令起始列） */
	setPromptTerminator(value: string | undefined, lastLine?: string): void;
	/** 序列驱动：提示符起始（OSC 633;A / 133;A） */
	promptStart(options?: { marker?: IMarker }): void;
	/** 序列驱动：命令起始（OSC 633;B / 133;B） */
	commandStart(options?: { marker?: IMarker; ignoreCommandLine?: boolean }): void;
	/** 序列驱动：命令执行（OSC 633;C / 133;C） */
	commandExecuted(): void;
	/** 序列驱动：命令结束（OSC 633;D / 133;D；exitCode 缺省表示未执行命令） */
	commandFinished(exitCode?: number): void;
	/** 序列驱动：显式上报命令行（OSC 633;E；isTrusted = nonce 校验通过） */
	setCommandLine(commandLine: string, isTrusted: boolean): void;
	/** 序列驱动：上报工作目录（OSC 633;P;Cwd=；仅写能力内 cwd 状态） */
	setCwd(cwd: string): void;
	/** 序列驱动：是否富命令检测（OSC 633;P;HasRichCommandDetection=） */
	setHasRichCommandDetection(value: boolean): void;
	/** 序列驱动：是否 Windows pty（OSC 633;P;IsWindows=；驱动启发式热切换） */
	setIsWindowsPty(value: boolean): void;
	/** 富命令检测是否已置位（门控读取；上游 hasRichCommandDetection） */
	isRichCommandDetection(): boolean;
	/** 续行起始（OSC 633;F） */
	continuationStart(): void;
	/** 续行结束（OSC 633;G） */
	continuationEnd(): void;
	/** 右提示符起始（OSC 633;H） */
	rightPromptStart(): void;
	/** 右提示符结束（OSC 633;I） */
	rightPromptEnd(): void;
	/** 禁用命令存储（OSC 633;P;Task=） */
	setIsCommandStorageDisabled(): void;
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
	/** 能力内 cwd 状态（上游 _cwd；OSC Cwd 上报写入，finish 时随命令入库） */
	let cwd: string | undefined;
	/** 当前终端尺寸 */
	let dimensions: TerminalDimensions = { cols: terminal.cols, rows: terminal.rows };
	/** 是否禁用命令存储（OSC 633;P;Task=） */
	let isCommandStorageDisabled = false;
	/** 富命令检测已置位（序列位置可信）；undefined = 未上报 */
	let richCommandDetection: boolean | undefined;
	/** 命令起始选项（FinalTerm ignoreCommandLine 等，finish 时消费） */
	let handleCommandStartOptions: { ignoreCommandLine?: boolean } | undefined;
	/** 当前命令是否被打断（ctrl+c；影响退出码继承 HACK） */
	let isCurrentCommandInterrupted = false;
	/** 平台启发式策略（IsWindows 上报驱动热切换） */
	let heuristics: PtyHeuristics;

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
		get isRichCommandDetection() { return richCommandDetection === true; },
		get isCommandStorageDisabled() { return isCommandStorageDisabled; },
		clearCommandsInViewport,
		fireCommandStarted(marker) { onStart.fire({ marker }); },
		fireCommandExecuted(command) { applyCommandConfidence(command); onExecuted.fire({}); },
		fireCurrentCommandInvalidated() { onInvalidated.fire(); },
	};

	heuristics = isWindowsPlatform()
		? new WindowsPtyHeuristics(terminal, host)
		: new UnixPtyHeuristics(terminal, host);

	/** 命令开始：能力内 cwd 同步到当前命令；标记已落光标行时仅更新列，否则交平台启发式 */
	const handleCommandStart = (opts?: { marker?: IMarker; ignoreCommandLine?: boolean }): void => {
		// info 上游语义：currentCommand.cwd = this._cwd（能力状态，OSC Cwd 已写入）
		current.cwd = cwd ?? options.getCwd();
		handleCommandStartOptions = opts;
		// info 上游语义：传入 marker 优先复用（ OSC A 序列已登记提示符标记时避免漂移）
		if (opts?.marker) {
			current.commandStartMarker = opts.marker;
		}
		// info 仅更新列：标记行等于光标行（上游 early-return 分支）
		if (current.commandStartMarker?.line === terminal.buffer.active.cursorY) {
			current.commandStartX = terminal.buffer.active.cursorX;
			onStartChanged.fire();
			return;
		}
		heuristics.handleCommandStart(opts);
	};

	/** 命令执行：交平台启发式登记执行位置，并记录执行时刻 */
	const handleCommandExecuted = (): void => {
		heuristics.handleCommandExecuted();
		current.markExecutedTime();
	};

	/** 命令完结：补执行、校正标记、入库并触发结束事件（上游 handleCommandFinished 1:1） */
	const handleCommandFinished = (exitCode?: number): void => {
		// info 执行未发生时先补执行，保证事件链完整（上游同款兜底）
		if (!current.commandExecutedMarker) {
			handleCommandExecuted();
		}
		current.markFinishedTime();
		heuristics.preHandleCommandFinished?.();
		// info bash 同命令 history 合并 HACK：无退出码且未被打断时继承上一条同文本命令的退出码
		if (exitCode === undefined && !isCurrentCommandInterrupted) {
			const lastCommand = commands.length > 0 ? commands[commands.length - 1] : undefined;
			if (current.command && current.command.length > 0 && lastCommand?.command === current.command) {
				exitCode = lastCommand.exitCode;
			}
		}
		// info 无进行中命令时不入库（首条提示符前的 D 序列不产生伪命令）
		if (current.commandStartMarker === undefined) {
			return;
		}
		current.commandFinishedMarker = terminal.registerMarker(0);
		heuristics.postHandleCommandFinished?.();
		// info FinalTerm 133 路径消费 ignoreCommandLine（命令行不可信，清空记录）
		const ignoreCommandLine = handleCommandStartOptions?.ignoreCommandLine === true;
		// info 命令 cwd 取能力状态（OSC Cwd 上报维护），缺省回落进程 cwd
		const newCommand = current.promoteToFullCommand(cwd ?? options.getCwd(), exitCode, ignoreCommandLine);
		if (newCommand) {
			commands.push(newCommand);
			onFinished.fire({ marker: current.commandFinishedMarker });
		}
		// info 新建进行中命令 + 清理起始选项（上游 _handleCommandStartOptions = undefined）
		current = new PartialTerminalCommand(terminal);
		handleCommandStartOptions = undefined;
	};

	/** 提示符开始：调整上一条命令结束标记并登记本次提示符起始标记 */
	const handlePromptStart = (): void => {
		isCurrentCommandInterrupted = false;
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
		// info 按序号取已完成命令（支持负序号，-1 为最新一条）；越界或未完结返回 undefined
		getCommandByIndex(index: number): ITerminalCommand | undefined {
			const found = index < 0 ? commands[commands.length + index] : commands[index];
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
		getPromptInputState(): PromptInputState {
			return model.stateValue;
		},
		getPromptInputValue(): string {
			return model.value;
		},
		onDidChangePromptInput: model.onDidChangePromptInput,
		currentCommandText(): string | undefined {
			// info 进行中命令文本可能为空串（尚未识别到命令行）：按上游 executingCommand 语义回退 undefined
			return current.command || undefined;
		},
		absCursorLine,
		currentStartLine(): number | undefined {
			return current.commandStartMarker?.line;
		},
		notePromptText(text: string): void {
			model.setLastPromptLine(text);
		},
		beginCommand(): void {
			handleCommandFinished(undefined);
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
				if (!scrollOnErase && !isCommandStorageDisabled) {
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
		setPromptTerminator(value: string | undefined, lastLine?: string): void {
			promptTerminator = value;
			// info 上游约定：提示符原文同步提示符输入模型用于起始列校正
			if (lastLine !== undefined) {
				model.setLastPromptLine(lastLine);
			}
		},
		promptStart(opts): void {
			isCurrentCommandInterrupted = false;
			const lastCommand = commands.at(-1);
			if (
				lastCommand?.endMarker &&
				lastCommand.executedMarker &&
				lastCommand.endMarker.line === lastCommand.executedMarker.line &&
				lastCommand.executedMarker.line < terminal.buffer.active.baseY + terminal.buffer.active.cursorY
			) {
				lastCommand.endMarker = cloneMarker(terminal, lastCommand.executedMarker, 1);
			}
			current.promptStartMarker = (
				opts?.marker ||
				// info 清屏后用真实标记位置（conpty 规避，上游通用处理）
				(!current.wasCleared && lastCommand?.endMarker
					? cloneMarker(terminal, lastCommand.endMarker)
					: terminal.registerMarker(0))
			);
			current.wasCleared = false;
		},
		commandStart(opts): void {
			handleCommandStart(opts);
		},
		commandExecuted(): void {
			handleCommandExecuted();
		},
		commandFinished(exitCode?: number): void {
			handleCommandFinished(exitCode);
		},
		setCommandLine(commandLine, isTrusted): void {
			// info 上游语义：命令行置为高可信；isTrusted 时同步提示符输入模型
			current.command = commandLine;
			current.commandLineConfidence = 'high';
			current.isTrusted = isTrusted;
			if (isTrusted) {
				model.setConfidentCommandLine(commandLine);
			}
		},
		setCwd(value: string): void {
			// info 上游语义：仅写能力内 cwd 状态，不直接改进行中命令
			cwd = value;
		},
		setHasRichCommandDetection(value: boolean): void {
			richCommandDetection = value;
		},
		setIsWindowsPty(value: boolean): void {
			// info 上游语义：按上报热切换启发式（Windows ↔ Unix），只在类型变化时替换
			const isCurrentWindows = isWindowsPlatform();
			if (value && !isCurrentWindows) {
				heuristics = new WindowsPtyHeuristics(terminal, host);
			} else if (!value && isCurrentWindows) {
				heuristics = new UnixPtyHeuristics(terminal, host);
			}
		},
		isRichCommandDetection(): boolean {
			return richCommandDetection === true;
		},
		continuationStart(): void {
			current.currentContinuationMarker = terminal.registerMarker(0) ?? undefined;
		},
		continuationEnd(): void {
			// info 无起始标记时静默忽略（上游 warn 分支的静默等价）
			if (!current.currentContinuationMarker) {
				return;
			}
			if (!current.continuations) {
				current.continuations = [];
			}
			current.continuations.push({
				marker: current.currentContinuationMarker,
				end: terminal.buffer.active.cursorX,
			});
			current.currentContinuationMarker = undefined;
		},
		rightPromptStart(): void {
			current.commandRightPromptStartX = terminal.buffer.active.cursorX;
		},
		rightPromptEnd(): void {
			current.commandRightPromptEndX = terminal.buffer.active.cursorX;
		},
		setIsCommandStorageDisabled(): void {
			isCommandStorageDisabled = true;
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
