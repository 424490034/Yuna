/**
 * webCharsetCore — 抓取响应体字符集判定与解码的纯核心（无 IO）
 *
 * 优先级：Content-Type charset → HTML 前 2KB meta 嗅探 → UTF-8 回退；
 * 未知/不支持的标签回退 UTF-8，BOM 由 TextDecoder 剥离。
 */

/** HTML meta 字符集嗅探窗口（字节） */
export const CHARSET_SNIFF_BYTES = 2 * 1024;

/** 从 Content-Type 头提取 charset 标签 */
export function charsetFromContentType(header: string | null | undefined): string | undefined {
	const match = /charset\s*=\s*"?([\w-]+)"?/i.exec(header ?? '');
	return match?.[1]?.trim().toLowerCase() || undefined;
}

/** 从前 2KB 的 HTML 文本嗅探 `<meta charset>` 或 http-equiv 声明的字符集 */
export function sniffHtmlCharset(bytes: Uint8Array): string | undefined {
	const sample = Buffer.from(bytes.subarray(0, CHARSET_SNIFF_BYTES)).toString('latin1');
	const direct = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(sample);
	if (direct?.[1]) {
		return direct[1].trim().toLowerCase();
	}
	const httpEquiv = /content\s*=\s*["'][^"']*charset\s*=\s*([\w-]+)/i.exec(sample);
	return httpEquiv?.[1]?.trim().toLowerCase() || undefined;
}

/** 判定响应体字符集：头部优先，HTML/无类型正文再做 meta 嗅探 */
export function resolveBodyCharset(
	bytes: Uint8Array,
	contentTypeHeader: string | null | undefined,
): string | undefined {
	const header = contentTypeHeader ?? '';
	const declared = charsetFromContentType(header);
	if (declared) {
		return declared;
	}
	// JSON/text 正文可能把 `<meta charset>` 当数据引用，仅 HTML 或无类型正文才嗅探
	if (!header.trim() || /html/i.test(header)) {
		return sniffHtmlCharset(bytes);
	}
	return undefined;
}

/** 解码响应体：优先声明字符集，未知标签回退 UTF-8 */
export function decodeResponseBody(
	bytes: Uint8Array,
	contentTypeHeader?: string | null,
): string {
	const charset = resolveBodyCharset(bytes, contentTypeHeader);
	if (charset && !/^utf-?8$/i.test(charset)) {
		try {
			return new TextDecoder(charset).decode(bytes);
		} catch {
			// 未知/不支持的标签回退 UTF-8
		}
	}
	const decoded = new TextDecoder('utf-8').decode(bytes);
	// 兜底剥离残余 BOM 字符，避免 JSON.parse 拒绝
	return decoded.charCodeAt(0) === 0xfeff ? decoded.slice(1) : decoded;
}
