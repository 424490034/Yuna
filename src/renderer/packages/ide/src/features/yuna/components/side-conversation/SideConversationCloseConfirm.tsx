// 侧边对话关闭确认弹窗：沿用 ThemeModal 范式（antd Modal styled 包装 + destroyOnHidden），仅使用 --void-* 令牌
import { useCallback, useEffect, useState } from 'react';
import { Modal } from 'antd';
import styled from 'styled-components';
import { getYunaRootPopupContainer } from '../../../../../../agent-chat/src/utils/yunaPopupContainer';
import { setSkipDeleteConfirm } from '../../../../../../agent-chat/src/utils/sideConversationStorage';
import { useI18n } from '../../../../../../agent-chat/src/i18n';

/** 主题化确认弹窗：暗色卡片外观 + 令牌化按钮配色，与 yuna 其他对话框一致 */
const SideConfirmModal = styled(Modal).attrs({ destroyOnHidden: true })`
	&& .ant-modal-content {
		background: var(--void-bg-1);
		border: 1px solid var(--void-border-soft);
		border-radius: var(--void-radius-md);
		box-shadow: var(--void-shadow-card);
	}
	&& .ant-modal-header {
		background: transparent;
	}
	&& .ant-modal-title {
		color: var(--void-fg-0);
		font-size: 14px;
		font-weight: 600;
	}
	&& .ant-modal-body {
		color: var(--void-fg-2);
	}
	&& .ant-btn-default {
		background: var(--void-bg-2);
		border-color: var(--void-border-soft);
		color: var(--void-fg-1);
	}
`;

export interface SideConversationCloseConfirmProps {
	/** 弹窗开关（打开前由上层先用 shouldSkipDeleteConfirm 短路判断） */
	open: boolean;
	/** 被删除 Tab 的标题（正文插值用） */
	title: string;
	/** 确认删除回调（skip 写入由弹窗内部完成） */
	onConfirm: () => void;
	/** 取消回调 */
	onCancel: () => void;
	/** 删除请求进行中（确认按钮 loading） */
	confirmLoading?: boolean;
}

/** 侧边对话「关闭并删除」确认弹窗：正文插值 Tab 标题 + 不再提醒勾选 */
export function SideConversationCloseConfirm({
	open,
	title,
	onConfirm,
	onCancel,
	confirmLoading = false,
}: SideConversationCloseConfirmProps) {
	const { t } = useI18n();
	/** 本次弹窗内「不再提示」勾选态 */
	const [skipChecked, setSkipChecked] = useState(false);

	// info 每次打开重置勾选，避免上次临时勾选影响下一次确认
	useEffect(() => {
		if (open) {
			setSkipChecked(false);
		}
	}, [open]);

	/** 确认删除：勾选「不再提示」时写入持久标记 */
	const handleOk = useCallback(() => {
		if (skipChecked) {
			setSkipDeleteConfirm(true);
		}
		onConfirm();
	}, [skipChecked, onConfirm]);

	return (
		<SideConfirmModal
			open={open}
			centered
			width={400}
			title={t('sideConversation.closeConfirmTitle')}
			okText={t('sideConversation.closeConfirm')}
			cancelText={t('sideConversation.cancel')}
			okButtonProps={{ danger: true, loading: confirmLoading }}
			onOk={handleOk}
			onCancel={onCancel}
			getContainer={getYunaRootPopupContainer()}
		>
			<div className="ref-side-conversation-confirm">
				<p className="ref-side-conversation-confirm-text">
					{t('sideConversation.closeConfirmBody', { title })}
				</p>
				<label className="ref-side-conversation-confirm-skip">
					<input
						type="checkbox"
						checked={skipChecked}
						onChange={(e) => setSkipChecked(e.target.checked)}
					/>
					<span>{t('sideConversation.skipConfirm')}</span>
				</label>
			</div>
		</SideConfirmModal>
	);
}
