import { Checkbox } from 'antd';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import { EditorThemeModal } from '../../../../../../agent-chat/src/components/common/editorThemeModal.styles';

type Props = {
	/** 弹窗可见（存在未保存组合时置 true） */
	open: boolean;
	/** 保存请求进行中（主按钮 loading，防重复提交） */
	saveBusy: boolean;
	/** 「不再询问（本工作区）」勾选状态（父层管理，确认动作落地时写 settings） */
	noAskChecked: boolean;
	/** 勾选状态变更 */
	onNoAskChange: (checked: boolean) => void;
	/** 保存：弹原生对话框选路径，落盘 .yuna-workspace 后自动解除组合态 */
	onSave: () => void;
	/** 不保存：丢弃组合（删临时文件）并继续挂起动作 */
	onDiscard: () => void;
	/** 取消：仅关闭弹窗回到应用（不保存不丢弃），Esc/关闭键同此 */
	onCancel: () => void;
};

/**
 * untitled 组合工作区保存询问弹窗（三键：Save / Don't Save / Cancel）。
 * body 区附「不再询问（本工作区）」checkbox（每工作区独立记忆，经 settings workspace 覆盖层）。
 * 经 EditorThemeModal 挂载到当前窗口根容器并注入主题变量，避免被其他窗口遮挡。
 */
export function UntitledWorkspaceSaveDialog({
	open,
	saveBusy,
	noAskChecked,
	onNoAskChange,
	onSave,
	onDiscard,
	onCancel,
}: Props) {
	const { t } = useI18n();
	return (
		<EditorThemeModal
			open={open}
			title={t('app.untitledSaveTitle')}
			width={420}
			className="ref-untitled-save-modal"
			keyboard
			maskClosable={false}
			// info 挂到窗口根容器后 z-index 取编辑器内弹窗一致值，避免被设置浮层/提示层遮挡
			zIndex={12000}
			onCancel={onCancel}
			footer={[
				<button key="discard" type="button" className="ref-btn-secondary" onClick={onDiscard} disabled={saveBusy}>
					{t('app.untitledSaveDiscard')}
				</button>,
				<button key="cancel" type="button" className="ref-btn-secondary" onClick={onCancel} disabled={saveBusy}>
					{t('app.untitledSaveCancel')}
				</button>,
				<button key="save" type="button" className="ref-btn-primary" onClick={onSave} disabled={saveBusy}>
					{saveBusy ? t('app.untitledSaveSaving') : t('app.untitledSaveConfirm')}
				</button>,
			]}
		>
			<div className="ref-untitled-save-body">
				<p className="ref-untitled-save-main">{t('app.untitledSaveMain')}</p>
				<p className="ref-untitled-save-sub">{t('app.untitledSaveSub')}</p>
				<div className="ref-untitled-save-noask">
					<Checkbox
						checked={noAskChecked}
						disabled={saveBusy}
						onChange={(e) => onNoAskChange(e.target.checked)}
					>
						{t('app.untitledSaveNoAsk')}
					</Checkbox>
					<p className="ref-untitled-save-noask-hint">{t('app.untitledSaveNoAskHint')}</p>
				</div>
			</div>
		</EditorThemeModal>
	);
}
