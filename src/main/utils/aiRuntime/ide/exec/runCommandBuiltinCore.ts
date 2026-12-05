/**
 * run_command 内建命令运行时：在真实 shell 启动前尝试进程内 coreutils。
 *
 * 只接管可安全解析的单一命令；未注册、含 shell 语法或实现异常时返回 null，
 * 由调用方回退真实系统 shell。取消信号与可选截止时间在此统一映射为结果标记。
 */
import type { ShellBuiltinCommandRegistry } from './builtin/builtinCommandTypes';
import { buildShellRunTrace } from './shellRunTraceCore';
import { dispatchBuiltinCommand } from './shellBuiltinCore';
import type { ShellRunTrace } from './shellProcessTypes';

/** 内建命令运行时选项 */
export interface RunCommandBuiltinOptions {
	/** 命令文本 */
	command: string;
	/** 工作目录（相对路径基准） */
	cwd: string;
	/** 环境变量快照 */
	env?: Record<string, string | undefined>;
	/** 标准输入文本 */
	stdin?: string;
	/** 外部取消信号 */
	signal?: AbortSignal;
	/** 独立截止时间毫秒；缺省由调用方通过取消信号控制 */
	timeoutMs?: number | null;
	/** 自定义内建命令注册表 */
	registry?: ShellBuiltinCommandRegistry;
}

/** 内建命令运行时结果 */
export interface RunCommandBuiltinResult {
	/** 标准输出 */
	stdout: string;
	/** 标准错误 */
	stderr: string;
	/** 退出码 */
	exitCode: number;
	/** 是否由取消信号中止 */
	canceled: boolean;
	/** 是否因截止时间中止 */
	timedOut: boolean;
	/** 是否失败（取消、超时或非零退出） */
	failed: boolean;
	/** 运行时长毫秒 */
	durationMs: number;
	/** 结构化运行轨迹 */
	trace?: ShellRunTrace;
}

/** 截止时间结果构造参数 */
interface TimedOutResultInput {
	/** 命令文本 */
	command: string;
	/** 工作目录 */
	cwd: string;
	/** 截止时间毫秒 */
	timeoutMs: number;
	/** 开始时间 */
	startedAt: number;
}

/**
 * 构造截止时间结果。
 * @param input 构造参数
 * @returns 内建运行时结果
 */
function timedOutResult(input: TimedOutResultInput): RunCommandBuiltinResult {
	const trace = buildShellRunTrace({
		command: input.command,
		cwd: input.cwd,
		exitCode: -1,
		signal: null,
		timedOut: true,
		canceled: false,
	});
	return {
		stdout: '',
		stderr: `命令执行超时（${input.timeoutMs}ms）`,
		exitCode: -1,
		canceled: false,
		timedOut: true,
		failed: true,
		durationMs: Date.now() - input.startedAt,
		trace,
	};
}

/**
 * 尝试以进程内内建命令执行一条命令。
 * @param options 运行时选项
 * @returns 执行结果；未接管时返回 null
 */
export async function runCommandBuiltin(
	options: RunCommandBuiltinOptions,
): Promise<RunCommandBuiltinResult | null> {
	// info Windows cmd 变量展开（%NAME%）必须交给真实 shell，避免内建按字面量输出
	if (process.platform === 'win32' && /%\w+%/.test(options.command)) return null;
	// info 开始时间（结果时长统计）
	const startedAt = Date.now();
	// info 内建执行信号：合并外部取消与截止时间
	const controller = new AbortController();
	// info 外部取消：转发到内建执行信号
	let canceled = options.signal?.aborted === true;
	// info 取消回调（监听移除使用同一引用）
	const onAbort = (): void => {
		canceled = true;
		controller.abort();
	};
	if (options.signal) {
		if (options.signal.aborted) {
			controller.abort();
		} else {
			options.signal.addEventListener('abort', onAbort, { once: true });
		}
	}
	// info 规范化截止时间（null 表示由调用方控制取消）
	const timeoutMs =
		options.timeoutMs === undefined || options.timeoutMs === null
			? null
			: Math.max(1, Math.floor(options.timeoutMs));
	// info 截止计时器句柄
	let timer: ReturnType<typeof setTimeout> | undefined;
	// info 截止时间与命令执行竞速：内建未响应信号也能按时返回
	let timedOut = false;
	// info 内建派发任务
	const work = dispatchBuiltinCommand(options.command, {
		cwd: options.cwd,
		...(options.env ? { env: options.env } : {}),
		stdin: options.stdin ?? '',
		signal: controller.signal,
		...(options.registry ? { registry: options.registry } : {}),
	});
	// info 内建派发结果（null 表示未接管）
	let outcome: Awaited<typeof work>;
	try {
		if (timeoutMs === null) {
			outcome = await work;
		} else {
			const deadline = new Promise<null>((resolve) => {
				timer = setTimeout(() => {
					timedOut = true;
					controller.abort();
					resolve(null);
				}, timeoutMs);
			});
			outcome = await Promise.race([work, deadline]);
		}
	} finally {
		if (timer) clearTimeout(timer);
		options.signal?.removeEventListener('abort', onAbort);
	}
	if (timedOut) {
		return timedOutResult({
			command: options.command,
			cwd: options.cwd,
			timeoutMs: timeoutMs ?? 0,
			startedAt,
		});
	}
	if (!outcome) return null;
	const wasCanceled = canceled || outcome.canceled === true;
	// info 内建结果统一给出数字退出码（启动失败等空值按失败处理）
	const exitCode = outcome.exitCode ?? -1;
	// info 按最终退出码与取消状态统一重建 trace，避免派发阶段与运行时状态不一致
	const trace = buildShellRunTrace({
		command: options.command,
		cwd: options.cwd,
		exitCode,
		signal: null,
		timedOut: false,
		canceled: wasCanceled,
	});
	return {
		stdout: outcome.stdout,
		stderr: outcome.stderr,
		exitCode,
		canceled: wasCanceled,
		timedOut: false,
		failed: wasCanceled || exitCode !== 0,
		durationMs: Date.now() - startedAt,
		trace,
	};
}
