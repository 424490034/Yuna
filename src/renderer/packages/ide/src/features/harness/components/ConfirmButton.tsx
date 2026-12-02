/**
 * 二次确认按钮：破坏性动作先确认再执行，执行期间带 loading
 */
import React, { useCallback, useState, type ReactNode } from 'react';

/** 确认按钮 Props */
export interface ConfirmButtonProps {
	/** 按钮文案 */
	label: string;
	/** 确认提示文案 */
	confirmText: string;
	/** 确认执行（异步时按钮保持 loading 直到完成） */
	onConfirm: () => void | Promise<void>;
	/** 语气（危险动作用 danger） */
	tone?: 'normal' | 'danger';
	/** 额外内容（如确认弹层里的补充说明） */
	children?: ReactNode;
}

/**
 * 二次确认按钮组件。
 */
export const ConfirmButton: React.FC<ConfirmButtonProps> = ({
	label,
	confirmText,
	onConfirm,
	tone = 'normal',
	children,
}) => {
	/** 是否处于确认态 */
	const [pendingConfirm, setPendingConfirm] = useState(false);
	/** 是否执行中 */
	const [busy, setBusy] = useState(false);

	/** 点击主按钮：进入确认态 */
	const handleStart = useCallback(() => {
		setPendingConfirm(true);
	}, []);

	/** 取消确认 */
	const handleCancel = useCallback(() => {
		setPendingConfirm(false);
	}, []);

	/** 确认执行 */
	const handleConfirm = useCallback(async () => {
		setBusy(true);
		try {
			await onConfirm();
			setPendingConfirm(false);
		} finally {
			setBusy(false);
		}
	}, [onConfirm]);

	const baseClass = tone === 'danger' ? 'harness-textbtn is-danger' : 'harness-textbtn';

	if (!pendingConfirm) {
		return (
			<button type="button" className={baseClass} onClick={handleStart}>
				{label}
			</button>
		);
	}

	return (
		<span className="harness-confirm">
			<span className="harness-confirm-text">{confirmText}</span>
			{children}
			<button type="button" className={baseClass} onClick={handleConfirm} disabled={busy}>
				{busy ? '执行中…' : '确认'}
			</button>
			<button type="button" className="harness-textbtn" onClick={handleCancel} disabled={busy}>
				取消
			</button>
		</span>
	);
};

