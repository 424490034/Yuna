/**
 * preferencesClient — 渲染层通用偏好后端客户端（/ide/preferences/rpc）。
 *
 * 仅使用 fetch + 预加载桥接读取端口，避免把 axios/antd 依赖带入启动早期水合路径。
 */
import { StoreStorageKey } from '../../../consts/storage';
import { waitBackendReady } from '../../../utils/backendReady';

/** 预加载桥接最小形状 */
type ElectronBridgeShape = {
	ipcRenderer?: unknown;
	store?: { get: (key: string) => unknown };
};

/** 读取预加载桥接 */
function getElectronBridge(): ElectronBridgeShape | undefined {
	if (typeof window === 'undefined') {
		return undefined;
	}
	return (window as unknown as { electron?: ElectronBridgeShape }).electron;
}

/** 判定是否 Electron 运行环境（浏览器 mock 模式无后端偏好） */
export function hasPreferencesBackend(): boolean {
	return Boolean(getElectronBridge()?.ipcRenderer);
}

/** 读取本地后端端口（与 setupAxios 同来源，避免引入其依赖） */
function getServePort(): number {
	const portUnknown = getElectronBridge()?.store?.get(StoreStorageKey.LocalServePort);
	const port = typeof portUnknown === 'number' ? portUnknown : NaN;
	if (!Number.isNaN(port) && port > 0) {
		return port;
	}
	const env = (process.env.NODE_ENV ?? 'production').toLowerCase();
	return env === 'development' ? 13114 : 14520;
}

/** RPC 响应形状 */
type PreferencesRpcResponse = {
	ok?: boolean;
	error?: string;
	values?: unknown;
};

/** 统一 RPC 请求 */
async function postPreferencesRpc(
	body: Record<string, unknown>,
	keepalive = false,
): Promise<PreferencesRpcResponse> {
	if (!hasPreferencesBackend()) {
		return { ok: true, values: {} };
	}
	await waitBackendReady(5000);
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 10000);
	try {
		const response = await fetch(`http://localhost:${getServePort()}/api/ide/preferences/rpc`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
			keepalive,
			signal: controller.signal,
		});
		if (!response.ok) {
			throw new Error(`preferences-rpc-http-${response.status}`);
		}
		const payload = (await response.json()) as PreferencesRpcResponse;
		if (payload.ok === false) {
			throw new Error(payload.error || 'preferences-rpc-failed');
		}
		return payload;
	} finally {
		clearTimeout(timer);
	}
}

/** 读取全部偏好快照 */
export async function fetchPreferencesSnapshot(): Promise<Record<string, unknown>> {
	const payload = await postPreferencesRpc({ action: 'snapshot' });
	const values = payload.values;
	return values && typeof values === 'object' && !Array.isArray(values)
		? (values as Record<string, unknown>)
		: {};
}

/** 合并写入偏好 */
export async function pushPreferences(
	values: Record<string, unknown>,
	keepalive = false,
): Promise<void> {
	await postPreferencesRpc({ action: 'set', values }, keepalive);
}

/** 删除偏好键 */
export async function removePreferences(keys: readonly string[], keepalive = false): Promise<void> {
	await postPreferencesRpc({ action: 'remove', keys: [...keys] }, keepalive);
}
