/**
 * useExplorerDirLoader — 目录懒加载与错误上报：
 * fs:listDir 拉取、模型 diff 合入、根目录错误标记、确保已加载与手动刷新。
 */

import { startTransition, useCallback, useMemo, useRef, useState } from 'react';
import type { ExplorerModel } from '../explorerModel';
import type { DirListData } from '../types';
import type { TreeRestoreLoadStatus } from '../useTreeStateRestore';
import { MAIN_ROOT_KEY } from '../../utils/workspaceFolders';
import type { UseExplorerModelParams } from './useExplorerModelTypes';

/** 根状态（单一真源：加载失败与根失联共用一张表，各自派生只读集合供渲染） */
type ExplorerRootStatus = 'failed' | 'missing';

/** 传输失败后的后台补试等待（毫秒；指数退避两轮，总计约 3s 内自愈窗口） */
const FETCH_RETRY_DELAYS_MS = [1000, 2000] as const;

/** fs:listDir 返回形状守卫（mock 无 ok 字段；真实协议 ok:false 视为失败） */
function isDirListData(v: unknown): v is DirListData {
	if (!v || typeof v !== 'object') {
		return false;
	}
	const rec = v as { ok?: unknown; entries?: unknown };
	if (rec.ok === false) {
		return false;
	}
	return Array.isArray(rec.entries);
}

/** hook 参数 */
export type UseExplorerDirLoaderParams = {
	/** 多根模型引用 */
	modelRef: { current: ExplorerModel | null };
	/** 最新参数快照 */
	paramsRef: { current: UseExplorerModelParams };
	/** 树结构版本自增（驱动行重算） */
	bumpVersion: () => void;
	/** 根清单（exists=false 计入根失联状态） */
	roots: readonly { rootKey: string; exists: boolean }[];
	/** 单根树失联降级标记（旧形态；缺省不生效） */
	folderMissing?: boolean;
	/** 单根树根键（folderMissing 时的归属根；缺省取首个根） */
	rootKey?: string;
};

/** hook 产出 */
export type UseExplorerDirLoaderResult = {
	/** 根目录加载失败集合 */
	rootErrorKeys: ReadonlySet<string>;
	/** 根失联集合（exists=false / folderMissing；与加载失败同口径于根状态表） */
	missingRootKeys: ReadonlySet<string>;
	/** 拉取目录并合入模型（失败不缓存空态，保持可重试；并发同目录请求合并） */
	fetchDir: (rootKey: string, rel: string) => Promise<TreeRestoreLoadStatus>;
	/** 确保目录已加载并返回结果状态 */
	ensureDirLoadedStatus: (rootKey: string, rel: string) => Promise<TreeRestoreLoadStatus>;
	/** 确保目录已加载（已加载或非目录直接返回） */
	ensureDirLoaded: (rootKey: string, rel: string) => Promise<void>;
	/** 手动刷新：重拉全部已加载目录 */
	refresh: () => void;
	/** 恢复窗口进入：开启 bump 去抖（恢复器接线用） */
	beginRestoreWindow: () => void;
	/** 恢复窗口结束：关闭去抖并冲刷未决 bump */
	endRestoreWindow: () => void;
};

/**
 * 资源管理器目录加载 hook。
 * @param p 模型引用/参数快照/版本自增
 */
export function useExplorerDirLoader(p: UseExplorerDirLoaderParams): UseExplorerDirLoaderResult {
	const { modelRef, paramsRef, bumpVersion, roots, folderMissing, rootKey: singleRootKey } = p;
	/** 根目录加载失败集合（根状态表的可变部分） */
	const [failedRootKeys, setFailedRootKeys] = useState<ReadonlySet<string>>(() => new Set<string>());
	/** 进行中的目录请求（key = rootKey + rel；并发同目录请求合并为一次） */
	const inflightRef = useRef<Map<string, Promise<TreeRestoreLoadStatus>>>(new Map());
	/**
	 * 树版本去抖窗口（首开恢复风暴削峰）：
	 * 恢复器标记进行中后，逐目录 bumpVersion 合并为单个 120ms 去抖任务，
	 * 避免 N 个目录加载触发 N 次整树重扁平化 + git 装饰全量重聚合 + 全页 reconcile。
	 */
	const versionDebounceRef = useRef<{ timer: ReturnType<typeof setTimeout> | null }>({ timer: null });
	/** 进行中的恢复会话计数（恢复器进入时递增，结束递减；0 = 无恢复窗口） */
	const restoreWindowRef = useRef(0);

	/** 恢复器进入：标记恢复窗口开启（此后 bump 走去抖） */
	const beginRestoreWindow = useCallback((): void => {
		restoreWindowRef.current += 1;
	}, []);

	/** 恢复器结束：清窗口并冲刷未决 bump（仅有去抖待执行时才补一次，避免空窗口空转） */
	const endRestoreWindow = useCallback((): void => {
		restoreWindowRef.current = Math.max(0, restoreWindowRef.current - 1);
		if (restoreWindowRef.current === 0) {
			const state = versionDebounceRef.current;
			if (state.timer !== null) {
				clearTimeout(state.timer);
				state.timer = null;
				startTransition(() => bumpVersion());
			}
		}
	}, [bumpVersion]);

	/** 调度树版本 bump：恢复窗口内去抖合并，窗口外立即执行（保持懒加载即时反馈） */
	const scheduleBump = useCallback((): void => {
		if (restoreWindowRef.current === 0) {
			bumpVersion();
			return;
		}
		const state = versionDebounceRef.current;
		if (state.timer !== null) {
			return;
		}
		state.timer = setTimeout(() => {
			state.timer = null;
			startTransition(() => bumpVersion());
		}, 120);
		(state.timer as unknown as { unref?: () => void }).unref?.();
	}, [bumpVersion]);

	/** 根状态表（唯一真源：exists=false/folderMissing 记为失联，加载失败记为 failed） */
	const rootStatus = useMemo(() => {
		/** 根键 → 状态 */
		const status = new Map<string, ExplorerRootStatus>();
		for (const r of roots) {
			if (!r.exists) {
				status.set(r.rootKey, 'missing');
			}
		}
		for (const key of failedRootKeys) {
			status.set(key, 'failed');
		}
		if (folderMissing) {
			/** 旧形态归属根键（缺省取首个根） */
			const key = singleRootKey ?? roots[0]?.rootKey ?? MAIN_ROOT_KEY;
			if (!status.has(key)) {
				status.set(key, 'missing');
			}
		}
		return status;
	}, [failedRootKeys, folderMissing, singleRootKey, roots]);

	/** 根目录加载失败集合（根行错误标记；由根状态表派生） */
	const rootErrorKeys = useMemo(
		() => new Set([...rootStatus].filter(([, status]) => status === 'failed').map(([key]) => key)),
		[rootStatus],
	);

	/** 根失联集合（根行失联标记；由根状态表派生） */
	const missingRootKeys = useMemo(
		() => new Set([...rootStatus].filter(([, status]) => status === 'missing').map(([key]) => key)),
		[rootStatus],
	);

	/** 写入/清除根目录加载失败标记 */
	const setRootError = useCallback((rootKey: string, failed: boolean) => {
		setFailedRootKeys((prev) => {
			const has = prev.has(rootKey);
			if (failed === has) {
				return prev;
			}
			const next = new Set(prev);
			if (failed) {
				next.add(rootKey);
			} else {
				next.delete(rootKey);
			}
			return next;
		});
	}, []);

	/** 上报目录加载失败（根目录标记错误，其余目录走提示通道） */
	const reportLoadFailure = useCallback(
		(rootKey: string, rel: string) => {
			if (rel === '') {
				setRootError(rootKey, true);
				return;
			}
			paramsRef.current.onLoadFailed?.({ rootKey, rel, isRoot: false });
		},
		[paramsRef, setRootError],
	);

	/**
	 * 拉取目录并合入模型（成功 diff 复用引用；失败不写空态，保持未加载以便后续重试）。
	 *
	 * 失败自愈：传输失败（invoke 抛错）时首次立即返回 failed，随后后台按
	 * 1s/2s 指数退避补试两轮，穷尽才终局上报失败——主进程阻塞或连接抖动时
	 * 目录自动恢复，不再只能等下一次 fs 事件/手动刷新。
	 * 协议明确失败（ok:false → not-found）不重试：目录已删除属终局状态。
	 *
	 * @returns 加载结果状态（not-found=协议明确失败，供恢复器清理陈旧展开键）
	 */
	const fetchDir = useCallback(
		async (rootKey: string, rel: string): Promise<TreeRestoreLoadStatus> => {
			const shell = paramsRef.current.shell;
			if (!shell) {
				return 'skipped';
			}
			/** 影响目录结果的参数快照（参数变化后的刷新不得复用旧参数在途请求） */
			const currentParams = paramsRef.current;
			/** 同目录同参数请求合并键 */
			const key = [
				rootKey,
				rel,
				currentParams.sortOrder ?? '',
				currentParams.markGitIgnored !== false ? '1' : '0',
				(currentParams.filesExcludePatterns ?? []).join('\u0001'),
				(currentParams.visibleRelsByRoot?.[rootKey] ?? []).join('\u0001'),
			].join('\u0000');
			/** 已有同目录同参数请求时直接复用（避免 fsEpoch 刷新与懒加载并发重复拉取） */
			const pending = inflightRef.current.get(key);
			if (pending) {
				return pending;
			}
			/** 单轮拉取（内部吞掉异常并返回状态，保证不 reject） */
			const attempt = async (): Promise<TreeRestoreLoadStatus> => {
				try {
					const data = await shell.invoke('fs:listDir', rel, {
						rootKey,
						// info 仅 modified 排序需要逐条 mtime，其余排序不读元数据
						metadata: currentParams.sortOrder === 'modified',
						excludePatterns: currentParams.filesExcludePatterns ?? [],
						// info 置灰开关关闭时跳过 ignored 标记：主进程不再执行 git check-ignore
						ignored: currentParams.markGitIgnored !== false,
						visibleRels: currentParams.visibleRelsByRoot?.[rootKey] ?? [],
					});
					if (isDirListData(data)) {
						modelRef.current?.loadDir(rootKey, rel, {
							entries: data.entries,
							truncated: !!data.truncated,
							total: data.total ?? data.entries.length,
						});
						if (rel === '') {
							setRootError(rootKey, false);
						}
						scheduleBump();
						return 'loaded';
					}
					// 协议返回 ok:false（目录已不存在/越界/不可读）：按 not-found 处理，便于清理陈旧展开键
					if (data && typeof data === 'object' && (data as { ok?: unknown }).ok === false) {
						return 'not-found';
					}
					return 'failed';
				} catch {
					// 加载失败：不写入空态（已加载目录保留旧 children，未加载目录保持未加载）
					// 后续展开/fsEpoch/手动刷新均可重新发起加载，不会永久停留在空目录
					return 'failed';
				}
			};
			/** 本轮目录拉取任务：传输失败按指数退避后台补试，穷尽才终局上报 */
			const task = (async (): Promise<TreeRestoreLoadStatus> => {
				const first = await attempt();
				if (first !== 'failed') {
					if (first === 'not-found') {
						reportLoadFailure(rootKey, rel);
					}
					return first;
				}
				// info 传输失败立即上报首败（保持即时反馈），后台退避补试自愈，恢复成功自动清错误标记
				reportLoadFailure(rootKey, rel);
				for (let round = 0; round < FETCH_RETRY_DELAYS_MS.length; round += 1) {
					await new Promise<void>((resolve) => {
						setTimeout(resolve, FETCH_RETRY_DELAYS_MS[round] ?? 0);
					});
					const retry = await attempt();
					if (retry !== 'failed') {
						// info 补试成功（含目录已删除的 not-found 终局）：失败标记随之清除/落定
						if (retry === 'not-found') {
							reportLoadFailure(rootKey, rel);
						}
						return retry;
					}
				}
				return 'failed';
			})();
			inflightRef.current.set(key, task);
			void task.finally(() => {
				if (inflightRef.current.get(key) === task) {
					inflightRef.current.delete(key);
				}
			});
			return task;
		},
		[modelRef, paramsRef, reportLoadFailure, scheduleBump, setRootError],
	);

	/** 确保目录已加载并返回结果（节点缺失/非目录/已加载返回 skipped） */
	const ensureDirLoadedStatus = useCallback(
		async (rootKey: string, rel: string): Promise<TreeRestoreLoadStatus> => {
			const node = modelRef.current?.getNode(rootKey, rel);
			if (!node || node.kind !== 'dir') {
				return 'skipped';
			}
			if (node.loaded) {
				return 'loaded';
			}
			return fetchDir(rootKey, rel);
		},
		[fetchDir, modelRef],
	);

	/** 确保目录已加载（已加载或非目录直接返回） */
	const ensureDirLoaded = useCallback(
		async (rootKey: string, rel: string): Promise<void> => {
			await ensureDirLoadedStatus(rootKey, rel);
		},
		[ensureDirLoadedStatus],
	);

	/** 手动刷新并发上限（避免目录很多时同时压满 nodeServer 请求） */
	const REFRESH_CONCURRENCY = 4;

	/** 手动刷新：重拉全部已加载目录（限流并合并同目录在途请求） */
	const refresh = useCallback(() => {
		void (async () => {
			const model = modelRef.current;
			if (!model) {
				return;
			}
			/** 待重拉目录队列 */
			const queue = model.getLoadedDirs();
			/** 当前并发槽位数 */
			let cursor = 0;
			/** 单个并发工作协程（按游标领取目录） */
			const worker = async (): Promise<void> => {
				while (cursor < queue.length) {
					const dir = queue[cursor];
					cursor += 1;
					if (!dir) {
						return;
					}
					await fetchDir(dir.rootKey, dir.rel);
				}
			};
			await Promise.all(
				Array.from({ length: Math.min(REFRESH_CONCURRENCY, queue.length) }, () => worker()),
			);
		})();
	}, [fetchDir, modelRef]);

	return {
		rootErrorKeys,
		missingRootKeys,
		fetchDir,
		ensureDirLoadedStatus,
		ensureDirLoaded,
		refresh,
		/** 恢复窗口控制：恢复器进入/结束（窗口内 bump 去抖合并，结束冲刷） */
		beginRestoreWindow,
		endRestoreWindow,
	};
}
