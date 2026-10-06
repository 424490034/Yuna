/**
 * languageIntentProbe — 语言环境的「意图信号」探测（仅存在性）。
 *
 * 硬约束（决策 9）：
 * - 只判存在，不做任何版本比对；
 * - 探测异常一律按「无信号」处理，不抛出、不上报错误；
 * - 结果仅用于「是否主动提示下载」，调用方**不得**据此置灰 / 禁用 / 隐藏任何条目。
 */
import path from 'node:path';
import { existsSync } from 'node:fs';
import { LSP_SERVER_REGISTRY } from './lspServerRegistry';
import type { LspRegistryEntry } from './lspServerRegistry';
import type { LspServerId } from './lspServerTypes';

/** 单个语言的意图信号 */
export interface LanguageIntentSignal {
	/** 语言服务器标识 */
	id: LspServerId;
	/** 是否存在任一探测目标 */
	present: boolean;
	/** 命中的可执行文件名（present 为真时给出） */
	matched?: string;
}

/** 可执行文件解析器：返回绝对路径或 null（不得抛出） */
export type ExecutableResolver = (name: string) => string | null;

/** 评估意图信号（纯函数，resolver 注入；resolver 抛错按无信号处理） */
export function evaluateIntentSignals(
	entries: readonly LspRegistryEntry[],
	resolveExecutable: ExecutableResolver
): LanguageIntentSignal[] {
	return entries.map((entry) => {
		for (const name of entry.intentProbe) {
			try {
				if (resolveExecutable(name)) {
					return { id: entry.id, present: true, matched: name };
				}
			} catch {
				// info 单个探测失败不影响其它候选
			}
		}
		return { id: entry.id, present: false };
	});
}

/** 当前平台的可执行文件后缀候选（Windows 需补 .exe / .cmd / .bat） */
export function executableSuffixes(platform: string = process.platform): string[] {
	return platform === 'win32' ? ['', '.exe', '.cmd', '.bat'] : [''];
}

/** Windows 上 PATH 之外的常见安装目录（兜底；仅追加，不替代 PATH） */
export function fallbackSearchDirs(platform: string = process.platform, env: NodeJS.ProcessEnv = process.env): string[] {
	if (platform !== 'win32') {
		return [];
	}
	const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(
		(value): value is string => typeof value === 'string' && value.length > 0
	);
	return roots.flatMap((root) => [root, path.join(root, 'bin')]);
}

/** 在给定目录列表中查找可执行文件（仅存在性） */
export function findExecutableInDirs(
	name: string,
	dirs: readonly string[],
	platform: string = process.platform
): string | null {
	for (const dir of dirs) {
		if (!dir) {
			continue;
		}
		for (const suffix of executableSuffixes(platform)) {
			const candidate = path.join(dir, name + suffix);
			try {
				if (existsSync(candidate)) {
					return candidate;
				}
			} catch {
				// info 目录不可读时继续下一个候选
			}
		}
	}
	return null;
}

/** 创建基于 PATH 与平台兜底目录的解析器（探测失败静默返回 null） */
export function createPathExecutableResolver(
	env: NodeJS.ProcessEnv = process.env,
	platform: string = process.platform
): ExecutableResolver {
	const pathDirs = (env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean);
	const dirs = [...pathDirs, ...fallbackSearchDirs(platform, env)];
	return (name: string) => findExecutableInDirs(name, dirs, platform);
}

/** 评估当前机器的全部意图信号（注册表全量；结果仅用于下载提示策略） */
export function collectLanguageIntentSignals(
	resolveExecutable: ExecutableResolver = createPathExecutableResolver()
): LanguageIntentSignal[] {
	return evaluateIntentSignals(LSP_SERVER_REGISTRY, resolveExecutable);
}
