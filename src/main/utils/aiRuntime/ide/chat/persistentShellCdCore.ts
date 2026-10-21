/**
 * persistentShellCdCore — 纯目录切换命令识别核心。
 *
 * 纯函数模块：识别「只做目录切换」的 cd 命令（用于会话内执行后回写工作目录）。
 * 含 shell 展开、管道、复合连接、多参数的形态一律不算纯切换。
 */

/** 未加引号时不允许出现在路径中的 shell 元字符 */
const UNQUOTED_FORBIDDEN = "\\$`;&|<>(){}*?[]!#\"";

/** 判定命令是否为纯目录切换 */
export function isPureCdCommand(command: string): boolean {
	if (/[\r\n]/.test(command)) {
		return false;
	}
	const trimmed = command.trim();
	if (trimmed === 'cd') {
		return true;
	}
	if (!trimmed.startsWith('cd') || !/[\s]/.test(trimmed[2] ?? '')) {
		return false;
	}
	let rest = trimmed.slice(2).trim();
	if (rest === '' || rest === '--') {
		return true;
	}
	let hasOptionTerminator = false;
	if (/^--[\s]/.test(rest)) {
		hasOptionTerminator = true;
		rest = rest.slice(2).trimStart();
	}
	if (rest === '') {
		return true;
	}
	const quote = rest[0];
	if (quote === '"' || quote === "'") {
		if (rest.length < 2 || rest[rest.length - 1] !== quote) {
			return false;
		}
		const target = rest.slice(1, -1);
		if (target.includes(quote)) {
			return false;
		}
		if (quote === '"' && /[\\$`\r\n]/.test(target)) {
			return false;
		}
		return !target.startsWith('~');
	}
	for (const ch of rest) {
		if (/\s/.test(ch) || UNQUOTED_FORBIDDEN.includes(ch)) {
			return false;
		}
	}
	if (rest.startsWith('~')) {
		return false;
	}
	if (hasOptionTerminator) {
		return true;
	}
	return !rest.startsWith('-');
}
