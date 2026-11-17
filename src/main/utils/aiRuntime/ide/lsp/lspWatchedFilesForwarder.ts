/**
 * lspWatchedFilesForwarder — 客户端代管文件监听的转发器。
 *
 * 每个工作区根最多一个递归 watcher；服务器注册的 glob 按 serverId 聚合，
 * 文件事件先防抖聚合成批，再按各服务器关心的类型与模式筛选后投递。
 * watcher 与 stat 均可注入，便于在无真实文件系统的单测中验证映射语义。
 */
import fs from 'node:fs';
import path from 'node:path';
import type { FileChangeType, FileEvent } from 'vscode-languageserver-protocol';
import { buildWatchedFileEvents, compileWatchPatterns, mapFsEventType } from './lspWatchedFiles';
import type { LspFileChangeInput, LspWatchPattern } from './lspWatchedFiles';
import { DEFAULT_WATCH_IGNORED_DIRS, isIgnoredWatchPath } from './lspWatchIgnore';
import { LspWatchRetry } from './lspWatchRetry';

/** watcher 句柄 */
export interface LspWatchHandle {
	/** 关闭监听 */
	close(): void;
}

/** watcher 工厂（默认实现使用 fs.watch 递归） */
export type LspWatchFactory = (
	dir: string,
	listener: (eventType: string, filename: string | null) => void,
	onError?: (error: unknown) => void
) => LspWatchHandle;

/** 转发器选项 */
export interface LspWatchedFilesForwarderOptions {
	/** 工作区根集合（相对 glob 以此为基准） */
	roots: () => readonly string[];
	/** 投递某服务器的变更批次 */
	send: (serverId: string, changes: FileEvent[]) => void | Promise<void>;
	/** watcher 工厂（测试注入替身） */
	watch?: LspWatchFactory;
	/** 文件是否存在（测试注入替身） */
	stat?: (filePath: string) => boolean;
	/** 事件聚合窗口（毫秒） */
	flushMs?: number;
	/** 忽略目录（默认内建依赖/版本库/构建产物目录） */
	ignore?: readonly string[];
	/** 监听异常与降级日志（默认静默，由调用方注入） */
	log?: (message: string, error?: unknown) => void;
	/** watcher 异常后的重建延迟（毫秒） */
	retryMs?: number;
}

/** 注册入参 */
export interface LspWatchedFilesRegistrationInput {
	/** server 标识 */
	serverId: string;
	/** 注册 id */
	registrationId: string;
	/** 注册选项（watchers 列表） */
	options: unknown;
}

/** 单条注册 */
interface RegistrationEntry {
	/** 归属 server */
	serverId: string;
	/** 编译后的模式 */
	patterns: LspWatchPattern[];
}

/** 默认刷新窗口（聚合突发事件，降低服务器重复分析） */
const DEFAULT_FLUSH_MS = 50;

/** 默认 watcher：fs.watch 递归；异常交给调用方降级，不向外抛出 */
function defaultWatch(
	dir: string,
	listener: (eventType: string, filename: string | null) => void,
	onError?: (error: unknown) => void
): LspWatchHandle {
	const watcher = fs.watch(dir, { recursive: true }, (eventType, filename) => {
		listener(eventType, filename ? filename.toString() : null);
	});
	watcher.on('error', (error) => onError?.(error));
	return { close: () => watcher.close() };
}

/** 默认磁盘存在性判定 */
function defaultStat(filePath: string): boolean {
	return fs.existsSync(filePath);
}

/** 客户端代管文件监听转发器 */
export class LspWatchedFilesForwarder {
	/** 选项 */
	private readonly options: LspWatchedFilesForwarderOptions;
	/** 注册表（serverId::registrationId → 条目） */
	private readonly registrations = new Map<string, RegistrationEntry>();
	/** 工作区根 → watcher */
	private readonly watchers = new Map<string, LspWatchHandle>();
	/** 待投递事件（绝对路径 → 类型） */
	private readonly pending = new Map<string, FileChangeType>();
	/** 防抖定时器 */
	private timer: NodeJS.Timeout | null = null;
	/** 忽略目录 */
	private readonly ignored: readonly string[];
	/** 异常重建调度 */
	private readonly retry: LspWatchRetry;
	/** 是否已关闭 */
	private closed = false;

	constructor(options: LspWatchedFilesForwarderOptions) {
		this.options = options;
		this.ignored = options.ignore ?? DEFAULT_WATCH_IGNORED_DIRS;
		this.retry = new LspWatchRetry({
			delayMs: options.retryMs,
			retry: () => this.ensureWatchers(),
			log: options.log,
		});
	}

	/** 注册一个监听（同一注册 id 重复注册时覆盖） */
	register(input: LspWatchedFilesRegistrationInput): void {
		if (this.closed) {
			return;
		}
		this.ensureWatchers();
		this.registrations.set(this.keyOf(input.serverId, input.registrationId), {
			serverId: input.serverId,
			patterns: compileWatchPatterns(input.options, this.options.roots(), this.ignored),
		});
	}

	/** 注销一个监听 */
	unregister(serverId: string, registrationId: string): void {
		this.registrations.delete(this.keyOf(serverId, registrationId));
	}

	/** 注销某服务器的全部监听（会话重建或退出时） */
	unregisterServer(serverId: string): void {
		for (const [key, entry] of this.registrations) {
			if (entry.serverId === serverId) {
				this.registrations.delete(key);
			}
		}
	}

	/** 关闭全部 watcher、重建定时器并丢弃未投递事件 */
	close(): void {
		this.closed = true;
		if (this.timer) {
			clearTimeout(this.timer);
			this.timer = null;
		}
		this.retry.cancelAll();
		for (const watcher of this.watchers.values()) {
			watcher.close();
		}
		this.watchers.clear();
		this.registrations.clear();
		this.pending.clear();
	}

	/** 确保每个工作区根都有 watcher */
	private ensureWatchers(): void {
		const watch = this.options.watch ?? defaultWatch;
		for (const root of this.options.roots()) {
			if (!root || this.watchers.has(root) || this.retry.pending(root)) {
				continue;
			}
			try {
				this.watchers.set(
					root,
					watch(
						root,
						(eventType, filename) => this.handleEvent(root, eventType, filename),
						(error) => this.handleWatcherError(root, error)
					)
				);
				this.retry.reset(root);
			} catch (error: unknown) {
				this.handleWatcherError(root, error);
			}
		}
	}

	/** 处理单个文件系统事件 */
	private handleEvent(root: string, eventType: string, filename: string | null): void {
		if (this.closed) {
			return;
		}
		if (filename === null) {
			this.options.log?.(`[lsp-watched-files] ${root} 文件事件缺少文件名，已安全忽略（需全量重扫）`);
			return;
		}
		const target = path.resolve(root, filename);
		if (isIgnoredWatchPath(target, this.ignored)) {
			return;
		}
		const exists = (this.options.stat ?? defaultStat)(target);
		this.pending.set(target, mapFsEventType(eventType, exists));
		if (this.timer) {
			clearTimeout(this.timer);
		}
		this.timer = setTimeout(() => this.flush(), this.options.flushMs ?? DEFAULT_FLUSH_MS);
	}

	/** 处理 watcher 异常：记录、关闭并降级重建 */
	private handleWatcherError(root: string, error: unknown): void {
		if (this.closed) {
			return;
		}
		this.options.log?.(`[lsp-watched-files] ${root} 文件监听异常，降级重建`, error);
		this.watchers.get(root)?.close();
		this.watchers.delete(root);
		this.retry.schedule(root);
	}

	/** 聚合投递：按服务器汇总匹配事件 */
	private flush(): void {
		this.timer = null;
		if (this.closed || this.pending.size === 0) {
			return;
		}
		const changes: LspFileChangeInput[] = [...this.pending].map(([filePath, type]) => ({ filePath, type }));
		this.pending.clear();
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
