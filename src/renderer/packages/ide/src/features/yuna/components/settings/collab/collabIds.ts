/**
 * 协作角色标识的本地持久化：同一窗口重复打开设置页保持同一 host/guest 身份。
 */
import { readLocal, writeLocal } from '../../../utils/localStore';

/** host 标识本地存储键 */
export const COLLAB_HOST_ID_KEY = 'yuna:collab-host-id-v1';

/** guest 标识本地存储键 */
export const COLLAB_GUEST_ID_KEY = 'yuna:collab-guest-id-v1';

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
