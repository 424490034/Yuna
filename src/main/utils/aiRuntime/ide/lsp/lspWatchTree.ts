/**
 * lspWatchTree — Linux 下逐目录监听一棵树。
 *
 * 递归 fs.watch 会在每个子目录放一个 inotify watch，依赖目录与版本库对象也会
 * 被计入；本模块改为逐目录领取共享预算内 watch，跳过依赖/版本库目录，树根
 * 强制保留，单个子目录失败不影响其余目录。
 */
import path from 'node:path';
import type { LspInotifyBudget, LspInotifyWatchHolder } from './lspInotifyBudget';

/** watcher 句柄 */
export interface LspWatchHandle {
	/** 关闭监听 */
	close(): void;
}

/** watcher 工厂（逐目录监听时 recursive 恒为 false） */
export type LspWatchFactory = (
	dir: string,
	listener: (eventType: string, filename: string | null) => void,
	onError?: (error: unknown) => void,
	options?: { recursive: boolean },
) => LspWatchHandle;

/** 目录项 */
export interface LspDirectoryEntry {
	/** 名称 */
	name: string;
	/** 是否目录 */
	isDirectory: boolean;
}

/** 逐目录监听树输入 */
export interface OpenLspWatchTreeInput {
	/** 树根绝对路径 */
	root: string;
	/** watcher 工厂 */
	watch: LspWatchFactory;
	/** 列目录 */
	readdir: (dir: string) => Promise<LspDirectoryEntry[]>;
	/** 目录名是否应跳过（依赖/版本库等） */
	isIgnoredDirectory: (name: string) => boolean;
	/** 共享预算 */
	budget: LspInotifyBudget;
	/** 日志 */
	log: (message: string, error?: unknown) => void;
	/** 文件系统事件回调 */
	onEvent: (dir: string, eventType: string, filename: string | null) => void;
	/** 树根监听异步失败（调用方据此重建） */
	onRootFailure: (error: unknown) => void;
	/** 初始目录扫描完成（供调用方重置重试状态） */
	onSettled?: () => void;
	/** 目录总数上限 */
	maxDirectories?: number;
}

/** 已打开的逐目录监听树 */
export interface LspWatchTree {
	/** 初始目录扫描完成 */
	ready: Promise<void>;
	/** 停止监听并归还全部预算 */
	close: () => void;
}

/** 默认目录总数上限（防止超大目录树拖垮主进程） */
const DEFAULT_MAX_TREE_DIRECTORIES = 4096;

/** 大小写折叠（Windows/macOS 文件名不区分大小写） */
function foldPath(value: string): string {
	const resolved = path.resolve(value);
	return process.platform === 'win32' || process.platform === 'darwin' ? resolved.toLowerCase() : resolved;
}

/** 判断是否 inotify 预算耗尽错误 */
function isEnospc(error: unknown): boolean {
	return (error as { code?: unknown } | null)?.code === 'ENOSPC';
}

/**
 * 打开逐目录监听树；树根失败时同步抛出，子目录失败仅记录并跳过。
 * @param input 监听参数
 * @returns 监听树句柄
 */
export function openLspWatchTree(input: OpenLspWatchTreeInput): LspWatchTree {
	const maxDirectories = input.maxDirectories ?? DEFAULT_MAX_TREE_DIRECTORIES;
	const rootKey = foldPath(input.root);
	/** 已打开目录：折叠路径 → 句柄 */
	const handles = new Map<string, LspWatchHandle>();
	/** 是否已关闭 */
	let closed = false;
	/** 是否已记录过跳过日志（避免每个目录重复刷屏） */
	let skipped = false;

	/** 关闭全部目录并归还预算 */
	const stopAll = (): void => {
		if (closed) {
			return;
		}
		closed = true;
		for (const key of [...handles.keys()]) {
			drop(key);
		}
	};

	/** 归还预算并关闭一个目录 */
	const drop = (key: string): void => {
		const handle = handles.get(key);
		if (!handle) {
			return;
		}
		handles.delete(key);
		input.budget.release(key, holder);
		handle.close();
	};

	/** 预算回收回调：树根不可回收 */
	const holder: LspInotifyWatchHolder = {
		shed: (key) => {
			if (key === rootKey) {
				return false;
			}
			drop(key);
			return true;
		},
	};

	/** 记录一次跳过（只记首条） */
	const skip = (dir: string, error: unknown): void => {
		if (skipped) {
			return;
		}
		skipped = true;
		input.log(`[lsp-watched-files] ${dir} 目录监听失败，跳过该目录及其子目录`, error);
	};

	/** 监听单个目录 */
	const watchOne = (dir: string): void => {
		if (closed) {
			return;
		}
		const key = foldPath(dir);
		if (handles.has(key)) {
			return;
		}
		if (!input.budget.claim(key, holder, { force: key === rootKey })) {
			skip(dir, `进程的 ${input.budget.limit} 个 inotify watch 预算已用尽`);
			return;
		}
		let handle: LspWatchHandle;
		try {
			handle = input.watch(
				dir,
				(eventType, filename) => {
					if (!closed) {
						input.onEvent(dir, eventType, filename);
					}
				},
				(error) => {
					if (key === rootKey) {
						stopAll();
						input.onRootFailure(error);
						return;
					}
					drop(key);
					skip(dir, error);
				},
				{ recursive: false },
			);
		} catch (error: unknown) {
			input.budget.release(key, holder);
			if (isEnospc(error)) {
				input.budget.exhausted();
			}
			if (key === rootKey) {
				throw error;
			}
			skip(dir, error);
			return;
		}
		handles.set(key, handle);
	};

	/** 广度优先扫描并监听子目录 */
	const walk = async (): Promise<void> => {
		let level = [input.root];
		let total = 0;
		while (!closed && level.length > 0 && total < maxDirectories) {
			const results = await Promise.all(
				level.map((dir) => input.readdir(dir).catch((): LspDirectoryEntry[] => [])),
			);
			if (closed) {
				return;
			}
			const next: string[] = [];
			for (let index = 0; index < level.length; index += 1) {
				for (const entry of results[index] ?? []) {
					if (!entry.isDirectory || input.isIgnoredDirectory(entry.name)) {
						continue;
					}
					const target = path.join(level[index]!, entry.name);
					watchOne(target);
					next.push(target);
					total += 1;
					if (total >= maxDirectories) {
						break;
					}
				}
				if (total >= maxDirectories) {
					break;
				}
			}
			level = next;
		}
		input.onSettled?.();
	};

	// info 树根同步失败直接抛出，由调用方决定重建；子目录失败仅在树内跳过
	try {
		watchOne(input.root);
	} catch (error: unknown) {
		stopAll();
		throw error;
	}

	/** 初始扫描（子目录失败不向外抛） */
	const ready = walk().catch((error: unknown) => {
		if (!closed) {
			input.log('[lsp-watched-files] 目录扫描失败', error);
		}
	});

	return { ready, close: stopAll };
}
