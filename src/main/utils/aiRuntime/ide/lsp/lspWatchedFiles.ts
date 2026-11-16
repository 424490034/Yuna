/**
 * lspWatchedFiles — workspace/didChangeWatchedFiles 的注册解析与事件映射。
 *
 * 服务器通过 client/registerCapability 把文件监听委托给客户端；本模块把注册选项
 * 中的 glob 编译为可匹配的相对模式，并把文件系统事件换算为协议 FileEvent。
 * 只有服务器声明关心的变更类型（WatchKind）才会被投递。
 */
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { FileChangeType, FileEvent } from 'vscode-languageserver-protocol';
import { DEFAULT_WATCH_IGNORED_DIRS, isIgnoredWatchRelativePath } from './lspWatchIgnore';

/** 客户端代管文件监听的方法名 */
export const WATCHED_FILES_METHOD = 'workspace/didChangeWatchedFiles';

/** WatchKind 默认值：创建 + 变更 + 删除 */
const WATCH_ALL = 7;

/** 编译后的单条监听模式 */
export interface LspWatchPattern {
	/** 基准目录（已解析为绝对路径） */
	base: string;
	/** 相对基准目录的 glob（统一正斜杠） */
	glob: string;
	/** 关心的 WatchKind 位掩码 */
	kind: number;
	/** 忽略目录（不区分大小写） */
	ignore: readonly string[];
	/** 编译后的匹配器 */
	regex: RegExp;
	/** glob 可匹配基准目录直接子项之下，需递归监听基准目录 */
	deep: boolean;
}

/** 待映射的文件变化 */
export interface LspFileChangeInput {
	/** 文件绝对路径 */
	filePath: string;
	/** 协议变更类型 */
	type: FileChangeType;
}

/** 宽松读取的 watcher 条目 */
interface WatcherLike {
	// info glob 形态：字符串或 { baseUri, pattern }
	globPattern?: unknown;
	// info WatchKind
	kind?: unknown;
}

/** 宽松读取的注册选项 */
interface RegistrationOptionsLike {
	// info watcher 列表
	watchers?: unknown;
}

/** 转义正则元字符 */
function escapeRegex(value: string): string {
	return value.replace(/[.+^$()|[\]\\]/g, '\\$&');
}

/** 把 glob 编译为正则（支持 ** / * / ? / {a,b}） */
export function globToRegExp(glob: string): RegExp {
	const value = glob.replace(/\\/g, '/');
	let source = '';
	for (let index = 0; index < value.length; index += 1) {
		const char = value[index]!;
		if (char === '*') {
			if (value[index + 1] === '*') {
				index += 1;
				if (value[index + 1] === '/') {
					index += 1;
					source += '(?:.*/)?';
				} else {
					source += '.*';
				}
			} else {
				source += '[^/]*';
			}
			continue;
		}
		if (char === '?') {
			source += '[^/]';
			continue;
		}
		if (char === '{') {
			const end = value.indexOf('}', index);
			if (end > index) {
				const options = value.slice(index + 1, end).split(',');
				source += `(?:${options.map(escapeRegex).join('|')})`;
				index = end;
				continue;
			}
		}
		source += escapeRegex(char);
	}
	return new RegExp(`^${source}$`);
}

/** uri 转绝对路径；非法 uri 返回空串 */
function pathFromUri(uri: string): string {
	try {
		return fileURLToPath(uri);
	} catch {
		return '';
	}
}

/** 从 baseUri 字段取值（支持字符串与 WorkspaceFolder 形态） */
function baseFromUriValue(value: unknown): string {
	if (typeof value === 'string') {
		return pathFromUri(value);
	}
	if (value && typeof value === 'object' && typeof (value as { uri?: unknown }).uri === 'string') {
		return pathFromUri((value as { uri: string }).uri);
	}
	return '';
}

/** 把绝对 glob 拆为基准目录与相对模式 */
function splitAbsolutePattern(absolute: string): { base: string; glob: string } {
	const segments = absolute.replace(/\\/g, '/').split('/');
	const firstGlob = segments.findIndex((segment) => /[*?{[]/.test(segment));
	const split = firstGlob === -1 ? segments.length - 1 : firstGlob;
	return {
		base: segments.slice(0, split).join('/') || '/',
		glob: segments.slice(split).join('/') || '*',
	};
}

/** 判断 glob 是否需要递归监听基准目录 */
function isDeepGlob(glob: string): boolean {
	const normalized = glob.replace(/\\/g, '/');
	return normalized.includes('/') || normalized.includes('**');
}

/** 构造一条编译后的监听模式 */
function makePattern(
	base: string,
	glob: string,
	kind: number,
	ignore: readonly string[],
): LspWatchPattern {
	return {
		base,
		glob,
		kind,
		ignore,
		regex: globToRegExp(glob),
		deep: isDeepGlob(glob),
	};
}

/** 把注册选项编译为监听模式；格式非法时返回空数组 */
export function compileWatchPatterns(
	options: unknown,
	roots: readonly string[],
	ignore: readonly string[] = DEFAULT_WATCH_IGNORED_DIRS
): LspWatchPattern[] {
	if (!options || typeof options !== 'object') {
		return [];
	}
	const watchers = (options as RegistrationOptionsLike).watchers;
	if (!Array.isArray(watchers)) {
		return [];
	}
	const patterns: LspWatchPattern[] = [];
	for (const raw of watchers as WatcherLike[]) {
		const kind = typeof raw.kind === 'number' && raw.kind > 0 ? raw.kind & WATCH_ALL : WATCH_ALL;
		if (kind === 0) {
			continue;
		}
		const globPattern = raw.globPattern;
		if (typeof globPattern === 'string') {
			if (path.isAbsolute(globPattern)) {
				const split = splitAbsolutePattern(globPattern);
				patterns.push(makePattern(split.base, split.glob, kind, ignore));
			} else {
				for (const root of roots) {
					patterns.push(makePattern(root, globPattern, kind, ignore));
				}
			}
			continue;
		}
		if (globPattern && typeof globPattern === 'object') {
			const relative = globPattern as { baseUri?: unknown; pattern?: unknown };
			const base = baseFromUriValue(relative.baseUri);
			if (base && typeof relative.pattern === 'string') {
				patterns.push(makePattern(base, relative.pattern, kind, ignore));
			}
		}
	}
	return patterns;
}

/** 取 target 相对 base 的路径；不在 base 之下返回 null */
function relativeWithin(base: string, target: string): string | null {
	const relative = path.relative(path.resolve(base), path.resolve(target)).replace(/\\/g, '/');
	if (!relative || relative === '..' || relative.startsWith('../') || path.isAbsolute(relative)) {
		return relative === '' ? '' : null;
	}
	return relative;
}

/** 判断某文件是否命中模式（忽略目录优先级最高，显式声明也不投递） */
export function matchesWatchPattern(pattern: LspWatchPattern, filePath: string): boolean {
	const relative = relativeWithin(pattern.base, filePath);
	if (relative === null || relative === '') {
		return false;
	}
	if (isIgnoredWatchRelativePath(relative, pattern.ignore)) {
		return false;
	}
	return pattern.regex.test(relative);
}

/** 文件系统事件换算为协议变更类型（rename 需按磁盘现状判定创建还是删除） */
export function mapFsEventType(eventType: string, exists: boolean): FileChangeType {
	if (eventType === 'rename') {
		return exists ? 1 : 3;
	}
	return 2;
}

/** FileChangeType 对应的 WatchKind 位 */
function watchKindBit(type: FileChangeType): number {
	return 1 << (type - 1);
}

/** 按模式筛选并去重文件变更，输出协议事件 */
export function buildWatchedFileEvents(
	patterns: readonly LspWatchPattern[],
	changes: readonly LspFileChangeInput[]
): FileEvent[] {
	const seen = new Set<string>();
	const events: FileEvent[] = [];
	for (const change of changes) {
		const matched = patterns.some(
			(pattern) => (pattern.kind & watchKindBit(change.type)) !== 0 && matchesWatchPattern(pattern, change.filePath)
		);
		if (!matched) {
			continue;
		}
		const uri = pathToFileURL(path.resolve(change.filePath)).toString();
		if (seen.has(uri)) {
			continue;
		}
		seen.add(uri);
		events.push({ uri, type: change.type });
	}
	return events;
}
