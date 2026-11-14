/**
 * useExplorerClipboard — 资源管理器剪贴板编排（复制/剪切/粘贴 + 系统剪贴板文件导入）。
 * 树组件只负责键盘与菜单映射到本 hook；跨窗口路径写入与原生导入确认态在本 hook 内持有。
 */

import { useCallback, useState } from 'react';
import type { TFunction } from '../../i18n';
import { useClipboardFilePaths } from '../useClipboardFilePaths';
import { useWriteClipboardFilePaths } from '../useWriteClipboardFilePaths';
import type { ExplorerSelectionState } from '../behaviorTable';
import { buildExpandedKey, type ExplorerRow } from '../flattenRows';
import type { ExplorerClipboardState, WorkspaceExplorerActions } from '../types';
import type { ExplorerClipboardImportPending } from '../components/ExplorerImportDialogs';

/** hook 参数 */
export type UseExplorerClipboardParams = {
	/** 按根解析动作集 */
	actionsOf: (rootKey: string | undefined) => WorkspaceExplorerActions | null;
	/** 无行上下文时的焦点根键 */
	focusRootKey: string;
	/** 共享剪贴板状态 */
	clipboard: ExplorerClipboardState;
	/** 更新共享剪贴板 */
	setClipboard: (c: ExplorerClipboardState) => void;
	/** 当前选中集 */
	selectedKeys: ReadonlySet<string>;
	/** 行 key → 可见行索引 */
	keyIndex: Map<string, number>;
	/** 当前可见行 */
	visibleRows: ExplorerRow[];
	/** 文件打开回调 */
	onOpenFile: (rel: string, rootKey?: string, opts?: { pinned?: boolean; preserveFocus?: boolean }) => void;
	/** 更新树选择 */
	setSelection: (s: ExplorerSelectionState) => void;
	/** 树数据刷新 */
	refresh: () => void;
	/** 错误提示通道 */
	notifyError?: (msg: string) => void;
	/** 翻译函数 */
	t: TFunction;
	/** 只读 glob 判定 */
	isReadonlyByGlob: (rel: string, isDir: boolean) => boolean;
	/** 导入目标只读判定 */
	isImportTargetReadonly: (rootKey: string, destRel: string) => boolean;
	/** 系统剪贴板文件导入前确认（explorer.confirmPasteNative） */
	confirmPasteNative: boolean;
	/** 行相对路径 → 绝对路径（跨窗口剪贴板写入） */
	resolveAbsPath?: (rootKey: string, relPath: string) => string | null;
	/** 取消剪切态的上层入口 */
	onCancelCut?: () => void;
};

/** hook 产出 */
export type ExplorerClipboardController = {
	/** 剪贴板动作（copy/cut/paste） */
	handleClipboard: (op: 'copy' | 'cut' | 'paste', curRow: ExplorerRow | null) => void;
	/** 取消剪切态 */
	handleCancelCut: () => void;
	/** 系统剪贴板导入待确认状态 */
	pendingImport: ExplorerClipboardImportPending | null;
	/** 系统剪贴板导入进行中 */
	importing: boolean;
	/** 关闭/更新导入待确认状态 */
	setPendingImport: (pending: ExplorerClipboardImportPending | null) => void;
	/** 确认导入系统剪贴板文件到目标目录 */
	handleConfirmImportClipboard: () => Promise<void>;
};

/**
 * 创建资源管理器剪贴板编排器。
 * @param p 动作解析、选择快照与只读门禁
 */
export function useExplorerClipboard(p: UseExplorerClipboardParams): ExplorerClipboardController {
	/** 系统剪贴板文件路径读取器（内部剪贴板为空时 Ctrl+V 回退；读取失败向用户提示） */
	const readClipboardFilePaths = useClipboardFilePaths({
		notifyError: p.notifyError,
		errorMessage: p.t('explorer.clipboardReadFailed'),
	});
	/** 系统剪贴板文件路径写入器（复制/剪切后跨窗口粘贴用） */
	const writeClipboardFilePaths = useWriteClipboardFilePaths();
	/** 待确认的系统剪贴板文件导入 */
	const [pendingImport, setPendingImport] = useState<ExplorerClipboardImportPending | null>(null);
	/** 系统剪贴板导入请求进行中（确认按钮 loading） */
	const [importing, setImporting] = useState(false);

	/** 剪贴板动作（copy/cut 写共享剪贴板，仅限焦点根内条目；paste 到焦点目录，cut 成功后清空剪贴板） */
	const handleClipboard = useCallback(
		(op: 'copy' | 'cut' | 'paste', curRow: ExplorerRow | null) => {
			const contextRootKey = curRow?.node.rootKey ?? p.focusRootKey;
			if (op === 'paste') {
				const actions = p.actionsOf(contextRootKey);
				if (!actions) {
					return;
				}
				/** 下拉落点目录：目录行=自身；文件行=父目录；空白区=根 */
				const dest = curRow ? (curRow.node.kind === 'dir' ? curRow.node.rel : curRow.node.parent?.rel ?? '') : '';
				/** 当前共享剪贴板快照 */
				const clipboardState = p.clipboard;
				const hasInternalClipboard = clipboardState !== null && clipboardState.items.length > 0;
				if (hasInternalClipboard) {
					// 跨根剪贴板不参与本根粘贴（与跨根拖拽同口径）
					if (clipboardState.rootKey !== contextRootKey) {
						return;
					}
					// 只读门禁：目标目录命中只读规则时拒绝粘贴
					if (p.isReadonlyByGlob(dest, true)) {
						p.notifyError?.(p.t('explorer.errTargetReadonly'));
						return;
					}
					void actions.pasteEntries(dest, clipboardState.mode, clipboardState.items, {}).then((result) => {
						// 仅全部完成才清空剪切剪贴板；部分失败保留剪贴板供用户重试
						if (result.ok === true) {
							if (clipboardState.mode === 'cut') {
								p.setClipboard(null);
							}
							// 粘贴后定位：单个文件直接固定打开，否则选中首个新条目
							const landed = [...result.moved, ...result.copied];
							const singleItem = clipboardState.items.length === 1 ? clipboardState.items[0] : null;
							if (singleItem && !singleItem.isDir && landed.length === 1) {
								p.onOpenFile(landed[0], contextRootKey, { pinned: true, preserveFocus: true });
							}
							if (landed.length > 0) {
								const landedKey = buildExpandedKey(contextRootKey, landed[0]);
								p.setSelection({ focusKey: landedKey, selected: new Set([landedKey]), anchorKey: landedKey });
							}
							return;
						}
						// 失败原因优先提示（源已删除/移动、只读目标走专门文案），其余提示未完成数量
						const code = result.errorCode;
						if (code === 'path-readonly') {
							p.notifyError?.(p.t('explorer.errTargetReadonly'));
							return;
						}
						if (code === 'not-found' || code === 'not found' || code === 'ENOENT') {
							p.notifyError?.(p.t('explorer.pasteSourceMissing'));
							return;
						}
						if (result.failed.length > 0) {
							p.notifyError?.(
								p.t(clipboardState.mode === 'cut' ? 'explorer.moveFailedCount' : 'explorer.pasteFailedCount', {
									count: result.failed.length,
								}),
							);
						}
					});
					return;
				}
				// 内部剪贴板为空：回退读取系统剪贴板文件；按设置决定是否先弹确认
				void readClipboardFilePaths().then((paths) => {
					if (paths.length === 0) {
						return;
					}
					// 目标只读门禁：免确认直导与确认后导入都要在发起前拦截
					if (p.isImportTargetReadonly(contextRootKey, dest)) {
						p.notifyError?.(p.t('explorer.errTargetReadonly'));
						return;
					}
					if (p.confirmPasteNative) {
						setPendingImport({ destRel: dest, rootKey: contextRootKey, paths });
						return;
					}
					// 已关闭原生粘贴确认：直接导入并在成功后刷新（失败交由动作层提示）
					const directActions = p.actionsOf(contextRootKey);
					if (!directActions) {
						return;
					}
					void directActions.importEntries(dest, paths).then((r) => {
						if (r) {
							p.refresh();
						}
					});
				});
				return;
			}
			if (!p.setClipboard || p.selectedKeys.size === 0) {
				return;
			}
			// 剪切/复制仅收焦点根内条目（跨根剪贴板禁用，与跨根拖拽同口径；根行不进入剪贴板）
			const items = [...p.selectedKeys]
				.map((k) => p.keyIndex.get(k))
				.filter((i): i is number => i !== undefined)
				.filter((i) => !p.visibleRows[i].isTruncationMarker && p.visibleRows[i].node.rootKey === contextRootKey)
				.filter((i) => p.visibleRows[i].node.rel !== '')
				.map((i) => ({ rel: p.visibleRows[i].node.rel, isDir: p.visibleRows[i].node.kind === 'dir' }));
			if (items.length === 0) {
				return;
			}
			// 剪切等价移动：源条目只读时拒绝
			if (op === 'cut' && items.some((item) => p.isReadonlyByGlob(item.rel, item.isDir))) {
				p.notifyError?.(p.t('explorer.errTargetReadonly'));
				return;
			}
			p.setClipboard({ mode: op, items, rootKey: contextRootKey });
			// 跨窗口粘贴：把绝对路径写入系统剪贴板（失败静默，不影响主流程）
			if (p.resolveAbsPath) {
				const absPaths = items
					.map((item) => p.resolveAbsPath?.(contextRootKey, item.rel))
					.filter((abs): abs is string => Boolean(abs));
				void writeClipboardFilePaths(absPaths);
			}
		},
		[p, readClipboardFilePaths, writeClipboardFilePaths],
	);

	/** 取消剪切态（优先走上层回调，缺省直接清空共享剪贴板） */
	const handleCancelCut = useCallback(() => {
		if (p.onCancelCut) {
			p.onCancelCut();
			return;
		}
		p.setClipboard(null);
	}, [p]);

	/** 确认导入系统剪贴板文件到目标目录（复用 importEntries 链路并刷新树） */
	const handleConfirmImportClipboard = useCallback(async () => {
		if (!pendingImport) {
			return;
		}
		const actions = p.actionsOf(pendingImport.rootKey);
		if (!actions) {
			setPendingImport(null);
			return;
		}
		// 目标只读门禁：确认后导入同样在发起前拦截
		if (p.isImportTargetReadonly(pendingImport.rootKey, pendingImport.destRel)) {
			p.notifyError?.(p.t('explorer.errTargetReadonly'));
			setPendingImport(null);
			return;
		}
		setImporting(true);
		try {
			const ok = await actions.importEntries(pendingImport.destRel, pendingImport.paths);
			if (ok) {
				p.refresh();
			}
		} finally {
			setImporting(false);
			setPendingImport(null);
		}
	}, [pendingImport, p]);

	return { handleClipboard, handleCancelCut, pendingImport, importing, setPendingImport, handleConfirmImportClipboard };
}
