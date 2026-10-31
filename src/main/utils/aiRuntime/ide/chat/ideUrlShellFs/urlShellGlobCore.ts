/**
 * URL glob 核心：`scheme://` 路径中通配段的匹配与宿主目录遍历展开。
 *
 * 虚拟 scheme 的叶子枚举匹配与 file-backed scheme 的宿主目录遍历共用
 * 同一套段匹配语义（`*`/`?`/字符类 + `**` 跨段）。
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { appendUrlShellSegments, urlShellSchemeOf } from './urlShellPathCore';
import { UrlFsError } from './types';

/** 段内出现即视为 glob 段的字符集合 */
const URL_GLOB_SEGMENT_RE = /[*?[\]{}]/;

/** 展开上限：匹配结果条目数（防失控枚举） */
const MAX_GLOB_RESULTS = 500;

/** 展开上限：单次宿主遍历访问的条目数 */
const MAX_GLOB_WALK = 5000;

/** 虚拟容器展开的目录物化上限（防失控枚举） */
const MAX_GLOB_DIR_MATCHES = 20;

/**
 * 段是否含 glob 通配字符。
 * @param segment 路径段
 * @returns 含通配字符时 true
 */
export function isUrlGlobSegment(segment: string): boolean {
	// info 含 `=` 的段按 key=value 查询处理，不参与 glob
	return !segment.includes('=') && URL_GLOB_SEGMENT_RE.test(segment);
}

/**
 * 把单个 glob 段编译为正则：`*` 贪婪匹配段内任意字符，`?` 单字符，字符类透传。
 * @param segment glob 段
 * @returns 匹配正则
 */
function segmentToRegExp(segment: string): RegExp {
	let source = '^';
	let i = 0;
	while (i < segment.length) {
		const ch = segment[i];
		if (ch === '*') {
			source += '.*';
			i += 1;
			continue;
		}
		if (ch === '?') {
			source += '.';
			i += 1;
			continue;
		}
		// info 字符类：闭合形式原样透传，未闭合按字面转义
		if (ch === '[') {
			const close = segment.indexOf(']', i + 1);
			if (close !== -1) {
				const inner = segment.slice(i + 1, close).replace(/^[!^]/, '^');
				source += `[${inner}]`;
				i = close + 1;
				continue;
			}
		}
		source += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		i += 1;
	}
	return new RegExp(`${source}$`);
}

/**
 * 递归匹配 glob 段序列与候选段序列（`**` 可跨零个或多个段）。
 * @param pattern glob 段序列
 * @param candidate 候选段序列
 * @returns 全程匹配时 true
 */
export function matchUrlGlobSegments(pattern: readonly string[], candidate: readonly string[]): boolean {
	const walk = (pi: number, ci: number): boolean => {
		// info 模式耗尽：候选也必须同时耗尽
		if (pi === pattern.length) return ci === candidate.length;
		// info `**`：跳过任意数量候选段后继续
		if (pattern[pi] === '**') {
			for (let k = ci; k <= candidate.length; k += 1) {
				if (walk(pi + 1, k)) return true;
			}
			return false;
		}
		if (ci >= candidate.length) return false;
		return segmentToRegExp(pattern[pi]).test(candidate[ci]) && walk(pi + 1, ci + 1);
	};
	return walk(0, 0);
}

/**
 * 找到首个 glob 段下标（无则 -1）。
 * @param segments 路径段序列
 * @returns 首个 glob 段下标
 */
export function firstUrlGlobIndex(segments: readonly string[]): number {
	return segments.findIndex((segment) => isUrlGlobSegment(segment));
}

/** 宿主遍历的累计计数（两个上限共用） */
interface WalkBudget {
	/** 已访问条目数 */
	visited: number;
	/** 已收集结果数 */
	collected: number;
}

/**
 * 遍历宿主目录，收集匹配 glob 段序列的相对路径（文件与目录均含）。
 *
 * 相对路径以 `/` 分隔返回，便于调用方拼回 URL 或宿主路径；baseDir 自身不入结果。
 * @param baseDir 非 glob 前缀定位出的宿主目录
 * @param pattern glob 段序列（相对 baseDir）
 * @returns 匹配的相对路径列表（受结果与遍历上限约束）
 */
export async function walkHostGlobEntries(baseDir: string, pattern: readonly string[]): Promise<string[]> {
	const results: string[] = [];
	const budget: WalkBudget = { visited: 0, collected: 0 };

	/**
	 * 深度优先遍历当前目录。
	 * @param relDir 相对 baseDir 的目录（空串表示根）
	 */
	const walk = async (relDir: string): Promise<void> => {
		if (budget.collected >= MAX_GLOB_RESULTS || budget.visited >= MAX_GLOB_WALK) return;
		const absolute = relDir ? path.join(baseDir, ...relDir.split('/')) : baseDir;
		let dirents;
		try {
			dirents = await fs.readdir(absolute, { withFileTypes: true });
		} catch {
			// info 目录不可读：跳过该子树（权限/竞态删除不阻断整体展开）
			return;
		}
		dirents.sort((a, b) => a.name.localeCompare(b.name));
		for (const dirent of dirents) {
			if (budget.collected >= MAX_GLOB_RESULTS || budget.visited >= MAX_GLOB_WALK) return;
			budget.visited += 1;
			const rel = relDir ? `${relDir}/${dirent.name}` : dirent.name;
			const childSegments = rel.split('/');
			if (matchUrlGlobSegments(pattern, childSegments)) {
				results.push(rel);
				budget.collected += 1;
			}
			// info 中间目录即便自身不匹配也可能含匹配后代，继续下钻
			if (dirent.isDirectory()) await walk(rel);
			// info 符号链接不跟随下钻（防止环与根外逃逸）
		}
	};

	await walk('');
	return results;
}

/** 展开依赖（解析引擎以回调注入，保持本模块无状态） */
export interface UrlGlobOperandDeps {
	/** 操作数是否 file-backed 且可定位（决定宿主遍历缺基目录时按缺失报错还是回落枚举） */
	hostBacked: boolean;
	/** 非 glob 前缀定位（file-backed 的宿主目录根）；未命中 null */
	locatePrefix(url: string): Promise<string | null>;
	/** scheme 叶子枚举（不可枚举 null） */
	enumerateLeaves(): Promise<Array<{ url: string; content: string }> | null>;
	/** 物化文件内容为宿主路径 */
	materializeFile(url: string, content: string): Promise<string>;
	/** 物化目录容器为宿主路径（子树） */
	materializeTree(url: string): Promise<string>;
}

/**
 * 展开 glob 形态的 URL 操作数为宿主路径列表。
 *
 * file-backed：最长非 glob 前缀定位宿主目录后本地遍历；虚拟容器：叶子枚举
 * 逐段匹配（命中文件物化内容、命中目录物化子树，浅树已含深子树时复用）。
 * @param deps 展开依赖
 * @param root URL 挂载根（`scheme://` 或 `scheme://authority`）
 * @param segments 根以下的路径段（含 glob 段）
 * @returns 展开后的宿主路径列表（零命中返回空数组）
 */
export async function expandUrlGlobOperand(
	deps: UrlGlobOperandDeps,
	root: string,
	segments: readonly string[],
): Promise<string[]> {
	const scheme = urlShellSchemeOf(root);
	const firstGlob = firstUrlGlobIndex(segments);
	const head = segments.slice(0, firstGlob);
	const pattern = segments.slice(firstGlob);
	// info file-backed：非 glob 前缀定位宿主目录后本地遍历
	const baseDir = await deps.locatePrefix(appendUrlShellSegments(root, head));
	if (baseDir !== null) {
		const relatives = await walkHostGlobEntries(baseDir, pattern);
		return relatives.map((rel) => path.join(baseDir, ...rel.split('/')));
	}
	// info file-backed 但基目录缺失：glob 无处可展（报缺失而非回落枚举）
	if (deps.hostBacked) {
		throw new UrlFsError('ENOENT', `No such directory: ${appendUrlShellSegments(root, head)}`);
	}
	// info 虚拟容器：叶子枚举 + 段匹配（文件物化、匹配目录物化子树）
	const leaves = await deps.enumerateLeaves();
	if (!leaves) {
		throw new UrlFsError('ENOTSUP', `${scheme}:// cannot be expanded: handler offers no locate or enumerate`);
	}
	const prefix = root.endsWith('://') ? root : `${root}/`;
	const dirTrees = new Map<string, string>();
	const results: string[] = [];
	for (const leaf of leaves) {
		if (results.length >= MAX_GLOB_RESULTS) break;
		if (!leaf.url.startsWith(prefix)) continue;
		const relative = leaf.url.slice(prefix.length);
		if (!relative) continue;
		const leafSegments = relative.split('/');
		// info head 是字面前缀：余段才参与 pattern 匹配（与宿主遍历口径一致）
		const matchesHead = head.every((segment, index) => leafSegments[index] === segment);
		if (!matchesHead) continue;
		const rest = leafSegments.slice(head.length);
		// info 祖先目录（浅→深，自 head 层起）：浅树已含深子树时复用其内部路径
		let ancestorAbs: string | null = null;
		let ancestorDepth = 0;
		for (let depth = Math.max(1, head.length); depth < leafSegments.length; depth += 1) {
			const dirSegments = leafSegments.slice(0, depth);
			if (!matchUrlGlobSegments(pattern, dirSegments.slice(head.length))) continue;
			const key = dirSegments.join('/');
			const existing = dirTrees.get(key);
			if (existing) {
				ancestorAbs = existing;
				ancestorDepth = depth;
				continue;
			}
			if (dirTrees.size >= MAX_GLOB_DIR_MATCHES) break;
			try {
				const materialized = await deps.materializeTree(`${prefix}${dirSegments.join('/')}`);
				dirTrees.set(key, materialized);
				ancestorAbs = materialized;
				ancestorDepth = depth;
				if (!results.includes(materialized)) results.push(materialized);
			} catch {
				// info 无法列举的目录跳过（其余匹配不受影响）
			}
		}
		if (!matchUrlGlobSegments(pattern, rest)) continue;
		// info 命中文件落在已物化祖先树内：直接复用树内路径
		if (ancestorAbs !== null) {
			const inside = path.join(ancestorAbs, ...leafSegments.slice(ancestorDepth));
			if (!results.includes(inside)) results.push(inside);
			continue;
		}
		const materialized = await deps.materializeFile(`${prefix}${relative}`, leaf.content);
		if (!results.includes(materialized)) results.push(materialized);
	}
	return results;
}