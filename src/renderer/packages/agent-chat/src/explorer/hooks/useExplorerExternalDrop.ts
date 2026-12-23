/**
 * useExplorerExternalDrop — 仓外文件拖入导入：
 * 绝对路径解析、同名冲突探测与覆盖确认、导入执行、单文件自动打开。
 */

import { useCallback, useRef } from 'react';
import type { ExplorerImportItem, ExplorerImportOptions, WorkspaceExplorerActions } from '../types';
import type { ExplorerDropConfirmInfo } from './useExplorerDragDropTypes';

/** hook 参数 */
export type UseExplorerExternalDropParams = {
	/** 渲染层 shell（仓外文件经 getPathForFile 解析绝对路径） */
	shell: NonNullable<Window['yunaShell']> | undefined;
	/** 投放前确认（返回 false 取消） */
	beforeDrop?: (info: ExplorerDropConfirmInfo) => Promise<boolean>;
	/** 目标目录已有子项名集合（同名冲突预判） */
	existingNamesOf?: (rootKey: string, destRel: string) => Promise<ReadonlySet<string>>;
	/** 同名覆盖确认（返回 true 时以确认名单 overwriteNames 重试） */
	confirmOverwrite?: (info: { names: string[]; destLabel: string }) => Promise<boolean>;
	/** 拖入单个文件后自动打开 */
	autoOpenDroppedFile?: boolean;
	/** 文件打开回调 */
	onOpenFile?: (rel: string, rootKey: string, opts?: { pinned?: boolean; preserveFocus?: boolean }) => void;
	/** 投放成功后展开目标目录及祖先链 */
	expandDest: (rootKey: string, dest: string) => void;
	/** 手动刷新 */
	refresh: () => void;
	/** 仓外导入完成回调（成功/失败都回调，用于覆盖确认弹窗确定性收口） */
	onExternalImportSettled?: (result: { ok: boolean }) => void;
};

/** 单次仓外投放请求 */
export type ExplorerExternalDropRequest = {
	/** 拖入文件列表 */
	files: File[];
	/** 落点目录 rel（空串=仓根） */
	dest: string;
	/** 落点所属根键 */
	rootKey: string;
	/** 落点展示名 */
	destLabel: string;
	/** 动作桥（importEntries） */
	actions: WorkspaceExplorerActions;
	/** 压缩链命中段索引（未命中压缩段时缺省） */
	segmentIndex?: number;
};

/** hook 产出 */
export type UseExplorerExternalDropResult = {
	/** 执行仓外导入（无有效绝对路径时静默返回） */
	runExternalDrop: (req: ExplorerExternalDropRequest) => void;
};

/**
 * 仓外拖入导入 hook。
 * @param p shell/确认回调/自动打开与投放后展开刷新
 */
export function useExplorerExternalDrop(p: UseExplorerExternalDropParams): UseExplorerExternalDropResult {
	const { shell, beforeDrop, expandDest, refresh } = p;
	/** 目标目录已有子项名解析快照 */
	const existingNamesRef = useRef(p.existingNamesOf);
	existingNamesRef.current = p.existingNamesOf;
	/** 同名覆盖确认快照 */
	const confirmOverwriteRef = useRef(p.confirmOverwrite);
	confirmOverwriteRef.current = p.confirmOverwrite;
	/** 拖入自动打开开关/打开回调快照 */
	const autoOpenDroppedFileRef = useRef(p.autoOpenDroppedFile);
	autoOpenDroppedFileRef.current = p.autoOpenDroppedFile;
	const onOpenFileRef = useRef(p.onOpenFile);
	onOpenFileRef.current = p.onOpenFile;
	/** 导入完成回调快照（覆盖确认弹窗确定性收口） */
	const onExternalImportSettledRef = useRef(p.onExternalImportSettled);
	onExternalImportSettledRef.current = p.onExternalImportSettled;

	/** 执行仓外导入：冲突预判 → 覆盖确认 → 投放确认 → 导入 → 自动打开 */
	const runExternalDrop = useCallback(
		(req: ExplorerExternalDropRequest) => {
			const { files, dest, rootKey, destLabel, actions, segmentIndex } = req;
			const absPaths: string[] = [];
			for (const file of files) {
				const abs = shell?.getPathForFile?.(file) ?? null;
				if (abs) {
					absPaths.push(abs);
				}
			}
			if (absPaths.length === 0) {
				return;
			}
			void (async () => {
				/** 导入结果（异常/取消时保持 false，finally 仍收口确认弹窗） */
				let ok = false;
				try {
					/** 待导入条目的目标名（同名冲突预判） */
					const incomingNames = absPaths.map((abs) => abs.replace(/\\/g, '/').split('/').pop() ?? abs);
					const existing = existingNamesRef.current ? await existingNamesRef.current(rootKey, dest) : null;
					const conflicts = existing ? incomingNames.filter((name) => existing.has(name)) : [];
					/** 确认允许覆盖的冲突条目名（仅这些名允许替换既有条目） */
					let overwriteNames: string[] = [];
					if (conflicts.length > 0) {
						// 无法确认覆盖时按增量命名导入，避免静默覆盖用户文件
						if (!confirmOverwriteRef.current) {
							overwriteNames = [];
						} else {
							const okOverwrite = await confirmOverwriteRef.current({ names: conflicts, destLabel });
							if (!okOverwrite) {
								return;
							}
							overwriteNames = conflicts;
						}
					}
					const okConfirm = beforeDrop
						? await beforeDrop({ mode: 'import', destLabel, destRel: dest, count: absPaths.length, segmentIndex })
						: true;
					if (!okConfirm) {
						return;
					}
					// info 仅在需要覆盖或自动打开时传第三参，保持既有调用形状
					const wantAutoOpen = Boolean(autoOpenDroppedFileRef.current) && absPaths.length === 1;
					const importOptions: ExplorerImportOptions | undefined =
						overwriteNames.length > 0 || wantAutoOpen
							? {
									...(overwriteNames.length > 0 ? { overwriteNames } : {}),
									onImported: (imported: ExplorerImportItem[]) => {
										// info 拖入单个文件且开启自动打开时，固定打开落点文件
										if (!wantAutoOpen || imported.length !== 1) {
											return;
										}
										const landed = imported[0];
										if (landed.isDir) {
											return;
										}
										onOpenFileRef.current?.(landed.rel, rootKey, { pinned: true, preserveFocus: true });
									},
							  }
							: undefined;
					ok = importOptions
						? await actions.importEntries(dest, absPaths, importOptions)
						: await actions.importEntries(dest, absPaths);
					if (ok) {
						expandDest(rootKey, dest);
						refresh();
					}
				} finally {
					// info 导入链路结束即确定性收口覆盖确认弹窗（成功/失败/取消都回调）
					onExternalImportSettledRef.current?.({ ok });
				}
			})();
		},
		[shell, beforeDrop, expandDest, refresh],
	);

	return { runExternalDrop };
}
