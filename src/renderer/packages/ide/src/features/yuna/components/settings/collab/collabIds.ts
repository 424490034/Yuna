/**
 * 协作角色标识的本地持久化：同一窗口重复打开设置页保持同一 host/guest 身份。
 */
import { readLocal, writeLocal } from '../../../utils/localStore';

/** host 标识本地存储键 */
export const COLLAB_HOST_ID_KEY = 'yuna:collab-host-id-v1';

/** guest 标识本地存储键 */
export const COLLAB_GUEST_ID_KEY = 'yuna:collab-guest-id-v1';

/** host 连接令牌会话存储键 */
export const COLLAB_HOST_TOKEN_KEY = 'yuna:collab-host-token-v1';

/** guest 连接令牌会话存储键 */
export const COLLAB_GUEST_TOKEN_KEY = 'yuna:collab-guest-token-v1';

/** 读取连接令牌（仅当前窗口会话） */
export function readCollabToken(key: string): string {
	try {
		return sessionStorage.getItem(key) ?? '';
	} catch {
		return '';
	}
}

/** 写入连接令牌（仅当前窗口会话） */
export function writeCollabToken(key: string, token: string): void {
	try {
		if (token) {
			sessionStorage.setItem(key, token);
		} else {
			sessionStorage.removeItem(key);
		}
	} catch {
		// 存储不可用时仅保留内存状态
	}
}

/** 读取或创建稳定的本地角色标识 */
export function ensureCollabId(key: string): string {
	const existing = readLocal<string>(key);
	if (existing) {
		return existing;
	}
	const id =
		typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
			? crypto.randomUUID()
			: `collab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
	writeLocal(key, id);
	return id;
}
