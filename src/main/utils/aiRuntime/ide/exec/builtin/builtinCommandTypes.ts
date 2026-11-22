/**
 * 内建命令契约：执行上下文、结果、注册项与简单命令解析产物。
 *
 * 内建命令在系统 shell 之前派发，只接管可安全解析的单一命令；
 * 任何无法可靠模拟的形态都交回系统 shell。
 */

/** 内建命令执行上下文 */
export interface BuiltinCommandContext {
	/** 工作目录（相对路径基准） */
	cwd: string;
	/** 环境变量快照 */
	env: Record<string, string | undefined>;
	/** 标准输入文本 */
	stdin: string;
	/** 取消信号 */
	signal?: AbortSignal;
}

/** 内建命令执行结果 */
export interface BuiltinCommandOutcome {
	/** 标准输出 */
	stdout: string;
	/** 标准错误 */
	stderr: string;
	/** 退出码 */
	exitCode: number;
	/** 是否因取消提前结束 */
	canceled?: boolean;
}

/** 一个内建命令实现；返回 null 表示不接管，交回系统 shell */
export interface ShellBuiltinCommand {
	/** 命令名 */
	name: string;
	/** 单行用法说明 */
	usage: string;
	/** 执行命令 */
	run(
		args: readonly string[],
		context: BuiltinCommandContext,
	): BuiltinCommandOutcome | null | Promise<BuiltinCommandOutcome | null>;
}

/** 内建命令注册表 */
export interface ShellBuiltinCommandRegistry {
	/** 注册或替换同名命令 */
	register(command: ShellBuiltinCommand): void;
	/** 按名查找 */
	resolve(name: string): ShellBuiltinCommand | undefined;
	/** 列出全部命令 */
	list(): ShellBuiltinCommand[];
}

/** 简单命令解析产物 */
export interface ParsedSimpleCommand {
	/** 命令名 */
	name: string;
	/** 参数列表 */
	args: string[];
}
