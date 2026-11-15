/**
 * SCM 标题动作单行输入弹窗：分支重命名等名称录入。
 */

import { useEffect, useState } from 'react';
import { ConfigProvider, Input } from 'antd';
import { useI18n } from '../../../../i18n';
import { EditorThemeModal } from '../../../common/editorThemeModal.styles';

/** 弹窗按钮配置：关闭双汉字自动插入空格 */
const MODAL_BUTTON_CONFIG = { autoInsertSpace: false };

/** 单行输入弹窗入参 */
export interface ScmTitleInputModalProps {
	/** 是否展示 */
	open: boolean;
	/** 标题 */
	title: string;
	/** 占位文案 */
	placeholder: string;
	/** 初始值 */
	initialValue: string;
	/** 动作进行中 */
	busy: boolean;
	/** 取消 */
	onCancel(): void;
	/** 提交（已去空白） */
	onSubmit(value: string): void;
}

/** 单行输入弹窗 */
export function ScmTitleInputModal({ open, title, placeholder, initialValue, busy, onCancel, onSubmit }: ScmTitleInputModalProps) {
	const { t } = useI18n();
	// 输入草稿
	const [draft, setDraft] = useState(initialValue);

	// 打开时重置草稿
	useEffect(() => {
		if (open) {
			setDraft(initialValue);
		}
	}, [open, initialValue]);

	// 提交值
	const value = draft.trim();
	// 是否可提交（非空且与初始值不同）
	const canSubmit = value.length > 0 && value !== initialValue;

	/** 提交草稿 */
	const submit = () => {
		if (canSubmit) {
			onSubmit(value);
		}
	};

	return (
		<ConfigProvider button={MODAL_BUTTON_CONFIG}>
			<EditorThemeModal
				open={open}
				title={title}
				okText={t('scm.confirmOk')}
				cancelText={t('common.cancel')}
				confirmLoading={busy}
				okButtonProps={{ disabled: !canSubmit }}
				zIndex={12000}
				onOk={submit}
				onCancel={onCancel}
			>
				<div className="ref-scmv-modal-field">
					<Input
						value={draft}
						placeholder={placeholder}
						autoFocus
						onChange={(event) => setDraft(event.target.value)}
						onKeyDown={(event) => {
							if (event.key === 'Enter') {
								event.preventDefault();
								submit();
							}
						}}
					/>
				</div>
			</EditorThemeModal>
		</ConfigProvider>
	);
}
