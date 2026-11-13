/**
 * SCM 名称输入弹窗 — 分支 / 标签名称与可选说明。
 *
 * 打开时重置草稿，名称非空才允许提交。
 */

import { useCallback, useEffect, useState } from 'react';
import { ConfigProvider, Input } from 'antd';
import { useI18n } from '../../../../i18n';
import { EditorThemeModal } from '../../../common/editorThemeModal.styles';

/** 弹窗按钮配置：关闭双汉字自动插入空格 */
const MODAL_BUTTON_CONFIG = { autoInsertSpace: false };

/** 名称弹窗属性 */
export interface ScmNameModalProps {
	/** 是否展示 */
	open: boolean;
	/** 标题 */
	title: string;
	/** 名称占位文案 */
	namePlaceholder: string;
	/** 是否展示说明输入框 */
	withMessage?: boolean;
	/** 说明占位文案 */
	messagePlaceholder?: string;
	/** 提交按钮文案 */
	okText?: string;
	/** 打开时的初始名称草稿（缺省为空） */
	initialName?: string;
	/** 提交中 */
	busy?: boolean;
	/** 取消 */
	onCancel(): void;
	/** 提交（名称已去空白，说明可为空串） */
	onSubmit(payload: { name: string; message: string }): void;
}

/** SCM 名称输入弹窗 */
export function ScmNameModal({
	open,
	title,
	namePlaceholder,
	withMessage,
	messagePlaceholder,
	okText,
	initialName = '',
	busy,
	onCancel,
	onSubmit,
}: ScmNameModalProps) {
	const { t } = useI18n();
	// 名称草稿
	const [name, setName] = useState('');
	// 说明草稿
	const [message, setMessage] = useState('');

	// 每次打开重置草稿
	useEffect(() => {
		if (open) {
			setName(initialName);
			setMessage('');
		}
	}, [open, initialName]);

	// 名称去空白后不可为空，提供初始名时还须与新名不同
	const canSubmit = name.trim().length > 0 && name.trim() !== initialName;

	/** 提交草稿（名称非空且与初始名不同才放行） */
	const submit = useCallback(() => {
		const trimmed = name.trim();
		if (!canSubmit) {
			return;
		}
		onSubmit({ name: trimmed, message: message.trim() });
	}, [name, message, canSubmit, onSubmit]);

	return (
		<ConfigProvider button={MODAL_BUTTON_CONFIG}>
			<EditorThemeModal
				open={open}
				title={title}
				okText={okText ?? t('scm.confirmOk')}
				cancelText={t('common.cancel')}
				confirmLoading={busy}
				okButtonProps={{ disabled: !canSubmit }}
				zIndex={12000}
				destroyOnHidden
				onOk={submit}
				onCancel={onCancel}
			>
				<div className="ref-scmv-modal-field">
					<Input
						value={name}
						placeholder={namePlaceholder}
						autoFocus
						onChange={(e) => setName(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === 'Enter' && !withMessage) {
								e.preventDefault();
								submit();
							}
						}}
					/>
				</div>
				{withMessage ? (
					<div className="ref-scmv-modal-field">
						<Input
							value={message}
							placeholder={messagePlaceholder}
							onChange={(e) => setMessage(e.target.value)}
						/>
					</div>
				) : null}
			</EditorThemeModal>
		</ConfigProvider>
	);
}
