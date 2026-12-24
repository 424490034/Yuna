/**
 * 导入模型提供商预览弹窗：逐项选择动作并应用。
 */

import { Button } from 'antd';
import { useCallback } from 'react';
import { useI18n } from '../../../../../../../agent-chat/src/i18n';
import { VoidSelect } from '../../../../../../../agent-chat/src/components/common/VoidSelect';
import { SettingsOverlayModal } from '../../../../../../../agent-chat/src/components/settings/SettingsOverlayShells';
import type { ModelProviderImportAction, ModelProviderImportPreviewItem } from '../../../utils/modelProviderBackupApply';

/** 导入弹窗入参 */
export interface ModelProviderImportDialogProps {
	open: boolean;
	preview: readonly ModelProviderImportPreviewItem[];
	selections: Readonly<Record<string, ModelProviderImportAction>>;
	error: string | null;
	/** 选择/读取文件中 */
	busy: boolean;
	/** 正在应用导入 */
	applying: boolean;
	onSelect: (sourceId: string, action: ModelProviderImportAction) => void;
	onApply: () => void;
	onClose: () => void;
	onPickFile: () => void;
}

/**
 * 导入模型提供商预览弹窗
 */
export function ModelProviderImportDialog(props: ModelProviderImportDialogProps) {
	const { open, preview, selections, error, busy, applying, onSelect, onApply, onClose, onPickFile } = props;
	const { t } = useI18n();

	/** 应用或读取期间禁止关闭 */
	const handleClose = useCallback(() => {
		if (!busy && !applying) {
			onClose();
		}
	}, [applying, busy, onClose]);

	/** 预览底部操作区 */
	const footer = error ? (
		<div className="ref-settings-ocp-actions">
			<Button autoInsertSpace={false} disabled={busy} onClick={handleClose}>
				{t('common.cancel')}
			</Button>
			<Button type="primary" autoInsertSpace={false} loading={busy} onClick={onPickFile}>
				{t('settings.providerTransfer.chooseAnother')}
			</Button>
		</div>
	) : (
		<div className="ref-settings-ocp-actions">
			<Button autoInsertSpace={false} disabled={applying} onClick={handleClose}>
				{t('common.cancel')}
			</Button>
			<Button
				type="primary"
				autoInsertSpace={false}
				loading={applying}
				disabled={preview.length === 0 || busy}
				onClick={onApply}
			>
				{t('settings.providerTransfer.applyImport')}
			</Button>
		</div>
	);

	return (
		<SettingsOverlayModal
			open={open}
			onClose={handleClose}
			title={t('settings.providerTransfer.importTitle')}
			width={680}
			footer={footer}
		>
			{error ? (
				<div className="ref-settings-provider-transfer-error" role="alert">
					{error}
				</div>
			) : (
				<>
					<p className="ref-settings-provider-transfer-desc">{t('settings.providerTransfer.importDesc')}</p>
					<div className="ref-settings-provider-transfer-preview">
						{preview.length === 0 ? (
							<p className="ref-settings-field-hint">{t('settings.providerTransfer.noProviders')}</p>
						) : (
							preview.map((item) => {
								const chosen = selections[item.sourceId] ?? item.defaultAction;
								const value = chosen === 'overwrite' && !item.canOverwrite ? 'copy' : chosen;
								const showOverwriteHint = value === 'overwrite';
								return (
									<div className="ref-settings-provider-transfer-row" key={item.sourceId}>
										<div className="ref-settings-provider-transfer-row-main">
											<div className="ref-settings-provider-transfer-row-title">
												<span>{item.providerName || t('settings.providerUntitled')}</span>
												<span className="ref-settings-provider-transfer-badge">
													{item.source === 'platform'
														? t('settings.providerTransfer.sourcePlatform')
														: t('settings.providerTransfer.sourceLocal')}
												</span>
												{item.conflict ? (
													<span className="ref-settings-provider-transfer-badge is-warning">
														{t('settings.providerTransfer.conflict')}
													</span>
												) : null}
											</div>
											<div className="ref-settings-provider-transfer-row-meta">
												<span>{t('settings.providerTransfer.modelCount', { count: item.modelCount })}</span>
												{item.hasCredentials ? (
													<span>{t('settings.providerTransfer.credentialsIncluded')}</span>
												) : item.requiresCredentials ? (
													<span className="is-warning">
														{t('settings.providerTransfer.credentialsNeeded')}
													</span>
												) : null}
											</div>
											{showOverwriteHint ? (
												<div className="ref-settings-provider-transfer-row-warning">
													<span>
														{t('settings.providerTransfer.overwriteRemoved', {
															count: item.removedModelCount,
														})}
													</span>
													{item.clearsDefaultModel ? (
														<span>{t('settings.providerTransfer.overwriteClearsDefault')}</span>
													) : null}
												</div>
											) : null}
											{!item.canOverwrite && item.conflict ? (
												<div className="ref-settings-provider-transfer-row-warning">
													{t('settings.providerTransfer.platformCannotOverwrite')}
												</div>
											) : null}
										</div>
										<VoidSelect
											className="ref-settings-provider-transfer-action"
											ariaLabel={t('settings.providerTransfer.actionFor', {
												name: item.providerName || t('settings.providerUntitled'),
											})}
											value={value}
											disabled={applying}
											onChange={(next) => onSelect(item.sourceId, next as ModelProviderImportAction)}
											options={[
												{ value: 'copy', label: t('settings.providerTransfer.actionCopy') },
												{ value: 'skip', label: t('settings.providerTransfer.actionSkip') },
												...(item.canOverwrite
													? [{ value: 'overwrite', label: t('settings.providerTransfer.actionOverwrite') }]
													: []),
											]}
										/>
									</div>
								);
							})
						)}
					</div>
				</>
			)}
		</SettingsOverlayModal>
	);
}
