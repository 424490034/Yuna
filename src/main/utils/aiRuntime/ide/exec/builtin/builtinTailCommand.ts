/**
 * tail 内建命令：输出每个文件的末尾若干行或字节。
 */
import type { BuiltinCommandOutcome, ShellBuiltinCommand } from './builtinCommandTypes';
import { joinStderr, readInputBuffers } from './builtinSupport';
import {
	type WindowOptions,
	parseWindowOptions,
	takeTailBytes,
	takeTailLines,
} from './builtinWindowSupport';

/**
 * 取单个输入的尾段内容。
 * @param input 输入字节与展示名
 * @param options 窗口选项
 * @returns 输出文本
 */
function tailOfInput(input: { label: string; buffer: Buffer }, options: WindowOptions): string {
	if (options.mode === 'bytes') return takeTailBytes(input.buffer, options.count).toString('utf8');
	return takeTailLines(input.buffer.toString('utf8'), options.count);
}

/** tail 命令实现 */
export const tailCommand: ShellBuiltinCommand = {
	name: 'tail',
	usage: 'tail [-n NUM] [-c NUM] [-qv] [FILE...]',
	run(args, context): BuiltinCommandOutcome | null {
		const options = parseWindowOptions(args);
		if (!options) return null;
		const { inputs, errors } = readInputBuffers({
			files: options.files,
			cwd: context.cwd,
			stdin: context.stdin,
			command: 'tail',
		});
		// info 多输入默认打印文件头；-q 关闭，-v 强制
		const showHeaders = (inputs.length > 1 && !options.quiet) || options.verbose;
		const chunks: string[] = [];
		inputs.forEach((input, index) => {
			if (showHeaders) {
				if (index > 0) chunks.push('\n');
				chunks.push(`==> ${input.label} <==\n`);
			}
			chunks.push(tailOfInput(input, options));
		});
		return {
			stdout: chunks.join(''),
			stderr: joinStderr(errors),
			exitCode: errors.length > 0 ? 1 : 0,
		};
	},
};
