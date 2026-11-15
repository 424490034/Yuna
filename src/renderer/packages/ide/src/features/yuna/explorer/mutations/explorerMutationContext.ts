/**
 * explorerMutationContext — 写操作共享上下文（只读门禁、路径解析、标签重映射与撤销记录器）。
 * 主文件按参数组装一次上下文，各写操作子模块只消费上下文，避免重复实现。
 */

import type { EditorTab } from '../../components/editor/EditorTabBar';
import type { EditorInlineDiffState } from '../../hooks/useEditorTabs';
import type { TFunction } from '../../i18n';
import { normalizeWorkspaceRelPath } from '../../utils/agentFileChangesFromGit';
import {
	displayNameFor,
	fileIdFor,
	MAIN_ROOT_KEY,
	parseFileId,
} from '../../utils/workspaceFolders';
import { isReadonlyByGlobs } from '../explorerReadonly';
import { createExplorerUndoRecorder, type ExplorerUndoRecorder } from '../explorerUndoRecorder';
import type { CreateExplorerMutationsParams } from './explorerMutationTypes';
import { buildExplorerWriteOptions, normPath, remapOne, type ExplorerWriteOptions } from './explorerMutationShared';
import type { IncrementalNamingMode } from '../../../../../../../../shared/ide/incrementalNaming';

/** 路径重映射对（rel 为旧路径，newRel 为新路径） */
export type ExplorerRemapPair = {
	/** 变更前相对路径 */
	rel: string;
	/** 变更后相对路径 */
	newRel: string;
	/** 是否为目录 */
	isDir: boolean;
};

/** 写操作共享上下文 */
export type ExplorerMutationContext = {
	/** fs 通道 */
	shell: CreateExplorerMutationsParams['shell'];
	/** 翻译函数 */
	t: TFunction;
	/** 参考根 fs 选项（主根为 undefined；读类通道用） */
	rootOptions: { rootKey: string } | undefined;
	/** 写类通道选项（携带只读 glob 门禁；无参考根且无只读规则时 undefined） */
	writeOptions: ExplorerWriteOptions | undefined;
	/** 生效的增量命名策略 */
	incrementalNaming: IncrementalNamingMode;
	/** 失败提示 */
	notifyError: (msg: string) => void;
	/** 成功提示 */
	notifyInfo: (msg: string) => void;
	/** 相对路径只读判定 */
	isReadonlyRel: (rel: string, isDirectory?: boolean) => boolean;
	/** 相对路径 → 本根绝对路径 */
	joinAbs: (rel: string) => string;
	/** 批次路径重映射后同步标签/编辑路径/内联 diff */
	applyRemap: (pairs: ExplorerRemapPair[]) => void;
	/** 批量删除后同步标签 */
	applyRemoval: (rels: string[]) => void;
	/** 可逆操作记录器 */
	undoRecorder: ExplorerUndoRecorder;
	/** git 刷新 */
	refreshGit: () => void | Promise<unknown>;
};

/**
 * 组装写操作共享上下文。
 * @param params 工厂参数
 */
export function createExplorerMutationContext(params: CreateExplorerMutationsParams): ExplorerMutationContext {
	const {
		shell,
		t,
		rootKey,
		folders,
		workspace,
		notifyError,
		notifyInfo,
		incrementalNaming = 'simple',
		setOpenTabs,
		activeTabId,
		setActiveTabId,
		filePath,
		setFilePath,
		setEditorValue,
		setEditorInlineDiffByPath,
		refreshGit,
		readonlyGlobs,
	} = params;
	const effectiveRootKey = rootKey && rootKey !== MAIN_ROOT_KEY ? rootKey : MAIN_ROOT_KEY;
	const isMain = effectiveRootKey === MAIN_ROOT_KEY;

	/** 只读门禁判定（未配置只读 glob 时一律放行） */
	const isReadonlyRel = (rel: string, isDirectory = false): boolean =>
		readonlyGlobs ? isReadonlyByGlobs(rel, isDirectory, readonlyGlobs) : false;

	/** 本根目录绝对路径（join 相对路径用） */
	const joinAbs = (rel: string): string => {
		if (!isMain) {
			const folder = folders.find((f) => f.rootKey === effectiveRootKey);
			if (folder) {
				const root = folder.absPath.replace(/\\/g, '/').replace(/\/$/, '');
				const sub = rel.replace(/\\/g, '/').replace(/^\//, '');
				return `${root}/${sub}`;
			}
		}
		const root = workspace.replace(/\\/g, '/').replace(/\/$/, '');
		const sub = rel.replace(/\\/g, '/').replace(/^\//, '');
		return `${root}/${sub}`;
	};

	/** fs 通道 options（参考根透传 rootKey） */
	const rootOptions = isMain ? undefined : { rootKey: effectiveRootKey };

	/** 写类通道 options：参考根键 + 只读 glob（主进程按同源规则强制校验） */
	const writeOptions = buildExplorerWriteOptions({
		isMain,
		rootKey: effectiveRootKey,
		...(readonlyGlobs ? { readonlyGlobs } : {}),
	});

	/** 本根 tab 谓词：仅同步属于本根的标签 */
	const tabInRoot = (tab: EditorTab) => (tab.rootKey ?? MAIN_ROOT_KEY) === effectiveRootKey;

	/** 批量重映射事件应用后同步：打开标签 / 活动标签 / 当前编辑路径 / 内联 diff 键 */
	const applyRemap = (pairs: ExplorerRemapPair[]) => {
		setOpenTabs((prev) =>
			prev.map((tab) => {
				if (!tabInRoot(tab)) {
					return tab;
				}
				for (const p of pairs) {
					const mapped = remapOne(tab.filePath, p.rel, p.newRel, p.isDir);
					if (mapped != null) {
						const next: EditorTab = { ...tab, filePath: mapped, id: fileIdFor(effectiveRootKey, mapped) };
						if (!isMain) {
							next.displayName = displayNameFor(folders, effectiveRootKey, mapped);
						}
						return next;
					}
				}
				return tab;
			})
		);
		// 活动标签 id 由路径派生：解析后仅本根 remap
		const parsed = activeTabId != null ? parseFileId(activeTabId, folders) : null;
		if (parsed && (parsed.rootKey ?? MAIN_ROOT_KEY) === effectiveRootKey) {
			for (const p of pairs) {
				const mapped = remapOne(parsed.rel, p.rel, p.newRel, p.isDir);
				if (mapped != null) {
					setActiveTabId(fileIdFor(effectiveRootKey, mapped));
					break;
				}
			}
		}
		// 当前编辑器路径同步（保存落盘依赖该状态）
		for (const p of pairs) {
			const mapped = remapOne(filePath.trim(), p.rel, p.newRel, p.isDir);
			if (mapped != null) {
				setFilePath(mapped);
				break;
			}
		}
		// 内联 diff 状态按路径键控：仅主根编辑器使用，参考树跳过同步
		if (isMain) {
			setEditorInlineDiffByPath((prev) => {
				let changed = false;
				const nextMap: Record<string, EditorInlineDiffState> = {};
				for (const [key, state] of Object.entries(prev)) {
					let mapped: string | null = null;
					for (const p of pairs) {
						mapped = remapOne(key, p.rel, p.newRel, p.isDir);
						if (mapped != null) {
							break;
						}
					}
					if (mapped == null) {
						nextMap[key] = state;
						continue;
					}
					changed = true;
					const newKey = normalizeWorkspaceRelPath(mapped);
					nextMap[newKey] = { ...state, filePath: newKey };
				}
				return changed ? nextMap : prev;
			});
		}
	};

	/** 批量删除后同步：过滤本根相关标签并自动选中相邻标签 */
	const applyRemoval = (rels: string[]) => {
		const removed = rels.map((rel) => normPath(rel).replace(/\/+$/, ''));
		const isRemoved = (p: string) => removed.some((r) => p === r || p.startsWith(`${r}/`));
		const curActive = activeTabId;
		setOpenTabs((prev) => {
			const next = prev.filter((tab) => !tabInRoot(tab) || !isRemoved(normPath(tab.filePath)));
			const activeGone = curActive != null && !next.some((tab) => tab.id === curActive);
			if (activeGone) {
				const oldIdx = prev.findIndex((tab) => tab.id === curActive);
				const pick = next[Math.min(oldIdx, Math.max(0, next.length - 1))] ?? null;
				queueMicrotask(() => {
					setActiveTabId(pick?.id ?? null);
					if (pick) {
						setFilePath(pick.filePath);
						void (async () => {
							try {
								const rr = (await shell.invoke('fs:readFile', pick.filePath, rootOptions)) as {
									ok?: boolean;
									content?: string;
								};
								if (rr.ok && rr.content !== undefined) {
									setEditorValue(rr.content);
								}
							} catch {
								setEditorValue('');
							}
						})();
					} else {
						setFilePath('');
						setEditorValue('');
					}
				});
			}
			return next;
		});
	};

	/**
	 * 可逆操作记录器：写操作整体成功后写入撤销日志。
	 * 删除类操作（回收站/永久删除）无法可靠还原，因此不记录，Ctrl+Z 不撤销删除。
	 */
	const undoRecorder = createExplorerUndoRecorder({
		shell,
		t,
		rootKey: effectiveRootKey,
		rootOptions,
		notifyError,
		notifyInfo,
		refreshGit,
		remapTabs: applyRemap,
		removeTabs: applyRemoval,
	});

	return {
		shell,
		t,
		rootOptions,
		writeOptions,
		incrementalNaming,
		notifyError,
		notifyInfo,
		isReadonlyRel,
		joinAbs,
		applyRemap,
		applyRemoval,
		undoRecorder,
		refreshGit,
	};
}
