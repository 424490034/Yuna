/**
 * wc 内建命令：统计行数、词数、字节数与字符数。
 */
import type { BuiltinCommandOutcome, ShellBuiltinCommand } from './builtinCommandTypes';
import { joinStderr, readInputBuffers } from './builtinSupport';

/** wc 统计项 */
type WcMetric = 'lines' | 'words' | 'bytes' | 'chars';

/** 指标打印顺序（与系统命令一致） */
const METRIC_ORDER: readonly WcMetric[] = ['lines', 'words', 'bytes', 'chars'];

/** wc 选项 */
interface WcOptions {
	/** 选中的统计项 */
	metrics: Set<WcMetric>;
	/** 文件操作数 */
	files: string[];
}

/** 单个输入的统计结果 */
type WcCounts = Record<WcMetric, number>;

/**
 * 解析 wc 选项。
 * @param args 参数列表
 * @returns 选项；遇到不支持的选项返回 null
 */
function parseWcOptions(args: readonly string[]): WcOptions | null {
	const selected = new Set<WcMetric>();
	const files: string[] = [];
	let endOptions = false;
	for (const arg of args) {
		if (endOptions || arg === '-' || !arg.startsWith('-')) {
			files.push(arg);
			continue;
		}
		if (arg === '--') {
			endOptions = true;
			continue;
		}
		const short = /^-([lwcm]+)$/.exec(arg);
		if (!short) return null;
		for (const flag of short[1]) {
			if (flag === 'l') selected.add('lines');
			if (flag === 'w') selected.add('words');
			if (flag === 'c') selected.add('bytes');
			if (flag === 'm') selected.add('chars');
		}
	}
	// info 未指定统计项时默认行/词/字节
	if (selected.size === 0) {
		selected.add('lines');
		selected.add('words');
		selected.add('bytes');
	}
	return { metrics: selected, files };
}

/**
 * 统计一个输入块。
 * @param buffer 输入字节
 * @returns 各项计数
 */
function countInput(buffer: Buffer): WcCounts {
	const text = buffer.toString('utf8');
	const words = text.trim() === '' ? 0 : text.trim().split(/\s+/).length;
	return {
		lines: (text.match(/\n/g) ?? []).length,
		words,
		bytes: buffer.length,
		chars: Array.from(text).length,
	};
}

/**
 * 按指标顺序格式化为一行。
 * @param counts 计数
 * @param metrics 选中指标
 * @param label 文件名；缺省不输出文件名
 * @returns 一行文本（不含换行）
 */
function formatCounts(counts: WcCounts, metrics: Set<WcMetric>, label?: string): string {
	const values = METRIC_ORDER.filter((metric) => metrics.has(metric)).map((metric) => String(counts[metric]));
	return label === undefined ? values.join(' ') : `${values.join(' ')} ${label}`;
}

/** wc 命令实现 */
export const wcCommand: ShellBuiltinCommand = {
	name: 'wc',
	usage: 'wc [-lwcm] [FILE...]',
	run(args, context): BuiltinCommandOutcome | null {
		const options = parseWcOptions(args);
		if (!options) return null;
		const { inputs, errors } = readInputBuffers({
			files: options.files,
			cwd: context.cwd,
			stdin: context.stdin,
			command: 'wc',
		});
		const targets = options.files.length > 0 ? options.files : ['-'];
		// info 单一标准输入不打印文件名
		const showName = targets.length > 1 || targets[0] !== '-';
		const lines: string[] = [];
		const total: WcCounts = { lines: 0, words: 0, bytes: 0, chars: 0 };
		for (const input of inputs) {
			const counts = countInput(input.buffer);
			total.lines += counts.lines;
			total.words += counts.words;
			total.bytes += counts.bytes;
			total.chars += counts.chars;
			lines.push(formatCounts(counts, options.metrics, showName ? input.label : undefined));
		}
		if (inputs.length > 1) lines.push(formatCounts(total, options.metrics));
		return {
			stdout: lines.length > 0 ? `${lines.join('\n')}\n` : '',
			stderr: joinStderr(errors),
			exitCode: errors.length > 0 ? 1 : 0,
		};
	},
};
