/**
 * explorerFileNesting — 资源管理器文件嵌套（explorer.fileNesting）纯函数：
 * 按父文件规则把同目录相关文件收进父文件行下，支持 ${dirname} 展开与链式归并（防环）。
 */

import type { ExplorerNode } from './explorerModel';

/** 嵌套结果项：顶层节点 + 其下嵌套子文件（链式嵌套已归并到最上层祖先） */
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

/**
 * 父文件所在目录名（相对路径的最后一级目录；根级文件返回空串）。
 * @param node 父文件节点
 */
function dirnameOf(node: ExplorerNode): string {
	const slash = node.rel.lastIndexOf('/');
	if (slash <= 0) {
		return '';
	}
	const dirPath = node.rel.slice(0, slash);
	const lastSlash = dirPath.lastIndexOf('/');
	return lastSlash >= 0 ? dirPath.slice(lastSlash + 1) : dirPath;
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
 * 展开子规则模板中的 token（${dirname} 展开为父文件所在目录名）。
 * @param template 规则模板（如 `${capture}.js`）
 * @param parent 父文件节点
 * @param capture 捕获段
 */
function expandTemplate(template: string, parent: ExplorerNode, capture: string): string[] {
	return template
		.split(',')
		.map((part) =>
			part
				.trim()
				.replace(/\$\{capture\}/g, capture)
				.replace(/\$\{basename\}/g, basenameOf(parent.name))
				.replace(/\$\{extname\}/g, extnameOf(parent.name))
				.replace(/\$\{dirname\}/g, dirnameOf(parent)),
		)
		.filter(Boolean);
}

/**
 * 新增「子文件 → 父文件」边是否成环（沿已有父链回溯，命中候选子文件即成环）。
 * @param parentOf 子文件 → 直接父文件映射
 * @param parent 拟作为父文件的节点
 * @param candidate 拟作为子文件的节点
 */
function createsCycle(parentOf: Map<ExplorerNode, ExplorerNode>, parent: ExplorerNode, candidate: ExplorerNode): boolean {
	const seen = new Set<ExplorerNode>();
	let current: ExplorerNode | undefined = parent;
	while (current && !seen.has(current)) {
		if (current === candidate) {
			return true;
		}
		seen.add(current);
		current = parentOf.get(current);
	}
	return false;
}

/**
 * 沿父链取最上层祖先（防环：遇到重复节点即停止）。
 * @param node 起始节点
 * @param parentOf 子文件 → 直接父文件映射
 */
function topAncestorOf(node: ExplorerNode, parentOf: Map<ExplorerNode, ExplorerNode>): ExplorerNode {
	const seen = new Set<ExplorerNode>();
	let current = node;
	while (!seen.has(current)) {
		seen.add(current);
		const parent = parentOf.get(current);
		if (!parent) {
			return current;
		}
		current = parent;
	}
	return current;
}

/**
 * 按嵌套规则重组同级子节点。
 * 文件夹不参与嵌套；每个文件最多被一个父文件收纳（先匹配者优先）；
 * 链式嵌套（a.ts → a.js → a.min.js）归并到最上层祖先，成环边直接丢弃。
 * @param siblings 已排序的同级子节点
 * @param patterns 嵌套规则（父 glob → 子 glob 列表）
 */
export function nestSiblings(
	siblings: readonly ExplorerNode[],
	patterns: Record<string, string>,
): ExplorerNestEntry[] {
	/** 仅文件参与嵌套 */
	const files = siblings.filter((node) => node.kind === 'file');
	/** 嵌套规则条目 */
	const ruleEntries = Object.entries(patterns);
	/** 子文件 → 直接父文件（单父约束） */
	const parentOf = new Map<ExplorerNode, ExplorerNode>();
	for (const parent of files) {
		for (const [parentGlob, childrenTemplate] of ruleEntries) {
			if (!globToRegExp(parentGlob).test(parent.name)) {
				continue;
			}
			const capture = captureOf(parent.name, parentGlob);
			const patternsReg = expandTemplate(childrenTemplate, parent, capture).map(globToRegExp);
			for (const candidate of files) {
				if (candidate === parent || parentOf.has(candidate)) {
					continue;
				}
				if (!patternsReg.some((re) => re.test(candidate.name))) {
					continue;
				}
				// 防环：新边会让父链闭环时丢弃
				if (createsCycle(parentOf, parent, candidate)) {
					continue;
				}
				parentOf.set(candidate, parent);
			}
			break;
		}
	}
	// 顶层项：未被任何父文件收纳；嵌套项按兄弟顺序聚合到其最上层祖先
	return siblings
		.filter((node) => !parentOf.has(node))
		.map((node) => ({
			node,
			nested: files.filter((file) => parentOf.has(file) && topAncestorOf(file, parentOf) === node),
		}));
}

/**
 * 收集整组嵌套文件的 rel（拖拽父文件时整组携带用；不含父文件自身）。
 * @param entry 嵌套结果项
 */
export function collectNestedRels(entry: ExplorerNestEntry): string[] {
	return entry.nested.map((node) => node.rel);
}

/**
 * 过滤模式是否应绕过嵌套（树接线时用于决定 flatten 是否套用 fileNesting）。
 * @param filterActive 过滤是否生效（findMode='filter' 且查询非空）
 */
export function shouldBypassNesting(filterActive: boolean): boolean {
	return filterActive;
}
