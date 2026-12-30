/**
 * nodeServer（IDE 宿主）HTTP RPC 客户端：仅用于 Super Agent 页面直接调宿主接口。
 *
 * nodeServer 的成功响应有两种历史形状：{ success: true, data } 与直接返回业务对象
 * （业务对象常用 ok 表示成功或失败）。这里统一解包并抛出可直接展示的错误，
 * 避免各调用点各自猜信封、把成功的 200 当失败。
 */
import { OSA_BASE } from './store';
import { t } from './i18n';

/** nodeServer RPC 失败：code 保留业务错误码，message 可直接展示 */
export class IdeRpcError extends Error {
	/** 业务错误码（没有时为空） */
	readonly code: string | undefined;

	constructor(message: string, code?: string) {
		super(message);
		this.name = 'IdeRpcError';
		this.code = code;
	}
}

/** 从 nodeServer 响应体里取可展示的错误文本与业务码 */
export function readIdeRpcError(data: unknown): { message: string; code?: string } {
	if (!data || typeof data !== 'object') {
		return { message: '' };
	}
	const record = data as Record<string, unknown>;
	const rawError = record.error;
	const errorText = typeof rawError === 'string' ? rawError : '';
	const rawMessage = record.message ?? record.detail;
	const message = (typeof rawMessage === 'string' && rawMessage) || errorText;
	const code = (typeof record.code === 'string' && record.code) || errorText || undefined;
	return { message, code };
}

/** 解包 nodeServer 成功响应：{success,data} → data，ok:false → 抛错，其余原样返回 */
export function unwrapIdeRpc<T>(data: unknown): T {
	if (!data || typeof data !== 'object') {
		throw new IdeRpcError(t('通信失败，请重试'));
	}
	const record = data as Record<string, unknown>;
	if (record.success === true) {
		return record.data as T;
	}
	// 用户取消选择（ok:false + canceled:true）不是错误：返回原记录，由调用方按取消处理
	if (record.success === false || (record.ok === false && record.canceled !== true)) {
		const error = readIdeRpcError(record);
		throw new IdeRpcError(error.message || t('请求失败'), error.code);
	}
	return record as T;
}

/** 向 nodeServer 发一次 JSON POST 并返回解包后的业务数据（路径以 /api 开头，不走 /osa 反代） */
export async function postIde<T>(path: string, body: unknown = {}): Promise<T> {
	const response = await fetch(OSA_BASE() + path, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body),
	});
	const data: unknown = await response.json().catch(() => null);
	if (!response.ok) {
		const error = readIdeRpcError(data);
		throw new IdeRpcError(
			error.message || t('请求失败（{status}）', { status: response.status }),
			error.code,
		);
	}
	return unwrapIdeRpc<T>(data);
}
