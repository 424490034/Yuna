/**
 * grepBinaryCore — grep 二进制语义的纯核心（无 IO）
 *
 * 目录扫描默认跳过二进制文件；命中探测到的内容匹配以提示形式列出，
 * 显式命名二进制路径时按文本搜索。
 */

/** 二进制采样窗口（字节）：与 rg 的 NUL 探测口径一致 */
export const BINARY_SAMPLE_BYTES = 8 * 1024;

/** 提示中最多列出的二进制文件数 */
export const BINARY_MATCHES_LISTED = 5;

/** 前 8KB 出现 NUL 即判定为二进制内容 */
export function isBinarySample(bytes: Uint8Array): boolean {
	const sample = bytes.subarray(0, Math.min(bytes.byteLength, BINARY_SAMPLE_BYTES));
	return sample.includes(0);
}

/**
 * 组装二进制命中提示：最多列 5 条相对路径，超出以 and N more files 收尾。
 * 无命中返回空串。
 */
export function formatBinaryMatchNote(paths: readonly string[]): string {
	const unique = [...new Set(paths.filter((path) => path.trim().length > 0))];
	if (unique.length === 0) {
		return '';
	}
	const listed = unique.slice(0, BINARY_MATCHES_LISTED).join(', ');
	const rest = unique.length - BINARY_MATCHES_LISTED;
	const tail = rest > 0 ? ` and ${rest} more ${rest === 1 ? 'file' : 'files'}` : '';
	return `\n(binary files also match: ${listed}${tail}; name one as \`path\` to search it as text)`;
}
