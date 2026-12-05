/**
 * shell 命令链切分：安全拆出顶层 &&/;/|| 语句。
 *
 * 引号、转义、反引号与 $(...) 内部的连接符不参与切分；遇到单 &、管道、
 * 多行脚本等无法安全静态推导的结构时放弃整条链。
 */

/** 命令分隔符 */
export type ShellChainSeparator = ';' | '&&' | '||';

/** 链中的一条语句 */
export interface ShellChainStatement {
	/** 语句文本（已去首尾空白） */
	text: string;
	/** 语句前的分隔符；首条为 null */
	separator: ShellChainSeparator | null;
}

/**
 * 切分命令链为顶层语句，忽略引号与命令替换内部的连接符。
 * @param command 命令文本
 * @returns 语句列表；含无法安全切分的结构时 null
 */
export function splitShellChainStatements(command: string): ShellChainStatement[] | null {
	// info 多行脚本可能含 heredoc 等结构，不做链解析
	if (/[\r\n]/.test(command)) return null;
	const statements: ShellChainStatement[] = [];
	// info 当前语句累积文本
	let current = '';
	// info 当前语句前的分隔符；首条为 null
	let separator: ShellChainSeparator | null = null;
	// info 当前引号状态
	let quote: '"' | "'" | null = null;
	// info 是否位于反引号命令替换中
	let inBacktick = false;
	// info 命令替换 $(...) 的括号深度
	let parenDepth = 0;
	const flush = (next: ShellChainSeparator): boolean => {
		const text = current.trim();
		if (text === '') return false;
		statements.push({ text, separator });
		current = '';
		separator = next;
		return true;
	};
	for (let index = 0; index < command.length; index += 1) {
		const char: string = command[index];
		const next: string | undefined = command[index + 1];
		if (quote === "'") {
			current += char;
			if (char === "'") quote = null;
			continue;
		}
		if (quote === '"') {
			current += char;
			if (char === '\\' && next !== undefined) {
				current += next;
				index += 1;
				continue;
			}
			if (char === '"') quote = null;
			continue;
		}
		if (inBacktick) {
			current += char;
			if (char === '\\' && next !== undefined) {
				current += next;
				index += 1;
				continue;
			}
			if (char === '`') inBacktick = false;
			continue;
		}
		// info 命令替换内部不参与顶层切分，仅维护括号深度
		if (parenDepth > 0) {
			current += char;
			if (char === '(') parenDepth += 1;
			else if (char === ')') parenDepth -= 1;
			continue;
		}
		if (char === '\\') {
			current += char;
			if (next !== undefined) {
				current += next;
				index += 1;
			}
			continue;
		}
		if (char === "'") {
			quote = "'";
			current += char;
			continue;
		}
		if (char === '"') {
			quote = '"';
			current += char;
			continue;
		}
		if (char === '`') {
			inBacktick = true;
			current += char;
			continue;
		}
		if (char === '$' && next === '(') {
			parenDepth = 1;
			current += '$(';
			index += 1;
			continue;
		}
		// info 行内注释直接丢弃剩余内容
		if (char === '#' && (current.trim() === '' || /[\s;&|]$/.test(current))) break;
		if (char === '&') {
			// info 单 & 后台语义无法安全静态推导，直接放弃切分
			if (next !== '&') return null;
			if (!flush('&&')) return null;
			index += 1;
			continue;
		}
		if (char === '|') {
			// info 管道会创建子 shell，目录变化不作用于父进程
			if (next !== '|') return null;
			if (!flush('||')) return null;
			index += 1;
			continue;
		}
		if (char === ';') {
			if (!flush(';')) return null;
			continue;
		}
		current += char;
	}
	if (quote !== null || inBacktick || parenDepth > 0) return null;
	const tail = current.trim();
	if (tail !== '') statements.push({ text: tail, separator });
	// info 只有分号允许以空语句收尾；悬空的 && / || 视为无法解析
	else if (separator !== null && separator !== ';') return null;
	return statements.length > 0 ? statements : null;
}
