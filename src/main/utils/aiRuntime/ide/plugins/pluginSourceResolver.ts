/**
 * pluginSourceResolver — 市场插件字符串源解析。
 *
 * 解析规则：
 *   - `npm:` 前缀 / `*.tgz` 直链 / `name@version`：归一为 npm 源（裸名无版本仍为目录语义）；
 *   - `./` 开头：相对市场内容根；
 *   - 裸名（可含相对子路径）：相对 metadata.pluginRoot；
 *   - `git:` 前缀：归一为远程 Git 源；
 *   - 其余形式（绝对路径、`../` 越界）明确拒绝。
 * 目录缺失时才尝试旧规则回退，权限等其他文件系统错误直接向上抛出。
 */
import fs from 'node:fs';
import path from 'node:path';

import { isPathInsideRoot } from './pluginFs';
import { parseNpmSpec } from './pluginNpmSource';
import { normalizeGitPrefixedSource } from './pluginSourceCore';

/** 字符串源解析上下文 */
export interface PluginStringSourceContext {
	/** 市场内容根（清单所在目录） */
	contentRoot: string;
	/** 清单 metadata.pluginRoot 解析后的绝对路径（未声明为 null） */
	pluginRoot: string | null;
}

/** 解析后的插件源 */
export type ResolvedPluginSource =
	| { kind: 'directory'; dir: string }
	| { kind: 'github'; repo: string; ref?: string }
	| { kind: 'git'; url: string; ref?: string }
	| { kind: 'npm'; spec: string };

/** 读取错误码（非对象或无 code 时返回 undefined） */
function errorCodeOf(error: unknown): string | undefined {
	if (typeof error !== 'object' || error === null || !('code' in error)) {
		return undefined;
	}
	const code: unknown = error.code;
	return typeof code === 'string' ? code : undefined;
}

/** 目录探测中可视为「不存在」的错误码（ENOTDIR 表示路径首段被同名文件遮挡） */
export function isMissingDirectoryErrorCode(code: string | undefined): boolean {
	return code === 'ENOENT' || code === 'ENOTDIR';
}

/** 判断目录是否存在；不存在返回 false，其他错误向上抛出 */
function directoryExists(dir: string): boolean {
	try {
		const stat = fs.statSync(dir);
		if (!stat.isDirectory()) {
			throw new Error(`Plugin source is not a directory: ${dir}`);
		}
		return true;
	} catch (error) {
		if (isMissingDirectoryErrorCode(errorCodeOf(error))) {
			return false;
		}
		throw error;
	}
}

/** 把 GitHub 地址还原为 owner/repo */
function githubRepoFromUrl(url: string): string | null {
	try {
		const parsed = new URL(url);
		if (parsed.hostname !== 'github.com' && parsed.hostname !== 'www.github.com') {
			return null;
		}
		const match = parsed.pathname.match(/^\/([^/]+\/[^/]+?)(?:\.git)?\/?$/);
		return match?.[1] ?? null;
	} catch {
		return null;
	}
}

/** 解析 `git:` 前缀源 */
function resolveGitPrefixedSource(source: string): ResolvedPluginSource {
	const normalized = normalizeGitPrefixedSource(source);
	if (!normalized) {
		throw new Error(`Plugin source "${source}" is missing a Git address.`);
	}
	const repo = githubRepoFromUrl(normalized.url);
	if (repo) {
		return { kind: 'github', repo, ...(normalized.ref ? { ref: normalized.ref } : {}) };
	}
	return { kind: 'git', url: normalized.url, ...(normalized.ref ? { ref: normalized.ref } : {}) };
}

/** 读取真实路径；目标不存在时返回 null（回退词法校验） */
function realPathOrNull(targetPath: string): string | null {
	try {
		return fs.realpathSync(targetPath);
	} catch (error) {
		if (errorCodeOf(error) === 'ENOENT') {
			return null;
		}
		throw error;
	}
}

/**
 * 校验并返回目录源（越出根目录直接拒绝）。
 *
 * 先做词法拦截，再用 realpath 校验真实路径，避免 pluginRoot 内指向外部的符号链接逃逸；
 * 目标尚不存在时回退词法结果，交给调用方报目录缺失。
 */
function resolveDirectoryInside(root: string, relativePath: string, source: string): string {
	const resolved = path.resolve(root, relativePath);
	if (!isPathInsideRoot(resolved, root)) {
		throw new Error(`Plugin source "${source}" resolves outside the marketplace root "${root}".`);
	}
	const realTarget = realPathOrNull(resolved);
	if (!realTarget) {
		return resolved;
	}
	const realRoot = realPathOrNull(root) ?? path.resolve(root);
	if (!isPathInsideRoot(realTarget, realRoot)) {
		throw new Error(`Plugin source "${source}" resolves outside the marketplace root "${root}".`);
	}
	return realTarget;
}

/**
 * 解析市场插件条目的字符串 source。
 * @param source 原始 source 字符串
 * @param context 解析上下文
 * @returns 解析后的源
 */
export function resolvePluginStringSource(
	source: string,
	context: PluginStringSourceContext,
): ResolvedPluginSource {
	const trimmed = source.trim();
	if (!trimmed) {
		throw new Error('Plugin source cannot be empty.');
	}
	if (normalizeGitPrefixedSource(trimmed)) {
		return resolveGitPrefixedSource(trimmed);
	}
	// info npm 源识别在 http(s)/目录判定之前：tgz 直链与 name@version 不落入 Git 源或目录语义
	const npmSpec = parseNpmSpec(trimmed);
	if (npmSpec) {
		return { kind: 'npm', spec: npmSpec };
	}
	// info http(s) 字符串源按远程 Git 源解析（#ref 作为引用）
	if (/^https?:\/\//i.test(trimmed)) {
		const hashIndex = trimmed.indexOf('#');
		const url = hashIndex >= 0 ? trimmed.slice(0, hashIndex) : trimmed;
		const ref = hashIndex >= 0 ? trimmed.slice(hashIndex + 1).trim() : '';
		const repo = githubRepoFromUrl(url);
		if (repo) {
			return { kind: 'github', repo, ...(ref ? { ref } : {}) };
		}
		return { kind: 'git', url, ...(ref ? { ref } : {}) };
	}
	if (path.isAbsolute(trimmed) || /^[a-zA-Z]:[/\\]/.test(trimmed)) {
		throw new Error(`Plugin source "${trimmed}" must be relative to the marketplace.`);
	}
	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) || /^git@/i.test(trimmed)) {
		throw new Error(`Plugin source "${trimmed}" must use the git: prefix for remote repositories.`);
	}

	// `./` 以市场内容根为准；其余相对形式以 pluginRoot 为准
	const usesContentRoot = trimmed.startsWith('./') || trimmed.startsWith('.\\');
	const baseRoot = usesContentRoot ? context.contentRoot : context.pluginRoot;
	if (!baseRoot) {
		throw new Error(
			`Plugin source "${trimmed}" requires metadata.pluginRoot; use "./..." for marketplace-relative paths.`,
		);
	}
	const target = resolveDirectoryInside(baseRoot, trimmed, trimmed);
	if (directoryExists(target)) {
		return { kind: 'directory', dir: target };
	}

	// 旧清单可能把 `./foo` 写在 pluginRoot 下：仅当目录缺失时按旧规则回退
	if (usesContentRoot && context.pluginRoot && context.pluginRoot !== context.contentRoot) {
		const legacy = resolveDirectoryInside(context.pluginRoot, trimmed, trimmed);
		if (directoryExists(legacy)) {
			return { kind: 'directory', dir: legacy };
		}
	}
	throw new Error(`Plugin source directory does not exist: "${target}"`);
}
