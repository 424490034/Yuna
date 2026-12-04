/**
 * 命令运行轨迹核心：把现有执行结果映射为可序列化的结构化 trace。
 *
 * 只记录真实可观测的行为：进程结束方式来自退出码/信号/超时/取消，
 * 目录切换只在纯 cd/pushd 命令成功且目标目录真实存在时记录，
 * errexit 只在命令显式开启 set -e 且以非零状态结束时记录。
 */
import { existsSync, statSync } from 'node:fs';
import * as path from 'node:path';

import type {
	ShellRunMovedCwd,
	ShellRunTrace,
} from './shellProcessTypes';

/** 构造 trace 的输入（全部来自已有执行结果） */
export interface BuildShellRunTraceInput {
	/** 实际执行的命令文本 */
	command: string;
	/** 命令起始工作目录（解析相对路径的基准） */
	cwd: string;
	/** 退出码；不可观测时为 null */
	exitCode: number | null;
	/** 终止信号；正常退出时为 null */
	signal: NodeJS.Signals | null;
	/** 是否因截止时间被强制终止 */
	timedOut?: boolean;
	/** 是否因外部取消被强制终止 */
	canceled?: boolean;
}

/** 未加引号时不允许出现在目录操作数中的 shell 元字符 */
const UNQUOTED_FORBIDDEN_POSIX = "\\$`;&|<>(){}*?[]!#\"'";
/** Windows 路径允许反斜杠，仍拒绝展开与命令分隔符 */
const UNQUOTED_FORBIDDEN_WIN = '$`;&|<>(){}*?[]!#"\'';
/** 纯目录切换命令（cd/pushd）的匹配 */
const CWD_COMMAND = /^(cd|pushd)(?:\s+([\s\S]*))?$/;
/** 命令首条 set 选项匹配（只有开头显式开启才可能触发 errexit） */
const SET_STATEMENT =
	/^\s*set\s+((?:[+-][oO]\s+[A-Za-z]+|[+-][A-Za-z]*)(?:\s+(?:[+-][oO]\s+[A-Za-z]+|[+-][A-Za-z]*))*)/;

/**
 * 构造进程结束观测记录。
 * @param input trace 输入
 * @returns 结束观测记录
 */
function buildExited(input: BuildShellRunTraceInput): ShellRunTrace['exited'] {
	// info 超时/取消由本机强制终止，按信号终止记录；其余按实际退出码判定
	const bySignal = input.signal !== null || input.timedOut === true || input.canceled === true;
	return {
		by: bySignal ? 'signal' : 'exit',
		code: input.exitCode,
		signal: input.signal,
	};
}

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
 * 解析纯 cd/pushd 命令的目录操作数。
 * @param command 命令文本
 * @returns 目录操作数；非纯目录切换或含无法可靠解析的展开时返回 null
 */
export function parseCwdCommandOperand(command: string): string | null {
	// info 多行脚本不是单一目录切换。保留真实执行语义，不做拆解
	if (/[\r\n]/.test(command)) return null;
	const match = CWD_COMMAND.exec(command.trim());
	if (!match) return null;
	let rest = (match[2] ?? '').trim();
	if (rest === '' || rest === '--') return null;
	// info 跳过选项终止符 `--`
	if (rest.startsWith('-- ')) rest = rest.slice(2).trimStart();
	const { text, quoted } = stripPairQuotes(rest);
	if (text === '') return null;
	// info 交互式目录栈选项、绝对展开与命令替换无法可靠还原目标
	if (text.startsWith('-') || text.startsWith('~')) return null;
	if (/\$|`/.test(text)) return null;
	const forbidden = process.platform === 'win32' ? UNQUOTED_FORBIDDEN_WIN : UNQUOTED_FORBIDDEN_POSIX;
	for (const ch of text) {
		if (forbidden.includes(ch)) return null;
		if (!quoted && /\s/.test(ch)) return null;
	}
	return text;
}

/**
 * 观测命令内的真实目录切换。
 * @param command 命令文本
 * @param fromCwd 起始工作目录
 * @param exitCode 退出码
 * @returns 目录切换记录；非成功目录切换或目标未变化时返回 undefined
 */
export function resolveMovedCwd(
	command: string,
	fromCwd: string,
	exitCode: number | null,
): ShellRunMovedCwd | undefined {
	// info 目录切换失败时 shell 不会改变目录，不记录
	if (exitCode !== 0) return undefined;
	const operand = parseCwdCommandOperand(command);
	if (operand === null) return undefined;
	try {
		const from = path.resolve(fromCwd);
		const to = path.resolve(from, operand);
		if (to === from) return undefined;
		if (!existsSync(to) || !statSync(to).isDirectory()) return undefined;
		return { from, to };
	} catch {
		return undefined;
	}
}

/**
 * 判断命令显式开启的 errexit 是否在结束时仍生效。
 * @param command 命令文本
 * @returns 结束时的 set -e/errexit 状态
 */
export function detectErrexitEnabled(command: string): boolean {
	const match = SET_STATEMENT.exec(command);
	if (!match) return false;
	let enabled = false;
	const tokens = match[1].split(/\s+/).filter(Boolean);
	for (let index = 0; index < tokens.length; index += 1) {
		const token = tokens[index];
		// info `-o errexit` / `+o errexit` 双词形态
		if (token === '-o' || token === '+o') {
			if (tokens[index + 1] === 'errexit') {
				enabled = token === '-o';
				index += 1;
			}
			continue;
		}
		// info 组合短选项：只看 e 且以最后出现的开关为准
		if (/^-[A-Za-z]*e[A-Za-z]*$/.test(token)) enabled = true;
		if (/^\+[A-Za-z]*e[A-Za-z]*$/.test(token)) enabled = false;
	}
	return enabled;
}

/**
 * 构造一条命令的结构化运行轨迹。
 * @param input trace 输入
 * @returns 运行轨迹
 */
export function buildShellRunTrace(input: BuildShellRunTraceInput): ShellRunTrace {
	const exited = buildExited(input);
	const trace: ShellRunTrace = { exited };
	const movedCwd = resolveMovedCwd(input.command, input.cwd, input.exitCode);
	if (movedCwd) trace.movedCwd = movedCwd;
	// info 只有 set -e 生效期间以非零状态自然结束才算 errexit 命中
	const errexitHit =
		exited.by === 'exit' &&
		input.exitCode !== null &&
		input.exitCode !== 0 &&
		detectErrexitEnabled(input.command);
	if (errexitHit) trace.errexit = true;
	return trace;
}

/**
 * 把 trace 序列化为工具结果 details 增量。
 * @param trace 运行轨迹
 * @returns 供 details 合并的对象；无轨迹时为空对象
 */
export function serializeShellRunTraceForDetails(
	trace: ShellRunTrace | undefined,
): { trace?: ShellRunTrace } {
	return trace ? { trace } : {};
}
