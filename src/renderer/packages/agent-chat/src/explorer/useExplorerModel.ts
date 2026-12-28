/**
 * useExplorerModel — 资源管理器 React 绑定装配：多根模型持有、目录加载/展开态/定位/内联编辑/行派生的组合。
 * 具体职责拆分到 hooks 子模块，本文件只做状态组合、展开/折叠 API 与返回值组装。
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import { createExplorerModel, type ExplorerModel } from './explorerModel';
import { buildExpandedKey } from './flattenRows';
import { useExplorerSortLexicographic } from './explorerSortPrefs';
import type { ExplorerSelectionState } from './behaviorTable';
import { deriveTreeWorkspaceKey } from './treeStatePersistence';
import { useExplorerDirLoader } from './hooks/useExplorerDirLoader';
import { useExplorerExpandedState } from './hooks/useExplorerExpandedState';
import { useExplorerRootsSync } from './hooks/useExplorerRootsSync';
import { useExplorerReveal } from './hooks/useExplorerReveal';
import { useExplorerInlineCommits } from './hooks/useExplorerInlineCommits';
import { useExplorerRefreshTriggers } from './hooks/useExplorerRefreshTriggers';
import { useExplorerRows } from './hooks/useExplorerRows';
import type { UseExplorerModelParams, UseExplorerModelResult } from './hooks/useExplorerModelTypes';

export type { UseExplorerModelParams, UseExplorerModelResult } from './hooks/useExplorerModelTypes';

/**
 * 资源管理器数据编排 hook。
 * @param p 参数（shell/根清单/fsEpoch/revealTarget/可选提交回调）
 */
export function useExplorerModel(p: UseExplorerModelParams): UseExplorerModelResult {
	const { roots, fsEpoch, revealTarget } = p;
	/** 工作区持久化标识（显式参数优先，其次按路径形态根键推导；空串=不持久化） */
	const treeWorkspaceKey = useMemo(() => deriveTreeWorkspaceKey(p.persistKey, roots ?? []), [p.persistKey, roots]);
	/** 根清单内容签名（以字符串作为 effect 依赖，避免上层每次渲染新建数组导致 effect 反复重启） */
	const rootsSig = useMemo(
		() => (roots ?? []).map((r) => `${r.rootKey}:${r.exists ? 1 : 0}:${r.label}`).join('|'),
		[roots],
	);
	/** 根键清单（展开态恢复加载器解析复合键用） */
	const rootKeys = useMemo(() => (roots ?? []).map((r) => r.rootKey), [roots]);
	/** 参数快照（异步回调读最新值，避免 effect 依赖膨胀） */
	const paramsRef = useRef(p);
	paramsRef.current = p;
	/** 多根模型（首次渲染惰性创建，引用恒定） */
	const modelRef = useRef<ExplorerModel | null>(null);
	if (!modelRef.current) {
		modelRef.current = createExplorerModel((p.roots ?? []).map((r) => ({ rootKey: r.rootKey, label: r.label })));
	}
	/** 树结构版本号（模型可变，bump 驱动 rows 重算） */
	const [version, setVersion] = useState(0);
	/** 选择状态 */
	const [selection, setSelection] = useState<ExplorerSelectionState>({
		focusKey: null,
		selected: new Set(),
		anchorKey: null,
	});

	/** bump 版本驱动 rows 重算 */
	const bumpVersion = useCallback(() => setVersion((v) => v + 1), []);

	/** 目录加载与错误上报 */
	const {
		rootErrorKeys,
		missingRootKeys,
		fetchDir,
		ensureDirLoadedStatus,
		ensureDirLoaded,
		refresh,
		beginRestoreWindow,
		endRestoreWindow,
	} = useExplorerDirLoader({
		modelRef,
		paramsRef,
		bumpVersion,
		roots: p.roots ?? [],
		folderMissing: p.folderMissing,
		rootKey: p.rootKey,
	});

	/** 展开集合状态与持久化恢复 */
	const { expanded, expandedRef, applyExpanded, bumpRestoreEpoch } = useExplorerExpandedState({
		treeWorkspaceKey,
		rootKeys,
		ensureDirLoadedStatus,
		// info 恢复窗口控制：恢复期内 bump 去抖合并（首开风暴削峰，详见 useExplorerDirLoader）
		beginRestoreWindow,
		endRestoreWindow,
	});

	/** 根清单同步与 fsEpoch 重拉 */
	useExplorerRootsSync({
		modelRef,
		paramsRef,
		rootsSig,
		fsEpoch,
		dirRefresh: p.dirRefresh,
		onDirRefreshConsumed: p.onDirRefreshConsumed,
		bumpVersion,
		applyExpanded,
		bumpRestoreEpoch,
		fetchDir,
	});

	/** 字典序偏好（文件比较器与 reveal 嵌套链解析使用） */
	const { lexicographic } = useExplorerSortLexicographic();

	/** reveal 逐级定位 */
	useExplorerReveal({
		revealTarget,
		paramsRef,
		modelRef,
		expandedRef,
		applyExpanded,
		ensureDirLoaded,
		setSelection,
		lexicographic,
	});

	/** 内联新建/重命名提交桥 + 编辑状态机 */
	const inlineEdit = useExplorerInlineCommits({
		modelRef,
		paramsRef,
		expandedRef,
		applyExpanded,
		ensureDirLoaded,
		fetchDir,
		setSelection,
	});

	/** 排序/过滤/置灰配置变化时重拉已加载目录 */
	useExplorerRefreshTriggers({
		sortOrder: p.sortOrder,
		filesExcludePatterns: p.filesExcludePatterns,
		visibleRelsByRoot: p.visibleRelsByRoot,
		markGitIgnored: p.markGitIgnored,
		refresh,
	});

	/** 切换目录展开/折叠（展开未加载目录触发懒加载；折叠不请求） */
	const toggleDir = useCallback(
		(rootKey: string, rel: string) => {
			/** 目标展开键 */
			const key = buildExpandedKey(rootKey, rel);
			applyExpanded((prev) => {
				const next = new Set(prev);
				if (next.has(key)) {
					next.delete(key);
				} else {
					next.add(key);
				}
				return next;
			});
			// toggle 后镜像已同步：处于展开态且未加载 → 懒加载
			const node = modelRef.current?.getNode(rootKey, rel);
			if (node && node.kind === 'dir' && !node.loaded && expandedRef.current.has(key)) {
				void ensureDirLoaded(rootKey, rel);
			}
		},
		[applyExpanded, ensureDirLoaded, expandedRef],
	);

	/** 折叠全部 */
	const collapseAll = useCallback(() => applyExpanded(() => new Set<string>()), [applyExpanded]);

	/** 展开目录（幂等：已展开不变；未加载触发懒加载） */
	const expandDir = useCallback(
		(rootKey: string, rel: string) => {
			const key = buildExpandedKey(rootKey, rel);
			applyExpanded((prev) => {
				if (prev.has(key)) {
					return prev;
				}
				const next = new Set(prev);
				next.add(key);
				return next;
			});
			void ensureDirLoaded(rootKey, rel);
		},
		[applyExpanded, ensureDirLoaded],
	);

	/** 切换任意展开键（文件嵌套折叠/展开；无 IO 语义） */
	const toggleExpandedKey = useCallback(
		(key: string) => {
			applyExpanded((prev) => {
				const next = new Set(prev);
				if (next.has(key)) {
					next.delete(key);
				} else {
					next.add(key);
				}
				return next;
			});
		},
		[applyExpanded],
	);

	/** 可见行（version 作为模型可变结构的重算信号；排序模式参与派生） */
	const model = modelRef.current;
	/** 生效排序模式（未注入回退 default） */
	const sortOrder = p.sortOrder ?? 'default';
	/** 生效反转与嵌套配置（缺省关闭） */
	const sortReverse = p.sortReverse === true;
	const compactFolders = p.compactFolders !== false;
	const rows = useExplorerRows({
		model,
		version,
		expanded,
		sortOrder,
		sortReverse,
		compactFolders,
		fileNesting: p.fileNesting,
		lexicographic,
		bypassNesting: p.bypassNesting === true,
	});

	/** 截断目录总数查询（透传模型） */
	const truncatedTotal = useCallback(
		(rootKey: string, rel: string) => modelRef.current?.truncatedTotal(rootKey, rel) ?? 0,
		[],
	);
	/** 目录子项名集合（外部拖入同名冲突预判；未加载返回空集） */
	const childNamesOf = useCallback((rootKey: string, rel: string): ReadonlySet<string> => {
		const node = modelRef.current?.getNode(rootKey, rel);
		return new Set((node?.children ?? []).map((child) => child.name));
	}, []);

	return {
		rows,
		expanded,
		toggleDir,
		collapseAll,
		selection,
		setSelection,
		refresh,
		ensureDirLoaded,
		expandDir,
		toggleExpandedKey,
		inlineEdit,
		truncatedTotal,
		rootErrorKeys,
		missingRootKeys,
		childNamesOf,
	};
}
