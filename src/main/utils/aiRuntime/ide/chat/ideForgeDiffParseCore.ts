/**
 * forge diff 解析核心：unified diff 文本 → 文件切片载荷（纯函数，无 IO/无 Electron）。
 *
 * 独立成纯模块的原因：
 * - 解析逻辑可被 worker 线程直接复用（worker 内不得加载 electron 依赖）；
 * - 主线程在 worker 不可用时仍可同进程解析，保证功能可用；
 * - 文件级摘要（超大 diff 回退）与完整 diff 共用同一套切片形状。
 */

/** diff 家族文件条目（unified diff 的单文件切片） */
export interface ForgeDiffFile {
	/** 新路径 */
	path: string;
	/** 旧路径（重命名时） */
	oldPath?: string;
	/** 新增行数 */
	additions: number;
	/** 删除行数 */
	deletions: number;
	/** 变更类型（modified/new/deleted/renamed/binary） */
	changeType: string;
	/** 切片起始行下标（含） */
	startLine: number;
	/** 切片结束行下标（不含） */
	endLine: number;
}

/** diff 载荷（文件清单 + 原文行数组） */
export interface ForgeDiffPayload {
	/** 文件切片清单 */
	files: ForgeDiffFile[];
	/** unified diff 原文行 */
	lines: string[];
}

/** gh api pulls/{n}/files 单条目（patch 对二进制/过大文件缺省） */
export interface GhPrDiffFileEntry {
	/** 文件路径 */
	filename?: string;
	/** 重命名前路径 */
	previous_filename?: string;
	/** 变更状态（added/removed/renamed/modified） */
	status?: string;
	/** 新增行数 */
	additions?: number;
	/** 删除行数 */
	deletions?: number;
	/** unified diff 片段（可缺省） */
	patch?: string;
}

/** 引号包裹的合成 diff 头（含转义序列；路径含空白/控制字符时的形态） */
const QUOTED_DIFF_GIT_HEADER = /^diff --git "((?:\\.|[^"\\])*)" "((?:\\.|[^"\\])*)"$/;

/**
 * 还原引号包裹路径中的转义（\n \r \t \\ \" 与八进制控制符）。
 * @param raw 引号内原文
 * @returns 还原后的路径
 */
function unescapeQuotedDiffPath(raw: string): string {
	return raw.replace(/\\(?:(\d{1,3})|(.))/g, (_match, octal: string | undefined, escaped: string | undefined) => {
		if (octal !== undefined) return String.fromCharCode(Number.parseInt(octal, 8));
		if (escaped === 'n') return '\n';
		if (escaped === 'r') return '\r';
		if (escaped === 't') return '\t';
		return escaped ?? '';
	});
}

/**
 * 匹配 diff --git 头为旧/新路径（普通与引号包裹两形态）。
 * @param line diff 头行
 * @returns 路径对；非 diff 头返回 undefined
 */
function matchDiffGitHeader(line: string): { oldPath: string; path: string } | undefined {
	const quoted = QUOTED_DIFF_GIT_HEADER.exec(line);
	if (quoted) {
		// info 引号内含 a/ b/ 前缀，剥除后得到纯文件路径
		const oldToken = unescapeQuotedDiffPath(quoted[1] ?? '');
		const newToken = unescapeQuotedDiffPath(quoted[2] ?? '');
		return {
			oldPath: oldToken.startsWith('a/') ? oldToken.slice(2) : oldToken,
			path: newToken.startsWith('b/') ? newToken.slice(2) : newToken,
		};
	}
	const plain = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
	if (plain) return { oldPath: plain[1] ?? '', path: plain[2] ?? '' };
	return undefined;
}

/**
 * 解析 unified diff 为按文件切片的载荷（diff --git 头分隔）。
 * @param unified unified diff 文本
 * @returns 载荷（无文件头时 files 为空）
 */
export function parseUnifiedDiff(unified: string): ForgeDiffPayload {
	const lines = unified.length > 0 ? unified.split('\n') : [];
	const files: ForgeDiffFile[] = [];
	let current: ForgeDiffFile | undefined;
	let additions = 0;
	let deletions = 0;
	const finish = (endLine: number): void => {
		if (current) {
			current.endLine = endLine;
			current.additions = additions;
			current.deletions = deletions;
			files.push(current);
		}
	};
	for (let index = 0; index < lines.length; index += 1) {
		const line = lines[index] ?? '';
		const header = matchDiffGitHeader(line);
		if (header) {
			finish(index);
			const oldPath = header.oldPath;
			const path = header.path;
			current = {
				path,
				additions: 0,
				deletions: 0,
				changeType: 'modified',
				startLine: index,
				endLine: index,
			};
			if (oldPath !== path) current.oldPath = oldPath;
			additions = 0;
			deletions = 0;
			continue;
		}
		if (current) {
			if (/^new file mode /.test(line)) current.changeType = 'new';
			else if (/^deleted file mode /.test(line)) current.changeType = 'deleted';
			else if (/^rename from /.test(line)) current.changeType = 'renamed';
			else if (/^Binary files /.test(line) || /^GIT binary patch/.test(line)) current.changeType = 'binary';
			else if (line.startsWith('+') && !line.startsWith('+++')) additions += 1;
			else if (line.startsWith('-') && !line.startsWith('---')) deletions += 1;
		}
	}
	finish(lines.length);
	return { files, lines };
}

/**
 * 只解析文件切片清单（不保留原文行数组，供 worker 回传与列表渲染）。
 * @param unified unified diff 文本
 * @returns 文件切片清单
 */
export function parseUnifiedDiffFiles(unified: string): ForgeDiffFile[] {
	return parseUnifiedDiff(unified).files;
}

/**
 * 格式化合成 diff 头中的路径（含空白/引号/控制字符时引号包裹并转义）。
 * @param prefix a/ 或 b/ 前缀
 * @param path 文件路径
 * @returns diff 头路径 token
 */
export function formatSyntheticDiffPath(prefix: 'a/' | 'b/', path: string): string {
	const prefixedPath = `${prefix}${path}`;
	// info 控制字符/空白/引号/反斜杠触发引号包裹（否则按原样输出）
	const needsQuoting = Array.from(prefixedPath).some((char) => {
		const code = char.charCodeAt(0);
		return code < 32 || /\s/.test(char) || char === '"' || char === '\\';
	});
	if (!needsQuoting) return prefixedPath;
	let escaped = '';
	for (const char of prefixedPath) {
		switch (char) {
			case '\\':
				escaped += '\\\\';
				break;
			case '"':
				escaped += '\\"';
				break;
			case '\n':
				escaped += '\\n';
				break;
			case '\r':
				escaped += '\\r';
				break;
			case '\t':
				escaped += '\\t';
				break;
			default: {
				const code = char.charCodeAt(0);
				escaped += code < 32 ? `\\${code.toString(8).padStart(3, '0')}` : char;
			}
		}
	}
	return `"${escaped}"`;
}

/**
 * 合成 diff --git 头与变更类型行（不写 patch 也能保留文件可见性）。
 * @param file 文件级条目
 * @returns 头部行数组；缺 filename 返回 undefined
 */
function buildSyntheticDiffHeaderLines(file: GhPrDiffFileEntry): { lines: string[]; newPath: string; oldPath: string } | undefined {
	const newPath = file.filename;
	if (!newPath) return undefined;
	const status = file.status ?? 'modified';
	const oldPath = file.previous_filename ?? newPath;
	const oldDiffPath = formatSyntheticDiffPath('a/', oldPath);
	const newDiffPath = formatSyntheticDiffPath('b/', newPath);
	const lines: string[] = [`diff --git ${oldDiffPath} ${newDiffPath}`];
	if (status === 'added') {
		lines.push('new file mode 100644');
	} else if (status === 'removed') {
		lines.push('deleted file mode 100644');
	} else if (status === 'renamed' || file.previous_filename) {
		lines.push(`rename from ${oldPath}`, `rename to ${newPath}`);
	}
	return { lines, newPath, oldPath };
}

/**
 * 由单条文件级 API 条目合成 diff --git 段（段边界与聚合 diff 输出一致）。
 * 无 patch 的条目（二进制/单文件过大）以标记行保留可见性而非丢弃。
 * @param file 文件级条目
 * @returns 合成段；缺 filename 返回 undefined
 */
export function buildSyntheticDiffSection(file: GhPrDiffFileEntry): string | undefined {
	const header = buildSyntheticDiffHeaderLines(file);
	if (!header) return undefined;
	const status = file.status ?? 'modified';
	const lines = [...header.lines];
	if (typeof file.patch === 'string' && file.patch.length > 0) {
		lines.push(status === 'added' ? '--- /dev/null' : `--- ${formatSyntheticDiffPath('a/', header.oldPath)}`);
		lines.push(status === 'removed' ? '+++ /dev/null' : `+++ ${formatSyntheticDiffPath('b/', header.newPath)}`);
		lines.push(file.patch);
	} else {
		lines.push(`* patch unavailable (binary or too large); additions ${file.additions ?? 0}, deletions ${file.deletions ?? 0}`);
	}
	return lines.join('\n');
}

/**
 * 由单条文件级 API 条目合成“摘要段”（不含 patch，仅头与统计标记）。
 * @param file 文件级条目
 * @returns 摘要段；缺 filename 返回 undefined
 */
export function buildSyntheticDiffSummarySection(file: GhPrDiffFileEntry): string | undefined {
	const header = buildSyntheticDiffHeaderLines(file);
	if (!header) return undefined;
	const changeType = mapEntryChangeType(file);
	return [
		...header.lines,
		`* patch omitted from summary (oversized diff); additions ${file.additions ?? 0}, deletions ${file.deletions ?? 0}; change ${changeType}`,
	].join('\n');
}

/**
 * 文件级条目的变更类型短名（列表渲染用）。
 * @param file 文件级条目
 * @returns 变更类型
 */
export function mapEntryChangeType(file: GhPrDiffFileEntry): string {
	if (file.status === 'added') return 'new';
	if (file.status === 'removed') return 'deleted';
	if (file.status === 'renamed' || file.previous_filename) return 'renamed';
	if (file.status === 'binary') return 'binary';
	return 'modified';
}

/**
 * 构建文件级摘要载荷（超大 diff 回退：文件清单 + 头部行，不含 patch）。
 * 统计数直接取 API 条目，避免无 patch 时解析器无法累计增删行。
 * @param entries 文件级 API 条目
 * @returns 渲染正文与文件切片
 */
export function buildSyntheticDiffSummary(entries: readonly GhPrDiffFileEntry[]): ForgeDiffPayload {
	const sections: string[] = [];
	const files: ForgeDiffFile[] = [];
	// info 维护累计行数，避免逐段重复拆分导致 O(n^2)
	let lineCursor = 0;
	for (const entry of entries) {
		const header = buildSyntheticDiffHeaderLines(entry);
		if (!header) continue;
		const section = buildSyntheticDiffSummarySection(entry);
		if (!section) continue;
		const sectionLineCount = section.split('\n').length;
		const file: ForgeDiffFile = {
			path: header.newPath,
			additions: entry.additions ?? 0,
			deletions: entry.deletions ?? 0,
			changeType: mapEntryChangeType(entry),
			startLine: lineCursor,
			endLine: lineCursor + sectionLineCount,
		};
		if (header.oldPath !== header.newPath) file.oldPath = header.oldPath;
		sections.push(section);
		files.push(file);
		lineCursor += sectionLineCount + 1;
	}
	const rendered = sections.length > 0 ? `${sections.join('\n')}\n` : '';
	return { files, lines: rendered.length > 0 ? rendered.split('\n') : [] };
}
