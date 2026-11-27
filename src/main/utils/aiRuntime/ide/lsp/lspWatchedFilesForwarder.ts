/**
 * lspWatchedFilesForwarder — 客户端代管文件监听的转发器。
 *
 * 每个监听基准目录只打开一个 watcher：深 glob 递归监听，浅 glob 只监听当前层；
 * 缺失基准目录等待其最近已存在祖先，目录出现后自动重建；基准目录互有覆盖时
 * 只保留最短的递归监听。Linux 下逐目录监听并使用进程级 inotify 预算，树根
 * 强制保留，内核报 ENOSPC 时减半回收最深的目录，依赖/版本库目录永不监听；
 * 其他平台在句柄超限时降级到同一逐目录路径。文件事件按窗口聚合去重，再按
 * 注册的 glob 与 WatchKind 分发到对应服务器。
 *
 * watcher 与 stat 均可注入，便于在不触达真实文件系统时验证映射语义。
 */
import fs from 'node:fs';
import path from 'node:path';
import type { FileChangeType, FileEvent } from 'vscode-languageserver-protocol';
import {
	buildWatchedFileEvents,
	compileWatchPatterns,
	mapFsEventType,
	type LspFileChangeInput,
	type LspWatchPattern,
} from './lspWatchedFiles';
import {
	DEFAULT_WATCH_IGNORED_DIRS,
	isIgnoredWatchDirName,
	isIgnoredWatchPath,
} from './lspWatchIgnore';
import {
	getSharedLspInotifyBudget,
	type LspInotifyBudget,
} from './lspInotifyBudget';
import { LspWatchRetry } from './lspWatchRetry';
import {
	openLspWatchTree,
	type LspDirectoryEntry,
	type LspWatchFactory,
	type LspWatchHandle,
} from './lspWatchTree';

// info 监听树类型由独立模块维护，此处再导出保持既有引用路径稳定
export type { LspDirectoryEntry, LspWatchFactory, LspWatchHandle } from './lspWatchTree';

/** 转发器选项 */
export interface LspWatchedFilesForwarderOptions {
	/** 工作区根列表（相对 glob 以此为基准） */
	roots: () => readonly string[];
	/** 投递某个服务器的变更批次 */
	send: (serverId: string, changes: FileEvent[]) => void | Promise<void>;
	/** watcher 工厂（缺省递归 fs.watch） */
	watch?: LspWatchFactory;
	/** 文件是否存在（缺省磁盘判断） */
	stat?: (filePath: string) => boolean;
	/** 路径是否为目录（缺省磁盘判断；测试可注入） */
	isDirectory?: (dir: string) => boolean;
	/** 列目录（逐目录降级监听用；缺省磁盘读取） */
	readdir?: (dir: string) => Promise<LspDirectoryEntry[]>;
	/** 事件聚合窗口（毫秒） */
	flushMs?: number;
	/** 忽略目录（默认依赖/版本库/构建产物） */
	ignore?: readonly string[];
	/** 异常与降级日志（缺省静默） */
	log?: (message: string, error?: unknown) => void;
	/** watcher 异常重建延迟（毫秒） */
	retryMs?: number;
	/** 已过滤的变更通知（供文件索引等缓存失效） */
	onChanges?: (changes: readonly LspFileChangeInput[]) => void;
	/** inotify 预算（缺省取进程共享预算；测试可注入独立实例） */
	inotifyBudget?: LspInotifyBudget;
	/** 预算直接上限（缺省按份额换算） */
	inotifyLimit?: number;
	/** 用户 watch 上限（缺省读取 procfs） */
	inotifyMaxWatches?: number;
	/** 预算使用份额（缺省四分之一） */
	inotifyShare?: number;
	/** 运行平台（缺省取当前平台；Linux 走逐目录监听） */
	platform?: NodeJS.Platform;
}

/** 注册输入 */
export interface LspWatchedFilesRegistrationInput {
	/** server 标识 */
	serverId: string;
	/** 注册 id */
	registrationId: string;
	/** 注册选项（watchers 列表） */
	options: unknown;
}

/** 已注册监听 */
interface RegistrationEntry {
	/** 归属服务器 */
	serverId: string;
	/** 编译后的监听模式 */
	patterns: LspWatchPattern[];
}

/** 想打开的监听目标 */
interface WatchTarget {
	/** 监听目录 */
	dir: string;
	/** 是否递归 */
	recursive: boolean;
}

/** 默认聚合窗口（毫秒） */
const DEFAULT_FLUSH_MS = 50;

/** 事件持续到达时的最长等待（毫秒） */
const DEFAULT_FLUSH_MAX_MS = 250;

/** 目录出现/消失后重建监听的延迟（毫秒） */
const DEFAULT_RESYNC_MS = 100;

/** 默认 watcher：fs.watch，异常交给重试管线 */
function defaultWatch(
	dir: string,
	listener: (eventType: string, filename: string | null) => void,
	onError?: (error: unknown) => void,
	options?: { recursive: boolean },
): LspWatchHandle {
	const watcher = fs.watch(dir, { recursive: options?.recursive ?? true }, (eventType, filename) => {
		listener(eventType, filename ? filename.toString() : null);
	});
	watcher.on('error', (error) => onError?.(error));
	return { close: () => watcher.close() };
}

/** 默认磁盘存在判断 */
function defaultStat(filePath: string): boolean {
	return fs.existsSync(filePath);
}

/** 默认目录读取 */
async function defaultReaddir(dir: string): Promise<LspDirectoryEntry[]> {
	const entries = await fs.promises.readdir(dir, { withFileTypes: true });
	return entries.map((entry) => ({ name: entry.name, isDirectory: entry.isDirectory() }));
}

/** 大小写折叠（Windows/macOS 文件名不区分大小写） */
function foldPath(value: string): string {
	const resolved = path.resolve(value);
	return process.platform === 'win32' || process.platform === 'darwin' ? resolved.toLowerCase() : resolved;
}

/** target 是否等于 dir 或位于 dir 之下 */
function isWithin(dir: string, target: string): boolean {
	const relative = path.relative(path.resolve(dir), path.resolve(target));
	return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/** watcher 句柄超限错误（inotify/描述符上限） */
function isWatchLimitError(error: unknown): boolean {
	const code = (error as { code?: unknown } | null)?.code;
	return code === 'ENOSPC' || code === 'EMFILE' || code === 'ENFILE';
}

/** 客户端代管文件监听转发器 */
export class LspWatchedFilesForwarder {
	/** 选项 */
	private readonly options: LspWatchedFilesForwarderOptions;
	/** 注册表：serverId::registrationId → 已编译模式 */
	private readonly registrations = new Map<string, RegistrationEntry>();
	/** 打开中的 watcher：`r:<dir>` 递归 / `d:<dir>` 单层 */
	private readonly watchers = new Map<string, LspWatchHandle>();
	/** 待投递事件：路径 → 类型 */
	private readonly pending = new Map<string, FileChangeType>();
	/** 聚合安静窗口定时器 */
	private timer: NodeJS.Timeout | null = null;
	/** 聚合最长等待定时器 */
	private deadline: NodeJS.Timeout | null = null;
	/** 目录布局重建定时器 */
	private resyncTimer: NodeJS.Timeout | null = null;
	/** 忽略目录 */
	private readonly ignored: readonly string[];
	/** 失败重建器 */
	private readonly retry: LspWatchRetry;
	/** 进程级 inotify 预算 */
	private readonly budget: LspInotifyBudget;
	/** 运行平台 */
	private readonly platform: NodeJS.Platform;
	/** 缺失基准目录 → 当前监听的祖先目录 */
	private missing = new Map<string, string>();
	/** 可改变监听布局的路径（基准目录及其祖先，大小写折叠） */
	private layoutPaths = new Set<string>();
	/** 是否已关闭 */
	private closed = false;

	constructor(options: LspWatchedFilesForwarderOptions) {
		this.options = options;
		this.ignored = options.ignore ?? DEFAULT_WATCH_IGNORED_DIRS;
		this.platform = options.platform ?? process.platform;
		this.budget =
			options.inotifyBudget ??
			getSharedLspInotifyBudget({
				...(options.inotifyLimit !== undefined ? { limit: options.inotifyLimit } : {}),
				...(options.inotifyMaxWatches !== undefined ? { maxUserWatches: options.inotifyMaxWatches } : {}),
				...(options.inotifyShare !== undefined ? { share: options.inotifyShare } : {}),
			});
		this.retry = new LspWatchRetry({
			delayMs: options.retryMs,
			retry: () => this.ensureWatchers(),
			log: options.log,
		});
	}

	/** 注册一个服务器的监听（同一注册 id 重复注册时覆盖） */
	register(input: LspWatchedFilesRegistrationInput): void {
		if (this.closed) {
			return;
		}
		this.registrations.set(this.keyOf(input.serverId, input.registrationId), {
			serverId: input.serverId,
			patterns: compileWatchPatterns(input.options, this.options.roots(), this.ignored),
		});
		this.ensureWatchers();
	}

	/** 注销一个注册 */
	unregister(serverId: string, registrationId: string): void {
		if (this.registrations.delete(this.keyOf(serverId, registrationId))) {
			this.ensureWatchers();
		}
	}

	/** 注销某服务器的全部注册 */
	unregisterServer(serverId: string): void {
		let changed = false;
		for (const [key, entry] of this.registrations) {
			if (entry.serverId === serverId) {
				this.registrations.delete(key);
				changed = true;
			}
		}
		if (changed) {
			this.ensureWatchers();
		}
	}

	/** 关闭全部 watcher 并丢弃未投递事件 */
	close(): void {
		this.closed = true;
		if (this.timer) {
			clearTimeout(this.timer);
			this.timer = null;
		}
		if (this.deadline) {
			clearTimeout(this.deadline);
			this.deadline = null;
		}
		if (this.resyncTimer) {
			clearTimeout(this.resyncTimer);
			this.resyncTimer = null;
		}
		this.retry.cancelAll();
		for (const watcher of this.watchers.values()) {
			watcher.close();
		}
		this.watchers.clear();
		this.registrations.clear();
		this.pending.clear();
		this.missing.clear();
		this.layoutPaths.clear();
	}

	/** 全部已注册模式 */
	private patterns(): LspWatchPattern[] {
		return [...this.registrations.values()].flatMap((entry) => entry.patterns);
	}

	/** 路径是否存在（注入优先） */
	private exists(target: string): boolean {
		return (this.options.stat ?? defaultStat)(target);
	}

	/** 路径是否为目录（注入优先；未注入时按存在处理，生产绑定注入磁盘判断） */
	private isDirectory(target: string): boolean {
		return (this.options.isDirectory ?? (() => true))(target);
	}

	/** 最近已存在目录：缺失基准目录据此等待 */
	private nearestDirectory(base: string): string {
		let dir = path.resolve(base);
		for (;;) {
			if (this.isDirectory(dir)) {
				return dir;
			}
			const parent = path.dirname(dir);
			if (parent === dir) {
				return dir;
			}
			dir = parent;
		}
	}

	/** 计算当前应打开的监听集合（递归基准覆盖的子目录不再重复监听） */
	private resolveWanted(): Map<string, WatchTarget> {
		const patterns = this.patterns();
		const recursive = new Set<string>();
		const flat = new Set<string>();
		const missing = new Map<string, string>();
		for (const pattern of patterns) {
			const base = path.resolve(pattern.base);
			const dir = this.nearestDirectory(base);
			if (dir !== base) {
				missing.set(base, dir);
			}
			if (dir === base && pattern.deep) {
				recursive.add(dir);
			} else {
				flat.add(dir);
			}
		}
		this.missing = missing;
		this.layoutPaths = new Set();
		for (const base of [...recursive, ...flat, ...missing.keys()]) {
			let dir = foldPath(base);
			for (;;) {
				this.layoutPaths.add(dir);
				const parent = foldPath(path.dirname(dir));
				if (parent === dir) {
					break;
				}
				dir = parent;
			}
		}
		const wanted = new Map<string, WatchTarget>();
		const kept: string[] = [];
		// info 最短目录优先：外层递归监听已经覆盖内层，不再打开重复 watcher
		for (const dir of [...recursive].sort((a, b) => a.length - b.length)) {
			if (kept.some((outer) => isWithin(outer, dir))) {
				continue;
			}
			kept.push(dir);
			wanted.set(`r:${foldPath(dir)}`, { dir, recursive: true });
		}
		for (const dir of flat) {
			if (kept.some((outer) => isWithin(outer, dir))) {
				continue;
			}
			wanted.set(`d:${foldPath(dir)}`, { dir, recursive: false });
		}
		return wanted;
	}

	/** 同步监听集合：关闭不再需要的，打开新增的 */
	private ensureWatchers(): void {
		if (this.closed) {
			return;
		}
		const wanted = this.resolveWanted();
		for (const [key, watcher] of this.watchers) {
			if (wanted.has(key)) {
				continue;
			}
			watcher.close();
			this.watchers.delete(key);
		}
		for (const [key, target] of wanted) {
			if (this.watchers.has(key) || this.retry.pending(key)) {
				continue;
			}
			this.openWatcher(key, target.dir, target.recursive);
		}
	}

	/** 打开一个 watcher；Linux 递归监听走逐目录预算，失败时按句柄超限或重建分流 */
	private openWatcher(key: string, dir: string, recursive: boolean): void {
		if (recursive && this.platform === 'linux') {
			this.openDirectoryTree(key, dir);
			return;
		}
		const watch = this.options.watch ?? defaultWatch;
		try {
			const handle = watch(
				dir,
				(eventType, filename) => this.handleEvent(dir, eventType, filename),
				(error) => this.handleWatcherError(key, dir, recursive, error),
				{ recursive },
			);
			this.watchers.set(key, handle);
			this.retry.reset(key);
		} catch (error: unknown) {
			this.handleWatcherError(key, dir, recursive, error);
		}
	}

	/** watcher 异常：句柄超限降级逐目录监听，其余延迟重建 */
	private handleWatcherError(key: string, dir: string, recursive: boolean, error: unknown): void {
		if (this.closed) {
			return;
		}
		const current = this.watchers.get(key);
		if (current) {
			current.close();
			this.watchers.delete(key);
		}
		if (recursive && isWatchLimitError(error)) {
			this.options.log?.(`[lsp-watched-files] ${dir} 监听句柄超限，降级为逐目录监听`, error);
			this.openDirectoryTree(key, dir);
			return;
		}
		this.options.log?.(`[lsp-watched-files] ${dir} 文件监听异常，稍后重建`, error);
		this.retry.schedule(key);
	}

	/** 逐目录监听：跳过依赖/版本库目录，树根强制保留，ENOSPC 时回收最深最新目录 */
	private openDirectoryTree(key: string, root: string): void {
		let tree: ReturnType<typeof openLspWatchTree>;
		try {
			tree = openLspWatchTree({
				root,
				watch: this.options.watch ?? defaultWatch,
				readdir: this.options.readdir ?? defaultReaddir,
				isIgnoredDirectory: (name) => isIgnoredWatchDirName(name, this.ignored),
				budget: this.budget,
				log: (message, error) => this.options.log?.(message, error),
				onEvent: (dir, eventType, filename) => this.handleEvent(dir, eventType, filename),
				onRootFailure: (error) => {
					if (this.closed) {
						return;
					}
					this.options.log?.(`[lsp-watched-files] ${root} 目录监听失败，稍后重建`, error);
					this.watchers.delete(key);
					this.retry.schedule(key);
				},
				onSettled: () => this.retry.reset(key),
			});
		} catch (error: unknown) {
			this.options.log?.(`[lsp-watched-files] ${root} 目录监听启动失败，稍后重建`, error);
			this.retry.schedule(key);
			return;
		}
		this.watchers.set(key, { close: () => tree.close() });
	}

	/** 处理一次文件系统事件 */
	private handleEvent(dir: string, eventType: string, filename: string | null): void {
		if (this.closed) {
			return;
		}
		if (filename === null) {
			this.options.log?.(`[lsp-watched-files] ${dir} 缺少文件名，已安全跳过（未做全量扫描）`);
			return;
		}
		const target = path.resolve(dir, filename);
		if (isIgnoredWatchPath(target, this.ignored)) {
			return;
		}
		if (this.layoutPaths.has(foldPath(target))) {
			this.scheduleResync();
		}
		const exists = this.exists(target);
		this.pending.set(target, mapFsEventType(eventType, exists));
		this.scheduleFlush();
	}

	/** 安排事件聚合窗口 */
	private scheduleFlush(): void {
		if (this.timer) {
			clearTimeout(this.timer);
		}
		const flushMs = this.options.flushMs ?? DEFAULT_FLUSH_MS;
		this.timer = setTimeout(() => this.flush(), flushMs);
		if (!this.deadline) {
			this.deadline = setTimeout(() => this.flush(), Math.max(flushMs, DEFAULT_FLUSH_MAX_MS));
		}
	}

	/** 安排目录布局重建（去抖） */
	private scheduleResync(): void {
		if (this.resyncTimer) {
			return;
		}
		this.resyncTimer = setTimeout(() => {
			this.resyncTimer = null;
			if (!this.closed) {
				this.ensureWatchers();
			}
		}, DEFAULT_RESYNC_MS);
	}

	/** 聚合投递：先通知缓存失效，再按服务器与模式筛选 */
	private flush(): void {
		if (this.timer) {
			clearTimeout(this.timer);
			this.timer = null;
		}
		if (this.deadline) {
			clearTimeout(this.deadline);
			this.deadline = null;
		}
		if (this.closed || this.pending.size === 0) {
			return;
		}
		const changes: LspFileChangeInput[] = [...this.pending].map(([filePath, type]) => ({ filePath, type }));
		this.pending.clear();
		this.options.onChanges?.(changes);
		const byServer = new Map<string, LspWatchPattern[]>();
		for (const entry of this.registrations.values()) {
			const patterns = byServer.get(entry.serverId) ?? [];
			patterns.push(...entry.patterns);
			byServer.set(entry.serverId, patterns);
		}
		for (const [serverId, patterns] of byServer) {
			const events = buildWatchedFileEvents(patterns, changes);
			if (events.length > 0) {
				void this.options.send(serverId, events);
			}
		}
	}

	/** 注册键 */
	private keyOf(serverId: string, registrationId: string): string {
		return `${serverId}::${registrationId}`;
	}
}
