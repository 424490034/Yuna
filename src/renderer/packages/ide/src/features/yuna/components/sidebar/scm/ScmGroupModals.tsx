/**
 * SCM 仓库组确认弹窗：丢弃确认与危险操作确认。
 */

import { useI18n } from '../../../i18n';
import { EditorThemeModal } from '../../common/editorThemeModal.styles';

/** 单个确认弹窗状态 */
export interface ScmConfirmModalState {
	/** 是否展示 */
	open: boolean;
	/** 标题 */
	title: string;
	/** 正文 */
	body: string;
	/** 是否加载中 */
	busy: boolean;
	/** 确认 */
	onOk(): void;
	/** 取消 */
	onCancel(): void;
}

/** 确认弹窗集合 */
export interface ScmGroupModalsProps {
	/** 丢弃确认（缺省不展示） */
	discard?: ScmConfirmModalState;
	/** 危险操作确认 */
	danger: ScmConfirmModalState;
}

/** 渲染确认弹窗 */
export function ScmGroupModals({ discard, danger }: ScmGroupModalsProps) {
	const { t } = useI18n();
	return (
		<>
			{discard ? (
				<EditorThemeModal
					open={discard.open}
					title={discard.title}
					okText={t('scm.confirmOk')}
					cancelText={t('common.cancel')}
					okButtonProps={{ danger: true }}
					confirmLoading={discard.busy}
					zIndex={12000}
					destroyOnHidden
					onOk={discard.onOk}
					onCancel={discard.onCancel}
				>
					<p>{discard.body}</p>
				</EditorThemeModal>
			) : null}
			<EditorThemeModal
				open={danger.open}
				title={danger.title}
				okText={t('scm.confirmOk')}
				cancelText={t('common.cancel')}
				okButtonProps={{ danger: true }}
				confirmLoading={danger.busy}
				zIndex={12000}
				destroyOnHidden
				onOk={danger.onOk}
				onCancel={danger.onCancel}
			>
				<p>{danger.body}</p>
			</EditorThemeModal>
		</>
	);
}
