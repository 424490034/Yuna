/**
 * SCM 标题动作新建工作树弹窗：录入路径、分支与是否新建分支。
 */

import { useEffect, useState } from 'react';
import { Checkbox, ConfigProvider, Input } from 'antd';
import { useI18n } from '../../../../i18n';
import { EditorThemeModal } from '../../../common/editorThemeModal.styles';
import type { ScmTitleWorktreeInput } from './titleMenuTypes';

/** 弹窗按钮配置：关闭双汉字自动插入空格 */
const MODAL_BUTTON_CONFIG = { autoInsertSpace: false };

/** 新建工作树弹窗入参 */
export interface ScmTitleWorktreeModalProps {
	/** 是否展示 */
	open: boolean;
	/** 动作进行中 */
	busy: boolean;
	/** 取消 */
	onCancel(): void;
	/** 提交 */
	onSubmit(input: ScmTitleWorktreeInput): void;
}

/** 新建工作树弹窗 */
export function ScmTitleWorktreeModal({ open, busy, onCancel, onSubmit }: ScmTitleWorktreeModalProps) {
	const { t } = useI18n();
	// 工作树路径草稿
	const [path, setPath] = useState('');
	// 分支名草稿
	const [branch, setBranch] = useState('');
	// 是否创建新分支
	const [createBranch, setCreateBranch] = useState(false);

	// 打开时重置草稿
	useEffect(() => {
		if (open) {
			setPath('');
			setBranch('');
			setCreateBranch(false);
		}
	}, [open]);

	// 是否可提交（新建分支时分支名必填）
	const canSubmit = path.trim().length > 0 && (!createBranch || branch.trim().length > 0);

	/** 提交草稿 */
	const submit = () => {
		if (canSubmit) {
			onSubmit({ path: path.trim(), branch: branch.trim(), createBranch });
		}
	};

	return (
		<ConfigProvider button={MODAL_BUTTON_CONFIG}>
			<EditorThemeModal
				open={open}
				title={t('scm.createWorktreeTitle')}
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
						value={path}
						placeholder={t('scm.worktreePathPlaceholder')}
						autoFocus
						onChange={(event) => setPath(event.target.value)}
					/>
				</div>
				<div className="ref-scmv-modal-field">
					<Checkbox checked={createBranch} onChange={(event) => setCreateBranch(event.target.checked)}>
						{t('scm.worktreeCreateBranchLabel')}
					</Checkbox>
				</div>
				{createBranch ? (
					<div className="ref-scmv-modal-field">
						<Input
							value={branch}
							placeholder={t('scm.worktreeBranchPlaceholder')}
							autoFocus
							onChange={(event) => setBranch(event.target.value)}
						/>
					</div>
				) : null}
			</EditorThemeModal>
		</ConfigProvider>
	);
}
