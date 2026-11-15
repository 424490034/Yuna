/** 系统通知信封：写给模型的系统事件标记，不应原样出现在用户可见文本中 */
const SYSTEM_NOTICE_ENVELOPE_PATTERN = /<system-notice>([\s\S]*?)<\/system-notice>/gi;

/** 折叠展示摘要的默认字符预算（超出截断，完整正文由展开态承载） */
const SYSTEM_NOTICE_SUMMARY_CHARS = 160;

/** 剥离系统通知信封：保留信封内正文，去掉模型指令包装标签 */
export function stripSystemNoticeEnvelope(text: string): string {
	return text.replace(/\r\n?/g, '\n').replace(SYSTEM_NOTICE_ENVELOPE_PATTERN, '$1').trim();
}

/** 空白压缩：多行/连续空白归一为单行空格，供标题行摘要使用 */
export function collapseNoticeWhitespace(text: string): string {
	return text.replace(/\s+/g, ' ').trim();
}

/** 生成单行摘要：空白压缩后按字符预算截断，保留开头有效信息 */
export function summarizeSystemNotice(
	text: string,
	maxChars: number = SYSTEM_NOTICE_SUMMARY_CHARS
): string {
	const collapsed = collapseNoticeWhitespace(stripSystemNoticeEnvelope(text));
	if (collapsed.length <= maxChars) {
		return collapsed;
	}
	return `${collapsed.slice(0, Math.max(0, maxChars - 1))}…`;
}
