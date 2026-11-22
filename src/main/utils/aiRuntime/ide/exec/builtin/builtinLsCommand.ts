/**
 * ls 内建命令：列出目录内容，支持 -a/-A/-d/-1。
 *
 * 始终单列输出（输出被捕获时与 -1 等价）；不支持的选项回退系统 shell。
 */
import { readdirSync, statSync } from 'node:fs';

import type { BuiltinCommandOutcome, ShellBuiltinCommand } from './builtinCommandTypes';
import { describeFsError, joinStderr, resolveCwdPath } from './builtinSupport';

/** ls 选项 */
interface LsOptions {
	/** 显示全部条目（含 . 与 ..） */
	all: boolean;
	/** 显示隐藏条目（不含 . 与 ..） */
	almostAll: boolean;
	/** 目录本身作为条目列出 */
	directory: boolean;
	/** 目标操作数 */
	targets: string[];
}

/**
 * 解析 ls 选项。
 * @param args 参数列表
 * @returns 选项；遇到不支持的选项返回 null
 */
function parseLsOptions(args: readonly string[]): LsOptions | null {
	const options: LsOptions = { all: false, almostAll: false, directory: false, targets: [] };
	let endOptions = false;
	for (const arg of args) {
		if (endOptions || arg === '-' || !arg.startsWith('-')) {
			options.targets.push(arg);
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
		if (arg === '--almost-all') {
			options.almostAll = true;
			continue;
		}
		if (arg === '--directory') {
			options.directory = true;
			continue;
		}
		if (!/^-[aAd1]+$/.test(arg)) return null;
		for (const flag of arg.slice(1)) {
			if (flag === 'a') options.all = true;
			if (flag === 'A') options.almostAll = true;
			if (flag === 'd') options.directory = true;
		}
	}
	return options;
}

/**
 * 按字节序排序名称（跨平台稳定）。
 * @param names 名称列表
 * @returns 排序后的副本
 */
function sortNames(names: readonly string[]): string[] {
	return [...names].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
}

/**
 * 列出目录条目。
 * @param fullPath 目录绝对路径
 * @param options ls 选项
 * @returns 名称列表
 */
function listDirectory(fullPath: string, options: LsOptions): string[] {
	const names = readdirSync(fullPath).filter((name) => {
		// info 默认隐藏点文件；-A 仅隐藏 . 与 ..；-a 全显示
		if (options.all) return true;
		if (options.almostAll) return name !== '.' && name !== '..';
		return !name.startsWith('.');
	});
	if (options.all) names.push('.', '..');
	return sortNames(names);
}

/** ls 命令实现 */
export const lsCommand: ShellBuiltinCommand = {
	name: 'ls',
	usage: 'ls [-aAd1] [FILE...]',
	run(args, context): BuiltinCommandOutcome | null {
		const options = parseLsOptions(args);
		if (!options) return null;
		const targets = options.targets.length > 0 ? options.targets : ['.'];
		const lines: string[] = [];
		const errors: string[] = [];
		targets.forEach((target, index) => {
			const fullPath = resolveCwdPath(context.cwd, target);
			try {
				const stats = statSync(fullPath);
				const entries = stats.isDirectory() && !options.directory
					? listDirectory(fullPath, options)
					: [target];
				// info 多目标时按系统命令习惯输出空行与目录标题
				if (targets.length > 1) {
					if (index > 0) lines.push('');
					lines.push(`${target}:`);
				}
				lines.push(...entries);
			} catch (error) {
				errors.push(`ls: ${target}: ${describeFsError(error)}`);
			}
		});
		return {
			stdout: lines.length > 0 ? `${lines.join('\n')}\n` : '',
			stderr: joinStderr(errors),
			exitCode: errors.length > 0 ? 1 : 0,
		};
	},
};
