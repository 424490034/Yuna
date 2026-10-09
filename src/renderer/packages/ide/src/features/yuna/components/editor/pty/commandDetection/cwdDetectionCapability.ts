/**
 * cwdDetectionCapability：cwd 检测能力（上游 CwdDetectionCapability 1:1）。
 * 记录本会话出现过的 cwd 及访问频次（按最近访问排序），供会话内快速跳转。
 */

import { Emitter } from './localEmitter';

/** cwd 检测能力 */
export class CwdDetectionCapability {
	/** 当前 cwd */
	private _cwd = '';

	/** 当前 cwd 是否可信 */
	private _isTrusted = true;

	/** cwd → 访问频次（Map 迭代序即最近访问序） */
	private _cwds = new Map<string, number>();

	/** cwd 变化事件 */
	private readonly _onDidChangeCwd = new Emitter<string>();

	/** cwd 变化事件（对外只读） */
	readonly onDidChangeCwd = this._onDidChangeCwd.event;

	/** 本会话出现过的 cwd 列表（按最近访问排序） */
	get cwds(): string[] {
		return Array.from(this._cwds.keys());
	}

	/** 当前 cwd 是否可信 */
	get isTrusted(): boolean {
		return this._isTrusted;
	}

	/** 当前 cwd */
	getCwd(): string {
		return this._cwd;
	}

	/** 更新 cwd（值或可信度变化才发事件）；每次访问都重排到队尾 */
	updateCwd(cwd: string, isTrusted: boolean = true): void {
		const didChange = this._cwd !== cwd || this._isTrusted !== isTrusted;
		this._cwd = cwd;
		this._isTrusted = isTrusted;
		const count = this._cwds.get(this._cwd) || 0;
		this._cwds.delete(this._cwd);
		this._cwds.set(this._cwd, count + 1);
		if (didChange) {
			this._onDidChangeCwd.fire(cwd);
		}
	}

	/** 释放事件 */
	dispose(): void {
		this._onDidChangeCwd.dispose();
	}
}
