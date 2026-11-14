/**
 * ExplorerDropDialogs — 拖放类确认弹窗（拖放移动/复制确认、根目录重排确认）。
 * 仅负责弹窗渲染与文案，确认/取消语义由树层闭包注入。
 */

import { useI18n } from '../../i18n';
import { EditorThemeModal } from '../../components/common/editorThemeModal.styles';
import type { ExplorerDropConfirmInfo } from '../hooks/useExplorerDragDropTypes';

/** 待确认拖放（confirmDragAndDrop 开启时先弹确认） */
export type ExplorerDropPending = ExplorerDropConfirmInfo & {
	/** 放行回调 */
	resolve: (ok: boolean) => void;
};

/** 待确认的根目录重排（root→root 拖拽专用） */
export type ExplorerReorderPending = {
	/** 源根键 */
	sourceRootKey: string;
	/** 目标根键 */
	targetRootKey: string;
	/** 投放相对位置 */
	position: 'before' | 'after';
	/** 放行回调 */
	resolve: (ok: boolean) => void;
};

/** 拖放确认弹窗 props */
export type ExplorerDropConfirmDialogProps = {
	/** 待确认状态（null 不渲染） */
	pending: ExplorerDropPending | null;
	/** 确认投放 */
	onConfirm: () => void;
	/** 取消投放 */
	onCancel: () => void;
};

/** 根目录重排确认弹窗 props */
export type ExplorerReorderDialogProps = {
	/** 待确认状态（null 不渲染） */
	pending: ExplorerReorderPending | null;
	/** 重排执行中（确认按钮 loading） */
	reordering: boolean;
	/** 根键 → 显示名 */
	rootLabelOf: (rootKey: string) => string;
	/** 确认重排 */
	onConfirm: () => void;
	/** 取消重排 */
	onCancel: () => void;
};

/**
 * 拖放确认弹窗。
 * @param p 待确认状态与回调
 */
export function ExplorerDropConfirmDialog(p: ExplorerDropConfirmDialogProps) {
	const { t } = useI18n();
	const pending = p.pending;
	if (!pending) {
		return null;
	}
	return (
		<EditorThemeModal
			open
			title={pending.mode === 'copy' ? t('explorer.confirmCopyTitle') : t('explorer.confirmDragTitle')}
			okText={t('common.confirm')}
			cancelText={t('common.cancel')}
			onOk={p.onConfirm}
			onCancel={p.onCancel}
		>
			<p>
				{t(pending.mode === 'copy' ? 'explorer.confirmDragCopyMain' : 'explorer.confirmDragMain', {
					count: pending.count,
					dest: pending.destLabel,
				})}
			</p>
		</EditorThemeModal>
	);
}

/**
 * 根目录重排确认弹窗。
 * @param p 待确认状态、执行态与回调
 */
export function ExplorerReorderDialog(p: ExplorerReorderDialogProps) {
	const { t } = useI18n();
	const pending = p.pending;
	if (!pending) {
		return null;
	}
	return (
		<EditorThemeModal
			open
			title={t('explorer.reorderRootsTitle')}
			okText={t('common.confirm')}
			cancelText={t('common.cancel')}
			confirmLoading={p.reordering}
			okButtonProps={{ disabled: p.reordering }}
			cancelButtonProps={{ disabled: p.reordering }}
			onOk={p.onConfirm}
			onCancel={p.onCancel}
		>
			<p>
				{t(pending.position === 'before' ? 'explorer.reorderRootsBefore' : 'explorer.reorderRootsAfter', {
					source: p.rootLabelOf(pending.sourceRootKey),
					target: p.rootLabelOf(pending.targetRootKey),
				})}
			</p>
		</EditorThemeModal>
	);
}
