/**
 * shell 命令链语句解析：识别目录切换与 set -e/+e 语句。
 *
 * 只接受可静态还原的字面量目录操作数；变量展开、通配、命令替换等
 * 无法确定目标时统一标记为不安全，交由调用方放弃记录。
 */

/** 目录操作类型 */
export type ShellChainDirKind = 'cd' | 'pushd' | 'popd';

/** 解析出的目录操作 */
export interface ShellChainDirOperation {
	/** 操作类型 */
	kind: ShellChainDirKind;
	/** 目录操作数；popd 无操作数 */
	operand?: string;
}

/** 解析出的 set 语句 */
export interface ShellChainSetOperation {
	/** 语句结束时是否开启 errexit */
	errexit: boolean;
}

/** 单条语句的安全解析结果 */
export type ShellChainStatementParse =
	| { type: 'dir'; operation: ShellChainDirOperation }
	| { type: 'set'; operation: ShellChainSetOperation }
	| { type: 'unsafe-dir' }
	| { type: 'other' };

/** 未加引号时不允许出现在目录操作数中的 POSIX 元字符 */
const UNQUOTED_FORBIDDEN_POSIX = "\\$`;&|<>(){}*?[]!#\"'";
/** Windows 路径允许反斜杠，仍拒绝展开与命令分隔符 */
const UNQUOTED_FORBIDDEN_WIN = '$`;&|<>(){}*?[]!#"\'';
/** 目录切换语句匹配 */
const DIR_STATEMENT = /^(cd|pushd|popd)(?:\s+([\s\S]*))?$/;
/** 单条 shell 短选项 */
const FLAG_TOKEN = /^[+-][A-Za-z]*$/;
/** set -o 选项名 */
const FLAG_NAME = /^[A-Za-z]+$/;
/** set 语句匹配 */
const SET_STATEMENT = /^set(?:\s+([\s\S]*))?$/;

/**
 * 去掉一层成对引号（仅当首尾引号一致）。
 * @param value 操作数文本
 * @returns 去引号后的文本与是否带引号
 */
function stripPairQuotes(value: string): { text: string; quoted: boolean } {
	const first = value[0];
	const last = value[value.length - 1];
	if (value.length >= 2 && (first === '"' || first === "'") && last === first) {
		return { text: value.slice(1, -1), quoted: true };
	}
	return { text: value, quoted: false };
}

/**
 * 校验目录操作数是否可安全按字面量还原。
 * @param raw 原始操作数
 * @returns 去引号后的字面量；不可还原时 null
 */
export function sanitizeCwdOperand(raw: string): string | null {
	const { text, quoted } = stripPairQuotes(raw.trim());
	if (text === '') return null;
	// info 交互式目录栈选项、家目录展开与命令替换无法可靠还原
	if (text.startsWith('-') || text.startsWith('~')) return null;
	if (/\$|`/.test(text)) return null;
	// info Windows cmd 变量展开（%NAME%）无法静态还原
	if (process.platform === 'win32' && /%[^%]+%/.test(text)) return null;
	const forbidden = process.platform === 'win32' ? UNQUOTED_FORBIDDEN_WIN : UNQUOTED_FORBIDDEN_POSIX;
	for (const ch of text) {
		if (forbidden.includes(ch)) return null;
		if (!quoted && /\s/.test(ch)) return null;
	}
	return text;
}

/**
 * 解析 set 语句的 errexit 终态。
 * @param text 语句文本
 * @returns errexit 状态；非纯选项 set 语句时 null
 */
function parseSetStatement(text: string): ShellChainSetOperation | null {
	const match = SET_STATEMENT.exec(text);
	if (!match) return null;
	const rest = (match[1] ?? '').trim();
	if (rest === '') return null;
	const tokens = rest.split(/\s+/);
	// info 逐项累积，以最后出现的 e 开关为准
	let errexit = false;
	for (let index = 0; index < tokens.length; index += 1) {
		const token = tokens[index];
		// info `-o errexit` / `+o errexit` 双词形态
		if (token === '-o' || token === '+o') {
			const name: string | undefined = tokens[index + 1];
			if (name === undefined || !FLAG_NAME.test(name)) return null;
			if (name === 'errexit') errexit = token === '-o';
			index += 1;
			continue;
		}
		if (!FLAG_TOKEN.test(token)) return null;
		if (token.includes('e')) errexit = token.startsWith('-');
	}
	return { errexit };
}

/**
 * 解析目录切换语句。
 * @param text 语句文本
 * @returns 目录操作；非目录语句返回 other，不安全目录语句返回 unsafe-dir
 */
function parseDirStatement(text: string): ShellChainStatementParse {
	const match = DIR_STATEMENT.exec(text);
	if (!match) return { type: 'other' };
	const kind = match[1] as ShellChainDirKind;
	const rest = (match[2] ?? '').trim();
	if (kind === 'popd') {
		return rest === '' ? { type: 'dir', operation: { kind } } : { type: 'unsafe-dir' };
	}
	// info 跳过选项终止符 `--`
	let operand = rest;
	if (operand.startsWith('-- ')) operand = operand.slice(2).trimStart();
	else if (operand === '--') operand = '';
	const safe = operand === '' ? null : sanitizeCwdOperand(operand);
	if (safe === null) return { type: 'unsafe-dir' };
	return { type: 'dir', operation: { kind, operand: safe } };
}

/**
 * 解析单条语句。
 * @param text 语句文本
 * @returns 语句分类
 */
export function parseChainStatement(text: string): ShellChainStatementParse {
	const set = parseSetStatement(text);
	if (set !== null) return { type: 'set', operation: set };
	return parseDirStatement(text);
}
