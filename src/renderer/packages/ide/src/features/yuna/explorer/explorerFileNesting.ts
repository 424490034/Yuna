/**
 * explorerFileNesting — 资源管理器文件嵌套（explorer.fileNesting）纯函数：
 * 按父文件规则把同目录相关文件收进父文件行下，匹配规则由设置提供。
 */

import type { ExplorerNode } from './explorerModel';

/** 嵌套结果项：顶层节点 + 其下嵌套子文件 */
export type ExplorerNestEntry = { node: ExplorerNode; nested: ExplorerNode[] };

/** 正则元字符转义 */
function escapeRegExp(input: string): string {
	return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 将只含 `*` 通配的 glob 转为正则 */
function globToRegExp(glob: string): RegExp {
	return new RegExp(`^${escapeRegExp(glob).replace(/\\\*/g, '.*')}$`, 'i');
}

/** 主名（不含扩展名；dotfile 视为全名） */
function basenameOf(name: string): string {
	const dot = name.lastIndexOf('.');
	return dot > 0 ? name.slice(0, dot) : name;
}

/** 扩展名（含点；无扩展名返回空串） */
function extnameOf(name: string): string {
	const dot = name.lastIndexOf('.');
	return dot > 0 ? name.slice(dot) : '';
}

/** 父规则匹配得到的 capture（`*.ts` → 去掉 `.ts` 后缀部分） */
function captureOf(parentName: string, pattern: string): string {
	const star = pattern.indexOf('*');
	if (star < 0) {
		return basenameOf(parentName);
	}
	const suffix = pattern.slice(star + 1);
	if (suffix && parentName.toLowerCase().endsWith(suffix.toLowerCase())) {
		return parentName.slice(0, parentName.length - suffix.length);
	}
	return basenameOf(parentName);
}

/**
 * 展开子规则模板中的 token。
 * @param template 规则模板（如 `${capture}.js`）
 * @param parentName 父文件名
 * @param capture 捕获段
 */
function expandTemplate(template: string, parentName: string, capture: string): string[] {
	return template
		.split(',')
		.map((part) =>
			part
				.trim()
				.replace(/\$\{capture\}/g, capture)
				.replace(/\$\{basename\}/g, basenameOf(parentName))
				.replace(/\$\{extname\}/g, extnameOf(parentName))
				.replace(/\$\{dirname\}/g, ''),
		)
		.filter(Boolean);
}

/**
 * 按嵌套规则重组同级子节点。
 * 文件夹不参与嵌套；每个文件最多被一个父文件收纳（先匹配者优先）。
 * @param siblings 已排序的同级子节点
 * @param patterns 嵌套规则（父 glob → 子 glob 列表）
 */
export function nestSiblings(
	siblings: readonly ExplorerNode[],
	patterns: Record<string, string>,
): ExplorerNestEntry[] {
	const files = siblings.filter((node) => node.kind === 'file');
	const ruleEntries = Object.entries(patterns);
	const claimed = new Set<ExplorerNode>();
	const nestedMap = new Map<ExplorerNode, ExplorerNode[]>();
	for (const parent of files) {
		for (const [parentGlob, childrenTemplate] of ruleEntries) {
			if (!globToRegExp(parentGlob).test(parent.name)) {
				continue;
			}
			const capture = captureOf(parent.name, parentGlob);
			const childGlobs = expandTemplate(childrenTemplate, parent.name, capture);
			const patternsReg = childGlobs.map(globToRegExp);
			const nested: ExplorerNode[] = [];
			for (const candidate of files) {
				if (candidate === parent || claimed.has(candidate)) {
					continue;
				}
				if (patternsReg.some((re) => re.test(candidate.name))) {
					claimed.add(candidate);
					nested.push(candidate);
				}
			}
			if (nested.length > 0) {
				nestedMap.set(parent, nested);
			}
			break;
		}
	}
	return siblings
		.filter((node) => !claimed.has(node))
		.map((node) => ({ node, nested: nestedMap.get(node) ?? [] }));
}
