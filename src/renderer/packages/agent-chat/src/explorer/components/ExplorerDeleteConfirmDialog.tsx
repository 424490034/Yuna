/**
 * ExplorerDeleteConfirmDialog — 删除确认弹窗（未保存警告 / 只读警告 / 删除确认三段式）。
 * 文案按目标类型与数量区分；回收站模式展示「不再询问」复选框；执行期确认按钮 loading。
 */

import { Checkbox } from 'antd';
import { useI18n } from '../../i18n';
import type { TFunction } from '../../i18n';
import { EditorThemeModal } from '../../components/common/editorThemeModal.styles';
import type { DeleteFlowPending, DeleteTarget } from '../hooks/useExplorerDeleteFlow';

/** 组件 props */
export type ExplorerDeleteConfirmDialogProps = {
	/** 待确认状态（null 不渲染） */
	pending: DeleteFlowPending | null;
	/** 执行中（确认按钮 loading） */
	executing: boolean;
	/** 是否展示「不再询问」复选框（仅回收站确认且上层提供写回回调时） */
	showDontAsk: boolean;
	/** 更新「不再询问」勾选 */
	onDontAskChange: (value: boolean) => void;
	/** 未保存警告确认后继续 */
	onContinue: () => void;
	/** 取消 */
	onCancel: () => void;
	/** 确认删除 */
	onConfirm: () => void;
};

/**
 * 构造删除确认主文案（单文件夹/单文件/多目录/多文件/混合）。
 * @param t 翻译函数
 * @param targets 目标行快照
 */
export function buildDeleteQuestion(t: TFunction, targets: DeleteTarget[]): string {
	/** 目录数量 */
	const dirCount = targets.filter((target) => target.isDir).length;
	/** 文件数量 */
	const fileCount = targets.length - dirCount;
	if (targets.length === 1) {
		const only = targets[0];
		return only.isDir
			? t('explorer.deleteConfirmSingleDir', { name: only.name })
			: t('explorer.deleteConfirmSingleFile', { name: only.name });
	}
	if (dirCount === 0) {
		return t('explorer.deleteConfirmMultiFiles', { count: fileCount });
	}
	if (fileCount === 0) {
		return t('explorer.deleteConfirmMultiDirs', { count: dirCount });
	}
	return t('explorer.deleteConfirmMixed', { dirs: dirCount, files: fileCount });
}

/**
 * 删除确认弹窗。
 * @param p 状态与回调
 */
export function ExplorerDeleteConfirmDialog(p: ExplorerDeleteConfirmDialogProps) {
	const { t } = useI18n();
	const pending = p.pending;
	if (!pending) {
		return null;
	}
	/** 当前阶段 */
	const stage = pending.stage;
	/** 回收站模式展示「不再询问」复选框 */
	const showDontAsk = p.showDontAsk && !pending.permanent && pending.stage === 'confirm';
	/** 弹窗标题 */
	const title =
		stage === 'unsaved'
			? t('explorer.deleteUnsavedTitle')
			: stage === 'readonly'
				? t('explorer.deleteReadonlyTitle')
				: pending.permanent
					? t('explorer.deletePermanentModalTitle')
					: t('explorer.deleteModalTitle');
	/** 确认按钮文案（执行期进入 loading 态） */
	const okText =
		stage === 'unsaved'
			? t('common.continue')
			: stage === 'readonly'
				? t('common.confirm')
				: p.executing
					? t('explorer.deleting')
					: pending.permanent
						? t('explorer.ctx.deletePermanently')
						: t('common.delete');
	/** 确认动作（只读警告仅关闭，不执行删除） */
	const handleOk = () => {
		if (stage === 'unsaved') {
			p.onContinue();
			return;
		}
		p.onConfirm();
	};

	return (
		<EditorThemeModal
			open
			title={title}
			okText={okText}
			cancelText={t('common.cancel')}
			confirmLoading={stage === 'readonly' ? false : p.executing}
			// info 只读阶段不可继续：隐藏确认按钮，仅保留取消/关闭
			okButtonProps={stage === 'readonly' ? { style: { display: 'none' } } : { danger: stage === 'confirm', disabled: p.executing }}
			cancelButtonProps={{ disabled: p.executing }}
			onOk={handleOk}
			onCancel={p.onCancel}
		>
			{stage === 'unsaved' ? <p>{t('explorer.deleteUnsavedMain')}</p> : null}
			{stage === 'readonly' ? <p>{t('explorer.deleteReadonlyMain')}</p> : null}
			{stage === 'confirm' ? (
				<>
					<p>{buildDeleteQuestion(t, pending.targets)}</p>
					<p className="yuna-explorer-delete-detail">
						{pending.permanent ? t('explorer.deleteDetailPermanent') : t('explorer.deleteDetailRecycle')}
					</p>
					{showDontAsk ? (
						<Checkbox className="yuna-explorer-delete-check" checked={pending.dontAsk} onChange={(e) => p.onDontAskChange(e.target.checked)}>
							{t('explorer.deleteDontAskAgain')}
						</Checkbox>
					) : null}
				</>
			) : null}
		</EditorThemeModal>
	);
}
