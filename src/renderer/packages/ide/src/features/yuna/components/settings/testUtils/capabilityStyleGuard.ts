/**
 * capabilityStyleGuard — 通用面板能力分组的样式静态守卫工具
 *
 * 提供样式表读取、规则收集、主题令牌取值与 WCAG 对比度计算，
 * 供能力分组（外部调用）相关的契约测试复用，避免各测试文件重复实现。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** 样式表目录（相对仓库根） */
export const STYLE_DIR = 'src/renderer/packages/ide/src/features/yuna/styles';

/** 读取样式表文本 */
export function readStyle(file: string): string {
	return readFileSync(join(STYLE_DIR, file), 'utf8');
}

/** 收集样式表中所有命中某类名的规则体 */
export function collectRuleBodies(css: string, className: string): string[] {
	const re = new RegExp(`\\.${className}[^\\{]*\\{([^}]*)\\}`, 'g');
	const bodies: string[] = [];
	let match = re.exec(css);
	while (match) {
		bodies.push(match[1]);
		match = re.exec(css);
	}
	return bodies;
}

/** 读取选择器精确等于目标类名的规则体（排除组合与后代选择器规则，避免取到覆写样式） */
export function readBaseRuleBody(css: string, className: string): string {
	const re = new RegExp(`(?:^|\\})\\s*\\.${className}\\s*\\{([^}]*)\\}`, 'g');
	/** 同名基础规则可能重复定义，全部纳入 */
	const bodies: string[] = [];
	let match = re.exec(css);
	while (match) {
		bodies.push(match[1]);
		match = re.exec(css);
	}
	return bodies.join('\n');
}

/** 读取某主题根块内的 token 色值 */
export function readToken(css: string, rootSelector: string, token: string): string {
	const escaped = rootSelector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const block = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css);
	if (!block) {
		return '';
	}
	const tokenMatch = new RegExp(`${token}\\s*:\\s*(#[0-9a-fA-F]{3,8})`).exec(block[1]);
	return tokenMatch ? tokenMatch[1] : '';
}

/** 相对亮度（WCAG 2.x） */
export function relativeLuminance(hex: string): number {
	const raw = hex.replace('#', '');
	const full =
		raw.length === 3
			? raw
					.split('')
					.map((c) => c + c)
					.join('')
			: raw.slice(0, 6);
	/** 单通道线性化 */
	const channel = (value: number) => {
		const s = value / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	};
	const r = channel(parseInt(full.slice(0, 2), 16));
	const g = channel(parseInt(full.slice(2, 4), 16));
	const b = channel(parseInt(full.slice(4, 6), 16));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** 对比度（WCAG 2.x） */
export function contrastRatio(fg: string, bg: string): number {
	const l1 = relativeLuminance(fg);
	const l2 = relativeLuminance(bg);
	const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
	return (hi + 0.05) / (lo + 0.05);
}
