/**
 * shell 命令派发：补丁前置、工具命令宿主与宿主 shell 共享同一入口。
 *
 * 模型给出的一条命令先判断是否为 apply_patch 调用；命中且有补丁处理器时
 * 直接应用补丁，否则尝试工具命令宿主；两者都未接管时才启动宿主 shell 进程。
 */
import type { XdevState } from '../chat/ideXdevCore';
import type { ToolCommandApprove, ToolCommandRunResult } from '../chat/ideToolCommandHostCore';
import { parseToolCommandLine, runToolCommandLine } from '../chat/ideToolCommandShellCore';
import { applyPatchShellInput } from './applyPatchShellCore';
import { dispatchBuiltinCommand, type BuiltinCommandDispatchOptions } from './shellBuiltinCore';
import { runShellProcess } from './shellProcessCore';
import type { ShellProcessOptions, ShellProcessResult } from './shellProcessTypes';

/** 工具命令宿主选项 */
export interface ToolCommandDispatchOptions {
	/** 挂载设备状态 */
	state: XdevState;
	/** 命令执行目录（@FILE 相对路径基准） */
	cwd: string;
	/** 标准输入文本 */
	stdin?: string;
	/** 中止信号 */
	signal?: AbortSignal;
	/** 工具命令自身审批回调 */
	approve?: ToolCommandApprove;
	/** 工具调用 id（执行记录键） */
	toolCallId?: string;
	/** 工具执行上下文扩展 */
	context?: Record<string, unknown>;
	/** 内层流式更新回调 */
	onUpdate?: (partial: { content?: unknown; details?: unknown; isError?: boolean }) => void;
}

/** 命令派发选项 */
export interface ShellCommandDispatchOptions {
	/** apply_patch 补丁处理器；缺省时 apply_patch 交回宿主 shell */
	applyPatch?: (patch: string) => Promise<ShellProcessResult> | ShellProcessResult;
	/** 工具命令宿主选项；缺省时不接管工具命令 */
	toolCommand?: ToolCommandDispatchOptions;
	/** 内建命令派发选项；缺省启用默认内建命令 */
	builtin?: BuiltinCommandDispatchOptions;
	/** 宿主 shell 进程选项 */
	shell?: ShellProcessOptions;
}

/**
 * 构造命令失败结果。
 * @param command 命令文本
 * @param stderr 标准错误
 * @param exitCode 退出码
 * @returns 执行结果
 */
function failure(command: string, stderr: string, exitCode: number): ShellProcessResult {
	return {
		command,
		stdout: '',
		stderr,
		exitCode,
		signal: null,
		timedOut: false,
		canceled: false,
		failed: true,
		durationMs: 0,
	};
}

/**
 * 把工具命令结果映射为 shell 结果。
 * @param command 命令文本
 * @param result 工具命令结果
 * @returns shell 执行结果
 */
function fromToolCommand(command: string, result: ToolCommandRunResult): ShellProcessResult {
	return {
		command,
		stdout: result.stdout,
		stderr: result.stderr,
		exitCode: result.exitCode,
		signal: null,
		timedOut: false,
		canceled: false,
		failed: result.exitCode !== 0,
		durationMs: 0,
	};
}

/**
 * 派发一条 shell 命令。
 * @param command 命令文本
 * @param options 派发选项
 * @returns 执行结果
 */
export async function dispatchShellCommand(
	command: string,
	options: ShellCommandDispatchOptions = {},
): Promise<ShellProcessResult> {
	const patch = applyPatchShellInput(command);
	// info 补丁处理器存在即接管 apply_patch，避免宿主 shell 缺少该程序
	if (options.applyPatch && patch !== undefined) {
		if (patch === null) {
			return failure(command, 'apply_patch requires a patch body: apply_patch <<\'EOF\' … EOF\n', 2);
		}
		const result = await options.applyPatch(patch);
		return { ...result, command };
	}
	if (options.toolCommand) {
		const parsed = parseToolCommandLine(command, options.toolCommand.state);
		if (parsed) {
			const result = await runToolCommandLine({
				command,
				state: options.toolCommand.state,
				cwd: options.toolCommand.cwd,
				...(options.toolCommand.stdin !== undefined ? { stdin: options.toolCommand.stdin } : {}),
				...(options.toolCommand.signal ? { signal: options.toolCommand.signal } : {}),
				...(options.toolCommand.approve ? { approve: options.toolCommand.approve } : {}),
				...(options.toolCommand.toolCallId ? { toolCallId: options.toolCommand.toolCallId } : {}),
				...(options.toolCommand.context ? { context: options.toolCommand.context } : {}),
				...(options.toolCommand.onUpdate ? { onUpdate: options.toolCommand.onUpdate } : {}),
			});
			if (result) return fromToolCommand(command, result);
		}
	}
	// info 内建命令优先于系统 shell；未注册或含 shell 语法时返回 null 回退
	const builtinSignal = options.builtin?.signal ?? options.shell?.signal;
	const builtinOptions: BuiltinCommandDispatchOptions = {
		cwd: options.builtin?.cwd ?? options.shell?.cwd,
		env: options.builtin?.env ?? options.shell?.env,
		...(options.builtin?.stdin !== undefined ? { stdin: options.builtin.stdin } : {}),
		...(options.builtin?.registry ? { registry: options.builtin.registry } : {}),
		...(options.builtin?.enabled !== undefined ? { enabled: options.builtin.enabled } : {}),
		...(builtinSignal ? { signal: builtinSignal } : {}),
	};
	const builtinResult = await dispatchBuiltinCommand(command, builtinOptions);
	if (builtinResult) return builtinResult;
	return runShellProcess({ command }, options.shell);
}
