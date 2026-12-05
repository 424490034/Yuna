/**
 * grep 结果分组纯函数：把渲染层结果行解析为按文件分组的视图模型。
 *
 * 支持当前 grep 输出（`#` 目录头 / `## 文件 (N matches)` / `*N|` 匹配 / ` N|` 上下文）
 * 与旧 search_files 输出（`path:line:content`，已由 ActivityResultLine.filePath 携带）。
 */
import type { ActivityResultLine } from './agentChatSegments';

/** 文件级折叠阈值：默认最多展示 2 个文件 */
export const GREP_FILE_COLLAPSE_LIMIT = 2;

/** 行级折叠阈值：默认每个文件最多展示 12 行 */
export const GREP_LINE_COLLAPSE_LIMIT = 12;

/** grep 展示行类型：匹配行 / 上下文行 / 不连续分隔 */
export type GrepDisplayLineKind = 'match' | 'context' | 'gap';

/** grep 单行展示模型 */
export interface GrepDisplayLine {
	kind: GrepDisplayLineKind;
	/** 行号（gap 行为 0） */
	lineNo: number;
	/** 行内容（不含 `*N|` 前缀与 `(+N)` 后缀） */
	text: string;
	/** 跨行命中跨度（续行/上下文为 0） */
	span: number;
	/** 全局匹配序号，供颜色高亮数组索引；非匹配行为 -1 */
	matchIndex: number;
}

/** grep 单文件分组 */
export interface GrepFileGroup {
	/** 文件完整路径（单文件无头时为合成路径 ''） */
	path: string;
	/** 文件展示名（路径末段） */
	displayName: string;
	/** 匹配行数量（不含上下文与跨行续行） */
	matchCount: number;
	/** 组内展示行（保持原始顺序） */
	lines: GrepDisplayLine[];
}

/** 文件可见性选择结果 */
export interface GrepVisibleGroups {
	visibleGroups: GrepFileGroup[];
	/** 被折叠文件数 */
	hiddenFileCount: number;
	/** 被折叠文件内的匹配总数 */
	hiddenMatchCount: number;
}

/** 文件内行可见性选择结果 */
export interface GrepVisibleLines {
	visibleLines: GrepDisplayLine[];
	/** 被折叠的匹配数 */
	hiddenMatchCount: number;
	/** 被折叠的行数（含上下文） */
	hiddenLineCount: number;
}

/** 取路径末段作为文件名 */
function basename(path: string): string {
	const index = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
	return index >= 0 ? path.slice(index + 1) : path;
}

/** 拼接目录栈与文件名 */
function joinPath(dirs: readonly string[], name: string): string {
	const head = dirs.filter((dir) => dir.length > 0).join('/');
	return head ? `${head}/${name}` : name;
}

/** 解析 `#` 头：目录或文件（文件带 `(N matches)`） */
function parseHeader(text: string): { kind: 'dir' | 'file'; level: number; name: string } | null {
	const match = /^(#+)\s+(.+)$/.exec(text);
	if (!match) return null;
	const level = match[1]!.length;
	const rest = match[2]!.trim();
	const file = /^(.*?)\s+\((\d+)\s+match(?:es)?\)$/.exec(rest);
	if (file) return { kind: 'file', level, name: file[1]! };
	if (rest.endsWith('/')) return { kind: 'dir', level, name: rest.replace(/\/+$/, '') };
	return null;
}

/** 解析 `*N|` 匹配 / ` N|` 上下文行；返回 null 表示非命中行 */
function parseMatchLine(
	text: string,
): { kind: 'match' | 'context'; lineNo: number; text: string; span: number } | null {
	const match = /^([* ])(\d+)\|(.*)$/.exec(text);
	if (!match) return null;
	const kind = match[1] === '*' ? 'match' : 'context';
	let content = match[3]!;
	let span = 0;
	const spanMatch = /^(.*?)\s+\(\+(\d+)\)$/.exec(content);
	if (spanMatch) {
		content = spanMatch[1]!;
		span = parseInt(spanMatch[2]!, 10);
	}
	return { kind, lineNo: parseInt(match[2]!, 10), text: content, span };
}

/** 解析旧 `path:line:content` 行（ActivityResultLine 已带 filePath） */
function parseLegacyLine(
	line: ActivityResultLine,
): { path: string; lineNo: number; text: string } | null {
	if (line.filePath === undefined) return null;
	return { path: line.filePath, lineNo: line.lineNo ?? 0, text: line.matchText ?? line.text };
}

/**
 * 把 grep 结果行按文件分组，统计每文件匹配数并保留行号/上下文/跨度。
 * @param lines 原始结果行
 * @returns 按首次出现顺序排列的文件分组（空组被剔除）
 */
export function groupGrepResultLines(lines: readonly ActivityResultLine[]): GrepFileGroup[] {
	const groups: GrepFileGroup[] = [];
	const byPath = new Map<string, GrepFileGroup>();
	const dirStack: string[] = [];
	let current: GrepFileGroup | null = null;
	let matchIndex = 0;

	/** 按路径取或建文件组（保持插入顺序） */
	const ensureGroup = (path: string): GrepFileGroup => {
		const existing = byPath.get(path);
		if (existing) return existing;
		const group: GrepFileGroup = { path, displayName: basename(path), matchCount: 0, lines: [] };
		byPath.set(path, group);
		groups.push(group);
		return group;
	};

	/** 单文件无头时回落到合成组 */
	const ensureImplicit = (): GrepFileGroup => {
		if (!current) current = ensureGroup('');
		return current;
	};

	for (const line of lines) {
		const text = line.text ?? '';
		const header = parseHeader(text);
		if (header) {
			if (header.kind === 'dir') {
				dirStack.length = Math.max(0, header.level - 1);
				dirStack[header.level - 1] = header.name;
				current = null;
			} else {
				const dirs = dirStack.slice(0, Math.max(0, header.level - 1));
				current = ensureGroup(joinPath(dirs, header.name));
			}
			continue;
		}

		if (text === '...') {
			if (current) {
				current.lines.push({ kind: 'gap', lineNo: 0, text, span: 0, matchIndex: -1 });
			}
			continue;
		}

		const parsed = parseMatchLine(text);
		if (parsed) {
			const group = ensureImplicit();
			group.lines.push({
				kind: parsed.kind,
				lineNo: parsed.lineNo,
				text: parsed.text,
				span: parsed.span,
				matchIndex: parsed.kind === 'match' ? matchIndex++ : -1,
			});
			if (parsed.kind === 'match') group.matchCount += 1;
			continue;
		}

		const legacy = parseLegacyLine(line);
		if (legacy) {
			const group = ensureGroup(legacy.path);
			group.lines.push({
				kind: 'match',
				lineNo: legacy.lineNo,
				text: legacy.text,
				span: 0,
				matchIndex: matchIndex++,
			});
			group.matchCount += 1;
		}
	}

	return groups.filter((group) => group.lines.length > 0);
}

/**
 * 选择可见文件分组：折叠时只保留前 N 个文件。
 * @param groups 文件分组
 * @param expanded 是否展开全部文件
 * @param limit 折叠阈值，默认 2
 */
export function selectVisibleGrepGroups(
	groups: readonly GrepFileGroup[],
	expanded: boolean,
	limit = GREP_FILE_COLLAPSE_LIMIT,
): GrepVisibleGroups {
	const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
	const visibleGroups = expanded ? groups.slice() : groups.slice(0, safeLimit);
	const hiddenGroups = expanded ? [] : groups.slice(safeLimit);
	return {
		visibleGroups,
		hiddenFileCount: hiddenGroups.length,
		hiddenMatchCount: hiddenGroups.reduce((sum, group) => sum + group.matchCount, 0),
	};
}

/**
 * 选择单文件内可见行：折叠时只保留前 N 行。
 * @param group 文件分组
 * @param expanded 是否展开该文件全部行
 * @param limit 折叠阈值，默认 12
 */
export function selectVisibleGrepLines(
	group: GrepFileGroup,
	expanded: boolean,
	limit = GREP_LINE_COLLAPSE_LIMIT,
): GrepVisibleLines {
	const safeLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
	const visibleLines = expanded ? group.lines.slice() : group.lines.slice(0, safeLimit);
	const hiddenLines = expanded ? [] : group.lines.slice(safeLimit);
	return {
		visibleLines,
		hiddenMatchCount: hiddenLines.filter((line) => line.kind === 'match').length,
		hiddenLineCount: hiddenLines.length,
	};
}
