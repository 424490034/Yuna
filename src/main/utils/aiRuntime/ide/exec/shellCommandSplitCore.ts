/**
 * shell 命令静态切分：把真实命令文本按顶层分隔符拆成实际运行的程序步骤。
 *
 * 只做文本层切分，不执行任何命令；引号、转义、反引号与 `$(...)` 内部不参与切分，
 * `&` 需区分后台与重定向。切分结果用于按程序展示，不伪造运行轨迹。
 */

/** 一个被切分出的程序步骤基础信息 */
export interface ShellCommandProgram {
	/** 程序名（首个字面量词的末段）；首词含引号/展开/通配时缺省 */
	name?: string;
	/** 单行源码预览（压平空白并截断） */
	label: string;
}

/** 单条步骤源码最大展示长度 */
const LABEL_MAX = 120;

/** 单条命令最多保留的步骤数 */
const STEP_MAX = 32;

/** 形如 KEY=value 的前置环境赋值 */
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

/** 可安全直接展示为程序名的字面量词（不含引号/展开/通配） */
const LITERAL_WORD = /^[\w./+@%:,~-]+$/;

/** 复合语句保留关键字：本身不是程序 */
const RESERVED_WORDS = new Set<string>([
	'if',
	'then',
	'else',
	'elif',
	'fi',
	'while',
	'until',
	'do',
	'done',
	'for',
	'case',
	'esac',
	'!',
	'{',
	'}',
	'(',
	')',
]);

/**
 * 把命令文本按顶层分隔符切成片段。
 * 换行、分号、竖线为语句/管道边界；`&` 区分后台与重定向（`&>`/`>&`/`2>&1` 不切）。
 * @param command 命令文本
 * @returns 片段文本列表（不含空片段）
 */
function splitTopLevelSegments(command: string): string[] {
	// 结果片段
	const segments: string[] = [];
	// 当前片段累积文本
	let current = '';
	// 当前引号状态
	let quote: '"' | "'" | null = null;
	// 上一字符是否为转义前缀
	let escaped = false;
	// 是否位于反引号命令替换中
	let inBacktick = false;
	// `$(...)` 括号深度
	let paren = 0;
	// 收集当前片段
	const flush = (): void => {
		const text = current.trim();
		if (text) segments.push(text);
		current = '';
	};
	for (let i = 0; i < command.length; i += 1) {
		const ch = command[i];
		const next = command[i + 1];
		if (escaped) {
			current += ch;
			escaped = false;
			continue;
		}
		// 单引号内无转义，仅双引号/普通态允许反斜杠转义
		if (ch === '\\' && quote !== "'") {
			current += ch;
			escaped = true;
			continue;
		}
		if (quote) {
			current += ch;
			if (ch === quote) quote = null;
			continue;
		}
		if (inBacktick) {
			current += ch;
			if (ch === '`') inBacktick = false;
			continue;
		}
		if (paren > 0) {
			current += ch;
			if (ch === '(') paren += 1;
			else if (ch === ')') paren -= 1;
			continue;
		}
		if (ch === "'" || ch === '"') {
			quote = ch;
			current += ch;
			continue;
		}
		if (ch === '`') {
			inBacktick = true;
			current += ch;
			continue;
		}
		if (ch === '$' && next === '(') {
			paren = 1;
			current += '$(';
			i += 1;
			continue;
		}
		// 换行、分号与竖线都是语句/管道边界
		if (ch === '\n' || ch === ';' || ch === '|') {
			flush();
			continue;
		}
		if (ch === '&') {
			const prev = current[current.length - 1];
			// 重定向 `&>` / `>&` / `2>&1` 里的 & 不是后台分隔符
			if (prev === '>' || prev === '<' || next === '>') {
				current += ch;
				continue;
			}
			flush();
			continue;
		}
		current += ch;
	}
	flush();
	return segments;
}

/**
 * 从一条语句文本提取程序名：跳过前置赋值与保留字后取首个字面量词。
 * @param segment 语句文本
 * @returns 程序名；首词含引号/展开/通配时为 undefined
 */
function extractProgramName(segment: string): string | undefined {
	const words = segment.split(/\s+/);
	for (const word of words) {
		if (!word) continue;
		if (ASSIGNMENT.test(word)) continue;
		if (RESERVED_WORDS.has(word)) continue;
		if (!LITERAL_WORD.test(word)) return undefined;
		const base = word.split(/[\\/]/).pop();
		return base && base.length > 0 ? base : undefined;
	}
	return undefined;
}

/**
 * 截断单行源码预览。
 * @param text 已压平空白的单行文本
 * @returns 截断后的文本
 */
function truncateLabel(text: string): string {
	if (text.length <= LABEL_MAX) return text;
	return `${text.slice(0, LABEL_MAX - 1)}…`;
}

/**
 * 判断片段是否为纯标点/纯重定向等不构成程序的语句。
 * @param segment 语句文本
 * @returns 是否应跳过
 */
function isNoiseSegment(segment: string): boolean {
	// 纯括号/花括号片段不是程序
	if (/^[{}()\s]+$/.test(segment)) return true;
	// 注释片段不执行
	if (segment.startsWith('#')) return true;
	const words = segment.split(/\s+/);
	const first = words[0] ?? '';
	// 单字保留关键字（then/do/fi 等）不是程序
	if (RESERVED_WORDS.has(first) && words.length === 1) return true;
	// 纯重定向（如 `2>err`）不是程序
	if (/^[0-9]*[<>]/.test(first) && extractProgramName(segment) === undefined) return true;
	return false;
}

/**
 * 把真实命令文本分解为有序程序步骤。
 * @param command 命令文本
 * @returns 程序步骤（不含空项，受 STEP_MAX 封顶）
 */
export function decomposeShellCommandPrograms(
	command: string | undefined,
): ShellCommandProgram[] {
	const text = command?.trim();
	if (!text) return [];
	const programs: ShellCommandProgram[] = [];
	for (const segment of splitTopLevelSegments(text)) {
		const collapsed = segment.replace(/\s+/g, ' ').trim();
		if (!collapsed || isNoiseSegment(collapsed)) continue;
		const name = extractProgramName(collapsed);
		programs.push({ ...(name ? { name } : {}), label: truncateLabel(collapsed) });
		if (programs.length >= STEP_MAX) break;
	}
	return programs;
}
