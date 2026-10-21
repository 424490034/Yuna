/**
 * terminalCommandRunnerCore — 终端会话内命令执行的完成哨兵与工作目录探针核心。
 *
 * 纯函数模块（无 Node/Electron 依赖）：按 shell 语法族分派探针命令，
 * 并解析探针回显中的完成标记与工作目录。标记中的退出码必须是数字，
 * 因此「命令回显行」里的占位文本不会被误判为完成。
 */

/** 终端 shell 语法族 */
export type TerminalShellFamily = 'posix' | 'powershell' | 'cmd' | 'unknown';

/** 完成标记前缀 */
const DONE_PREFIX = '__YUNA_DONE__';

/** 工作目录标记前缀 */
const CWD_PREFIX = '__YUNA_CWD__';

/** 按可执行文件路径判定 shell 语法族 */
export function detectShellFamily(shellPath: string): TerminalShellFamily {
	const base = shellPath.replace(/\\/g, '/').split('/').pop()?.toLowerCase() ?? '';
	if (base.includes('powershell') || base.includes('pwsh')) {
		return 'powershell';
	}
	if (base === 'cmd' || base === 'cmd.exe') {
		return 'cmd';
	}
	const posixNames = ['bash', 'sh', 'zsh', 'fish', 'dash', 'ksh'];
	if (posixNames.some((name) => base === name || base.startsWith(`${name}.`))) {
		return 'posix';
	}
	return 'unknown';
}

/** 构建完成探针命令：回显「标记 + 退出码 + token」 */
export function buildDoneProbe(family: TerminalShellFamily, token: string): string {
	switch (family) {
		case 'posix':
			// info token 作为独立参数传入：命令回显里不出现完整标记，杜绝回显误判
			return `printf '${DONE_PREFIX}:%s:%s__\\n' "$?" "${token}"`;
		case 'powershell':
			// info PowerShell 的 $LASTEXITCODE 只被外部程序更新：非零取真实码，
			// info 其余用 $? 判定 cmdlet 成功与否（0 / 1）
			return (
				`Write-Output ("${DONE_PREFIX}:" + ` +
				`$(if ($LASTEXITCODE -ne 0) { $LASTEXITCODE } elseif ($?) { 0 } else { 1 }) + ` +
				`":${token}__")`
			);
		case 'cmd':
			return `echo ${DONE_PREFIX}:%ERRORLEVEL%:${token}__`;
		default:
			return '';
	}
}

/**
 * 构建退出码重置行（仅 PowerShell 需要）。
 * PowerShell 的 $LASTEXITCODE 只被外部程序更新，会保留上一次外部程序的退出码；
 * 执行用户命令前先清零，避免读到上一条命令的残留退出码。
 */
export function buildExitCodeReset(family: TerminalShellFamily, token: string): string {
	if (family !== 'powershell') {
		return '';
	}
	return `$global:LASTEXITCODE = 0 # ${token}`;
}

/** 构建工作目录探针命令：回显「标记 + 当前目录 + token」 */
export function buildCwdProbe(family: TerminalShellFamily, token: string): string {
	switch (family) {
		case 'posix':
			return `printf '${CWD_PREFIX}:%s:%s__\\n' "$PWD" "${token}"`;
		case 'powershell':
			return `Write-Output ("${CWD_PREFIX}:" + $PWD.Path + ":${token}__")`;
		case 'cmd':
			return `echo ${CWD_PREFIX}:%CD%:${token}__`;
		default:
			return '';
	}
}

/** 完成标记解析状态 */
export type DoneMarkerState = 'completed' | 'missingExitCode' | 'absent';

/** 完成标记解析结果 */
export type DoneMarkerResult = {
	/** 解析状态：完成 / 标记在但退出码不可解析 / 标记不存在 */
	state: DoneMarkerState;
	/** 退出码（仅 completed 时有效） */
	exitCode: number | null;
};

/**
 * 解析完成标记。
 *
 * 判定规则：
 * - 退出码字段是数字 → 完成（退出码字段为数字时不会与命令回显混淆，
 *   因为回显里的字段是 `%s` / `%ERRORLEVEL%` / `$(if ...)` 这类占位文本）。
 * - 标记位于行首但退出码字段不是数字 → 退出码缺失（命令结束但拿不到退出状态）。
 * - 其余情况（只有回显、无标记）→ 标记不存在。
 *
 * 多个匹配时取最后一个符合条件的：真实输出总在命令回显之后写入。
 */
export function parseDoneMarker(text: string, token: string): DoneMarkerResult {
	const re = new RegExp(`${DONE_PREFIX}:([^:\\n]*):${token}__`, 'g');
	let matched = false;
	let match: RegExpExecArray | null = re.exec(text);
	while (match) {
		const raw = match[1] ?? '';
		if (/^-?\d+$/.test(raw)) {
			return { state: 'completed', exitCode: Number(raw) };
		}
		// info 行首标记 + 非数字退出码 → 退出码缺失（命令回显行不在行首，不计）
		if (isAtLineStart(text, match.index)) {
			matched = true;
		}
		match = re.exec(text);
	}
	return matched ? { state: 'missingExitCode', exitCode: null } : { state: 'absent', exitCode: null };
}

/** 判定匹配位置是否位于行首（此前仅有空白） */
function isAtLineStart(text: string, index: number): boolean {
	const lineStart = text.lastIndexOf('\n', index - 1) + 1;
	return text.slice(lineStart, index).trim() === '';
}

/** ESC 字符（ANSI 转义序列起始） */
const ESC = '\u001B';

/** 路径载荷合法性：排除占位文本（%CD% / $PWD / 引号包裹 / ANSI 残留） */
function looksLikePath(value: string): boolean {
	if (!value.trim()) {
		return false;
	}
	// info 含 ESC 的载荷是带 ANSI 残留的回显文本（真实路径不含转义序列）
	if (value.includes(ESC)) {
		return false;
	}
	return !/[%'"`$()]/.test(value);
}

/**
 * 从文本中解析工作目录标记。
 *
 * 命令回显行与真实输出行都含标记前缀，因此取最后一个路径形态合法的匹配：
 * 真实输出在回显之后写入，且路径不含占位符、引号与 ANSI 残留。
 */
export function parseCwdMarker(text: string, token: string): { found: boolean; cwd: string | null } {
	const re = new RegExp(`${CWD_PREFIX}:(.*):${token}__`, 'g');
	let match: RegExpExecArray | null = re.exec(text);
	let candidate: string | null = null;
	while (match) {
		const raw = (match[1] ?? '').trim();
		if (looksLikePath(raw)) {
			candidate = raw;
		}
		match = re.exec(text);
	}
	if (candidate === null) {
		return { found: false, cwd: null };
	}
	return { found: true, cwd: candidate };
}

/** 剔除所有含 token 的行（探针回显行 + 标记行） */
export function stripTokenLines(text: string, token: string): string {
	return text
		.split('\n')
		.filter((line) => !line.includes(token))
		.join('\n');
}
