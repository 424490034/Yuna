/**
 * SCM 标题动作克隆仓库弹窗：录入仓库地址与目标目录（可经目录选择器挑选）。
 */

import { useEffect, useState } from 'react';
import { Button, ConfigProvider, Input } from 'antd';
import { useI18n } from '../../../../../i18n';
import { EditorThemeModal } from '../../../../common/editorThemeModal.styles';
import type { ScmTitleCloneInput } from '../titleMenuTypes';

/** 弹窗按钮配置：关闭双汉字自动插入空格 */
const MODAL_BUTTON_CONFIG = { autoInsertSpace: false };

/** 克隆仓库弹窗入参 */
export interface ScmCloneModalProps {
	/** 是否展示 */
	open: boolean;
	/** 动作进行中 */
	busy: boolean;
	/** 取消 */
	onCancel(): void;
	/** 通过目录选择器挑选目标目录（返回空串表示取消） */
	onPickDirectory(): Promise<string>;
	/** 提交 */
	onSubmit(input: ScmTitleCloneInput): void;
}

/** 克隆仓库弹窗 */
export function ScmCloneModal({ open, busy, onCancel, onPickDirectory, onSubmit }: ScmCloneModalProps) {
	const { t } = useI18n();
	// 仓库地址草稿
	const [url, setUrl] = useState('');
	// 目标目录草稿
	const [target, setTarget] = useState('');
	// 目录选择进行中
	const [picking, setPicking] = useState(false);

	// 打开时重置草稿
	useEffect(() => {
		if (open) {
			setUrl('');
			setTarget('');
		}
	}, [open]);

	// 是否可提交（地址必填，目录可经选择器补齐）
	const canSubmit = url.trim().length > 0 && target.trim().length > 0;

	/** 提交草稿 */
	const submit = () => {
		if (canSubmit) {
			onSubmit({ url: url.trim(), path: target.trim() });
		}
	};

	/** 选择目标目录（取消时保留当前草稿） */
	const pickTarget = () => {
		setPicking(true);
		void onPickDirectory()
			.then((picked) => {
				if (picked) {
					setTarget(picked);
				}
			})
			.finally(() => setPicking(false));
	};

	return (
		<ConfigProvider button={MODAL_BUTTON_CONFIG}>
			<EditorThemeModal
				open={open}
				title={t('scm.action.clone')}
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
						value={url}
						placeholder={t('scm.clone.urlPlaceholder')}
						autoFocus
						onChange={(event) => setUrl(event.target.value)}
					/>
				</div>
				<div className="ref-scmv-modal-field">
					<Input
						value={target}
						placeholder={t('scm.clone.targetPlaceholder')}
						onChange={(event) => setTarget(event.target.value)}
						onKeyDown={(event) => {
							if (event.key === 'Enter') {
								event.preventDefault();
								submit();
							}
						}}
						suffix={
							<Button size="small" loading={picking} onClick={pickTarget}>
								{t('scm.clone.pickDirectory')}
							</Button>
						}
					/>
				</div>
			</EditorThemeModal>
		</ConfigProvider>
	);
}
