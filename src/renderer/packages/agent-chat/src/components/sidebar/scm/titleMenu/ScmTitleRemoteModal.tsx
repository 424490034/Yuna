/**
 * SCM 标题动作新增远程弹窗：录入远程名称与地址。
 */

import { useEffect, useState } from 'react';
import { ConfigProvider, Input } from 'antd';
import { useI18n } from '../../../../i18n';
import { EditorThemeModal } from '../../../common/editorThemeModal.styles';
import type { ScmTitleRemoteInput } from './titleMenuTypes';

/** 弹窗按钮配置：关闭双汉字自动插入空格 */
const MODAL_BUTTON_CONFIG = { autoInsertSpace: false };

/** 新增远程弹窗入参 */
export interface ScmTitleRemoteModalProps {
	/** 是否展示 */
	open: boolean;
	/** 动作进行中 */
	busy: boolean;
	/** 取消 */
	onCancel(): void;
	/** 提交 */
	onSubmit(input: ScmTitleRemoteInput): void;
}

/** 新增远程弹窗 */
export function ScmTitleRemoteModal({ open, busy, onCancel, onSubmit }: ScmTitleRemoteModalProps) {
	const { t } = useI18n();
	// 远程名称草稿
	const [name, setName] = useState('');
	// 远程地址草稿
	const [url, setUrl] = useState('');

	// 打开时重置草稿
	useEffect(() => {
		if (open) {
			setName('');
			setUrl('');
		}
	}, [open]);

	// 是否可提交
	const canSubmit = name.trim().length > 0 && url.trim().length > 0;

	/** 提交草稿 */
	const submit = () => {
		if (canSubmit) {
			onSubmit({ name: name.trim(), url: url.trim() });
		}
	};

	return (
		<ConfigProvider button={MODAL_BUTTON_CONFIG}>
			<EditorThemeModal
				open={open}
				title={t('scm.addRemoteTitle')}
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
						value={name}
						placeholder={t('scm.remoteNamePlaceholder')}
						autoFocus
						onChange={(event) => setName(event.target.value)}
					/>
				</div>
				<div className="ref-scmv-modal-field">
					<Input
						value={url}
						placeholder={t('scm.remoteUrlPlaceholder')}
						onChange={(event) => setUrl(event.target.value)}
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
