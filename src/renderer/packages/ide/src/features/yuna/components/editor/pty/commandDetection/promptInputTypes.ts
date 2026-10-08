/**
 * promptInputTypes：提示符输入模型的状态与快照类型。
 * 从模型实现中抽出，供模型与调用方共享。
 */

/** 提示符输入状态 */
export enum PromptInputState {
	/** 未知：尚未识别到命令起始 */
	Unknown = 0,
	/** 输入中 */
	Input = 1,
	/** 执行中 */
	Execute = 2,
}

/** 提示符输入状态快照 */
export interface PromptInputModelState {
	/** 完整输入（含 ghost text） */
	readonly value: string;
	/** 光标前的输入（不含 ghost text） */
	readonly prefix: string;
	/** 光标后的输入（不含 ghost text） */
	readonly suffix: string;
	/** 光标在 value 中的索引 */
	readonly cursorIndex: number;
	/** ghost text 起始索引；-1 表示无 */
	readonly ghostTextIndex: number;
}
