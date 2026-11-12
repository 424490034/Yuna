/**
 * Markdown frontmatter 解析核心：统一命令/技能/提示词扫描的元数据提取口径。
 *
 * 容忍 BOM 与 CRLF；优先按 YAML 解析（支持引号、块标量、数组），
 * 解析失败时仍剥离 frontmatter，正文始终不含元数据段。
 */
import { parse as parseYaml } from 'yaml';

/** 解析结果 */
export interface MarkdownFrontmatterResult {
	/** 顶层键值（键名统一小写，值统一转字符串） */
	meta: Record<string, string>;
	/** 剥离 frontmatter 后的正文 */
	body: string;
}

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 元数据值转字符串（数组以逗号连接；其他复杂值忽略） */
function toMetaString(value: unknown): string | undefined {
	if (typeof value === 'string') return value.trim() || undefined;
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	if (value instanceof Date) return value.toISOString();
	if (Array.isArray(value)) {
		const items = value
			.map((item) => toMetaString(item))
			.filter((item): item is string => Boolean(item));
		return items.length > 0 ? items.join(',') : undefined;
	}
	return undefined;
}

/**
 * 解析 Markdown frontmatter。
 * @param content 原始文本
 * @returns 元数据与剥离后的正文
 */
export function parseMarkdownFrontmatter(content: string): MarkdownFrontmatterResult {
	const text = content.replace(/^\uFEFF/, '');
	const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
	if (!match) return { meta: {}, body: text };
	const meta: Record<string, string> = {};
	try {
		const parsed = parseYaml(match[1]) as unknown;
		if (isRecord(parsed)) {
			for (const [key, value] of Object.entries(parsed)) {
				const textValue = toMetaString(value);
				if (textValue) meta[key.toLowerCase()] = textValue;
			}
		}
	} catch {
		// info YAML 非法时按无元数据处理，正文仍剥离 frontmatter
	}
	return { meta, body: text.slice(match[0].length) };
}

/**
 * 剥离 Markdown frontmatter。
 * @param content 原始文本
 * @returns 正文
 */
export function stripMarkdownFrontmatter(content: string): string {
	return parseMarkdownFrontmatter(content).body;
}

/**
 * 读取 name/description 简单键值（命令/技能扫描共用）。
 * @param content 原始文本
 * @returns name/description
 */
export function readMarkdownFrontmatterMeta(content: string): {
	name?: string;
	description?: string;
} {
	const { meta } = parseMarkdownFrontmatter(content);
	return {
		...(meta.name ? { name: meta.name } : {}),
		...(meta.description ? { description: meta.description } : {}),
	};
}
