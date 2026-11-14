/**
 * SCM 储藏消息弹窗：可填可选消息，留空时由 git 生成默认储藏信息。
 */

import { ConfigProvider, Input } from 'antd';
import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import { useI18n } from '../../../i18n';
import { EditorThemeModal } from '../../common/editorThemeModal.styles';

/** 弹窗按钮配置：关闭双汉字自动插入空格 */
const MODAL_BUTTON_CONFIG = { autoInsertSpace: false };

/** 储藏变体：普通、含未跟踪、仅暂存 */
export type ScmStashVariant = 'changes' | 'includeUntracked' | 'staged';

/** 变体标题键映射 */
const STASH_VARIANT_TITLE_KEYS: Record<ScmStashVariant, string> = {
	changes: 'scm.action.stashChanges',
	includeUntracked: 'scm.action.stashIncludeUntracked',
	staged: 'scm.action.stashStaged',
};

/** 变体对应的主进程通道 */
export const SCM_STASH_VARIANT_CHANNELS: Record<ScmStashVariant, string> = {
	changes: 'git:stash',
	includeUntracked: 'git:stashIncludeUntracked',
	staged: 'git:stashStaged',
};

/** 储藏消息弹窗属性 */
export interface ScmStashMessageModalProps {
	/** 是否展示 */
	open: boolean;
	/** 是否提交中（禁用输入与按钮防重复提交） */
	busy: boolean;
	/** 储藏变体（决定标题，缺省为普通储藏） */
	variant?: ScmStashVariant;
	/** 提交储藏（消息可为空串） */
	onSubmit(message: string): void;
	/** 取消关闭（不执行储藏） */
	onCancel(): void;
}

/** 储藏消息弹窗 */
export function ScmStashMessageModal({
	open,
	busy,
	variant = 'changes',
	onSubmit,
	onCancel,
}: ScmStashMessageModalProps) {
	const { t } = useI18n();
	// 储藏消息草稿
	const [message, setMessage] = useState('');

	// 每次打开重置草稿
	useEffect(() => {
		if (open) {
			setMessage('');
		}
	}, [open]);

	/** 提交：去首尾空白后交给调用方，空消息允许 */
	const handleOk = useCallback(() => {
		if (busy) {
			return;
		}
		onSubmit(message.trim());
	}, [busy, message, onSubmit]);

	/** 输入变更 */
	const handleChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
		setMessage(event.target.value);
	}, []);

	return (
		<ConfigProvider button={MODAL_BUTTON_CONFIG}>
			<EditorThemeModal
				open={open}
				title={t(STASH_VARIANT_TITLE_KEYS[variant])}
				okText={t('scm.menu.stash')}
				cancelText={t('common.cancel')}
				confirmLoading={busy}
				zIndex={12000}
				destroyOnHidden
				onOk={handleOk}
				onCancel={onCancel}
			>
				<Input
					value={message}
					placeholder={t('scm.stashMessagePlaceholder')}
					autoFocus
					disabled={busy}
					onChange={handleChange}
					onPressEnter={handleOk}
				/>
			</EditorThemeModal>
		</ConfigProvider>
	);
}
