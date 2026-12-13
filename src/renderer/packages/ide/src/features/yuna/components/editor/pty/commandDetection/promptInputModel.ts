/**
 * promptInputModel：提示符输入模型。
 * 基于终端缓冲区分析，推测「当前正在输入的命令行」。
 * 推测不保证 100% 准确，但多数场景可给出最佳猜测；
 * 生命周期由本地驱动合成。
 */

import type { IMarker, Terminal } from '@xterm/xterm';
import { Emitter, DisposableStore, type IDisposable } from './localEmitter';
import { deriveCommandLine } from './promptInputDerive';
import { buildPromptState, formatPromptCombinedString } from './promptInputFormatting';
import type { CommandLifecycle } from './types';
import { PromptInputState, type PromptInputModelState } from './promptInputTypes';

export { PromptInputState } from './promptInputTypes';
export type { PromptInputModelState } from './promptInputTypes';

/** 提示符输入模型：订阅终端事件，实时推导命令行文本 */
export class PromptInputModel implements IDisposable {
	/** 可释放集合 */
	private readonly store = new DisposableStore();

	/** 当前状态 */
	private state = PromptInputState.Unknown;

	/** 命令起始行标记 */
	private commandStartMarker: IMarker | undefined;

	/** 命令起始列 */
	private commandStartX = 0;

	/** 最近一次提示符整行文本（用于校正命令起始列） */
	private lastPromptLine: string | undefined;

	/** 续行提示符 */
	private continuationPrompt: string | undefined;

	/** shell 类型（仅区分 fish） */
	private shellType: string | undefined;

	/** 最近一次用户输入 */
	private lastUserInput = '';

	/** 当前命令行文本 */
	private valueText = '';

	/** 光标索引 */
	private cursorIndexValue = 0;

	/** ghost text 起始索引 */
	private ghostTextIndexValue = -1;

	/** 输入变化事件 */
	private readonly changeEmitter = new Emitter<PromptInputModelState>();

	/** 输入变化事件（对外只读；上游 PromptInputModel.onDidChangePromptInput） */
	readonly onDidChangePromptInput = this.changeEmitter.event;

	constructor(
		private readonly xterm: Terminal,
		lifecycle: CommandLifecycle,
	) {
		// info 光标移动 / 用户输入 / 写入解析完成均触发同步
		this.store.add(this.xterm.onCursorMove(() => this.sync()));
		this.store.add(this.xterm.onData((e) => this.handleUserInput(e)));
		this.store.add(this.xterm.onData(() => this.sync()));
		this.store.add(this.xterm.onWriteParsed(() => this.sync()));

		this.store.add(lifecycle.onCommandStart((e) => this.handleCommandStart(e.marker)));
		this.store.add(lifecycle.onCommandStartChanged(() => this.handleCommandStartChanged()));
		this.store.add(lifecycle.onCommandExecuted(() => this.handleCommandExecuted()));
		this.store.add(lifecycle.onCommandFinished(() => this.handleCommandFinished()));
	}

	/** 释放全部订阅 */
	dispose(): void {
		this.store.dispose();
		this.changeEmitter.dispose();
	}

	/** 当前状态 */
	get stateValue(): PromptInputState {
		return this.state;
	}

	/** 当前命令行文本 */
	get value(): string {
		return this.valueText;
	}

	/** 光标索引 */
	get cursorIndex(): number {
		return this.cursorIndexValue;
	}

	/** ghost text 起始索引 */
	get ghostTextIndex(): number {
		return this.ghostTextIndexValue;
	}

	/** 设置 shell 类型（仅 fish 影响换行拼接） */
	setShellType(shellType: string | undefined): void {
		this.shellType = shellType;
	}

	/** 设置续行提示符并触发同步 */
	setContinuationPrompt(value: string): void {
		this.continuationPrompt = value;
		this.sync();
	}

	/** 设置最近一次提示符整行文本并触发同步（校正命令起始列） */
	setLastPromptLine(value: string): void {
		this.lastPromptLine = value;
		this.sync();
	}

	/** 由 shell 显式上报命令行时直接采用（可信度高） */
	setConfidentCommandLine(value: string): void {
		if (this.valueText !== value) {
			this.valueText = value;
			this.cursorIndexValue = -1;
			this.ghostTextIndexValue = -1;
			this.changeEmitter.fire(this.createStateObject());
		}
	}

	/** 生成用户可读串：`|` 为光标，`[` `]` 包裹 ghost text */
	getCombinedString(emptyStringWhenEmpty?: boolean): string {
		return formatPromptCombinedString(
			this.valueText,
			this.cursorIndexValue,
			this.ghostTextIndexValue,
			!!emptyStringWhenEmpty,
		);
	}

	/** 命令起始：记录起始标记与列，进入输入态 */
	handleCommandStart(marker: IMarker | undefined): void {
		if (this.state === PromptInputState.Input) {
			return;
		}
		this.state = PromptInputState.Input;
		this.commandStartMarker = marker;
		this.commandStartX = this.xterm.buffer.active.cursorX;
		this.valueText = '';
		this.cursorIndexValue = 0;
		this.changeEmitter.fire(this.createStateObject());

		if (this.lastPromptLine && marker && this.commandStartX !== this.lastPromptLine.length) {
			const line = this.xterm.buffer.active.getLine(marker.line);
			if (line?.translateToString(true).startsWith(this.lastPromptLine)) {
				this.commandStartX = this.lastPromptLine.length;
				this.sync();
			}
		}
	}

	/** 命令起始列变化 */
	handleCommandStartChanged(): void {
		if (this.state !== PromptInputState.Input) {
			return;
		}
		this.commandStartX = this.xterm.buffer.active.cursorX;
		this.changeEmitter.fire(this.createStateObject());
		this.sync();
	}

	/** 命令执行：清除 ghost text，进入执行态 */
	handleCommandExecuted(): void {
		if (this.state === PromptInputState.Execute) {
			return;
		}
		this.cursorIndexValue = -1;
		if (this.ghostTextIndexValue !== -1) {
			this.valueText = this.valueText.substring(0, this.ghostTextIndexValue);
			this.ghostTextIndexValue = -1;
		}
		if (this.lastUserInput === '\u0003') {
			this.lastUserInput = '';
		}
		this.state = PromptInputState.Execute;
		this.changeEmitter.fire(this.createStateObject());
	}

	/** 命令结束：清空当前输入，准备下一条命令 */
	handleCommandFinished(): void {
		this.valueText = '';
		this.changeEmitter.fire(this.createStateObject());
	}

	/** 同步入口：非输入态或命令起始列缺失直接跳过 */
	sync(): void {
		if (this.state !== PromptInputState.Input || this.commandStartMarker === undefined) {
			return;
		}
		try {
			this.doSync();
		} catch {
			/* 同步失败不影响终端主流程 */
		}
	}

	/** 记录最近一次用户输入 */
	private handleUserInput(e: string): void {
		this.lastUserInput = e;
	}

	/** 依据缓冲区推导命令行文本、光标索引与 ghost text */
	private doSync(): void {
		const derived = deriveCommandLine({
			buffer: this.xterm.buffer.active,
			rows: this.xterm.rows,
			commandStartMarkerLine: this.commandStartMarker?.line ?? 0,
			commandStartX: this.commandStartX,
			continuationPrompt: this.continuationPrompt,
			shellType: this.shellType,
			previousValue: this.valueText,
			previousCursorIndex: this.cursorIndexValue,
			lastUserInput: this.lastUserInput,
		});
		if (!derived) {
			return;
		}
		// info 输入序列已消费，避免下次同步重复应用
		this.lastUserInput = '';
		if (
			this.valueText !== derived.value ||
			this.cursorIndexValue !== derived.cursorIndex ||
			this.ghostTextIndexValue !== derived.ghostTextIndex
		) {
			this.valueText = derived.value;
			this.cursorIndexValue = derived.cursorIndex;
			this.ghostTextIndexValue = derived.ghostTextIndex;
			this.changeEmitter.fire(this.createStateObject());
		}
	}

	/** 构造状态快照 */
	private createStateObject(): PromptInputModelState {
		return buildPromptState(this.valueText, this.cursorIndexValue, this.ghostTextIndexValue);
	}
}
