/**
 * providerRemoteReferenceSupport — provider 是否拒绝远端图片引用的进程内标记。
 *
 * provider 明确拒绝远端引用（URL / file_id）且内联重发成功后登记标记，
 * 后续同一 provider 直接跳过图片外链改写，避免每轮重复触发回退；
 * 标记有界（最多 64 条），重启后自然失效。
 */

/** 标记容量上限 */
const MAX_UNSUPPORTED_ENTRIES = 64;

/** provider 键到登记时刻的映射（插入顺序即 LRU 顺序） */
const unsupportedByProvider = new Map<string, number>();

/** 读取端点主机（非法端点返回空串） */
function endpointHost(endpoint: string): string {
	try {
		return new URL(endpoint).hostname.toLowerCase();
	} catch {
		return '';
	}
}

/**
 * 构造 provider 身份键。
 * 优先使用端点主机：运行时（配置基址）与请求层（实际请求 URL）主机一致，
 * 避免基址与请求路径差异造成标记失效；端点非法时回落厂商标识。
 * @param vendorId 厂商标识
 * @param endpoint 端点基址或请求 URL
 * @returns 稳定的 provider 身份键
 */
export function providerRemoteReferenceKey(
	vendorId: string,
	endpoint: string,
): string {
	const host = endpointHost(endpoint);
	if (host) {
		return host;
	}
	return vendorId.trim().toLowerCase() || endpoint.trim().toLowerCase();
}

/**
 * 判断 provider 是否已被标记为不支持远端图片引用。
 * @param key provider 身份键
 * @returns 已标记返回 true
 */
export function isProviderRemoteReferenceUnsupported(key: string): boolean {
	return Boolean(key) && unsupportedByProvider.has(key);
}

/**
 * 登记 provider 不支持远端图片引用。
 * @param key provider 身份键
 */
export function markProviderRemoteReferenceUnsupported(key: string): void {
	if (!key) {
		return;
	}
	unsupportedByProvider.delete(key);
	unsupportedByProvider.set(key, Date.now());
	while (unsupportedByProvider.size > MAX_UNSUPPORTED_ENTRIES) {
		const oldest = unsupportedByProvider.keys().next();
		if (oldest.done) {
			break;
		}
		unsupportedByProvider.delete(oldest.value);
	}
}

/**
 * 清除不支持标记。
 * @param key 指定 provider 键；缺省清除全部
 * @returns 实际清除的条数
 */
export function clearProviderRemoteReferenceUnsupported(key?: string): number {
	if (key) {
		return unsupportedByProvider.delete(key) ? 1 : 0;
	}
	const count = unsupportedByProvider.size;
	unsupportedByProvider.clear();
	return count;
}

/** 列出当前已标记的 provider 身份键 */
export function listProviderRemoteReferenceUnsupported(): string[] {
	return [...unsupportedByProvider.keys()];
}
