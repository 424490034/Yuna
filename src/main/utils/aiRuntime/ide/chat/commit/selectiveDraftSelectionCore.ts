/**
 * 草稿选择核心：按路径/通配/grep 选中或取消选中改动行，供 Draft 方法薄委托。
 */

import type { ChangeOp } from './selectiveAttributionCore';
import type { FileChange, SelectionTarget } from './selectiveDraft';

/** 通配转正则（仅支持 * 与 ?） */
function globToRegExp(glob: string): RegExp {
	let out = '^';
	for (const char of glob) {
		if (char === '*') {
			out += '.*';
		} else if (char === '?') {
			out += '.';
		} else {
			out += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
		}
	}
	return new RegExp(`${out}$`);
}

/** 解析路径参数：精确、通配或唯一后缀 */
export function matchFiles(files: readonly FileChange[], target: string): FileChange[] {
	const exact = files.find((file) => file.path === target);
	if (exact) {
		return [exact];
	}
	if (/[*?]/.test(target)) {
		const regex = globToRegExp(target);
		const matched = files.filter((file) => regex.test(file.path));
		if (matched.length === 0) {
			throw new Error(`No changed path matches ${target}.`);
		}
		return matched;
	}
	const suffix = files.filter((file) => file.path.endsWith(`/${target}`));
	if (suffix.length === 1) {
		return suffix;
	}
	if (suffix.length > 1) {
		throw new Error(`"${target}" is ambiguous: ${suffix.map((file) => file.path).join(', ')}`);
	}
	throw new Error(`No changed path matches "${target}".`);
}

/** 目标路径覆盖的变更行 */
function targetOps(file: FileChange, pattern: RegExp | undefined): ChangeOp[] | 'whole' {
	if (!file.attribution) {
		return 'whole';
	}
	if (!pattern) {
		return [...file.attribution.ops];
	}
	return file.attribution.ops.filter((op) => pattern.test(op.text));
}

/** 按目标选中/取消选中，返回一行报告 */
export function selectInFiles(files: readonly FileChange[], target: SelectionTarget, take: boolean): string {
	if (target.path === undefined && target.grep === undefined) {
		throw new Error('Name a path or grep pattern.');
	}
	const selectedFiles = target.path === undefined ? [...files] : matchFiles(files, target.path);
	const pattern = target.grep === undefined ? undefined : new RegExp(target.grep);
	const plans = selectedFiles.map((file) => ({ file, ops: targetOps(file, pattern) }));
	let touched = 0;
	for (const { file, ops } of plans) {
		if (ops === 'whole') {
			if (file.wholeSelected !== take) {
				touched++;
			}
			file.wholeSelected = take;
			continue;
		}
		for (const op of ops) {
			if (file.selected.has(op.id) === take) {
				continue;
			}
			if (take) {
				file.selected.add(op.id);
			} else {
				file.selected.delete(op.id);
			}
			touched++;
		}
	}
	if (pattern && touched === 0 && !plans.some((plan) => plan.ops !== 'whole')) {
		throw new Error(`No change line matches /${target.grep}/.`);
	}
	return `${take ? 'Selected' : 'Deselected'} ${touched} change line(s).`;
}

/** 只保留匹配路径的改动，返回一行报告 */
export function onlyInFiles(files: readonly FileChange[], globs: readonly string[]): string {
	if (globs.length === 0) {
		throw new Error('Name at least one path or glob to keep.');
	}
	const keep = new Set(globs.flatMap((glob) => matchFiles(files, glob)));
	let dropped = 0;
	for (const file of files) {
		if (keep.has(file) || (file.selected.size === 0 && !file.wholeSelected)) {
			continue;
		}
		file.selected.clear();
		file.wholeSelected = false;
		dropped++;
	}
	return `Deselected ${dropped} path(s) outside ${globs.join(', ')}.`;
}
