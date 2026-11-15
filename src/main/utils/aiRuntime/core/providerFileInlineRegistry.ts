/**
 * providerFileInlineRegistry — 远端图片引用到内联 base64 的进程内映射。
 *
 * 出站图片被改写为远端引用（URL / provider 文件占位 URL）时登记原始内联内容，
 * provider 明确拒绝远端引用时据此精确还原本轮引用；映射有界（最多 64 条），
 * 不落盘、不跨进程，避免内联大图长期驻留磁盘。
 */

/** 内联图片（还原远端引用所需的最少信息） */
export interface ProviderInlineImage {
	/** 规范化 data URL（data:<mime>;base64,<payload>） */
	dataUrl: string;
	/** 图片 MIME */
	mimeType: string;
	/** base64 正文（不含 data URL 前缀） */
	base64: string;
}

/** 进程内映射容量上限 */
const MAX_INLINE_ENTRIES = 64;

/** 引用文本到内联图片的映射（插入顺序即 LRU 顺序） */
const inlineByReference = new Map<string, ProviderInlineImage>();

/**
 * 登记一条远端引用对应的内联图片。
 * @param reference 请求体中实际出现的引用文本（URL 或占位 URL）
 * @param image 原始内联图片
 */
export function registerProviderInlineReference(
	reference: string,
	image: ProviderInlineImage,
): void {
	const key = reference.trim();
	if (!key || !image.base64) {
		return;
	}
	inlineByReference.delete(key);
	inlineByReference.set(key, image);
	while (inlineByReference.size > MAX_INLINE_ENTRIES) {
		const oldest = inlineByReference.keys().next();
		if (oldest.done) {
			break;
		}
		inlineByReference.delete(oldest.value);
	}
}

/**
 * 查询引用文本对应的内联图片（命中后刷新 LRU 顺序）。
 * @param reference 引用文本
 * @returns 内联图片；未登记返回 undefined
 */
export function lookupProviderInlineReference(
	reference: string,
): ProviderInlineImage | undefined {
	if (!reference) {
		return undefined;
	}
	const entry = inlineByReference.get(reference);
	if (!entry) {
		return undefined;
	}
	inlineByReference.delete(reference);
	inlineByReference.set(reference, entry);
	return entry;
}

/** 当前是否有已登记的远端引用 */
export function hasProviderInlineReferences(): boolean {
	return inlineByReference.size > 0;
}

/**
 * 判断文本中是否出现已登记的远端引用（用于避免无图请求进入解析）。
 * @param text 请求体文本
 * @returns 命中任一登记引用返回 true
 */
export function textContainsProviderInlineReference(text: string): boolean {
	if (inlineByReference.size === 0) {
		return false;
	}
	for (const reference of inlineByReference.keys()) {
		if (reference && text.includes(reference)) {
			return true;
		}
	}
	return false;
}

/** 清空进程内映射（测试与配置清理使用） */
export function clearProviderInlineReferences(): void {
	inlineByReference.clear();
}
