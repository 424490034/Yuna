/**
 * shellEnvDetectionCapability：shell 环境检测能力（上游 ShellEnvDetectionCapability 1:1）。
 * 支持整包 JSON 上报与单项事务式上报，合并后对外发完整快照。
 */

import { Emitter } from './localEmitter';

/** 单次环境快照 */
export interface TerminalShellIntegrationEnvironment {
	/** 变量键值表 */
	value: Record<string, string>;
	/** 是否可信（nonce 校验通过） */
	isTrusted: boolean;
}

/** 单项事务环境 */
interface IShellEnv {
	value: Map<string, string>;
	isTrusted: boolean;
}

/** 判断两个对象浅相等（上游 equals：键集合与值逐一相等） */
function shallowEquals(a: Record<string, string | undefined>, b: Record<string, string | undefined>): boolean {
	const aKeys = Object.keys(a);
	const bKeys = Object.keys(b);
	if (aKeys.length !== bKeys.length) {
		return false;
	}
	for (const key of aKeys) {
		if (a[key] !== b[key]) {
			return false;
		}
	}
	return true;
}

/** 判断两个 Map 键值完全一致（顺序无关） */
function mapsEqual(a: Map<string, string>, b: Map<string, string>): boolean {
	if (a.size !== b.size) {
		return false;
	}
	for (const [key, value] of a) {
		if (b.get(key) !== value) {
			return false;
		}
	}
	return true;
}

/** shell 环境检测能力 */
export class ShellEnvDetectionCapability {
	/** 当前环境 */
	private _env: IShellEnv = { value: new Map(), isTrusted: true };

	/** 单项事务暂存 */
	private _pendingEnv: IShellEnv | undefined;

	/** 环境变化事件 */
	private readonly _onDidChangeEnv = new Emitter<TerminalShellIntegrationEnvironment>();

	/** 环境变化事件（对外只读） */
	readonly onDidChangeEnv = this._onDidChangeEnv.event;

	/** 当前环境快照 */
	get env(): TerminalShellIntegrationEnvironment {
		return this._createStateObject();
	}

	/** 整包上报（EnvJson）：与现值一致时跳过 */
	setEnvironment(env: Record<string, string | undefined>, isTrusted: boolean): void {
		if (shallowEquals(this.env.value, env)) {
			return;
		}
		this._env.value.clear();
		for (const [key, value] of Object.entries(env)) {
			if (value !== undefined) {
				this._env.value.set(key, value);
			}
		}
		this._env.isTrusted = isTrusted;
		this._fireEnvChange();
	}

	/** 单项上报开始（EnvSingleStart；clear=1 时清空暂存重建，否则从现值复制） */
	startEnvironmentSingleVar(clear: boolean, isTrusted: boolean): void {
		if (clear) {
			this._pendingEnv = { value: new Map(), isTrusted };
		} else {
			this._pendingEnv = {
				value: new Map(this._env.value),
				isTrusted: this._env.isTrusted && isTrusted,
			};
		}
	}

	/** 单项写入（EnvSingleEntry；须在 start 之后） */
	setEnvironmentSingleVar(key: string, value: string | undefined, isTrusted: boolean): void {
		if (!this._pendingEnv) {
			return;
		}
		if (key !== undefined && value !== undefined) {
			this._pendingEnv.value.set(key, value);
			this._pendingEnv.isTrusted &&= isTrusted;
		}
	}

	/** 单项删除（EnvSingleDelete；须在 start 之后） */
	deleteEnvironmentSingleVar(key: string, value: string | undefined, isTrusted: boolean): void {
		if (!this._pendingEnv) {
			return;
		}
		if (key !== undefined && value !== undefined) {
			this._pendingEnv.value.delete(key);
			this._pendingEnv.isTrusted &&= isTrusted;
		}
	}

	/** 单项上报结束（EnvSingleEnd）：与现值不一致才切换并发事件 */
	endEnvironmentSingleVar(isTrusted: boolean): void {
		if (!this._pendingEnv) {
			return;
		}
		this._pendingEnv.isTrusted &&= isTrusted;
		const envDiffers = !mapsEqual(this._env.value, this._pendingEnv.value);
		if (envDiffers) {
			this._env = this._pendingEnv;
			this._fireEnvChange();
		}
		this._pendingEnv = undefined;
	}

	/** 发环境变化事件 */
	private _fireEnvChange(): void {
		this._onDidChangeEnv.fire(this._createStateObject());
	}

	/** 生成对外状态对象 */
	private _createStateObject(): TerminalShellIntegrationEnvironment {
		return {
			value: Object.fromEntries(this._env.value),
			isTrusted: this._env.isTrusted,
		};
	}

	/** 释放事件 */
	dispose(): void {
		this._onDidChangeEnv.dispose();
	}
}
