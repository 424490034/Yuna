import type { ComposerPlusSkillItem } from '../components/menus/ComposerPlusMenu';

export type SkillInvokeMenuItem = ComposerPlusSkillItem;

/** 菜单描述回退长度 */
const SKILL_MENU_DESCRIPTION_MAX_CHARS = 140;

/**
 * 去除 Markdown frontmatter（仅用于菜单描述回退）。
 * @param content 原始技能正文
 * @returns 剥离 frontmatter 后的正文
 */
export function stripSkillFrontmatterForDisplay(content: string): string {
	const text = content.replace(/^\uFEFF/, '');
	const match = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(text);
	return match ? text.slice(match[0].length) : text;
}

/** 裸块标量标记行（描述被原样保留时用于清洗） */
const BLOCK_SCALAR_MARKER_LINE_RE = /^[ \t]*[|>][+-]?[ \t]*$/;

/** Markdown ATX 标题行 */
const HEADING_LINE_RE = /^\s{0,3}#{1,6}\s+/;

/** 代码围栏行 */
const FENCE_LINE_RE = /^\s*(?:```|~~~)/;

/** 判断是否为应跳过的结构行（空行/标题/块标量标记/代码围栏） */
function isStructuralLine(line: string): boolean {
	const trimmed = line.trim();
	return (
		trimmed.length === 0 ||
		HEADING_LINE_RE.test(trimmed) ||
		BLOCK_SCALAR_MARKER_LINE_RE.test(trimmed) ||
		FENCE_LINE_RE.test(trimmed)
	);
}

/** 截断为单行描述 */
function truncateMenuDescription(text: string): string {
	return text.slice(0, SKILL_MENU_DESCRIPTION_MAX_CHARS).trim();
}

/**
 * 清洗技能菜单描述：剔除标题行、裸块标量标记与空行，统一缩进并折叠为单行。
 * @param raw 原始描述
 * @returns 清洗后的描述；无有效文本返回空串
 */
export function cleanSkillMenuDescription(raw?: string): string {
	const text = (raw ?? '').replace(/\r\n?/g, '\n').trim();
	if (!text) return '';
	const lines = text.split('\n');
	if (BLOCK_SCALAR_MARKER_LINE_RE.test(lines[0] ?? '')) {
		lines.shift();
	}
	const contentLines = lines.filter((line) => !isStructuralLine(line));
	if (contentLines.length === 0) return '';
	const minIndent = Math.min(
		...contentLines.map((line) => /^[ \t]*/.exec(line)?.[0].length ?? 0)
	);
	return contentLines
		.map((line) => line.slice(minIndent).trim())
		.join(' ')
		.replace(/\s+/g, ' ')
		.trim();
}

/**
 * 从正文提取首个非标题段落（标题行与空行不参与描述）。
 * @param content 技能正文
 * @returns 单行描述；无有效正文返回空串
 */
export function firstSkillMenuParagraph(content: string): string {
	const paragraph: string[] = [];
	for (const line of content.replace(/\r\n?/g, '\n').split('\n')) {
		const trimmed = line.trim();
		if (!trimmed) {
			if (paragraph.length > 0) break;
			continue;
		}
		if (HEADING_LINE_RE.test(trimmed) || BLOCK_SCALAR_MARKER_LINE_RE.test(trimmed)) {
			if (paragraph.length > 0) break;
			continue;
		}
		if (FENCE_LINE_RE.test(trimmed)) {
			if (paragraph.length > 0) break;
			continue;
		}
		paragraph.push(trimmed);
	}
	return paragraph.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * 技能菜单描述：优先清洗后的 description，缺省回退正文首个非标题段落。
 * @param input 技能描述与正文
 * @returns 展示描述
 */
export function skillMenuDescription(input: {
	description?: string;
	content?: string;
}): string {
	const description = cleanSkillMenuDescription(input.description);
	if (description) return truncateMenuDescription(description);
	const paragraph = firstSkillMenuParagraph(
		stripSkillFrontmatterForDisplay(input.content ?? '')
	);
	return truncateMenuDescription(paragraph);
}

export function filterSkillInvokeMenuItems(
	items: SkillInvokeMenuItem[],
	query: string
): SkillInvokeMenuItem[] {
	const q = query.trim().toLowerCase();
	if (!q) {
		return [...items];
	}
	return items.filter((item) => {
		const slug = item.slug.trim().toLowerCase();
		const name = item.name.trim().toLowerCase();
		const description = item.description.trim().toLowerCase();
		const hay = `${slug} ${name} ${description}`;
		return slug.startsWith(q) || name.startsWith(q) || hay.includes(q);
	});
}
