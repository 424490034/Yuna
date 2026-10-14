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
