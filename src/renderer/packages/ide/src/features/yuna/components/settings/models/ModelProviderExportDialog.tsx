/**
 * 导出模型提供商选项弹窗：选择是否明文写入凭据。
 */

import { useCallback } from 'react';
import { Button } from 'antd';
import { useI18n } from '../../../../../../../agent-chat/src/i18n';
import { SettingsOverlayModal } from '../../../../../../../agent-chat/src/components/settings/SettingsOverlayShells';

/** 导出弹窗入参 */
export interface ModelProviderExportDialogProps {
	open: boolean;
	providerCount: number;
	includesCredentials: boolean;
	exporting: boolean;
	onChangeIncludesCredentials: (value: boolean) => void;
	onConfirm: () => void;
	onClose: () => void;
}

/**
 * 导出模型提供商选项弹窗
 */
export function ModelProviderExportDialog(props: ModelProviderExportDialogProps) {
	const { open, providerCount, includesCredentials, exporting, onChangeIncludesCredentials, onConfirm, onClose } = props;
	const { t } = useI18n();

	/** 导出中禁止关闭 */
	const handleClose = useCallback(() => {
		if (!exporting) {
			onClose();
		}
	}, [exporting, onClose]);

	/** 底部操作区 */
	const footer = (
		<div className="ref-settings-ocp-actions">
			<Button autoInsertSpace={false} disabled={exporting} onClick={handleClose}>
				{t('common.cancel')}
			</Button>
			<Button type="primary" autoInsertSpace={false} loading={exporting} onClick={onConfirm}>
				{t('settings.providerTransfer.exportConfirm')}
			</Button>
		</div>
	);

	return (
		<SettingsOverlayModal
			open={open}
			onClose={handleClose}
			title={t('settings.providerTransfer.exportTitle')}
			width={520}
			footer={footer}
		>
			<p className="ref-settings-provider-transfer-desc">
				{t('settings.providerTransfer.exportDesc', { count: providerCount })}
			</p>
			<label className="ref-settings-provider-transfer-check">
				<input
					type="checkbox"
					checked={includesCredentials}
					disabled={exporting}
					onChange={(event) => onChangeIncludesCredentials(event.target.checked)}
				/>
				<span>{t('settings.providerTransfer.includeCredentials')}</span>
			</label>
			<p className="ref-settings-field-hint">{t('settings.providerTransfer.credentialsDefaultHint')}</p>
			{includesCredentials ? (
				<p className="ref-settings-provider-transfer-warning" role="alert">
					{t('settings.providerTransfer.credentialsWarning')}
				</p>
			) : null}
			<p className="ref-settings-provider-transfer-note">{t('settings.providerTransfer.platformCredentialsNote')}</p>
		</SettingsOverlayModal>
	);
}
