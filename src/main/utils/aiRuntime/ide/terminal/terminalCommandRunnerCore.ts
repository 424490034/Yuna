/**
 * terminalCommandRunnerCore — 终端会话内命令执行的完成哨兵与工作目录探针核心。
 *
 * 纯函数模块（无 Node/Electron 依赖）：按 shell 语法族分派探针命令，
 * 并解析探针回显中的完成标记与工作目录。
 *
 * 判定要点：
 * - 命令回显行本身含哨兵前缀文本（探针命令原文被回显），因此完成判定
 *   以「退出码字段是数字」为准，并取**最后一个**数字匹配（真实输出总在回显之后）。
 * - 退出码字段非数字（缺失）时，仅当标记位于行首才判为退出码缺失。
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
			// info 其余按 $? 判定 cmdlet 成败（0 / 1）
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

/** 转义正则元字符（token 由调用方生成，仍按不可信输入处理） */
function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 判定匹配位置是否位于行首（此前仅有空白） */
function isAtLineStart(text: string, index: number): boolean {
	const lineStart = text.lastIndexOf('\n', index - 1) + 1;
	return text.slice(lineStart, index).trim() === '';
}

/**
 * 解析完成标记。
 *
 * @param text 会话输出文本
 * @param token 本次执行的探针 token
 * @returns 解析结果
 */
export function parseDoneMarker(text: string, token: string): DoneMarkerResult {
	const re = new RegExp(`${DONE_PREFIX}:([^:\\n]*):${escapeRegExp(token)}__`, 'g');
	let match = re.exec(text);
	let lastExitCode: number | null = null;
	let missingExitCode = false;
	while (match) {
		const raw = match[1] ?? '';
		if (/^-?\d+$/.test(raw)) {
			// info 数字退出码取最后一个匹配（真实输出在回显之后写入）
			lastExitCode = Number(raw);
		} else if (isAtLineStart(text, match.index)) {
			// info 行首标记但退出码不可解析 → 退出码缺失
			missingExitCode = true;
		}
		match = re.exec(text);
	}
	if (lastExitCode !== null) {
		return { state: 'completed', exitCode: lastExitCode };
	}
	if (missingExitCode) {
		return { state: 'missingExitCode', exitCode: null };
	}
	return { state: 'absent', exitCode: null };
}

/**
 * 从文本中解析工作目录标记。
 *
 * 命令回显行与真实输出行都含标记前缀，因此取最后一个路径形态合法的匹配：
 * 真实输出在回显之后写入，且回显载荷含 shell 占位文本（`$PWD` / `%CD%`）或引号包裹。
 *
 * @param text 会话输出文本
 * @param token 本次执行的探针 token
 * @returns 解析结果
 */
export function parseCwdMarker(text: string, token: string): { found: boolean; cwd: string | null } {
	const re = new RegExp(`${CWD_PREFIX}:(.*):${escapeRegExp(token)}__`, 'g');
	let match = re.exec(text);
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

/**
 * 路径载荷合法性：排除 shell 占位文本（`$PWD` / `%CD%`）、引号包裹与 ANSI 残留。
 * 合法路径允许括号等标点（目录名可含 `(` `)`）。
 */
function looksLikePath(value: string): boolean {
	if (!value.trim()) {
		return false;
	}
	// info 含 ESC 的载荷是带 ANSI 残留的回显文本（真实路径不含转义序列）
	if (value.includes('\u001B')) {
		return false;
	}
	// info 引号包裹的是回显文本（真实输出不含引号）
	if (value.startsWith('"') || value.startsWith("'")) {
		return false;
	}
	// info shell 占位文本（未展开的变量）
	return !value.includes('$') && !value.includes('%');
}

/**
 * 剔除探针在输出中的痕迹（回显的探针命令原文与标记本身）。
 *
 * 只移除**片段**而非整行：用户命令的输出可能没有结尾换行，此时探针回显会与
 * 用户输出同处一行，按行剔除会连带丢掉用户输出。
 * 用户命令自身的回显保留（模型已知道命令原文，无需重复；且命令文本可能与输出内容相同）。
 *
 * @param text 会话输出文本
 * @param token 本次执行的探针 token
 * @param probes 本次写入的探针命令原文（回显形态）
 * @returns 清理后的文本
 */
export function stripProbeArtifacts(text: string, token: string, probes: readonly string[]): string {
	let out = text;
	for (const probe of probes) {
		if (probe) {
			out = out.split(probe).join('');
		}
	}
	const escaped = escapeRegExp(token);
	// info 标记本身（含上一轮残留的其它 token 形态）一并剔除
	out = out.replace(new RegExp(`${DONE_PREFIX}:[^:\\n]*?:${escaped}__`, 'g'), '');
	out = out.replace(new RegExp(`${CWD_PREFIX}:[^\\n]*?:${escaped}__`, 'g'), '');
	out = out.replace(new RegExp(`${DONE_PREFIX}:[^\\n]*?__`, 'g'), '');
	out = out.replace(new RegExp(`${CWD_PREFIX}:[^\\n]*?__`, 'g'), '');
	return out;
}
