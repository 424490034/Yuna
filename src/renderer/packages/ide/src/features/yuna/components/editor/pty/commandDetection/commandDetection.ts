/**
 * commandDetection：终端命令检测能力的对外工厂。
 * 装配能力本体（commandDetectionCapability）与本地驱动（localCommandDriver），
 * 把终端事件接入驱动并暴露查询与配置接口；每个终端实例一份，随终端释放。
 */

import type { Terminal } from '@xterm/xterm';
import { DisposableStore, type Event, type IDisposable } from './localEmitter';
import {
	createCommandDetectionCapability,
	type CreateCommandDetectionOptions,
} from './commandDetectionCapability';
import { createLocalCommandDriver } from './localCommandDriver';
import type { ITerminalCommand } from './terminalCommand';
import type { PromptInputModelState, PromptInputState } from './promptInputTypes';
import type { TerminalCommandSnapshot } from './types';

/** 命令检测能力句柄 */
export interface TerminalCommandDetection extends IDisposable {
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
	/** 提示符输入模型状态（上游 promptInputModel.state；运行最近命令的等待逻辑消费） */
	getPromptInputState(): PromptInputState;
	/** 提示符输入模型当前输入文本（上游 promptInputModel.value） */
	getPromptInputValue(): string;
	/** 提示符输入模型变化事件（上游 promptInputModel.onDidChangePromptInput） */
	onDidChangePromptInput: Event<PromptInputModelState>;
	/** 进行中命令文本（上游 cmdDetection.executingCommand 等价；无进行中命令返回 undefined） */
	currentCommandText(): string | undefined;
	/** 设置续行提示符（多行命令拼接用） */
	setContinuationPrompt(value: string): void;
	/** 设置 shell 类型（仅 fish 影响换行拼接） */
	setShellType(value: string | undefined): void;
	/** 设置提示符终结符（动态提示符识别用；lastLine 用于起始列校正） */
	setPromptTerminator(value: string | undefined, lastLine?: string): void;
	/** 序列驱动：提示符起始（OSC 633;A / 133;A） */
	promptStart(): void;
	/** 序列驱动：命令起始（OSC 633;B / 133;B；ignoreCommandLine = 133 路径命令行不可信） */
	commandStart(options?: { ignoreCommandLine?: boolean }): void;
	/** 序列驱动：命令执行（OSC 633;C） */
	commandExecuted(): void;
	/** 序列驱动：命令结束（OSC 633;D） */
	commandFinished(exitCode?: number): void;
	/** 序列驱动：显式上报命令行（OSC 633;E） */
	setCommandLine(commandLine: string, trusted: boolean): void;
	/** 序列驱动：上报工作目录（OSC 633;P;Cwd=） */
	setCwd(cwd: string): void;
	/** 序列驱动：是否富命令检测（OSC 633;P;HasRichCommandDetection=） */
	setHasRichCommandDetection(value: boolean): void;
	/** 序列驱动：是否 Windows pty（OSC 633;P;IsWindows=） */
	setIsWindowsPty(value: boolean): void;
	/** 富命令检测是否已置位（门控读取） */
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
	/** 序列驱动接管：卸载本地驱动的提示符识别与回车处理（收到首条 633 序列时调用） */
	enterShellIntegrationMode(): void;
}

/** 创建入参（与能力本体一致） */
export type { CreateCommandDetectionOptions };

/**
 * 创建命令检测能力；调用方负责在终端卸载时 dispose。
 */
export function createTerminalCommandDetection(
	terminal: Terminal,
	options: CreateCommandDetectionOptions,
): TerminalCommandDetection {
	const store = new DisposableStore();
	const capability = createCommandDetectionCapability(terminal, options);
	const driver = createLocalCommandDriver(terminal, capability);

	// info OSC 与本地启发式两条通道互斥：收到 633 序列后卸载本地驱动的提示符识别与回车处理
	let oscMode = false;

	store.add(capability);
	store.add(driver);
	store.add(
		terminal.onData((data) => {
			if (!oscMode) {
				driver.handleData(data);
			}
		}),
	);
	store.add(
		terminal.onWriteParsed(() => {
			if (!oscMode) {
				driver.handleWriteParsed();
			}
		}),
	);
	store.add(
		terminal.onCursorMove(() => {
			if (!oscMode) {
				driver.handleCursorMove();
			}
		}),
	);
	store.add(terminal.onResize((e) => driver.handleResize({ cols: e.cols, rows: e.rows })));
	store.add(
		// info 不覆盖 xterm 默认行为，仅旁路监听清屏序列（OSC 模式下保留）
		terminal.parser.registerCsiHandler({ final: 'J' }, (params) => {
			driver.handleEraseInDisplay(params);
			return false;
		}),
	);

	return {
		commands: capability.commands,
		getCommandForLine: (line) => capability.getCommandForLine(line),
		getSnapshotForLine: (line) => capability.getSnapshotForLine(line),
		getCommandByIndex: (index) => capability.getCommandByIndex(index),
		isInputState: () => capability.isInputState(),
		getPromptInputState: () => capability.getPromptInputState(),
		getPromptInputValue: () => capability.getPromptInputValue(),
		onDidChangePromptInput: capability.onDidChangePromptInput,
		currentCommandText: () => capability.currentCommandText(),
		setContinuationPrompt: (value) => capability.setContinuationPrompt(value),
		setShellType: (value) => capability.setShellType(value),
		setPromptTerminator: (value, lastLine) => capability.setPromptTerminator(value, lastLine),
		promptStart: () => capability.promptStart(),
		commandStart: (opts) => capability.commandStart(opts),
		commandExecuted: () => capability.commandExecuted(),
		commandFinished: (exitCode) => capability.commandFinished(exitCode),
		setCommandLine: (commandLine, trusted) => capability.setCommandLine(commandLine, trusted),
		setCwd: (cwd) => capability.setCwd(cwd),
		setHasRichCommandDetection: (value) => capability.setHasRichCommandDetection(value),
		setIsWindowsPty: (value) => capability.setIsWindowsPty(value),
		isRichCommandDetection: () => capability.isRichCommandDetection(),
		continuationStart: () => capability.continuationStart(),
		continuationEnd: () => capability.continuationEnd(),
		rightPromptStart: () => capability.rightPromptStart(),
		rightPromptEnd: () => capability.rightPromptEnd(),
		setIsCommandStorageDisabled: () => capability.setIsCommandStorageDisabled(),
		enterShellIntegrationMode(): void {
			oscMode = true;
		},
		dispose(): void {
			store.dispose();
		},
	};
}
