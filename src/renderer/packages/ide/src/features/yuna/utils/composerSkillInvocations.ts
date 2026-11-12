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

/**
 * 技能菜单描述：优先 description，缺省回退剥净 frontmatter 的正文前缀。
 * @param input 技能描述与正文
 * @returns 展示描述
 */
export function skillMenuDescription(input: {
	description?: string;
	content?: string;
}): string {
	const description = (input.description ?? '').trim();
	if (description) return description;
	return stripSkillFrontmatterForDisplay(input.content ?? '')
		.trim()
		.slice(0, SKILL_MENU_DESCRIPTION_MAX_CHARS);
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
