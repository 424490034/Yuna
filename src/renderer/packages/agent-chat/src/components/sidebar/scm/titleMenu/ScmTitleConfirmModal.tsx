/**
 * SCM 标题动作危险确认弹窗：删除分支/标签/工作树、移除远程与弹出储藏。
 */

import { ConfigProvider } from 'antd';
import { useI18n } from '../../../../i18n';
import { EditorThemeModal } from '../../../common/editorThemeModal.styles';

/** 弹窗按钮配置：关闭双汉字自动插入空格 */
const MODAL_BUTTON_CONFIG = { autoInsertSpace: false };

/** 危险确认弹窗入参 */
export interface ScmTitleConfirmModalProps {
	/** 是否展示 */
	open: boolean;
	/** 标题 */
	title: string;
	/** 正文 */
	body: string;
	/** 动作进行中 */
	busy: boolean;
	/** 确认 */
	onOk(): void;
	/** 取消 */
	onCancel(): void;
}

/** 危险确认弹窗 */
export function ScmTitleConfirmModal({ open, title, body, busy, onOk, onCancel }: ScmTitleConfirmModalProps) {
	const { t } = useI18n();
	return (
		<ConfigProvider button={MODAL_BUTTON_CONFIG}>
			<EditorThemeModal
				open={open}
				title={title}
				okText={t('scm.confirmOk')}
				cancelText={t('common.cancel')}
				okButtonProps={{ danger: true }}
				confirmLoading={busy}
				zIndex={12000}
				onOk={onOk}
				onCancel={onCancel}
			>
				<p>{body}</p>
			</EditorThemeModal>
		</ConfigProvider>
	);
}
