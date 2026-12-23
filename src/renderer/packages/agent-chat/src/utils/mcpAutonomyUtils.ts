/**
 * MCP 自主安装白名单文本工具
 * 负责多行文本与白名单数组之间的转换，保存前统一去空白、去空项、去重
 */

/** 多行文本解析为白名单数组：去除首尾空白、忽略空行、按首次出现去重 */
export function parseWhitelistText(text: string): string[] {
	const result: string[] = [];
	const seen = new Set<string>();
	for (const line of text.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed || seen.has(trimmed)) {
			continue;
		}
		seen.add(trimmed);
		result.push(trimmed);
	}
	return result;
}

/** 白名单数组格式化为多行文本（加载与保存后回填） */
export function formatWhitelistText(entries: readonly string[]): string {
	return entries.join('\n');
}
