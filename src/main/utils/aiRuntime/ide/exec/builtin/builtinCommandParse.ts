/**
 * 简单命令解析：只接受不含管道、重定向、变量展开与通配的单一命令。
 *
 * 命中任何 shell 语法都返回 null，由调用方回退系统 shell；
 * 反斜杠仅转义空白、引号与反斜杠，尽量保留 Windows 路径字面量。
 */
import type { ParsedSimpleCommand } from './builtinCommandTypes';

/** 引号外视为复杂命令的语法字符 */
const SHELL_OPERATORS = new Set(['|', '&', ';', '<', '>', '(', ')', '`', '\n', '\r']);

/** 引号外视为参数展开/通配的字符 */
const EXPANSION_CHARS = new Set(['$', '*', '?', '[', ']', '{', '}']);

/** 前置环境变量赋值（name=value） */
const ENV_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

/** 判断是否为空白字符 */
function isSpace(ch: string): boolean {
	return ch === ' ' || ch === '\t';
}

/** 判断反斜杠是否需要保留（Windows 路径兼容） */
function isEscapable(ch: string): boolean {
	return isSpace(ch) || ch === '"' || ch === "'" || ch === '\\';
}

/**
 * 把命令行解析为单一简单命令。
 * @param raw 原始命令行
 * @returns 解析产物；含 shell 语法或引号不闭合时返回 null
 */
export function parseSimpleCommand(raw: string): ParsedSimpleCommand | null {
	const tokens: string[] = [];
	let current = '';
	let started = false;
	let quote: '"' | "'" | null = null;
	for (let index = 0; index < raw.length; index += 1) {
		const ch = raw[index];
		// info 单引号内全部字面量
		if (quote === "'") {
			started = true;
			if (ch === "'") {
				quote = null;
			} else {
				current += ch;
			}
			continue;
		}
		// info 双引号内仅转义引号、反斜杠与展开字符；展开字符一律回退
		if (quote === '"') {
			started = true;
			if (ch === '"') {
				quote = null;
				continue;
			}
			if (ch === '$' || ch === '`') return null;
			if (ch === '\\') {
				const next = raw[index + 1];
				if (next === undefined) return null;
				if (next === '"' || next === '\\' || next === '$' || next === '`') {
					current += next;
				} else {
					current += `\\${next}`;
				}
				index += 1;
				continue;
			}
			current += ch;
			continue;
		}
		// info 引号外：进入引号
		if (ch === "'" || ch === '"') {
			quote = ch;
			started = true;
			continue;
		}
		// info 引号外反斜杠：仅转义可转义字符，其余保留字面量
		if (ch === '\\') {
			const next = raw[index + 1];
			if (next === undefined) return null;
			current += isEscapable(next) ? next : `\\${next}`;
			started = true;
			index += 1;
			continue;
		}
		// info 管道/重定向/分组等语法交回系统 shell
		if (SHELL_OPERATORS.has(ch) || EXPANSION_CHARS.has(ch)) return null;
		// info 波浪号仅在词首触发展开，交回系统 shell
		if (ch === '~' && !started) return null;
		if (isSpace(ch)) {
			if (started) {
				tokens.push(current);
				current = '';
				started = false;
			}
			continue;
		}
		current += ch;
		started = true;
	}
	// info 引号未闭合视为复杂命令
	if (quote !== null) return null;
	if (started) tokens.push(current);
	if (tokens.length === 0) return null;
	const [name, ...args] = tokens;
	// info 前置环境变量赋值需要 shell 参与，交回系统 shell
	if (ENV_ASSIGNMENT.test(name)) return null;
	return { name, args };
}
