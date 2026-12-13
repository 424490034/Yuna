/**
 * attachmentRefTextCore — 模型可见文本中的附件虚拟路径清理（洋葱圈 Core 层，纯函数）。
 *
 * 背景：composer 附件（图片/文件）以 `@虚拟相对路径` 形式写入用户消息 wire 文本
 * （如 `@.yuna/ide-attachments/<ts>-<uuid>-<name>.png`），但该路径是附件存储的**虚拟路径**，
 * 并非工作区真实文件——模型据此按工作区路径检索磁盘会失败（“附件目录不存在”）。
 * 图片附件在请求构造时已内联为多模态 image 内容，故文本中的路径 token 属冗余且具误导性，
 * 需从发往模型的副本中移除（不改落库/展示内容）。
 */

/**
 * 附件存储的虚拟相对路径前缀（非工作区真实文件）：
 * 与两个附件适配器一致——`.yuna/ide-attachments/`（IDE 附件）、`.yuna/attachments/`（legacy agent 附件）。
 * 这些路径仅用于附件目录寻址，模型按工作区路径检索必然失败，故不得作为工作区路径暴露。
 */
export const VIRTUAL_ATTACHMENT_PREFIXES = ['.yuna/ide-attachments/', '.yuna/attachments/'] as const;

/**
 * 判定相对路径是否为附件虚拟路径（非工作区真实文件）。
 * @param relPath 待判定的相对路径
 * @returns 命中任一附件前缀返回 true
 */
export function isVirtualAttachmentRef(relPath: string): boolean {
	return VIRTUAL_ATTACHMENT_PREFIXES.some((prefix) => relPath.startsWith(prefix));
}

/**
 * 单条附件引用在文本中的 token 形态：wire 写法 `@<relPath>`，补裸路径兜底。
 * @param relPath 附件相对路径
 * @returns 可匹配的 token 列表（长的在前，避免前缀误吃）
 */
function refTokensFor(relPath: string): string[] {
	return [`@${relPath}`, relPath];
}

/**
 * 从模型可见文本中移除已内联的附件图片路径 token。
 * - 仅移除传入的 relPath 对应 token（调用方只传已成功解析为图片内容的引用）；
 * - 移除后折叠 token 遗留的多余空白，避免出现空行/双空格。
 * @param text 用户消息文本（发往模型的副本）
 * @param relPaths 已成功内联为图片内容的附件相对路径
 * @returns 清理后的文本；无入参或无可移除项时原样返回
 */
export function stripInlineImageRefTokens(text: string, relPaths: readonly string[]): string {
	if (!text || relPaths.length === 0) {
		return text;
	}
	let out = text;
	for (const rel of relPaths) {
		if (!rel) {
			continue;
		}
		for (const token of refTokensFor(rel)) {
			out = out.split(token).join('');
		}
	}
	// info 折叠 token 两侧遗留的空白：行内多空格归一、行尾空格去除、整体去前导空白
	return out
		.split('\n')
		.map((line) => line.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+$/g, ''))
		.join('\n')
		.replace(/^\s+/, '');
}

/**
 * 从模型可见文本中移除已注入正文的粘贴附件引用 token（`#attachment:<name>`）。
 * 仅移除传入的 name 对应 token（调用方只传已成功注入全文的引用）；
 * 移除后折叠 token 遗留的多余空白（与 stripInlineImageRefTokens 同口径）。
 * @param text 用户消息文本（发往模型的副本）
 * @param names 已成功注入全文的粘贴附件名列表
 * @returns 清理后的文本；无入参或无可移除项时原样返回
 */
export function stripPasteRefTokens(text: string, names: readonly string[]): string {
	if (!text || names.length === 0) {
		return text;
	}
	let out = text;
	for (const name of names) {
		if (!name) {
			continue;
		}
		out = out.split(`#attachment:${name}`).join('');
	}
	return out
		.split('\n')
		.map((line) => line.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+$/g, ''))
		.join('\n')
		.replace(/^\s+/, '');
}

// ---------------------------------------------------------------------------
// blob 内容寻址引用协议（WS-AB）：会话内以 `blob://<sha256>` 引用替换 base64 内联，
// 持久化只携带引用，发送路径经 registry 还原为真实内容块。
// ---------------------------------------------------------------------------

/** blob 引用前缀（会话内引用写法 `blob://<sha256>`） */
export const BLOB_REF_PREFIX = 'blob://';

/** 合法内容哈希形状：恰好 64 位小写十六进制（sha256 摘要） */
export const BLOB_HASH_RE = /^[a-f0-9]{64}$/;

/**
 * 由内容哈希构造 blob 引用。
 * @param hash 64 位小写十六进制 sha256 摘要
 * @returns `blob://<hash>` 引用串
 */
export function makeBlobRef(hash: string): string {
	return `${BLOB_REF_PREFIX}${hash}`;
}

/**
 * 判定字符串是否为 blob 引用。
 * @param value 待判定字符串
 * @returns 以 blob:// 前缀开头返回 true
 */
export function isBlobRef(value: string): boolean {
	return value.startsWith(BLOB_REF_PREFIX);
}

/**
 * 从 blob 引用解析内容哈希（路径安全唯一收口）。
 * 非引用串或后缀非合法 64 位小写十六进制一律返回 null——
 * 下游以该值拼文件路径，非法后缀（如 `../`）将被拒绝，杜绝目录逃逸。
 * @param value 待解析字符串
 * @returns 64 位哈希；非法返回 null
 */
export function parseBlobRef(value: string): string | null {
	if (!isBlobRef(value)) {
		return null;
	}
	const hash = value.slice(BLOB_REF_PREFIX.length);
	return BLOB_HASH_RE.test(hash) ? hash : null;
}
