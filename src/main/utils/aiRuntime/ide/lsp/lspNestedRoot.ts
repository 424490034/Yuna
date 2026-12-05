/**
 * lspNestedRoot — 嵌套项目根解析。
 *
 * 声明了 rootMarkers 的服务器只在标记所在目录服务：工作区根有标记时直接使用；
 * 标记只出现在下方子项目时，按子项目展开为独立配置，避免把整个工作区绑到一个子项目。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { canonicalLspPath } from './lspPathUtils';

/** 扫描时跳过的目录 */
const SKIPPED_DIRS: ReadonlySet<string> = new Set([
	'node_modules',
	'.git',
	'dist',
	'dist-electron',
	'build',
	'target',
	'.yuna',
	'.venv',
	'venv',
]);

/** 嵌套根发现选项 */
export interface NestedRootOptions {
	/** 最大递归深度（缺省 8） */
	maxDepth?: number;
	/** 最多发现的根数（缺省 64） */
	maxRoots?: number;
}

/** 嵌套展开结果 */
export interface NestedServerResolution {
	/** 可路由的服务器配置 */
	servers: Record<string, ScopedLspServerConfig>;
	/** 声明了根标记但未找到标记的服务器 */
	unresolved: Record<string, ScopedLspServerConfig>;
}

/** 标记通配转正则（仅支持 `*`，按整名匹配） */
function markerPattern(marker: string): RegExp {
	const escaped = marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\*/g, '.*');
	return new RegExp(`^${escaped}$`);
}

/** 判断目录是否拥有任一项目根标记（字面或 `*` 通配） */
export function hasRootMarkers(dir: string, markers: readonly string[]): boolean {
	if (markers.length === 0) {
		return false;
	}
	let entries: string[] | null = null;
	for (const raw of markers) {
		const marker = raw.trim();
		if (!marker) {
			continue;
		}
		if (marker.includes('*')) {
			if (entries === null) {
				try {
					entries = fs.readdirSync(dir);
				} catch {
					entries = [];
				}
			}
			const pattern = markerPattern(marker);
			if (entries.some((entry) => pattern.test(entry))) {
				return true;
			}
			continue;
		}
		try {
			if (fs.existsSync(path.join(dir, marker))) {
				return true;
			}
		} catch {
			// info 单个标记检查失败不影响其余标记
		}
	}
	return false;
}

/** 文件与工作区根之间最近的项目根（不含工作区根本身） */
export function nestedRootMarkerDir(filePath: string, workspaceRoot: string, markers: readonly string[]): string | null {
	const root = path.resolve(workspaceRoot);
	let dir = path.dirname(path.resolve(filePath));
	while (dir !== root && isPathWithinRoot(dir, root)) {
		if (hasRootMarkers(dir, markers)) {
			return dir;
		}
		const parent = path.dirname(dir);
		if (parent === dir) {
			return null;
		}
		dir = parent;
	}
	return null;
}

/** 在工作区内发现拥有标记的子项目根（命中后不再深入该子树） */
export function discoverNestedRoots(
	workspaceRoot: string,
	markers: readonly string[],
	options: NestedRootOptions = {}
): string[] {
	const root = path.resolve(workspaceRoot);
	const maxDepth = options.maxDepth ?? 8;
	const maxRoots = options.maxRoots ?? 64;
	const found: string[] = [];
	const walk = (dir: string, depth: number): void => {
		if (depth > maxDepth || found.length >= maxRoots) {
			return;
		}
		let entries: fs.Dirent[];
		try {
			entries = fs.readdirSync(dir, { withFileTypes: true });
		} catch {
			return;
		}
		for (const entry of entries) {
			if (!entry.isDirectory() || SKIPPED_DIRS.has(entry.name)) {
				continue;
			}
			const child = path.join(dir, entry.name);
			if (hasRootMarkers(child, markers)) {
				found.push(child);
				if (found.length >= maxRoots) {
					return;
				}
				continue;
			}
			walk(child, depth + 1);
		}
	};
	walk(root, 0);
	return found.sort((left, right) => left.localeCompare(right));
}

/** 文件路径转绝对路径（file 协议 uri 或绝对路径；相对路径返回 null） */
export function absolutePathOf(filePath: string): string | null {
	if (/^file:/i.test(filePath)) {
		try {
			return path.normalize(fileURLToPath(filePath));
		} catch {
			return null;
		}
	}
	return path.isAbsolute(filePath) ? path.normalize(filePath) : null;
}

/** 判断文件是否位于根目录内；无法判定（相对路径）时不阻断。使用 realpath 归一以支持符号链接/嵌套 worktree */
export function isPathWithinRoot(filePath: string, root: string): boolean {
	const absolute = absolutePathOf(filePath);
	if (!absolute) {
		return true;
	}
	const target = canonicalLspPath(absolute);
	const base = canonicalLspPath(root);
	const relative = path.posix.relative(base, target);
	return relative === '' || (!relative.startsWith('..') && !path.posix.isAbsolute(relative));
}

/** 展开嵌套服务器：工作区根无标记时按子项目生成独立配置 */
export function resolveNestedServers(
	servers: Record<string, ScopedLspServerConfig>,
	workspaceRoot: string,
	options: NestedRootOptions = {}
): NestedServerResolution {
	const resolved: Record<string, ScopedLspServerConfig> = {};
	const unresolved: Record<string, ScopedLspServerConfig> = {};
	const root = workspaceRoot ? path.resolve(workspaceRoot) : '';
	for (const [serverId, config] of Object.entries(servers)) {
		const markers = (config.rootMarkers ?? []).map((marker) => marker.trim()).filter((marker) => marker.length > 0);
		if (!root || markers.length === 0 || hasRootMarkers(root, markers)) {
			resolved[serverId] = config;
			continue;
		}
		const nestedRoots = discoverNestedRoots(root, markers, options);
		if (nestedRoots.length === 0) {
			unresolved[serverId] = config;
			continue;
		}
		for (const nestedRoot of nestedRoots) {
			const suffix = path.relative(root, nestedRoot).split(path.sep).join('/');
			resolved[`${serverId}#${suffix}`] = {
				...config,
				workspaceFolder: nestedRoot,
				projectRoot: nestedRoot,
			};
		}
	}
	return { servers: resolved, unresolved };
}

/** 扩展名是否被服务器声明（不区分大小写与是否带点） */
function handlesExtension(config: ScopedLspServerConfig, extension: string): boolean {
	const normalized = extension.startsWith('.') ? extension.toLowerCase() : `.${extension.toLowerCase()}`;
	return Object.keys(config.extensionToLanguage).some((declared) => {
		const key = declared.trim().toLowerCase();
		return (key.startsWith('.') ? key : `.${key}`) === normalized;
	});
}

/** 说明为何没有服务器接管该文件（未找到根标记的服务器） */
export function describeMissingRootMarkers(
	unresolved: Record<string, ScopedLspServerConfig>,
	filePath: string
): string | undefined {
	const extension = path.extname(filePath).toLowerCase();
	if (!extension) {
		return undefined;
	}
	const reasons: string[] = [];
	for (const [serverId, config] of Object.entries(unresolved)) {
		if (!handlesExtension(config, extension)) {
			continue;
		}
		const markers = (config.rootMarkers ?? []).join(', ');
		reasons.push(`${serverId}: no ${markers} in the file's directory or its parents`);
	}
	if (reasons.length === 0) {
		return undefined;
	}
	return `No language server for ${extension}: ${reasons.join('; ')}`;
}
