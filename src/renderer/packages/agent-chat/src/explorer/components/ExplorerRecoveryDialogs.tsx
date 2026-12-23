/**
 * ExplorerRecoveryDialogs — 删除降级与撤销确认弹窗（回收站失败转永久删除、撤销/重做确认）。
 * 仅负责弹窗渲染与文案，执行动作与执行态由树层持有。
 */

import { useI18n } from '../../i18n';
import { EditorThemeModal } from '../../components/common/editorThemeModal.styles';
import type { ExplorerUndoConfirmState } from '../useExplorerUndoKeys';

/** 回收站降级确认弹窗 props */
export type ExplorerTrashFallbackDialogProps = {
	/** 是否展示（降级提示存在或执行中） */
	open: boolean;
	/** 执行中（确认按钮 loading 且禁用取消） */
	loading: boolean;
	/** 确认永久删除 */
	onConfirm: () => void;
	/** 取消（关闭降级提示） */
	onCancel: () => void;
};

/** 撤销/重做确认弹窗 props */
export type ExplorerUndoConfirmDialogProps = {
	/** 待确认动作（null 不渲染） */
	pending: ExplorerUndoConfirmState | null;
	/** 确认执行 */
	onConfirm: () => void;
	/** 取消执行 */
	onCancel: () => void;
};

/**
 * 回收站删除失败降级确认弹窗。
 * @param p 展示态、执行态与回调
 */
export function ExplorerTrashFallbackDialog(p: ExplorerTrashFallbackDialogProps) {
	const { t } = useI18n();
	if (!p.open) {
		return null;
	}
	return (
		<EditorThemeModal
			open
			title={t('explorer.trashFailedTitle')}
			okText={t('explorer.ctx.deletePermanently')}
			cancelText={t('common.cancel')}
			confirmLoading={p.loading}
			okButtonProps={{ danger: true, disabled: p.loading }}
			cancelButtonProps={{ disabled: p.loading }}
			onOk={p.onConfirm}
			onCancel={p.onCancel}
		>
			<p>{t('explorer.trashFailedMain')}</p>
		</EditorThemeModal>
	);
}

/**
 * 撤销/重做确认弹窗。
 * @param p 待确认动作与回调
 */
export function ExplorerUndoConfirmDialog(p: ExplorerUndoConfirmDialogProps) {
	const { t } = useI18n();
	const pending = p.pending;
	if (!pending) {
		return null;
	}
	return (
		<EditorThemeModal
			open
			title={t(pending.action === 'undo' ? 'explorer.undoConfirmTitle' : 'explorer.redoConfirmTitle')}
			okText={t('common.confirm')}
			cancelText={t('common.cancel')}
			onOk={p.onConfirm}
			onCancel={p.onCancel}
		>
			<p>
				{t(
					pending.action === 'undo'
						? pending.count > 1
							? 'explorer.undoConfirmMultiple'
							: 'explorer.undoConfirmSingle'
						: pending.count > 1
							? 'explorer.redoConfirmMultiple'
							: 'explorer.redoConfirmSingle',
					{ label: pending.label, count: pending.count },
				)}
			</p>
		</EditorThemeModal>
	);
}
