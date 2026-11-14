/**
 * useExplorerMenuRunner — 资源管理器右键菜单的动作闭包编排（按菜单目标所属根接线到树动作）。
 * 菜单组件只负责渲染，本 hook 负责菜单落点解析、比较基线与动作派发。
 */

import { useCallback, useMemo } from 'react';
import type { RefObject } from 'react';
import { clearCompareSelection, setCompareSelection } from '../compareSelection';
import type { ExplorerCompareSelection } from '../compareSelection';
import type { ExplorerMenuRunner, ExplorerMenuState } from '../ExplorerContextMenu';
import type { ExplorerRow } from '../flattenRows';
import type { WorkspaceExplorerActions } from '../types';
import type { UseExplorerInlineEditResult } from '../useExplorerInlineEdit';

/** 比较基线快照 */
export type ExplorerCompareSnapshot = { rootKey: string; relPath: string; displayName: string };

/** hook 参数 */
export type UseExplorerMenuRunnerParams = {
	/** 菜单锚点与目标行 */
	menu: ExplorerMenuState | null;
	/** 更新菜单状态 */
	setMenu: (menu: ExplorerMenuState | null) => void;
	/** 无行上下文时的焦点根键 */
	focusRootKey: string;
	/** 按根解析动作集 */
	actionsOf: (rootKey: string | undefined) => WorkspaceExplorerActions | null;
	/** 内联编辑状态机 */
	inlineEdit: UseExplorerInlineEditResult;
	/** 剪贴板动作 */
	handleClipboard: (op: 'copy' | 'cut' | 'paste', row: ExplorerRow | null) => void;
	/** 删除请求 */
	requestDelete: (permanent: boolean) => void;
	/** 文件打开回调 */
	onOpenFile: (rel: string, rootKey?: string, opts?: { pinned?: boolean; preserveFocus?: boolean }) => void;
	/** 行级只读判定 */
	isRowReadonly: (row: ExplorerRow) => boolean;
	/** 在文件夹中查找 */
	onFindInFolder: (dirRel: string, rootKey?: string) => void;
	/** 比较基线快照镜像 */
	compareSelectionRef: RefObject<ExplorerCompareSnapshot | null>;
};

/** hook 产出 */
export type ExplorerMenuController = {
	/** 菜单动作闭包集 */
	menuRunner: ExplorerMenuRunner | null;
	/** 关闭菜单 */
	closeMenu: () => void;
	/** 添加到对话 */
	handleAddToChat: (rel: string, isDir: boolean, newChat: boolean, rootKey: string, label?: string) => void;
	/** 暂存比较基线 */
	handleSelectForCompare: (selection: ExplorerCompareSelection) => void;
	/** 与基线比较 */
	handleCompareWith: (disabled: boolean) => void;
};

/**
 * 创建右键菜单动作编排器。
 * @param p 菜单状态与树动作闭包
 */
export function useExplorerMenuRunner(p: UseExplorerMenuRunnerParams): ExplorerMenuController {
	/** 菜单落点目录：目录行=自身；文件行=父目录；空白区=仓根 */
	const menuDestOf = useCallback((row: ExplorerRow | null) => (row ? (row.node.kind === 'dir' ? row.node.rel : row.node.parent?.rel ?? '') : ''), []);

	/** 添加到对话（newChat=true 新建对话；rootKey 决定使用哪根动作桥；label 为 chip 文案覆盖） */
	const handleAddToChat = useCallback(
		(rel: string, isDir: boolean, newChat: boolean, rootKey: string, label?: string) => {
			const actions = p.actionsOf(rootKey);
			if (!actions) {
				return;
			}
			if (newChat) {
				actions.addToNewChat(rel, isDir, label);
			} else {
				actions.addToChat(rel, isDir, label);
			}
		},
		[p],
	);

	/** 关闭右键菜单 */
	const closeMenu = useCallback(() => p.setMenu(null), [p]);

	/** 暂存当前文件为比较基线（文件名作菜单展示名） */
	const handleSelectForCompare = useCallback((sel: ExplorerCompareSelection) => {
		setCompareSelection(sel);
	}, []);

	/** 与基线比较（disabled=true 跨根：置灰项不派发）；同根读取两文件走现成 diff tab 通道 */
	const handleCompareWith = useCallback(
		(disabled: boolean) => {
			const menu = p.menu;
			if (disabled || !menu || !menu.row || menu.row.node.kind !== 'file') {
				return;
			}
			const sel = p.compareSelectionRef.current;
			if (!sel) {
				return;
			}
			const target = menu.row.node;
			void p.actionsOf(target.rootKey)?.compareFiles({ relPath: sel.relPath, rootKey: sel.rootKey }, { relPath: target.rel, rootKey: target.rootKey });
			clearCompareSelection();
		},
		[p],
	);

	/** 右键菜单动作闭包集（按当前菜单目标所属根接线到树动作；菜单组件只负责渲染） */
	const menuRunner = useMemo<ExplorerMenuRunner | null>(() => {
		const menu = p.menu;
		const row = menu?.row ?? null;
		/** 菜单目标所属根键（空白区=焦点根） */
		const menuRootKey = row?.node.rootKey ?? p.focusRootKey;
		const actions = p.actionsOf(menuRootKey);
		if (!actions) {
			return null;
		}
		const dest = menuDestOf(row);
		return {
			newFile: () => p.inlineEdit.begin({ kind: 'new-file', parentRel: dest, rootKey: menuRootKey }),
			newFolder: () => p.inlineEdit.begin({ kind: 'new-dir', parentRel: dest, rootKey: menuRootKey }),
			openToSide: () => {
				if (row) {
					actions.openToSide(row.node.rel);
				}
			},
			openInBrowser: () => {
				if (row) {
					actions.openInBrowser(row.node.rel);
				}
			},
			openWithEditor: () => {
				// 内置编辑器：走树内打开链路（与单击/双击同一接线，不经过系统默认程序）
				if (row) {
					p.onOpenFile(row.node.rel, row.node.rootKey);
				}
			},
			openWithSystem: () => {
				// 系统默认程序：主进程 shell.openPath 语义
				if (row) {
					void actions.openWithDefault(row.node.rel);
				}
			},
			revealInOs: () => actions.revealInOs(row?.node.rel ?? ''),
			openInTerminal: () => actions.openInTerminal(dest, menuRootKey),
			openInExternalEditor: () => {
				if (row) {
					void actions.openInExternalEditor(row.node.rel, menuRootKey);
				}
			},
			findInFolder: () => p.onFindInFolder(dest, menuRootKey),
			cut: () => p.handleClipboard('cut', row),
			copy: () => p.handleClipboard('copy', row),
			paste: () => p.handleClipboard('paste', row),
			copyPath: () => {
				if (row) {
					actions.copyAbsolutePath(row.node.rel);
				}
			},
			copyRelativePath: () => {
				if (row) {
					actions.copyRelativePath(row.node.rel);
				}
			},
			rename: () => {
				// 根行/只读行不可重命名（工作区根固定）
				if (row && row.node.rel !== '' && !p.isRowReadonly(row)) {
					p.setMenu(null);
					p.inlineEdit.begin({ kind: 'rename', rel: row.node.rel, isDir: row.node.kind === 'dir', initial: row.node.name, rootKey: menuRootKey });
				}
			},
			trash: () => p.requestDelete(false),
			deletePermanent: () => p.requestDelete(true),
		};
	// menuRunner 依赖（openWithEditor 走 onOpenFile 内开链路）
	}, [p, menuDestOf]);

	return { menuRunner, closeMenu, handleAddToChat, handleSelectForCompare, handleCompareWith };
}
