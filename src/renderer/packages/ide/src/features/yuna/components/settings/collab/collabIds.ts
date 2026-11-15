/**
 * 协作角色标识：角色 id 本地持久化，连接令牌仅当前窗口内存持有。
 * 令牌不落任何持久存储，窗口内 XSS 无法从 sessionStorage 直接读取；
 * 刷新或重开窗口后令牌失效，由用户重新创建/加入房间获取新令牌。
 */
import { readLocal, writeLocal } from '../../../utils/localStore';

/** host 标识本地存储键 */
export const COLLAB_HOST_ID_KEY = 'yuna:collab-host-id-v1';

/** guest 标识本地存储键 */
export const COLLAB_GUEST_ID_KEY = 'yuna:collab-guest-id-v1';

/** host 连接令牌内存键 */
export const COLLAB_HOST_TOKEN_KEY = 'yuna:collab-host-token-v1';

/** guest 连接令牌内存键 */
export const COLLAB_GUEST_TOKEN_KEY = 'yuna:collab-guest-token-v1';

/** 当前窗口内存中的连接令牌（刷新/重开窗口即清空） */
const collabTokens = new Map<string, string>();

/** 读取连接令牌（仅当前窗口内存） */
export function readCollabToken(key: string): string {
	return collabTokens.get(key) ?? '';
}

/** 写入连接令牌（仅当前窗口内存，空值表示清除） */
export function writeCollabToken(key: string, token: string): void {
	if (token) {
		collabTokens.set(key, token);
		return;
	}
	collabTokens.delete(key);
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
