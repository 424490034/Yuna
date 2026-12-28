/**
 * useExplorerTreeModel — 资源管理器树数据编排接线（懒加载/fsEpoch 重拉/reveal 定位/内联编辑状态机）。
 * 提交回调内做只读门禁与打开收口，数据与状态机本体由 useExplorerModel 承担。
 */

import { useCallback, useMemo } from 'react';
import type { RefObject } from 'react';
import type { TFunction } from '../../i18n';
import { useExplorerModel, type UseExplorerModelResult } from '../useExplorerModel';
import type { ExplorerSortOrder } from '../explorerSort';
import type { ExplorerViewSettings } from '../explorerSettings';
import type { WorkspaceExplorerActions } from '../types';
import { baseNameOf } from '../pathUtils';

/** hook 参数 */
export type UseExplorerTreeModelParams = {
	/** 渲染进程 shell API */
	shell: NonNullable<Window['yunaShell']> | undefined;
	/** 根清单 */
	roots: { rootKey: string; label: string; exists: boolean }[];
	/** 外部 fs 刷新 epoch */
	fsEpoch: number;
	/** 定向刷新信号（文件监听 paths 精确刷新；null=无定向请求） */
	dirRefresh?: { targets: readonly { rootKey: string; rel: string }[] } | null;
	/** 定向刷新消费完成通知（explorer 消费即回调，调用方置空信号） */
	onDirRefreshConsumed?: () => void;
	/** 同级排序模式 */
	sortOrder: ExplorerSortOrder;
	/** 资源管理器视图设置 */
	viewSettings: ExplorerViewSettings;
	/** 打开文件按根归集（files.exclude 祖先豁免） */
	visibleRelsByRoot?: Record<string, string[]>;
	/** 展开状态持久化标识 */
	persistKey?: string;
	/** 自动定位目标 */
	revealTarget: { rootKey: string; rel: string } | null;
	/** 过滤生效时平铺（不套用文件嵌套） */
	bypassNesting: boolean;
	/** 按根解析动作集 */
	actionsOf: (rootKey: string | undefined) => WorkspaceExplorerActions | null;
	/** 只读 glob 判定 */
	isReadonlyByGlob: (rel: string, isDir: boolean) => boolean;
	/** 错误提示通道 */
	notifyError?: (msg: string) => void;
	/** 翻译函数 */
	t: TFunction;
	/** 树刷新器镜像（提交回调读取） */
	refreshRef: RefObject<() => void>;
	/** 打开文件回调 */
	onOpenFile: (rel: string, rootKey?: string, opts?: { pinned?: boolean; preserveFocus?: boolean }) => void;
	/** 失联降级标记（单根旧形态；模型据此计算失联根集合） */
	folderMissing?: boolean;
	/** 单根树根键（失联归属根） */
	rootKey?: string;
};

/**
 * 创建树数据编排。
 * @param p 根清单、视图设置与提交回调依赖
 */
export function useExplorerTreeModel(p: UseExplorerTreeModelParams): UseExplorerModelResult {
	/** 文件嵌套配置（传给模型扁平化） */
	const fileNesting = useMemo(
		() => ({
			enabled: p.viewSettings.fileNesting,
			expand: p.viewSettings.fileNestingExpand,
			patterns: p.viewSettings.fileNestingPatterns,
		}),
		[p.viewSettings.fileNesting, p.viewSettings.fileNestingExpand, p.viewSettings.fileNestingPatterns],
	);
	return useExplorerModel({
		shell: p.shell,
		roots: p.roots,
		fsEpoch: p.fsEpoch,
		dirRefresh: p.dirRefresh,
		onDirRefreshConsumed: p.onDirRefreshConsumed,
		sortOrder: p.sortOrder,
		sortReverse: p.viewSettings.sortOrderReverse,
		compactFolders: p.viewSettings.compactFolders,
		filesExcludePatterns: p.viewSettings.filesExcludePatterns,
		markGitIgnored: p.viewSettings.excludeGitIgnore,
		visibleRelsByRoot: p.visibleRelsByRoot,
		fileNesting,
		persistKey: p.persistKey,
		// info 过滤生效时平铺（不套用文件嵌套），与过滤模式一致
		bypassNesting: p.bypassNesting,
		expandSingleFolderWorkspaces: p.viewSettings.expandSingleFolderWorkspaces,
		// info 失联降级信息交由模型统一计算失联根集合（单一真源）
		folderMissing: p.folderMissing,
		rootKey: p.rootKey,
		onLoadFailed: useCallback(
			(info: { rootKey: string; rel: string }) => {
				/** 失败目录显示名（末段路径） */
				const name = baseNameOf(info.rel);
				p.notifyError?.(p.t('explorer.dirLoadFailed', { name }));
			},
			[p],
		),
		revealTarget: p.revealTarget,
		autoRevealExclude: p.viewSettings.autoRevealExclude,
		onCommitNew: useCallback(
			async (rootKey: string, parentRel: string, name: string, kind: 'file' | 'dir') => {
				const actions = p.actionsOf(rootKey);
				if (!actions) {
					return false;
				}
				// 只读门禁：目标目录或新条目命中只读规则时拒绝
				const newRel = parentRel ? `${parentRel}/${name}` : name;
				if (p.isReadonlyByGlob(newRel, kind === 'dir') || (parentRel !== '' && p.isReadonlyByGlob(parentRel, true))) {
					p.notifyError?.(p.t('explorer.errTargetReadonly'));
					return false;
				}
				const ok = await actions.createEntry(parentRel, name, kind);
				if (!ok) {
					return false;
				}
				// info 多级路径新建（含 / 或 \）：父目录展开不足，整树刷新确保中间目录可见
				if (name.includes('/') || name.includes('\\')) {
					p.refreshRef.current();
				}
				// 新建文件后以固定 tab 打开（新建文件夹仅选中）；打开失败不影响新建提交闭环
				if (kind === 'file') {
					try {
						p.onOpenFile(newRel, rootKey);
					} catch {
						// 编辑器基建未就绪等场景：吞掉打开异常，保证 inline 编辑态正常收口
					}
				}
				return true;
			},
			[p],
		),
		onCommitRename: useCallback(
			(rootKey: string, rel: string, isDir: boolean, nextName: string) => {
				// 根行不可重命名（防御：任何入口漏网都不下发）
				if (rel === '') {
					return Promise.resolve(false);
				}
				// 只读门禁：条目命中只读规则时拒绝重命名
				if (p.isReadonlyByGlob(rel, isDir)) {
					p.notifyError?.(p.t('explorer.errTargetReadonly'));
					return Promise.resolve(false);
				}
				const actions = p.actionsOf(rootKey);
				return actions ? actions.rename(rel, isDir, nextName) : Promise.resolve(false);
			},
			[p],
		),
	});
}
