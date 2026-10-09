/**
 * promptTypeDetectionCapability：提示符类型检测能力（上游 PromptTypeDetectionCapability 1:1）。
 * 由 P;PromptType= 上报驱动，记录 starship / oh-my-posh / p10k 等提示符类型。
 */

import { Emitter } from './localEmitter';

/** 提示符类型检测能力 */
export class PromptTypeDetectionCapability {
	/** 当前提示符类型 */
	private _promptType: string | undefined;

	/** 类型变化事件 */
	private readonly _onPromptTypeChanged = new Emitter<string | undefined>();

	/** 类型变化事件（对外只读） */
	readonly onPromptTypeChanged = this._onPromptTypeChanged.event;

	/** 当前提示符类型 */
	get promptType(): string | undefined {
		return this._promptType;
	}

	/** 设置提示符类型并发事件 */
	setPromptType(value: string): void {
		this._promptType = value;
		this._onPromptTypeChanged.fire(value);
	}

	/** 释放事件 */
	dispose(): void {
		this._onPromptTypeChanged.dispose();
	}
}
