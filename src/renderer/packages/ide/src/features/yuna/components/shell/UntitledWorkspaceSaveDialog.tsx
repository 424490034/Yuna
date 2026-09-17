import { Modal } from 'antd';
import { useI18n } from '../../i18n';

type Props = {
	/** 弹窗可见（存在未保存组合时置 true） */
	open: boolean;
	/** 保存请求进行中（主按钮 loading，防重复提交） */
	saveBusy: boolean;
	/** 保存：弹原生对话框选路径，落盘 .yuna-workspace 后自动解除组合态 */
	onSave: () => void;
	/** 不保存：丢弃组合（删临时文件）并继续挂起动作 */
	onDiscard: () => void;
	/** 取消：仅关闭弹窗回到应用（不保存不丢弃），Esc/关闭键同此 */
	onCancel: () => void;
};

/**
 * untitled 组合工作区保存询问弹窗（对齐 VS Code 三键：Save / Don't Save / Cancel）。
 * getContainer 由父层 Modal 上下文决定；挂载当前窗口容器避免被其他窗口遮挡。
 */
export function UntitledWorkspaceSaveDialog({ open, saveBusy, onSave, onDiscard, onCancel }: Props) {
	const { t } = useI18n();
	return (
		<Modal
			open={open}
			title={t('app.untitledSaveTitle')}
			width={420}
			keyboard
			maskClosable={false}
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
			</div>
		</Modal>
	);
}
