import type { ComposerPlusSkillItem } from '../components/menus/ComposerPlusMenu';

export type SkillInvokeMenuItem = ComposerPlusSkillItem;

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
