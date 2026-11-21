/**
 * 工具命令宿主：把已挂载的会话设备按命令语义执行。
 *
 * 执行顺序与直接工具调用同源：schema 校验 → 自身审批档位 → 工具执行。
 * 命令执行记录按次产出，供 bash 结果汇总（toolCommands）。
 */
import {
	dispatchXdevTool,
	resolveMountedXdevTool,
	validateDeviceArgs,
	type XdevDispatch,
	type XdevState,
} from './ideXdevCore';
import {
	parseToolCommandArgs,
	renderToolCommandHelp,
	ToolCommandUsageError,
} from './ideToolCommandCore';
import type { UrlToolTier } from './ideUrlRouterTypes';

/** 命令审批请求（tier 为被包裹工具按参数解析出的档位） */
export interface ToolCommandApproveRequest {
	/** 规范工具名 */
	tool: string;
	/** 校验后参数 */
	args: Record<string, unknown>;
	/** 审批档位：read 免审，write/exec 需审批 */
	tier: UrlToolTier;
}

/** 审批回调：true 放行 */
export type ToolCommandApprove = (request: ToolCommandApproveRequest) => Promise<boolean>;

/** 命令派发记录（在设备派发元数据上补充独立退出码） */
export interface ToolCommandDispatch extends XdevDispatch {
	/** 本次命令独立退出码（0 成功、1 执行失败、2 用法错误） */
	exitCode: number;
}

/** 单次命令执行输入 */
export interface ToolCommandRunInput {
	/** 设备状态（挂载集来源） */
	state: XdevState;
	/** 命令名（规范工具名） */
	name: string;
	/** 命令参数 */
	argv: string[];
	/** 工作目录 */
	cwd: string;
	/** stdin 文本（仅裸 `-` 消费） */
	stdin?: string;
	/** 中止信号 */
	signal?: AbortSignal;
	/** 内层流式更新回调 */
	onUpdate?: (partial: { content?: unknown; details?: unknown; isError?: boolean }) => void;
	/** 工具执行上下文扩展（toolCallId 等） */
	context?: Record<string, unknown>;
	/** 审批回调（缺省时 write/exec 档失败关闭） */
	approve?: ToolCommandApprove;
}

/** 单次命令执行输出 */
export interface ToolCommandRunResult {
	/** 标准输出 */
	stdout: string;
	/** 标准错误 */
	stderr: string;
	/** 退出码（0 成功、1 执行失败、2 用法错误） */
	exitCode: number;
	/** 派发记录（bash 结果的 toolCommands 元素） */
	dispatch: ToolCommandDispatch;
	/** 合并后的模型可读文本 */
	text: string;
}

/**
 * 由命令结果构造模型可读文本（错误前缀保证失败可识别）。
 * @param name 命令名
 * @param stdout 标准输出
 * @param stderr 标准错误
 * @param exitCode 退出码
 * @returns 模型可读文本
 */
function formatCommandText(name: string, stdout: string, stderr: string, exitCode: number): string {
	if (exitCode === 0) {
		if (stderr.trim().length === 0) return stdout;
		return stdout.length > 0 ? `${stdout}\n${stderr}` : stderr;
	}
	const body = stderr.trim().length > 0 ? stderr : stdout;
	return `error: ${body.length > 0 ? body : `${name} exited with code ${exitCode}`}`;
}

/**
 * 解析命令自身审批档位（失败关闭到 exec）。
 * @param state 设备状态
 * @param name 命令名
 * @param args 校验后参数
 * @returns 审批档位
 */
function resolveCommandTier(state: XdevState, name: string, args: Record<string, unknown>): UrlToolTier {
	const tool = resolveMountedXdevTool(state, name);
	try {
		return tool?.approvalTier?.(args) ?? 'exec';
	} catch {
		return 'exec';
	}
}

/**
 * 执行单个已挂载工具命令（含 --help、参数校验、审批与输出记录）。
 * @param input 执行输入
 * @returns 执行输出（含派发记录）
 */
export async function runToolCommand(input: ToolCommandRunInput): Promise<ToolCommandRunResult> {
	const { name, argv } = input;
	const helpRequested = argv.some((argument) => argument === '-h' || argument === '--help');
	const mode: XdevDispatch['mode'] = helpRequested ? 'help' : 'execute';
	let dispatch: ToolCommandDispatch = { tool: name, mode, exitCode: 1 };
	const tool = resolveMountedXdevTool(input.state, name);
	if (!tool) {
		const stderr = `${name}: command is no longer available\n`;
		return {
			stdout: '',
			stderr,
			exitCode: 1,
			dispatch,
			text: formatCommandText(name, '', stderr, 1),
		};
	}
	if (helpRequested) {
		if (argv.length !== 1) {
			const help = renderToolCommandHelp({ name, description: tool.description, schema: tool.jsonSchema });
			const stderr = `${name}: --help cannot be combined with invocation arguments\n${help}`;
			return {
				stdout: '',
				stderr,
				exitCode: 2,
				dispatch: { ...dispatch, exitCode: 2 },
				text: formatCommandText(name, '', stderr, 2),
			};
		}
		const help = renderToolCommandHelp({ name, description: tool.description, schema: tool.jsonSchema });
		return {
			stdout: help,
			stderr: '',
			exitCode: 0,
			dispatch: { ...dispatch, exitCode: 0 },
			text: help,
		};
	}

	let args: Record<string, unknown>;
	try {
		args = await parseToolCommandArgs(tool.jsonSchema, argv, {
			cwd: input.cwd,
			stdin: input.stdin ?? '',
			...(input.signal ? { signal: input.signal } : {}),
		});
		// info schema 校验与直接工具调用同源：复用设备参数校验器
		const validation = validateDeviceArgs(tool.jsonSchema, args);
		if (!validation.ok) {
			throw new ToolCommandUsageError(validation.message);
		}
		args = validation.args;
	} catch (error) {
		if (error instanceof ToolCommandUsageError) {
			const help = renderToolCommandHelp({ name, description: tool.description, schema: tool.jsonSchema });
			const stderr = `${name}: ${error.message}\n${help}`;
			return {
				stdout: '',
				stderr,
				exitCode: 2,
				dispatch: { ...dispatch, exitCode: 2 },
				text: formatCommandText(name, '', stderr, 2),
			};
		}
		const stderr = `${name}: ${error instanceof Error ? error.message : String(error)}\n`;
		return {
			stdout: '',
			stderr,
			exitCode: 1,
			dispatch,
			text: formatCommandText(name, '', stderr, 1),
		};
	}

	const tier = resolveCommandTier(input.state, name, args);
	dispatch = { ...dispatch, args, tier };
	// info read 档免审；write/exec 档必须经审批回调，缺省失败关闭
	if (tier !== 'read') {
		const approved = input.approve ? await input.approve({ tool: name, args, tier }) : false;
		if (!approved) {
			const stderr = `${name}: tool call rejected by user\n`;
			return {
				stdout: '',
				stderr,
				exitCode: 1,
				dispatch: { ...dispatch, exitCode: 1 },
				text: formatCommandText(name, '', stderr, 1),
			};
		}
	}

	try {
		const outcome = await dispatchXdevTool(input.state, name, JSON.stringify(args), {
			...(input.signal ? { signal: input.signal } : {}),
			...(input.onUpdate ? { onUpdate: input.onUpdate } : {}),
			context: {
				...(input.context ?? {}),
				// info 命令执行点已完成审批：打标短路内层权限门的二次弹窗
				xdevApproved: true,
				xdevPolicyKey: name,
			},
		});
		const imageNotes = (outcome.result.images ?? []).map(
			(image) => `[image ${image.mimeType} ${Buffer.byteLength(image.data, 'base64')} bytes]`,
		);
		const stdout = [outcome.result.text, ...imageNotes].filter((line) => line.length > 0).join('\n');
		const exitCode = outcome.result.isError ? 1 : 0;
		const finalDispatch: ToolCommandDispatch = {
			tool: name,
			mode: 'execute',
			exitCode,
			args,
			...(outcome.xdev.tier ? { tier: outcome.xdev.tier } : { tier }),
			...(outcome.result.details !== undefined ? { inner: outcome.result.details } : {}),
		};
		return {
			stdout: exitCode === 0 ? stdout : '',
			stderr: exitCode === 0 ? '' : stdout,
			exitCode,
			dispatch: finalDispatch,
			text: formatCommandText(name, exitCode === 0 ? stdout : '', exitCode === 0 ? '' : stdout, exitCode),
		};
	} catch (error) {
		// info 中止类错误原样上抛，其余转为命令失败文本（模型可恢复）
		if (
			input.signal?.aborted ||
			(error instanceof Error && (error.name === 'AbortError' || error.name === 'ToolAbortError'))
		) {
			throw error;
		}
		const stderr = `${name}: ${error instanceof Error ? error.message : String(error)}\n`;
		return {
			stdout: '',
			stderr,
			exitCode: 1,
			dispatch: { ...dispatch, exitCode: 1 },
			text: formatCommandText(name, '', stderr, 1),
		};
	}
}
