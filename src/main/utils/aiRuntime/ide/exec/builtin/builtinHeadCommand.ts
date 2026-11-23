/**
 * head 内建命令：输出每个文件的前若干行或字节。
 */
import type { BuiltinCommandOutcome, ShellBuiltinCommand } from './builtinCommandTypes';
import { joinStderr, readInputBuffers } from './builtinSupport';
import {
	type WindowOptions,
	parseWindowOptions,
	takeHeadBytes,
	takeHeadLines,
} from './builtinWindowSupport';

/**
 * 取单个输入的前段内容。
 * @param input 输入字节与展示名
 * @param options 窗口选项
 * @returns 输出文本
 */
function headOfInput(input: { label: string; buffer: Buffer }, options: WindowOptions): string {
	if (options.mode === 'bytes') return takeHeadBytes(input.buffer, options.count).toString('utf8');
	return takeHeadLines(input.buffer.toString('utf8'), options.count);
}

/** head 命令实现 */
export const headCommand: ShellBuiltinCommand = {
	name: 'head',
	usage: 'head [-n NUM] [-c NUM] [-qv] [FILE...]',
	run(args, context): BuiltinCommandOutcome | null {
		const options = parseWindowOptions(args);
		if (!options) return null;
		const { inputs, errors } = readInputBuffers({
			files: options.files,
			cwd: context.cwd,
			stdin: context.stdin,
			command: 'head',
		});
		// info 多输入默认打印文件头；-q 关闭，-v 强制
		const showHeaders = (inputs.length > 1 && !options.quiet) || options.verbose;
		const chunks: string[] = [];
		inputs.forEach((input, index) => {
			if (showHeaders) {
				if (index > 0) chunks.push('\n');
				chunks.push(`==> ${input.label} <==\n`);
			}
			chunks.push(headOfInput(input, options));
		});
		return {
			stdout: chunks.join(''),
			stderr: joinStderr(errors),
			exitCode: errors.length > 0 ? 1 : 0,
		};
	},
};
