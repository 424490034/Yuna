/**
 * 选择性提交补丁核心：把完整内容快照渲染为 git unified patch。
 *
 * 提交流程已知每个路径要提交的确切内容，直接从 HEAD 内容渲染到目标内容，
 * 无需重算工作区补丁的偏移或上下文。路径按 git 记录格式编码：可逐字回读时
 * 保持原文（含空格与 Unicode），无法回读时回退为 C 引号形式。
 */

import { changedRegions } from './selectiveAttributionCore';

/** 上下文行数（与 git diff 默认一致） */
const CONTEXT = 3;
/** 无行尾换行标记键后缀 */
const NO_EOL = '\u0000no-eol';
/** patch 中的无换行标记 */
const NO_EOL_MARKER = '\\ No newline at end of file';

/** 常用控制字符的 C 短转义 */
const C_NAMED_ESCAPES: Readonly<Record<string, string>> = {
	'"': '"',
	'\\': '\\',
	'\u0007': 'a',
	'\b': 'b',
	'\f': 'f',
	'\n': 'n',
	'\r': 'r',
	'\t': 't',
	'\u000b': 'v',
};

/** 文件一侧的状态：文本内容与 git mode（100644/100755/120000） */
export interface FileState {
	text: string;
	mode: string;
}

/** 路径是否必须 C 引号才能被补丁记录正确解析：引号、反斜杠或控制字节 */
export function pathNeedsQuoting(input: string): boolean {
	for (const char of input) {
		const code = char.codePointAt(0) ?? 0;
		if (char === '"' || char === '\\' || code < 0x20 || code === 0x7f) {
			return true;
		}
	}
	return false;
}

/** 编码为 git 记录的路径：必须转义时整体加引号，Unicode 字符逐字保留 */
export function encodeGitDiffPath(input: string): string {
	if (!pathNeedsQuoting(input)) {
		return input;
	}
	let out = '';
	for (const char of input) {
		const named = C_NAMED_ESCAPES[char];
		if (named !== undefined) {
			out += `\\${named}`;
			continue;
		}
		const code = char.codePointAt(0) ?? 0;
		out += code < 0x20 || code === 0x7f ? `\\${code.toString(8).padStart(3, '0')}` : char;
	}
	return `"${out}"`;
}

/** 把未加引号的 `a/<old> b/<new>` 载荷按 ` b/` 边界拆分，优先两侧同一路径 */
export function splitDiffGitHeaderPaths(payload: string): [string, string] | undefined {
	const candidates: Array<[string, string]> = [];
	if (payload.startsWith('a/')) {
		let from = 0;
		for (;;) {
			const index = payload.indexOf(' b/', from);
			if (index < 0) {
				break;
			}
			const right = payload.slice(index + 1);
			if (right.length > 'b/'.length) {
				candidates.push([payload.slice(0, index), right]);
			}
			from = index + 1;
		}
	}
	const equal = candidates.find(
		([left, right]) => left.slice('a/'.length) === right.slice('b/'.length),
	);
	if (equal) {
		return equal;
	}
	return candidates.length === 1 ? candidates[0] : undefined;
}

/** 渲染 diff --git 头：逐字形式可回读时保持原文，否则回退为 C 引号 */
export function formatDiffGitHeader(oldPath: string, newPath: string): string {
	const verbatim = `a/${oldPath} b/${newPath}`;
	const split = splitDiffGitHeaderPaths(verbatim);
	const resolvable =
		!pathNeedsQuoting(oldPath) &&
		!pathNeedsQuoting(newPath) &&
		split !== undefined &&
		split[0] === `a/${oldPath}` &&
		split[1] === `b/${newPath}`;
	if (resolvable) {
		return `diff --git ${verbatim}`;
	}
	return `diff --git ${encodeGitDiffPath(`a/${oldPath}`)} ${encodeGitDiffPath(`b/${newPath}`)}`;
}

/** 拆成补丁行：未终止的末行与同文本的已终止行区分 */
function patchLines(text: string | null): string[] {
	if (text === null || text === '') {
		return [];
	}
	const lines = text.split('\n');
	if (lines[lines.length - 1] === '') {
		lines.pop();
	} else {
		lines[lines.length - 1] += NO_EOL;
	}
	return lines;
}

/** 渲染一行补丁（含无换行标记） */
function renderLine(prefix: string, key: string): string {
	return key.endsWith(NO_EOL)
		? `${prefix}${key.slice(0, -NO_EOL.length)}\n${NO_EOL_MARKER}\n`
		: `${prefix}${key}\n`;
}

/** `start,count` 区块范围；零长度范围指向其前一行 */
function hunkRange(start: number, count: number): string {
	return `${count === 0 ? start : start + 1},${count}`;
}

/**
 * 把 repo-relative 路径从 before 状态转换为 after 状态的 unified patch。
 * null 表示文件不存在；内容与模式都相同时返回空串。
 */
export function formatTextPatch(
	filePath: string,
	before: FileState | null,
	after: FileState | null,
): string {
	if (before?.text === after?.text && before?.mode === after?.mode) {
		return '';
	}
	const oldLines = patchLines(before?.text ?? null);
	const newLines = patchLines(after?.text ?? null);
	const oldPath = encodeGitDiffPath(`a/${filePath}`);
	const newPath = encodeGitDiffPath(`b/${filePath}`);
	let out = `${formatDiffGitHeader(filePath, filePath)}\n`;
	if (!before && after) {
		out += `new file mode ${after.mode}\n`;
	} else if (before && !after) {
		out += `deleted file mode ${before.mode}\n`;
	} else if (before && after && before.mode !== after.mode) {
		out += `old mode ${before.mode}\nnew mode ${after.mode}\n`;
	}
	const regions = changedRegions(oldLines, newLines);
	if (regions.length === 0) {
		return out;
	}
	out += `--- ${before === null ? '/dev/null' : oldPath}\n`;
	out += `+++ ${after === null ? '/dev/null' : newPath}\n`;
	let first = 0;
	while (first < regions.length) {
		let last = first;
		while (last + 1 < regions.length && regions[last + 1].i1 - regions[last].i2 <= 2 * CONTEXT) {
			last++;
		}
		const oldStart = Math.max(0, regions[first].i1 - CONTEXT);
		const oldEnd = Math.min(oldLines.length, regions[last].i2 + CONTEXT);
		const newStart = regions[first].j1 - (regions[first].i1 - oldStart);
		const newEnd = regions[last].j2 + (oldEnd - regions[last].i2);
		out += `@@ -${hunkRange(oldStart, oldEnd - oldStart)} +${hunkRange(newStart, newEnd - newStart)} @@\n`;
		let cursor = oldStart;
		for (let index = first; index <= last; index++) {
			const region = regions[index];
			for (; cursor < region.i1; cursor++) {
				out += renderLine(' ', oldLines[cursor]);
			}
			for (let n = region.i1; n < region.i2; n++) {
				out += renderLine('-', oldLines[n]);
			}
			for (let n = region.j1; n < region.j2; n++) {
				out += renderLine('+', newLines[n]);
			}
			cursor = region.i2;
		}
		for (; cursor < oldEnd; cursor++) {
			out += renderLine(' ', oldLines[cursor]);
		}
		first = last + 1;
	}
	return out;
}
