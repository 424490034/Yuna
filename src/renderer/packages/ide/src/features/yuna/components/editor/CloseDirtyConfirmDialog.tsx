import { useEffect, useState } from 'react';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';

type Props = {
	open: boolean;
	fileName: string;
	t: TFunction;
	/** 保存并关闭：先落盘再关闭 tab（弹窗内部管理 loading） */
	onSaveAndClose: () => void | Promise<void>;
	/** 直接关闭：丢弃未保存内容 */
	onDiscard: () => void;
	/** 取消：保持 tab 打开 */
	onCancel: () => void;
};

/**
 * 关闭未保存标签确认弹窗：保存并关闭 / 直接关闭 / 取消 三键。
 * 复用 ws-modal 系列既有样式范式（与 OpenWorkspaceModal 同口径），由父组件内联渲染在当前窗口容器内。
 */
export function CloseDirtyConfirmDialog({ open, fileName, t, onSaveAndClose, onDiscard, onCancel }: Props) {
	/** 保存落盘进行中：期间禁用全部按钮防重复提交 */
	const [saving, setSaving] = useState(false);

	// info Escape 触发取消，与 OpenWorkspaceModal/AboutDialog 的键盘交互范式一致
	useEffect(() => {
		if (!open) {
			return;
		}
		const handler = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.preventDefault();
				onCancel();
			}
		};
		window.addEventListener('keydown', handler);
		return () => window.removeEventListener('keydown', handler);
	}, [open, onCancel]);

	// info 若保存成功父组件会关闭弹窗（卸载）；失败则留在弹窗内等待重试
	const handleSaveAndClose = async () => {
		if (saving) {
			return;
		}
		setSaving(true);
		try {
			await onSaveAndClose();
		} finally {
			setSaving(false);
		}
	};

	if (!open) {
		return null;
	}

	return (
		<div
			className="ws-modal-backdrop"
			role="presentation"
			onClick={(e) => {
				if (e.target === e.currentTarget) onCancel();
			}}
		>
			<div
				className="ws-modal ref-close-dirty-modal"
				role="dialog"
				aria-modal="true"
				aria-labelledby="ref-close-dirty-title"
			>
				<div className="ws-modal-head">
					<h2 id="ref-close-dirty-title" className="ws-modal-title">
						{t('editor.closeDirtyTitle')}
					</h2>
				</div>
				<div className="ref-close-dirty-body">
					<p className="ref-close-dirty-text">{t('editor.closeDirtyContent', { file: fileName })}</p>
				</div>
				<div className="ws-about-actions ref-close-dirty-actions">
					<button type="button" className="ws-about-btn ws-about-btn--ghost" disabled={saving} onClick={onCancel}>
						{t('common.cancel')}
					</button>
					<button
						type="button"
						className="ws-about-btn ws-about-btn--ghost ref-close-dirty-btn-discard"
						disabled={saving}
						onClick={onDiscard}
					>
						{t('editor.closeDirtyDiscard')}
					</button>
					<button type="button" className="ws-about-btn ws-about-btn--primary" disabled={saving} onClick={() => void handleSaveAndClose()}>
						{t('editor.closeAndSave')}
					</button>
				</div>
			</div>
		</div>
	);
}
