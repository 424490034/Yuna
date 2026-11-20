/**
 * OpenSSH 客户端配置写回核心。
 *
 * 口径：
 * - 只就地改写本仓库认识的指令，其余行（注释、未知指令、空白与 `=` 风格）原样保留；
 * - Host 定位只认精确模式匹配，`Match` 块与通配别名不参与写回；
 * - 新增 Host 追加在文件末尾，删除 Host 只移除该块。
 */
import { splitSshConfigArgs, stripSshConfigComment } from './sshConfigCore';

/** 可写回的 Host 指令补丁（undefined 不动，空串/空数组删除） */
export interface SshConfigHostPatch {
	/** 真实主机名 */
	hostName?: string;
	/** 登录用户 */
	user?: string;
	/** 端口 */
	port?: number;
	/** 身份文件列表 */
	identityFiles?: readonly string[];
	/** 跳板机 */
	proxyJump?: string;
	/** 代理命令 */
	proxyCommand?: string;
	/** 复用模式 */
	controlMaster?: string;
	/** 复用套接字 */
	controlPath?: string;
	/** 复用保持时长 */
	controlPersist?: string;
}

/** 写回结果 */
export interface SshConfigMutationResult {
	/** 改写后的全文 */
	text: string;
	/** 文本是否发生变化 */
	changed: boolean;
	/** 是否新建了 Host 块 */
	created?: boolean;
}

/** Host 块范围（行下标，end 不含） */
export interface SshConfigHostSpan {
	/** Host 行下标 */
	start: number;
	/** 块结束下标（下一个 Host/Match 或文件末尾） */
	end: number;
	/** Host 模式列表 */
	patterns: string[];
}

/** 拆行结果 */
interface SplitText {
	/** 行数组 */
	lines: string[];
	/** 换行符 */
	eol: string;
	/** 原文是否以换行结尾 */
	finalNewline: boolean;
}

/** 指令行解析结果 */
interface ParsedDirective {
	/** 小写关键字 */
	keyword: string;
	/** 指令参数 */
	args: string[];
}

/** 标量指令映射（补丁键 → OpenSSH 关键字） */
const SCALAR_DIRECTIVES: Array<[keyof SshConfigHostPatch, string]> = [
	['hostName', 'HostName'],
	['user', 'User'],
	['port', 'Port'],
	['proxyJump', 'ProxyJump'],
	['proxyCommand', 'ProxyCommand'],
	['controlMaster', 'ControlMaster'],
	['controlPath', 'ControlPath'],
	['controlPersist', 'ControlPersist'],
];

/** 拆分文本并保留换行风格 */
function splitText(text: string): SplitText {
	return {
		lines: text.split(/\r?\n/),
		eol: text.includes('\r\n') ? '\r\n' : '\n',
		finalNewline: text.endsWith('\n'),
	};
}

/** 按原换行风格拼回文本（拆行时已保留末尾空行，避免重复补换行） */
function joinText(split: SplitText, finalNewline: boolean): string {
	const joined = split.lines.join(split.eol);
	return finalNewline && !joined.endsWith(split.eol) ? `${joined}${split.eol}` : joined;
}

/** 去除注释并解析指令（非指令返回 null） */
function parseDirective(line: string): ParsedDirective | null {
	const code = stripSshConfigComment(line).trim();
	const matched = /^([A-Za-z][A-Za-z0-9]*)\s*(?:=\s*)?(.*)$/.exec(code);
	if (!matched) {
		return null;
	}
	return { keyword: matched[1]!.toLowerCase(), args: splitSshConfigArgs(matched[2] ?? '') };
}

/** 是否 Host/Match 块起始行 */
function isBlockStart(line: string): boolean {
	const keyword = parseDirective(line)?.keyword;
	return keyword === 'host' || keyword === 'match';
}

/** Host 行模式列表（非 Host 行返回 null） */
function hostPatternsOf(line: string): string[] | null {
	const parsed = parseDirective(line);
	if (!parsed || parsed.keyword !== 'host') {
		return null;
	}
	return parsed.args;
}

/** 在行数组中定位精确 Host 模式块 */
function findSpan(lines: readonly string[], host: string): SshConfigHostSpan | null {
	for (let index = 0; index < lines.length; index += 1) {
		const patterns = hostPatternsOf(lines[index]!);
		if (!patterns?.some((pattern) => pattern.toLowerCase() === host.toLowerCase())) {
			continue;
		}
		let end = index + 1;
		while (end < lines.length && !isBlockStart(lines[end]!)) {
			end += 1;
		}
		return { start: index, end, patterns };
	}
	return null;
}

/** 校验 Host 别名（拒绝空白、控制字符与否定模式） */
function validateHost(host: string): void {
	if (!host || host.length > 100 || host.startsWith('!') || !/^[A-Za-z0-9_.\-*?]+$/.test(host)) {
		throw new Error(`Host 别名无效：${host || '(空)'}`);
	}
}

/** 拆出行尾注释（引号内的 `#` 不算注释） */
function splitTrailingComment(line: string): { code: string; comment: string } {
	const code = stripSshConfigComment(line);
	return { code, comment: line.slice(code.length) };
}

/** 取行首缩进 */
function indentOf(line: string): string {
	return /^[ \t]*/.exec(line)?.[0] ?? '';
}

/** 替换指令行的值，保留缩进、关键字大小写、分隔符与行尾注释 */
function replaceDirectiveValue(line: string, keyword: string, value: string): string {
	const { code, comment } = splitTrailingComment(line);
	const matched = new RegExp(`^(\\s*${keyword}\\s*(?:=\\s*)?)(.*)$`, 'i').exec(code);
	if (!matched) {
		return line;
	}
	return `${matched[1]}${value}${comment}`;
}

/** 块内追加位置：插在尾部空行之前，保持块与下一块之间的空行 */
function insertPosition(lines: readonly string[], span: SshConfigHostSpan): number {
	let position = span.end;
	while (position > span.start + 1 && lines[position - 1]!.trim() === '') {
		position -= 1;
	}
	return position;
}

/** 块内指令行缩进（无指令时回退两空格） */
function blockIndent(lines: readonly string[], span: SshConfigHostSpan): string {
	for (let index = span.start + 1; index < span.end; index += 1) {
		if (parseDirective(lines[index]!)) {
			return indentOf(lines[index]!);
		}
	}
	return '  ';
}

/** 在指定区间内查找关键字所在行下标 */
function findKeywordLines(lines: readonly string[], start: number, end: number, keyword: string): number[] {
	const found: number[] = [];
	for (let index = start; index < end; index += 1) {
		if (parseDirective(lines[index]!)?.keyword === keyword.toLowerCase()) {
			found.push(index);
		}
	}
	return found;
}

/** 应用标量指令：替换首个、移除重复，缺失则追加 */
function applyScalar(
	lines: string[],
	host: string,
	keyword: string,
	value: string | undefined
): void {
	if (value === undefined) {
		return;
	}
	const span = findSpan(lines, host);
	if (!span) {
		return;
	}
	const existing = findKeywordLines(lines, span.start + 1, span.end, keyword);
	if (value === '') {
		for (let index = existing.length - 1; index >= 0; index -= 1) {
			lines.splice(existing[index]!, 1);
		}
		return;
	}
	if (existing.length === 0) {
		lines.splice(insertPosition(lines, span), 0, `${blockIndent(lines, span)}${keyword} ${value}`);
		return;
	}
	lines[existing[0]!] = replaceDirectiveValue(lines[existing[0]!]!, keyword, value);
	for (let index = existing.length - 1; index >= 1; index -= 1) {
		lines.splice(existing[index]!, 1);
	}
}

/** 应用身份文件列表：替换首个、移除其余，缺失则追加 */
function applyIdentityFiles(lines: string[], host: string, files: readonly string[] | undefined): void {
	if (files === undefined) {
		return;
	}
	const span = findSpan(lines, host);
	if (!span) {
		return;
	}
	const existing = findKeywordLines(lines, span.start + 1, span.end, 'IdentityFile');
	const indent = existing.length > 0 ? indentOf(lines[existing[0]!]!) : blockIndent(lines, span);
	const firstPosition = existing.length > 0 ? existing[0]! : insertPosition(lines, span);
	for (let index = existing.length - 1; index >= 0; index -= 1) {
		lines.splice(existing[index]!, 1);
	}
	if (files.length > 0) {
		lines.splice(firstPosition, 0, ...files.map((file) => `${indent}IdentityFile ${file}`));
	}
}

/** 新建 Host 块行 */
function buildHostBlock(host: string, patch: SshConfigHostPatch): string[] {
	const block = [`Host ${host}`];
	for (const [key, keyword] of SCALAR_DIRECTIVES) {
		const value = patch[key];
		if (typeof value === 'string' && value !== '') {
			block.push(`  ${keyword} ${value}`);
		} else if (typeof value === 'number') {
			block.push(`  ${keyword} ${value}`);
		}
	}
	for (const file of patch.identityFiles ?? []) {
		block.push(`  IdentityFile ${file}`);
	}
	return block;
}

/**
 * 新增或更新 Host 块（未知指令与格式原样保留）。
 * @param text 原始配置文本
 * @param host Host 别名
 * @param patch 指令补丁
 * @returns 写回结果
 */
export function upsertSshConfigHost(text: string, host: string, patch: SshConfigHostPatch): SshConfigMutationResult {
	validateHost(host);
	const split = splitText(text);
	const span = findSpan(split.lines, host);
	let created = false;
	if (span) {
		for (const [key, keyword] of SCALAR_DIRECTIVES) {
			const value = patch[key];
			const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value : undefined;
			applyScalar(split.lines, host, keyword, text);
		}
		applyIdentityFiles(split.lines, host, patch.identityFiles);
	} else {
		created = true;
		if (split.lines.some((line) => line.trim() !== '')) {
			while (split.lines.length > 0 && split.lines[split.lines.length - 1]!.trim() === '') {
				split.lines.pop();
			}
			split.lines.push('');
		}
		split.lines.push(...buildHostBlock(host, patch));
		split.lines.push('');
	}
	const next = joinText(split, created || split.finalNewline);
	return { text: next, changed: next !== text, created };
}

/**
 * 删除精确匹配的 Host 块。
 * @param text 原始配置文本
 * @param host Host 别名
 * @returns 写回结果
 */
export function removeSshConfigHost(text: string, host: string): SshConfigMutationResult {
	validateHost(host);
	const split = splitText(text);
	const span = findSpan(split.lines, host);
	if (!span) {
		return { text, changed: false };
	}
	split.lines.splice(span.start, span.end - span.start);
	const next = joinText(split, split.finalNewline);
	return { text: next, changed: next !== text };
}

/**
 * 定位 Host 块范围（供调用方判断存在性与块边界）。
 * @param text 配置文本
 * @param host Host 别名
 * @returns 块范围；不存在返回 null
 */
export function findSshConfigHostSpan(text: string, host: string): SshConfigHostSpan | null {
	return findSpan(splitText(text).lines, host);
}
