/**
 * 命令词法切分核心：把命令文本切为带位置区间的 token 序列。
 *
 * 只做改写所需的词法（引号/转义/重定向/操作符），不做参数级语义解析：
 * 每个 token 携带原文区间，改写按区间拼接，未涉及的片段逐字保留。
 */
import { UrlFsError } from './types';

/** token 种类：普通词 / 重定向操作符 / 其余 shell 操作符 */
export type UrlShellTokenKind = 'word' | 'redirect' | 'operator';

/** 重定向方向 */
export type UrlShellRedirectMode = 'in' | 'out' | 'append';

/** 单个命令 token（携带原文区间） */
export interface UrlShellToken {
	/** token 种类 */
	kind: UrlShellTokenKind;
	/** 原文切片（含引号与转义；改写按 start/end 区间替换） */
	raw: string;
	/** word 的去引号值；redirect/operator 为空串 */
	value: string;
	/** word 是否含引号或转义（引号内的 glob 不展开） */
	quoted: boolean;
	/** 重定向方向（kind 为 redirect 时有效） */
	mode?: UrlShellRedirectMode;
	/** raw 起始下标（含） */
	start: number;
	/** raw 结束下标（不含） */
	end: number;
}

/** 区间替换项（按 start 升序不重叠） */
export interface UrlShellTokenReplacement {
	/** 替换起始下标（含） */
	start: number;
	/** 替换结束下标（不含） */
	end: number;
	/** 替换文本 */
	text: string;
}

/** shell 操作符字符集（word 扫描的终止字符） */
const OPERATOR_CHARS = new Set([' ', '\t', '\r', '\n', ';', '&', '|', '<', '>', '(', ')']);

/**
 * 在当前位置尝试识别重定向：`<`、`>`、`>>`、`>|` 及数字 fd 前缀。
 * heredoc（`<<`、`<<<`、`<<-`）与 fd 复制（`>&`、`<&`）归入普通操作符，不改写后续词。
 * @param command 命令文本
 * @param index 当前下标
 * @returns 命中返回 token；否则 null
 */
function tryRedirect(command: string, index: number): UrlShellToken | null {
	const rest = command.slice(index);
	const match = /^(\d*)(<<<|<<-|<<|>>|>\||>|<)/.exec(rest);
	if (!match) return null;
	const [raw, digits, op] = match;
	// info fd 复制操作符（>& / <& 后接 &）：按普通操作符透传
	if (op === '>' && command[index + raw.length] === '&') {
		return { kind: 'operator', raw: `${raw}&`, value: '', quoted: false, start: index, end: index + raw.length + 1 };
	}
	if (op === '<' && command[index + raw.length] === '&') {
		return { kind: 'operator', raw: `${raw}&`, value: '', quoted: false, start: index, end: index + raw.length + 1 };
	}
	// info heredoc 系列：定界词与其内容不做 URL 改写
	if (op === '<<<' || op === '<<-' || op === '<<') {
		void digits;
		return { kind: 'operator', raw, value: '', quoted: false, start: index, end: index + raw.length };
	}
	const mode: UrlShellRedirectMode = op === '<' ? 'in' : op === '>>' ? 'append' : 'out';
	return { kind: 'redirect', raw, value: '', quoted: false, mode, start: index, end: index + raw.length };
}

/**
 * 扫描一个普通词：剥引号/转义得到去引号值，遇未加引号的操作符字符终止。
 * @param command 命令文本
 * @param index 起始下标
 * @returns word token；引号未闭合抛 EINVAL
 */
function scanWord(command: string, index: number): UrlShellToken {
	let i = index;
	let value = '';
	let quoted = false;
	while (i < command.length) {
		const ch = command[i];
		// info 单引号：内部逐字保留，不处理任何转义
		if (ch === "'") {
			quoted = true;
			const close = command.indexOf("'", i + 1);
			if (close === -1) throw new UrlFsError('EINVAL', 'Unterminated single quote in command');
			value += command.slice(i + 1, close);
			i = close + 1;
			continue;
		}
		// info 双引号：仅识别转义的 " ` $ \，其余字符原样
		if (ch === '"') {
			quoted = true;
			i += 1;
			let closed = false;
			while (i < command.length) {
				const inner = command[i];
				if (inner === '\\' && i + 1 < command.length && '"`$\\'.includes(command[i + 1])) {
					value += command[i + 1];
					i += 2;
					continue;
				}
				if (inner === '"') {
					closed = true;
					i += 1;
					break;
				}
				value += inner;
				i += 1;
			}
			if (!closed) throw new UrlFsError('EINVAL', 'Unterminated double quote in command');
			continue;
		}
		// info 反斜杠转义：下一字符逐字保留
		if (ch === '\\') {
			if (i + 1 >= command.length) throw new UrlFsError('EINVAL', 'Dangling escape in command');
			quoted = true;
			value += command[i + 1];
			i += 2;
			continue;
		}
		if (OPERATOR_CHARS.has(ch)) break;
		value += ch;
		i += 1;
	}
	return { kind: 'word', raw: command.slice(index, i), value, quoted, start: index, end: i };
}

/**
 * 把命令文本切分为 token 序列（保留每个 token 的原文区间）。
 * @param command 命令文本
 * @returns token 列表（按位置升序）
 */
export function tokenizeUrlShellCommand(command: string): UrlShellToken[] {
	const tokens: UrlShellToken[] = [];
	let i = 0;
	while (i < command.length) {
		const ch = command[i];
		// info 空白跳过（区间不产出 token）
		if (ch === ' ' || ch === '\t' || ch === '\r') {
			i += 1;
			continue;
		}
		// info 行首注释：跳到行尾
		if (ch === '#') {
			const nl = command.indexOf('\n', i);
			i = nl === -1 ? command.length : nl;
			continue;
		}
		const redirect = tryRedirect(command, i);
		if (redirect) {
			tokens.push(redirect);
			i = redirect.end;
			continue;
		}
		// info 两字符操作符优先
		if ((ch === '&' || ch === '|' || ch === ';') && command[i + 1] === ch) {
			tokens.push({ kind: 'operator', raw: command.slice(i, i + 2), value: '', quoted: false, start: i, end: i + 2 });
			i += 2;
			continue;
		}
		// info 单字符操作符与换行
		if (ch === ';' || ch === '&' || ch === '|' || ch === '(' || ch === ')' || ch === '\n') {
			tokens.push({ kind: 'operator', raw: ch, value: '', quoted: false, start: i, end: i + 1 });
			i += 1;
			continue;
		}
		const word = scanWord(command, i);
		// info 零长保护（异常入口不产出空 token）
		if (word.end === i) {
			i += 1;
			continue;
		}
		tokens.push(word);
		i = word.end;
	}
	return tokens;
}

/**
 * 按区间替换组装改写后的命令（替换项按 start 升序、不重叠）。
 * @param command 原始命令
 * @param replacements 替换项列表
 * @returns 改写后的命令
 */
export function applyUrlShellReplacements(command: string, replacements: readonly UrlShellTokenReplacement[]): string {
	const ordered = [...replacements].sort((a, b) => a.start - b.start);
	let out = '';
	let cursor = 0;
	for (const item of ordered) {
		out += command.slice(cursor, item.start) + item.text;
		cursor = item.end;
	}
	return out + command.slice(cursor);
}

/** 无引号需求的安全字符集（路径可原样交给 shell） */
const BARE_WORD_RE = /^[A-Za-z0-9_@%+=:,./\\-]+$/;

/**
 * 按 shell 字符串族给改写后的路径加引号。
 * posix 族对 `"` `$` 反引号与反斜杠做反斜杠转义；cmd 族只转义双引号。
 * @param word 待引用的词
 * @param family shell 字符串族（缺省 posix）
 * @returns 可安全嵌入命令行的词
 */
export function quoteUrlShellWord(word: string, family: 'posix' | 'cmd' = 'posix'): string {
	// info 安全字符集原样返回（绝大多数真实路径不需引号）
	if (BARE_WORD_RE.test(word)) return word;
	if (family === 'cmd') return `"${word.replace(/"/g, '""')}"`;
	return `"${word.replace(/([\\`"$])/g, '\\$1')}"`;
}
