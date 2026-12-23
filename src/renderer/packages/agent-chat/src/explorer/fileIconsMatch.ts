/**
 * fileIconsMatch — 文件名 → Seti 图标定义匹配纯函数：
 * 匹配顺序为精确文件名 → 多段扩展（长→短）→ 语言 ID 同名 → 默认图标。
 */

import { SETI_DEFAULT_DEF, SETI_FILE_EXT, SETI_FILE_NAMES, SETI_ICON_DEFS, SETI_LANGUAGE_IDS, type SetiIconDef } from './fileIconsData';

/**
 * 字体码位字符串（如 "\E001"）转字符码点。
 * @param char 图标定义中的码位串
 */
export function setiCharCode(char: string): number {
	return parseInt(char.slice(1), 16);
}

/**
 * 按扩展名匹配 def 名：从最长多段扩展到末段扩展逐级尝试。
 * @param lower 小写文件名
 */
function matchExtDef(lower: string): string | null {
	let dot = lower.indexOf('.');
	while (dot !== -1) {
		const ext = lower.slice(dot + 1);
		const hit = SETI_FILE_EXT[ext];
		if (hit) {
			return hit;
		}
		dot = lower.indexOf('.', dot + 1);
	}
	return null;
}

/**
 * 文件名 → 图标定义（未命中任何映射时回退默认文件图标）。
 * @param fileName 文件名（含扩展名）
 */
export function matchFileIconDef(fileName: string): SetiIconDef | null {
	const lower = fileName.toLowerCase();
	if (!lower) {
		return null;
	}
	const defName =
		SETI_FILE_NAMES[lower] ?? matchExtDef(lower) ?? SETI_LANGUAGE_IDS[lower] ?? SETI_DEFAULT_DEF;
	return SETI_ICON_DEFS[defName] ?? null;
}
