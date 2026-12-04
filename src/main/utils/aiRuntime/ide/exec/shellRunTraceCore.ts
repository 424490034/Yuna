/**
 * 命令运行轨迹核心：把现有执行结果映射为可序列化的结构化 trace。
 *
 * 只记录真实可观测的行为：进程结束方式来自退出码/信号/超时/取消，
 * 目录切换按命令链静态推导（cd/pushd/popd，仅字面量目标），
 * errexit 按命令链中 set -e/+e 的终态判定。
 */
import type { ShellChainAnalysis } from './shellRunTraceChainCore';
import { analyzeShellChain } from './shellRunTraceChainCore';
import { parseChainStatement } from './shellRunTraceChainParseCore';
import { splitShellChainStatements } from './shellRunTraceChainSplitCore';
import type { ShellRunMovedCwd, ShellRunTrace } from './shellProcessTypes';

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
 * 解析纯 cd/pushd 命令的目录操作数。
 * @param command 命令文本
 * @returns 目录操作数；非纯目录切换或含无法可靠解析的展开时返回 null
 */
export function parseCwdCommandOperand(command: string): string | null {
	const statements = splitShellChainStatements(command);
	if (statements === null || statements.length !== 1) return null;
	const parsed = parseChainStatement(statements[0].text);
	if (parsed.type !== 'dir') return null;
	return parsed.operation.operand ?? null;
}

/**
 * 从链分析结果提取最终仍生效的目录切换。
 * @param analysis 链分析结果
 * @param exitCode 退出码
 * @returns 目录切换记录；无净变化或不可确定时 undefined
 */
function movedCwdFromAnalysis(
	analysis: ShellChainAnalysis,
	exitCode: number | null,
): ShellRunMovedCwd | undefined {
	// info 无法确定最终状态时不记录，避免推测
	if (!analysis.determinable) return undefined;
	// info 只记录最终仍然生效的净目录变化，链内被回退的变化不记录
	if (analysis.to === analysis.from) return undefined;
	// info 单条目录命令时非零退出码说明切换失败
	if (analysis.statementCount === 1 && exitCode !== 0) return undefined;
	return { from: analysis.from, to: analysis.to };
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
	const analysis = analyzeShellChain(command, fromCwd);
	if (analysis === null) return undefined;
	return movedCwdFromAnalysis(analysis, exitCode);
}

/**
 * 判断命令链结束时的 errexit 是否仍生效。
 * @param command 命令文本
 * @param cwd 起始工作目录（默认当前进程目录）
 * @returns 结束时的 set -e/errexit 状态；无法确定时为 false
 */
export function detectErrexitEnabled(command: string, cwd: string = process.cwd()): boolean {
	const analysis = analyzeShellChain(command, cwd);
	return analysis !== null && analysis.determinable ? analysis.errexitEnabled : false;
}

/**
 * 构造一条命令的结构化运行轨迹。
 * @param input trace 输入
 * @returns 运行轨迹
 */
export function buildShellRunTrace(input: BuildShellRunTraceInput): ShellRunTrace {
	const exited = buildExited(input);
	const trace: ShellRunTrace = { exited };
	const analysis = analyzeShellChain(input.command, input.cwd);
	const movedCwd = analysis === null ? undefined : movedCwdFromAnalysis(analysis, input.exitCode);
	if (movedCwd) trace.movedCwd = movedCwd;
	// info 只有 set -e 生效期间以非零状态自然结束才算 errexit 命中
	const errexitHit =
		exited.by === 'exit' &&
		input.exitCode !== null &&
		input.exitCode !== 0 &&
		analysis !== null &&
		analysis.determinable &&
		analysis.errexitEnabled;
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
