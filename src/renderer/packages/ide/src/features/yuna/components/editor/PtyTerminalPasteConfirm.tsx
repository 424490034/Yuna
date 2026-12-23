import { useEffect } from 'react';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';

// 多行粘贴驻留确认卡：替代阻塞式 window.confirm，纯展示，决策由 onResolve 回传
type PtyTerminalPasteConfirmProps = {
	t: TFunction;
	preview: string;
	onResolve(ok: boolean): void;
};

export function PtyTerminalPasteConfirm({ t, preview, onResolve }: PtyTerminalPasteConfirmProps) {
	// Escape 取消：替代阻塞式对话框后补齐键盘取消路径，与 Confirm 语义一致
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') {
				return;
			}
			event.preventDefault();
			onResolve(false);
		};
		document.addEventListener('keydown', onKeyDown);
		return () => document.removeEventListener('keydown', onKeyDown);
	}, [onResolve]);

	return (
		<div
			className="ref-uterm-paste-confirm"
			role="alertdialog"
			aria-modal="false"
			aria-label={t('app.universalTerminalPasteMultipleLines')}
		>
			<div className="ref-uterm-paste-confirm-head">
				{t('app.universalTerminalPasteMultipleLines')}
			</div>
			<pre className="ref-uterm-paste-confirm-preview">{preview}</pre>
			<div className="ref-uterm-paste-confirm-foot">
				<button
					type="button"
					className="ref-uterm-paste-confirm-btn is-ghost"
					onClick={() => onResolve(false)}
				>
					{t('common.cancel')}
				</button>
				<button
					type="button"
					className="ref-uterm-paste-confirm-btn is-primary"
					onClick={() => onResolve(true)}
				>
					{t('common.continue')}
				</button>
			</div>
		</div>
	);
}
