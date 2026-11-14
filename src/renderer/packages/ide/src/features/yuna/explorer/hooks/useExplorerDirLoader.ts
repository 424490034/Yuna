/**
 * useExplorerDirLoader — 目录懒加载与错误上报：
 * fs:listDir 拉取、模型 diff 合入、根目录错误标记、确保已加载与手动刷新。
 */

import { useCallback, useMemo, useState } from 'react';
import type { ExplorerModel } from '../explorerModel';
import type { DirListData } from '../types';
import type { TreeRestoreLoadStatus } from '../useTreeStateRestore';
import { MAIN_ROOT_KEY } from '../../utils/workspaceFolders';
import type { UseExplorerModelParams } from './useExplorerModelTypes';

/** 根状态（单一真源：加载失败与根失联共用一张表，各自派生只读集合供渲染） */
type ExplorerRootStatus = 'failed' | 'missing';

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
	/** 根失联集合（exists=false / folderMissing；与加载失败同源于根状态表） */
	missingRootKeys: ReadonlySet<string>;
	/** 拉取目录并合入模型（失败静默缓存空态防抖动） */
	fetchDir: (rootKey: string, rel: string) => Promise<TreeRestoreLoadStatus>;
	/** 确保目录已加载并返回结果状态 */
	ensureDirLoadedStatus: (rootKey: string, rel: string) => Promise<TreeRestoreLoadStatus>;
	/** 确保目录已加载（已加载或非目录直接返回） */
	ensureDirLoaded: (rootKey: string, rel: string) => Promise<void>;
	/** 手动刷新：重拉全部已加载目录 */
	refresh: () => void;
};

/**
 * 资源管理器目录加载 hook。
 * @param p 模型引用/参数快照/版本自增
 */
export function useExplorerDirLoader(p: UseExplorerDirLoaderParams): UseExplorerDirLoaderResult {
	const { modelRef, paramsRef, bumpVersion, roots, folderMissing, rootKey: singleRootKey } = p;
	/** 根目录加载失败集合（根状态表的可变部分） */
	const [failedRootKeys, setFailedRootKeys] = useState<ReadonlySet<string>>(() => new Set<string>());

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
	 * 拉取目录并合入模型（成功 diff 复用引用；失败静默缓存空态防抖动）。
	 * @returns 加载结果状态（not-found=协议明确失败，供恢复器清理陈旧展开键）
	 */
	const fetchDir = useCallback(
		async (rootKey: string, rel: string): Promise<TreeRestoreLoadStatus> => {
			const shell = paramsRef.current.shell;
			if (!shell) {
				return 'skipped';
			}
			try {
				const data = await shell.invoke('fs:listDir', rel, {
					rootKey,
					// info 仅 modified 排序需要逐条 mtime，其余排序不读元数据
					metadata: paramsRef.current.sortOrder === 'modified',
					excludePatterns: paramsRef.current.filesExcludePatterns ?? [],
					// info 置灰开关关闭时跳过 ignored 标记：主进程不再执行 git check-ignore
					ignored: paramsRef.current.markGitIgnored !== false,
					visibleRels: paramsRef.current.visibleRelsByRoot?.[rootKey] ?? [],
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
					bumpVersion();
					return 'loaded';
				}
				// 协议返回 ok:false（目录已不存在/越界/不可读）：按 not-found 处理，便于清理陈旧展开键
				if (data && typeof data === 'object' && (data as { ok?: unknown }).ok === false) {
					reportLoadFailure(rootKey, rel);
					return 'not-found';
				}
				reportLoadFailure(rootKey, rel);
				return 'failed';
			} catch {
				// 加载失败：已加载目录保留旧 children 等待下次 fsEpoch 重试；未加载目录缓存空态防抖动
				const node = modelRef.current?.getNode(rootKey, rel);
				if (node && !node.loaded) {
					modelRef.current?.loadDir(rootKey, rel, { entries: [], truncated: false, total: 0 });
					bumpVersion();
				}
				reportLoadFailure(rootKey, rel);
				return 'failed';
			}
		},
		[bumpVersion, modelRef, paramsRef, reportLoadFailure, setRootError],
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

	/** 手动刷新：重拉全部已加载目录 */
	const refresh = useCallback(() => {
		void (async () => {
			const model = modelRef.current;
			if (!model) {
				return;
			}
			for (const d of model.getLoadedDirs()) {
				await fetchDir(d.rootKey, d.rel);
			}
		})();
	}, [fetchDir, modelRef]);

	return { rootErrorKeys, missingRootKeys, fetchDir, ensureDirLoadedStatus, ensureDirLoaded, refresh };
}
