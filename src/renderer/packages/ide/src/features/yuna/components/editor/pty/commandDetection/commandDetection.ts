/**
 * commandDetection：终端命令检测能力的对外工厂。
 * 装配能力本体（commandDetectionCapability）与本地驱动（localCommandDriver），
 * 把终端事件接入驱动并暴露查询与配置接口；每个终端实例一份，随终端释放。
 */

import type { Terminal } from '@xterm/xterm';
import { DisposableStore, type IDisposable } from './localEmitter';
import {
	createCommandDetectionCapability,
	type CreateCommandDetectionOptions,
} from './commandDetectionCapability';
import { createLocalCommandDriver } from './localCommandDriver';
import type { ITerminalCommand } from './terminalCommand';
import type { TerminalCommandSnapshot } from './types';

/** 命令检测能力句柄 */
export interface TerminalCommandDetection extends IDisposable {
	/** 已完成命令（按完成顺序） */
	readonly commands: readonly ITerminalCommand[];
	/** 按缓冲区绝对行号取已完成命令；无归属命令返回 undefined */
	getCommandForLine(line: number): ITerminalCommand | undefined;
	/** 按缓冲区绝对行号组装命令快照（含进行中命令）；无归属命令返回 undefined */
	getSnapshotForLine(line: number): TerminalCommandSnapshot | undefined;
	/** 设置续行提示符（多行命令拼接用） */
	setContinuationPrompt(value: string): void;
	/** 设置 shell 类型（仅 fish 影响换行拼接） */
	setShellType(value: string | undefined): void;
	/** 设置提示符终结符（动态提示符识别用） */
	setPromptTerminator(value: string | undefined): void;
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

	store.add(capability);
	store.add(driver);
	store.add(terminal.onData((data) => driver.handleData(data)));
	store.add(terminal.onWriteParsed(() => driver.handleWriteParsed()));
	store.add(terminal.onCursorMove(() => driver.handleCursorMove()));
	store.add(terminal.onResize((e) => driver.handleResize({ cols: e.cols, rows: e.rows })));
	store.add(
		// info 不覆盖 xterm 默认行为，仅旁路监听清屏序列
		terminal.parser.registerCsiHandler({ final: 'J' }, (params) => {
			driver.handleEraseInDisplay(params);
			return false;
		}),
	);

	return {
		commands: capability.commands,
		getCommandForLine: (line) => capability.getCommandForLine(line),
		getSnapshotForLine: (line) => capability.getSnapshotForLine(line),
		setContinuationPrompt: (value) => capability.setContinuationPrompt(value),
		setShellType: (value) => capability.setShellType(value),
		setPromptTerminator: (value) => capability.setPromptTerminator(value),
		dispose(): void {
			store.dispose();
		},
	};
}
