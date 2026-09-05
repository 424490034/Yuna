/* eslint-disable no-control-regex -- 终端输出清洗与转义识别必须显式匹配 ESC/控制字符，属规则允许的特殊场景 */
/**
 * 终端认证提示检测工具。
 *
 * 提供输出尾部缓存维护与认证提示（password / passphrase）识别能力，
 * 并对 ANSI/OSC 转义序列、退格等控制字符进行清洗，
 * 供终端会话层在 pty 输出流中检测密码/口令输入提示。
 */

// 终端会话认证提示类型：password（密码）或 passphrase（私钥口令）
export type TerminalSessionAuthPromptKind = 'password' | 'passphrase';

// 追加输出块到尾部缓存，并截断到固定长度，防止无限增长
export function appendTerminalAuthPromptTail(previousTail: string, chunk: string): string {
	return (previousTail + chunk).slice(-512);
}

// 从输出尾部检测认证提示；命中则返回提示文本与类型，否则返回 null
export function detectTerminalAuthPrompt(
	tail: string
): { prompt: string; kind: TerminalSessionAuthPromptKind } | null {
	// 清洗转义序列后的可读尾部
	const printableTail = sanitizeTerminalPromptTail(tail);
	// 匹配以 password/passphrase 结尾的提示行
	const match = /([^\r\n]*?(password|passphrase)[^\r\n]*:\s*)$/i.exec(printableTail);
	if (!match) {
		return null;
	}
	// 提示文本
	const prompt = match[1]?.trim() ?? '';
	if (!prompt) {
		return null;
	}
	return {
		prompt,
		kind: /passphrase/i.test(prompt) ? 'passphrase' : 'password',
	};
}

// 清洗终端输出尾部：去除 OSC/ANSI 转义、处理退格、压缩空白与控制字符
export function sanitizeTerminalPromptTail(input: string): string {
	// 待清洗文本
	let text = input;
	text = stripOscSequences(text);
	text = stripAnsiSequences(text);
	text = applyBackspaces(text);
	text = text.replace(/\r/g, '\n');
	text = text.replace(/[^\S\n]+/g, ' ');
	text = text.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
	text = text.replace(/\n{2,}/g, '\n');
	return text.slice(-256);
}

// 去除 OSC 转义序列（ESC ] ... BEL 或 ESC \）
function stripOscSequences(input: string): string {
	return input.replace(/\u001B\][^\u0007\u001B]*(?:\u0007|\u001B\\)/g, '');
}

// 去除 ANSI CSI 转义序列与其他 ESC 引导序列
function stripAnsiSequences(input: string): string {
	return input
		.replace(/\u001B\[[0-?]*[ -/]*[@-~]/g, '')
		.replace(/\u001B[@-Z\\-_]/g, '');
}

// 应用退格与删除字符（\b、DEL），模拟终端回删效果
function applyBackspaces(input: string): string {
	// 逐字符处理后的结果栈
	const out: string[] = [];
	for (const ch of input) {
		if (ch === '\b' || ch === '\u007f') {
			out.pop();
			continue;
		}
		out.push(ch);
	}
	return out.join('');
}
