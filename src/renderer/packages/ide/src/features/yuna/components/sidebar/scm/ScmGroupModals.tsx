/**
 * SCM 仓库组确认弹窗：丢弃确认与危险操作确认。
 */

import { ConfigProvider } from 'antd';
import { useI18n } from '../../../i18n';
import { EditorThemeModal } from '../../common/editorThemeModal.styles';

/** 弹窗按钮配置：关闭双汉字自动插入空格 */
const MODAL_BUTTON_CONFIG = { autoInsertSpace: false };

/** 单个确认弹窗状态 */
export interface ScmConfirmModalState {
	/** 是否展示 */
	open: boolean;
	/** 标题 */
	title: string;
	/** 正文 */
	body: string;
	/** 确认按钮文案（缺省使用通用确认） */
	okText?: string;
	/** 附加提示（如回收站说明） */
	hint?: string;
	/** 是否加载中 */
	busy: boolean;
	/** 确认 */
	onOk(): void;
	/** 取消 */
	onCancel(): void;
}

/** 确认弹窗集合 */
export interface ScmGroupModalsProps {
	/** 通用确认（丢弃 / 暂存冲突；缺省不展示） */
	confirm?: ScmConfirmModalState;
	/** 危险操作确认 */
	danger: ScmConfirmModalState;
}

/** 渲染确认弹窗 */
export function ScmGroupModals({ confirm, danger }: ScmGroupModalsProps) {
	const { t } = useI18n();
	return (
		<ConfigProvider button={MODAL_BUTTON_CONFIG}>
			{confirm ? (
				<EditorThemeModal
					open={confirm.open}
					title={confirm.title}
					okText={confirm.okText ?? t('scm.confirmOk')}
					cancelText={t('common.cancel')}
					okButtonProps={{ danger: true }}
					confirmLoading={confirm.busy}
					zIndex={12000}
					destroyOnHidden
					onOk={confirm.onOk}
					onCancel={confirm.onCancel}
				>
					<p>{confirm.body}</p>
					{confirm.hint ? <p>{confirm.hint}</p> : null}
				</EditorThemeModal>
			) : null}
			<EditorThemeModal
				open={danger.open}
				title={danger.title}
				okText={danger.okText ?? t('scm.confirmOk')}
				cancelText={t('common.cancel')}
				okButtonProps={{ danger: true }}
				confirmLoading={danger.busy}
				zIndex={12000}
				destroyOnHidden
				onOk={danger.onOk}
				onCancel={danger.onCancel}
			>
				<p>{danger.body}</p>
				{danger.hint ? <p>{danger.hint}</p> : null}
			</EditorThemeModal>
		</ConfigProvider>
	);
}
