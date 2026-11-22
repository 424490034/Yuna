/**
 * cat 内建命令：按顺序输出文件内容，支持 -n/-b 行号。
 */
import type { BuiltinCommandOutcome, ShellBuiltinCommand } from './builtinCommandTypes';
import { joinStderr, readInputBuffers } from './builtinSupport';

/** cat 选项 */
interface CatOptions {
	/** 全部行编号 */
	number: boolean;
	/** 仅非空行编号（优先于 number） */
	numberNonBlank: boolean;
	/** 文件操作数 */
	files: string[];
}

/**
 * 解析 cat 选项。
 * @param args 参数列表
 * @returns 选项；遇到不支持的选项返回 null
 */
function parseCatOptions(args: readonly string[]): CatOptions | null {
	const options: CatOptions = { number: false, numberNonBlank: false, files: [] };
	let endOptions = false;
	for (const arg of args) {
		if (endOptions || arg === '-' || !arg.startsWith('-')) {
			options.files.push(arg);
			continue;
		}
		if (arg === '--') {
			endOptions = true;
			continue;
		}
		if (arg === '--number') {
			options.number = true;
			continue;
		}
		if (arg === '--number-nonblank') {
			options.numberNonBlank = true;
			continue;
		}
		// info 组合短选项（-nb）；b 覆盖 n 语义
		if (/^-[nb]+$/.test(arg)) {
			for (const flag of arg.slice(1)) {
				if (flag === 'n') options.number = true;
				if (flag === 'b') options.numberNonBlank = true;
			}
			continue;
		}
		return null;
	}
	return options;
}

/**
 * 给输出文本加行号（连续编号，宽度 6 后接制表符）。
 * @param text 输入文本
 * @param nonBlankOnly 是否跳过空行
 * @returns 加行号后的文本
 */
function applyLineNumbers(text: string, nonBlankOnly: boolean): string {
	if (text === '') return '';
	const lines = text.split('\n');
	const hasTrailingNewline = lines.length > 0 && lines[lines.length - 1] === '';
	if (hasTrailingNewline) lines.pop();
	let lineNumber = 0;
	const numbered = lines.map((line) => {
		if (nonBlankOnly && line === '') return line;
		lineNumber += 1;
		return `${String(lineNumber).padStart(6, ' ')}\t${line}`;
	});
	return numbered.join('\n') + (hasTrailingNewline ? '\n' : '');
}

/** cat 命令实现 */
export const catCommand: ShellBuiltinCommand = {
	name: 'cat',
	usage: 'cat [-nb] [FILE...]',
	run(args, context): BuiltinCommandOutcome | null {
		const options = parseCatOptions(args);
		if (!options) return null;
		const { inputs, errors } = readInputBuffers({
			files: options.files,
			cwd: context.cwd,
			stdin: context.stdin,
			command: 'cat',
		});
		let stdout = inputs.map((input) => input.buffer.toString('utf8')).join('');
		if (options.numberNonBlank || options.number) {
			stdout = applyLineNumbers(stdout, options.numberNonBlank);
		}
		return { stdout, stderr: joinStderr(errors), exitCode: errors.length > 0 ? 1 : 0 };
	},
};
