/**
 * shell 进程命令规格与命令行编码。
 *
 * shell 进程把一条命令作为独立进程执行；规格只携带命令本身、可选的
 * 前置脚本与工作目录，编码后的命令行可跨进程还原。
 */

/** 一个 shell 进程要执行的内容 */
export interface ShellProcessSpec {
	/** 在 shell 中执行的命令文本 */
	command: string;
	/** 启动命令前先加载的脚本；进程启动时已不存在则跳过 */
	source?: string;
	/** 命令进入的工作目录 */
	cwd?: string;
}

/**
 * 把规格编码为 worker 参数（命令固定排在最后）。
 * @param spec 命令规格
 * @returns 参数字符串数组
 */
export function shellProcessArgs(spec: ShellProcessSpec): string[] {
	const args: string[] = [];
	if (spec.source !== undefined) args.push('--source', spec.source);
	if (spec.cwd !== undefined) args.push('--cwd', spec.cwd);
	args.push('--', spec.command);
	return args;
}

/**
 * 还原 {@link shellProcessArgs} 写出的参数。
 * @param args 参数字符串数组
 * @returns 命令规格；参数畸形时 undefined
 */
export function parseShellProcessArgs(args: readonly string[]): ShellProcessSpec | undefined {
	const spec: ShellProcessSpec = { command: '' };
	for (let at = 0; at < args.length; at++) {
		const arg = args[at];
		if (arg === '--') {
			if (at !== args.length - 2) return undefined;
			spec.command = args[at + 1] ?? '';
			return spec;
		}
		if (at + 1 >= args.length) return undefined;
		const value = args[++at] ?? '';
		if (arg === '--source') spec.source = value;
		else if (arg === '--cwd') spec.cwd = value;
		else return undefined;
	}
	return undefined;
}
