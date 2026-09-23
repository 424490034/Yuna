/**
 * gitStatusV2Core — `git status --porcelain=v2` 输出解析纯函数（无 IO 依赖，便于单测）。
 *
 * v2 行格式：
 * - `1 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <path>`
 * - `2 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <X><score> <path>\t<origPath>`（重命名）
 * - `u <XY> <sub> <m1> <m2> <m3> <mW> <h1> <h2> <h3> <path>`（冲突）
 * - `? <path>`（untracked）/ `! <path>`（ignored，仅在 --ignored 时出现）
 *
 * 产出三分区：staged（index 相对 HEAD 有变更）/ unstaged（工作区相对 index 有变更）/ conflict。
 */

import path from 'node:path';
import { parsePorcelainPath, statusLabelFromXy } from './gitCore';

/** 单条变更条目（工作区相对路径视角） */
export interface GitStatusV2Entry {
	/** 工作区相对路径（重命名条目为新路径） */
	rel: string;
	/** XY 两字母状态（冲突/未跟踪按语义合成） */
	xy: string;
	/** 徽标字母（复用 v1 statusLabelFromXy 语义） */
	label: string;
	/** 是否位于暂存区（X 位非 '.'） */
	staged: boolean;
	/** 是否位于工作区（Y 位非 '.' 或 untracked） */
	unstaged: boolean;
	/** 是否 untracked（仅出现在 unstaged 分区） */
	untracked: boolean;
	/** 重命名原路径（仅重命名条目携带） */
	renamedFrom?: string;
}

/** 解析结果：分区列表 + 与既有消费契约兼容的 pathStatus/changedPaths 平面映射 */
export interface GitStatusV2Result {
	entries: GitStatusV2Entry[];
	/** 暂存区变更（工作区相对路径） */
	stagedRels: string[];
	/** 工作区变更（含 untracked；工作区相对路径） */
	unstagedRels: string[];
	/** 冲突文件（工作区相对路径） */
	conflictRels: string[];
	/** 全部变更路径（staged ∪ unstaged ∪ conflict，保持出现顺序） */
	changedPaths: string[];
	/** 路径 → { xy, label }（与 v1 消费契约一致；冲突条目 xy='UU'） */
	pathStatus: Record<string, { xy: string; label: string }>;
	/** 渲染层遗留 lines 形状（`XY rel`） */
	lines: string[];
}

/** 按字段下标取行 token（空格分隔；path 为剩余整段，保留内部空格） */
function tokenize(line: string): string[] | null {
	const parts = line.split(' ');
	return parts.length >= 2 ? parts : null;
}

/** 解析单条 v2 记录为条目（无法识别返回 null 由调用方跳过） */
function parseEntry(
	kind: '1' | '2' | 'u' | '?' | '!',
	tokens: string[],
	root: string,
	topLevel: string,
): GitStatusV2Entry | null {
	if (kind === '?') {
		const rel = mapPath(tokens.slice(1).join(' '), root, topLevel);
		if (!rel) {
			return null;
		}
		return { rel, xy: '??', label: 'U', staged: false, unstaged: true, untracked: true };
	}
	if (kind === 'u') {
		// u <XY> <sub> <m1..m3> <mW> <h1..h3> <path> → path 从第 9 个 token 起
		const rel = mapPath(tokens.slice(9).join(' '), root, topLevel);
		if (!rel) {
			return null;
		}
		return { rel, xy: 'UU', label: 'U', staged: true, unstaged: true, untracked: false };
	}
	const xy = (tokens[1] ?? '..').slice(0, 2).padEnd(2, '.');
	if (kind === '1') {
		// 1 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <path> → path 从第 9 个 token 起
		const rel = mapPath(tokens.slice(8).join(' '), root, topLevel);
		if (!rel) {
			return null;
		}
		return buildEntry(rel, xy);
	}
	// kind === '2'：2 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <X><score> <path>\t<origPath>
	const rest = tokens.slice(9).join(' ');
	const tabIdx = rest.indexOf('\t');
	if (tabIdx < 0) {
		return null;
	}
	const rel = mapPath(rest.slice(0, tabIdx), root, topLevel);
	const orig = mapPath(rest.slice(tabIdx + 1), root, topLevel);
	if (!rel || !orig) {
		return null;
	}
	const entry = buildEntry(rel, xy);
	entry.renamedFrom = orig;
	return entry;
}

/** 组装普通条目（XY → staged/unstaged 判定 + 徽标） */
function buildEntry(rel: string, xy: string): GitStatusV2Entry {
	const x = xy[0] ?? '.';
	const y = xy[1] ?? '.';
	return {
		rel,
		xy,
		label: statusLabelFromXy(xy),
		staged: x !== '.',
		unstaged: y !== '.',
		untracked: false,
	};
}

/** 仓库相对路径 → 工作区相对路径（越界返回 null；路径按 porcelain 引号规则还原） */
function mapPath(rawPath: string, root: string, topLevel: string): string | null {
	const repoRel = parsePorcelainPath(rawPath);
	if (!repoRel) {
		return null;
	}
	if (root === topLevel) {
		return repoRel;
	}
	const abs = path.resolve(topLevel, repoRel);
	const rel = path.relative(root, abs).replace(/\\/g, '/');
	if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
		return null;
	}
	return rel;
}

/**
 * 解析 `git status --porcelain=v2 --branch` 的变更区输出（branch 行 `#` 前缀忽略）。
 * root/topLevel 用于子目录工作区的路径映射（与 v1 collectGitStatus 同语义）。
 */
export function parseGitStatusV2(
	stdout: string,
	root: string,
	topLevel: string,
): GitStatusV2Result {
	const result: GitStatusV2Result = {
		entries: [],
		stagedRels: [],
		unstagedRels: [],
		conflictRels: [],
		changedPaths: [],
		pathStatus: {},
		lines: [],
	};
	const seen = new Set<string>();
	for (const line of stdout.split(/\r?\n/)) {
		if (!line || line.startsWith('#')) {
			continue;
		}
		const kind = line[0] as '1' | '2' | 'u' | '?' | '!' | undefined;
		if (kind !== '1' && kind !== '2' && kind !== 'u' && kind !== '?') {
			continue;
		}
		const tokens = tokenize(line);
		if (!tokens) {
			continue;
		}
		const entry = parseEntry(kind, tokens, root, topLevel);
		if (!entry) {
			continue;
		}
		result.entries.push(entry);
		// info 同一路径可能同时出现在 staged/unstaged（XY=MM）：changedPath 去重、xy 保留首见（v1 兼容平面视图）
		if (!seen.has(entry.rel)) {
			seen.add(entry.rel);
			result.changedPaths.push(entry.rel);
			result.pathStatus[entry.rel] = { xy: entry.xy, label: entry.label };
			result.lines.push(`${entry.xy} ${entry.rel}`);
		}
		if (entry.staged) {
			result.stagedRels.push(entry.rel);
		}
		if (entry.unstaged) {
			result.unstagedRels.push(entry.rel);
		}
		if (entry.xy === 'UU') {
			result.conflictRels.push(entry.rel);
		}
	}
	return result;
}
