/**
 * preferencesRpc — IDE 通用偏好键值 RPC（/ide/preferences/rpc）。
 *
 * - snapshot：返回全部偏好（渲染层启动水合）
 * - set：合并写入并广播到全部 IDE 窗口
 * - remove：删除指定键并广播
 */
import type { LogicFuncProps } from '../../router';
import { broadcastToYunaWindows } from '../../../routerWin/ide/yunaAppWindow';
import {
	readPreferences,
	removePreferences,
	writePreferences,
} from './preferencesStoreCore';

/** 偏好变更广播通道（渲染层同步内存缓存用） */
export const PREFERENCES_CHANGED_CHANNEL = 'yuna-shell:preferencesChanged';

/** 单键名长度上限 */
const MAX_KEY_LENGTH = 200;

/** 单次写入载荷上限（字符数，防止异常数据拖垮 electron-store） */
const MAX_SET_PAYLOAD_CHARS = 4 * 1024 * 1024;

/** RPC 请求形状 */
export type IdePreferencesRpcReq = {
	action?: string;
	values?: unknown;
	keys?: unknown;
};

/** RPC 响应形状 */
export type IdePreferencesRpcResp = {
	ok: boolean;
	error?: string;
	values?: Record<string, unknown>;
};

type Props = LogicFuncProps<IdePreferencesRpcReq, IdePreferencesRpcResp>;

/** 收窄为普通记录对象 */
function asRecord(value: unknown): Record<string, unknown> | null {
	return value && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}

/** 危险键名（防原型污染） */
const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

/** 校验写入值：键名合法且值可 JSON 序列化 */
function sanitizeValues(raw: Record<string, unknown>): Record<string, unknown> | null {
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(raw)) {
		if (!key || key.length > MAX_KEY_LENGTH || FORBIDDEN_KEYS.has(key)) {
			return null;
		}
		try {
			JSON.stringify(value);
		} catch {
			return null;
		}
		out[key] = value;
	}
	try {
		if (JSON.stringify(out).length > MAX_SET_PAYLOAD_CHARS) {
			return null;
		}
	} catch {
		return null;
	}
	return out;
}

/** 广播偏好变更 */
function broadcastPreferences(payload: {
	values?: Record<string, unknown>;
	removed?: string[];
}): void {
	broadcastToYunaWindows(PREFERENCES_CHANGED_CHANNEL, payload);
}

/** /ide/preferences/rpc 入口 */
export default async function (props: Props): Promise<IdePreferencesRpcResp> {
	const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
	const action = typeof body.action === 'string' ? body.action : '';

	if (action === 'snapshot') {
		return { ok: true, values: readPreferences() };
	}

	if (action === 'set') {
		const raw = asRecord(body.values);
		if (!raw) {
			return { ok: false, error: 'invalid-values' };
		}
		const values = sanitizeValues(raw);
		if (!values) {
			return { ok: false, error: 'invalid-values' };
		}
		writePreferences(values);
		broadcastPreferences({ values });
		return { ok: true };
	}

	if (action === 'remove') {
		if (!Array.isArray(body.keys)) {
			return { ok: false, error: 'invalid-keys' };
		}
		const keys = body.keys.filter(
			(key): key is string => typeof key === 'string' && key.length > 0 && key.length <= MAX_KEY_LENGTH,
		);
		if (keys.length === 0) {
			return { ok: false, error: 'invalid-keys' };
		}
		removePreferences(keys);
		broadcastPreferences({ removed: keys });
		return { ok: true };
	}

	return { ok: false, error: 'invalid-action' };
}
