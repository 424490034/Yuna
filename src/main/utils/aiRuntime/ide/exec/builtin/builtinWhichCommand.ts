/**
 * which 内建命令：在 PATH 中定位可执行文件。
 */
import { accessSync, constants, statSync } from 'node:fs';
import * as path from 'node:path';

import type {
	BuiltinCommandContext,
	BuiltinCommandOutcome,
	ShellBuiltinCommand,
} from './builtinCommandTypes';
import { resolveCwdPath } from './builtinSupport';

/** which 选项 */
interface WhichOptions {
	/** 打印全部匹配 */
	all: boolean;
	/** 静默：仅用退出码表达结果 */
	silent: boolean;
	/** 命令名列表 */
	names: string[];
}

/**
 * 解析 which 选项。
 * @param args 参数列表
 * @returns 选项；无参数时也为合法（交给执行期报用法）
 */
function parseWhichOptions(args: readonly string[]): WhichOptions {
	const options: WhichOptions = { all: false, silent: false, names: [] };
	let endOptions = false;
	for (const arg of args) {
		if (endOptions || !arg.startsWith('-') || arg === '-') {
			options.names.push(arg);
			continue;
		}
		if (arg === '--') {
			endOptions = true;
			continue;
		}
		if (arg === '--all') {
			options.all = true;
			continue;
		}
		if (/^-[as]+$/.test(arg)) {
			if (arg.includes('a')) options.all = true;
			if (arg.includes('s')) options.silent = true;
		}
	}
	return options;
}

/**
 * 取 Windows 可执行扩展名列表。
 * @param env 环境变量
 * @returns 小写扩展名（不含点）
 */
function windowsExtensions(env: Record<string, string | undefined>): string[] {
	const raw = env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD';
	return raw
		.split(';')
		.map((ext) => ext.trim().replace(/^\./, '').toLowerCase())
		.filter(Boolean);
}

/**
 * 生成候选文件名（Windows 需补全 PATHEXT）。
 * @param name 命令名
 * @param env 环境变量
 * @returns 候选文件名列表
 */
function candidateNames(name: string, env: Record<string, string | undefined>): string[] {
	if (process.platform !== 'win32') return [name];
	const extensions = windowsExtensions(env);
	const lower = name.toLowerCase();
	if (extensions.some((ext) => lower.endsWith(`.${ext}`))) return [name];
	return [name, ...extensions.map((ext) => `${name}.${ext}`)];
}

/**
 * 判断候选文件是否可执行。
 * @param fullPath 绝对路径
 * @returns 可执行返回 true
 */
function isRunnable(fullPath: string): boolean {
	try {
		if (!statSync(fullPath).isFile()) return false;
		// info Windows 无执行位，access X_OK 等价存在性
		accessSync(fullPath, constants.X_OK);
		return true;
	} catch {
		return false;
	}
}

/**
 * 在 PATH 中查找命令。
 * @param name 命令名
 * @param options which 选项
 * @param context 执行上下文
 * @returns 匹配的绝对路径列表
 */
function locateCommand(
	name: string,
	options: WhichOptions,
	context: BuiltinCommandContext,
): string[] {
	// info 含目录分隔符时直接按路径解析
	if (name.includes('/') || name.includes('\\')) {
		const fullPath = resolveCwdPath(context.cwd, name);
		return isRunnable(fullPath) ? [fullPath] : [];
	}
	const separator = process.platform === 'win32' ? ';' : ':';
	const searchDirs = (context.env.PATH ?? context.env.Path ?? '')
		.split(separator)
		.map((entry) => entry.trim())
		.filter(Boolean);
	const found: string[] = [];
	for (const dir of searchDirs) {
		for (const candidate of candidateNames(name, context.env)) {
			const fullPath = path.join(dir, candidate);
			if (!isRunnable(fullPath)) continue;
			found.push(fullPath);
			if (!options.all) return found;
		}
	}
	return found;
}

/** which 命令实现 */
export const whichCommand: ShellBuiltinCommand = {
	name: 'which',
	usage: 'which [-as] COMMAND...',
	run(args, context): BuiltinCommandOutcome {
		const options = parseWhichOptions(args);
		if (options.names.length === 0) {
			return { stdout: '', stderr: 'usage: which [-as] program ...\n', exitCode: 1 };
		}
		const output: string[] = [];
		let missing = false;
		for (const name of options.names) {
			const matches = locateCommand(name, options, context);
			if (matches.length === 0) missing = true;
			if (!options.silent) output.push(...matches);
		}
		return {
			stdout: output.length > 0 ? `${output.join('\n')}\n` : '',
			stderr: '',
			exitCode: missing ? 1 : 0,
		};
	},
};
