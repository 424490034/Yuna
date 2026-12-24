/**
 * unified diff 行级解析（容错）。
 *
 * hunk 内部的行按 `@@ -a[,b] +c[,d] @@` 头声明的剩余行数配额判定归属：
 * 配额未耗尽时一律是内容行（按首字节分类），因此 hunk 内以 `---`/`+++` 开头的
 * 内容行（SQL 注释、Markdown 分隔线、顶层 `--`/`++` 文本）不会被误认成文件头。
 * 配额耗尽或畸形（combined `@@@`、计数非数字）时回落到按前缀的宽松判定。
 */

/** unified diff 单行的分类结果 */
export type UnifiedDiffLineKind =
	/** 文件头/元信息行（diff --git、index、---、+++、二进制标记、\ 标记） */
	| 'meta'
	/** @@ hunk 头 */
	| 'hunk'
	/** + 新增内容行 */
	| 'add'
	/** - 删除内容行 */
	| 'del'
	/** 上下文行（空格前缀或无前缀） */
	| 'context'
	/** hunk 内 \ No newline 标记（不参与内容重建） */
	| 'skip';

/** hunk 头声明的旧/新行数配额 */
export type UnifiedDiffHunkCounts = { old: number; new: number };

/** hunk 头之外的元信息行前缀 */
const DIFF_META_PREFIXES = [
	'diff --git',
	'index ',
	'--- ',
	'+++ ',
	'Binary files ',
	'GIT binary patch',
] as const;

/**
 * 解析两段式 `@@ -a[,b] +c[,d] @@` 头的旧/新行数；省略计数按 1。
 * combined（@@@）与畸形头返回 null（调用方按无配额处理）。
 * @param header hunk 头行
 * @returns 旧/新行数配额，无法解析时为 null
 */
export function parseUnifiedDiffHunkCounts(header: string): UnifiedDiffHunkCounts | null {
	if (!header.startsWith('@@ ')) return null;
	const parts = header.slice(3).split(' ');
	const oldPart = parts[0];
	const newPart = parts[1];
	if (oldPart === undefined || newPart === undefined || parts[2] !== '@@') return null;
	if (!oldPart.startsWith('-') || !newPart.startsWith('+')) return null;
	const parseCount = (range: string): number | null => {
		const [start, count = '1'] = range.split(',');
		if (start === undefined || !/^\d+$/.test(start) || !/^\d+$/.test(count)) return null;
		return Number(count);
	};
	const oldCount = parseCount(oldPart.slice(1));
	const newCount = parseCount(newPart.slice(1));
	if (oldCount === null || newCount === null) return null;
	return { old: oldCount, new: newCount };
}

/**
 * hunk 外（或配额无效时）按前缀的宽松判定：裸 `--`/`++` 行保持删除/新增语义。
 * @param line 待判定行
 * @returns 行分类
 */
function classifyLoose(line: string): UnifiedDiffLineKind {
	if (line.startsWith('+') && !line.startsWith('+++')) return 'add';
	if (line.startsWith('-') && !line.startsWith('---')) return 'del';
	return 'context';
}

/**
 * 判定 hunk 外的元信息行。
 * @param line 待判定行
 * @returns 命中返回 meta，否则 null
 */
function classifyMeta(line: string): UnifiedDiffLineKind | null {
	for (const prefix of DIFF_META_PREFIXES) {
		if (line.startsWith(prefix)) return 'meta';
	}
	if (line.startsWith('\\')) return 'meta';
	return null;
}

/**
 * 逐行分类 unified diff：hunk 配额未耗尽时按首字节归位内容行，
 * 其余按元信息前缀与宽松规则判定。
 * @param lines diff 按行拆分后的数组
 * @returns 与输入等长的分类数组
 */
export function classifyUnifiedDiffLines(lines: readonly string[]): UnifiedDiffLineKind[] {
	const kinds: UnifiedDiffLineKind[] = [];
	let owedOld = 0;
	let owedNew = 0;
	for (const line of lines) {
		if (owedOld > 0 || owedNew > 0) {
			const first = line.charAt(0);
			if (first === '-') {
				owedOld = Math.max(0, owedOld - 1);
				kinds.push('del');
				continue;
			}
			if (first === '+') {
				owedNew = Math.max(0, owedNew - 1);
				kinds.push('add');
				continue;
			}
			if (first === ' ' || first === '') {
				owedOld = Math.max(0, owedOld - 1);
				owedNew = Math.max(0, owedNew - 1);
				kinds.push('context');
				continue;
			}
			if (first === '\\') {
				kinds.push('skip');
				continue;
			}
			// 计数超报：该行按 hunk 外规则重新判定
			owedOld = 0;
			owedNew = 0;
		}
		if (line.startsWith('@@')) {
			kinds.push('hunk');
			const counts = parseUnifiedDiffHunkCounts(line);
			owedOld = counts?.old ?? 0;
			owedNew = counts?.new ?? 0;
			continue;
		}
		kinds.push(classifyMeta(line) ?? classifyLoose(line));
	}
	return kinds;
}
