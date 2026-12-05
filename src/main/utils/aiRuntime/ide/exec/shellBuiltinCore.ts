/**
 * 内建命令扩展接口：宿主 shell 启动前注入的函数/别名定义，以及进程内命令派发。
 *
 * 定义片段沿用可扩展契约：每个内建命令给出当前 shell 下的定义片段，
 * 按注册顺序拼接后放在用户命令之前。命令派发则优先接管可安全解析的单一命令，
 * 未注册或含 shell 语法的命令交回真实系统 shell。
 */
import * as path from 'node:path';

import { parseSimpleCommand } from './builtin/builtinCommandParse';
import type {
	BuiltinCommandContext,
	BuiltinCommandOutcome,
	ShellBuiltinCommand,
	ShellBuiltinCommandRegistry,
} from './builtin/builtinCommandTypes';
import { DEFAULT_SHELL_BUILTIN_COMMANDS } from './builtin/defaultBuiltinCommands';
import { buildShellRunTrace } from './shellRunTraceCore';
import type { ShellProcessResult } from './shellProcessTypes';

export type {
	BuiltinCommandContext,
	BuiltinCommandOutcome,
	ShellBuiltinCommand,
	ShellBuiltinCommandRegistry,
} from './builtin/builtinCommandTypes';

/** 一个内建命令定义 */
export interface ShellBuiltin {
	/** 命令名（同一注册表内唯一，不允许空白与控制字符） */
	name: string;
	/** 当前 shell 下的定义片段（函数或别名） */
	definition: string;
}

/** 内建命令注册表 */
export interface ShellBuiltinRegistry {
	/** 注册或替换同名内建命令 */
	register(builtin: ShellBuiltin): void;
	/** 按名查找 */
	resolve(name: string): ShellBuiltin | undefined;
	/** 按注册顺序列出全部定义 */
	list(): ShellBuiltin[];
	/** 渲染为可置于用户命令之前的前缀 */
	render(): string;
}

/** 命令名合法性（shell 标识符习惯，额外允许点与连字符） */
const BUILTIN_NAME = /^[A-Za-z_][A-Za-z0-9_.-]*$/;

/**
 * 校验内建命令定义。
 * @param builtin 待校验定义
 */
function assertBuiltin(builtin: ShellBuiltin): void {
	if (!BUILTIN_NAME.test(builtin.name)) {
		throw new Error(`内建命令名非法：${JSON.stringify(builtin.name)}`);
	}
	if (builtin.definition.trim().length === 0) {
		throw new Error(`内建命令定义为空：${builtin.name}`);
	}
}

/**
 * 把内建命令定义渲染为 shell 前缀。
 * @param builtins 内建命令列表
 * @returns 定义串（末尾带换行）；空列表为空串
 */
export function renderShellBuiltins(builtins: readonly ShellBuiltin[]): string {
	const definitions = builtins.map((builtin) => builtin.definition.trim()).filter(Boolean);
	return definitions.length > 0 ? `${definitions.join('\n')}\n` : '';
}

/**
 * 创建内建命令注册表。
 * @param initial 初始定义
 * @returns 注册表实例
 */
export function createShellBuiltinRegistry(initial: readonly ShellBuiltin[] = []): ShellBuiltinRegistry {
	const entries = new Map<string, ShellBuiltin>();
	const registry: ShellBuiltinRegistry = {
		register(builtin: ShellBuiltin): void {
			assertBuiltin(builtin);
			entries.set(builtin.name, { ...builtin });
		},
		resolve(name: string): ShellBuiltin | undefined {
			const found = entries.get(name);
			return found ? { ...found } : undefined;
		},
		list(): ShellBuiltin[] {
			return [...entries.values()].map((builtin) => ({ ...builtin }));
		},
		render(): string {
			return renderShellBuiltins([...entries.values()]);
		},
	};
	for (const builtin of initial) registry.register(builtin);
	return registry;
}

/**
 * 创建进程内内建命令注册表。
 * @param initial 初始命令；缺省使用默认内建命令
 * @returns 注册表实例
 */
export function createShellBuiltinCommandRegistry(
	initial: readonly ShellBuiltinCommand[] = DEFAULT_SHELL_BUILTIN_COMMANDS,
): ShellBuiltinCommandRegistry {
	const entries = new Map<string, ShellBuiltinCommand>();
	const registry: ShellBuiltinCommandRegistry = {
		register(command: ShellBuiltinCommand): void {
			if (!BUILTIN_NAME.test(command.name)) {
				throw new Error(`内建命令名非法：${JSON.stringify(command.name)}`);
			}
			if (typeof command.run !== 'function') {
				throw new Error(`内建命令缺少执行实现：${command.name}`);
			}
			entries.set(command.name, command);
		},
		resolve(name: string): ShellBuiltinCommand | undefined {
			return entries.get(name);
		},
		list(): ShellBuiltinCommand[] {
			return [...entries.values()];
		},
	};
	for (const command of initial) registry.register(command);
	return registry;
}

/** 默认注册表（进程级惰性创建） */
let defaultRegistry: ShellBuiltinCommandRegistry | undefined;

/** 取默认内建命令注册表 */
function getDefaultRegistry(): ShellBuiltinCommandRegistry {
	if (!defaultRegistry) defaultRegistry = createShellBuiltinCommandRegistry();
	return defaultRegistry;
}

/** 内建命令派发选项 */
export interface BuiltinCommandDispatchOptions {
	/** 工作目录（缺省当前进程目录） */
	cwd?: string;
	/** 环境变量（缺省当前进程环境） */
	env?: Record<string, string | undefined>;
	/** 标准输入文本 */
	stdin?: string;
	/** 取消信号 */
	signal?: AbortSignal;
	/** 自定义注册表；缺省使用默认内建命令 */
	registry?: ShellBuiltinCommandRegistry;
	/** 是否启用派发；false 时强制走系统 shell */
	enabled?: boolean;
}

/**
 * 构造被取消的命令结果。
 * @param command 命令文本
 * @param startedAt 开始时间
 * @returns 执行结果
 */
function canceledResult(command: string, startedAt: number): ShellProcessResult {
	return {
		command,
		stdout: '',
		stderr: '',
		exitCode: 130,
		signal: null,
		timedOut: false,
		canceled: true,
		failed: true,
		durationMs: Date.now() - startedAt,
	};
}

/**
 * 把内建执行结果映射为 shell 结果。
 * @param command 命令文本
 * @param outcome 内建结果
 * @param startedAt 开始时间
 * @returns shell 执行结果
 */
function toShellResult(
	command: string,
	outcome: BuiltinCommandOutcome,
	startedAt: number,
): ShellProcessResult {
	const canceled = outcome.canceled === true;
	return {
		command,
		stdout: outcome.stdout,
		stderr: outcome.stderr,
		exitCode: outcome.exitCode,
		signal: null,
		timedOut: false,
		canceled,
		failed: canceled || outcome.exitCode !== 0,
		durationMs: Date.now() - startedAt,
	};
}

/**
 * 派发一条内建命令。
 *
 * 只有可安全解析的单一命令才会被接管；未注册命令、含 shell 语法、
 * 或内建实现主动放弃（返回 null）/抛出异常时返回 null，由调用方回退系统 shell。
 * @param command 命令文本
 * @param options 派发选项
 * @returns 执行结果；未接管时返回 null
 */
export async function dispatchBuiltinCommand(
	command: string,
	options: BuiltinCommandDispatchOptions = {},
): Promise<ShellProcessResult | null> {
	if (options.enabled === false) return null;
	const parsed = parseSimpleCommand(command);
	if (!parsed) return null;
	const registry = options.registry ?? getDefaultRegistry();
	const builtin = registry.resolve(parsed.name);
	if (!builtin) return null;
	const startedAt = Date.now();
	// info 已取消时不再执行任何内建逻辑
	if (options.signal?.aborted) {
		const result = canceledResult(command, startedAt);
		result.trace = buildShellRunTrace({
			command,
			cwd: path.resolve(options.cwd ?? process.cwd()),
			exitCode: result.exitCode,
			signal: null,
			timedOut: false,
			canceled: true,
		});
		return result;
	}
	const context: BuiltinCommandContext = {
		cwd: path.resolve(options.cwd ?? process.cwd()),
		env: options.env ?? process.env,
		stdin: options.stdin ?? '',
		...(options.signal ? { signal: options.signal } : {}),
	};
	try {
		const outcome = await builtin.run(parsed.args, context);
		if (outcome === null) return null;
		const result = toShellResult(command, outcome, startedAt);
		result.trace = buildShellRunTrace({
			command,
			cwd: context.cwd,
			exitCode: result.exitCode,
			signal: null,
			timedOut: false,
			canceled: result.canceled,
		});
		return result;
	} catch {
		// info 内建实现异常视为不接管，避免遮蔽真实系统命令能力
		return null;
	}
}