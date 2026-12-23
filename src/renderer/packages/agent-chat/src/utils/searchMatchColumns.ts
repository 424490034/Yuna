/**
 * 搜索结果匹配列换算：ripgrep 的匹配区间是「行内字节偏移」（submatch.start/end），
 * Monaco 的列是 1-based UTF-16 码元。多字节字符（中文等）需按 UTF-8 解码前缀后取长度，
 * 否则选中列会错位（英文与多字节混排时尤其明显）。
 */

/**
 * 将行内字节偏移换算为 Monaco 列（1-based UTF-16 码元）。
 *
 * @param lineText 该行文本（rg 的 preview，已去除行尾换行）
 * @param byteOffset 行内字节偏移（0-based）
 * @returns Monaco 列（1-based）；偏移非法时回落 1
 */
export function byteOffsetToColumn(lineText: string, byteOffset: number): number {
	if (!Number.isFinite(byteOffset) || byteOffset <= 0) {
		return 1;
	}
	try {
		const bytes = new TextEncoder().encode(lineText);
		if (byteOffset >= bytes.length) {
			return lineText.length + 1;
		}
		return new TextDecoder().decode(bytes.subarray(0, byteOffset)).length + 1;
	} catch {
		// info 环境不支持编解码时退化为 1-based 近似（仅影响多字节极端场景）
		return Math.floor(byteOffset) + 1;
	}
}
