/**
 * 模型发现结果确认弹窗。
 */

import { useI18n } from '../../../i18n';
import { SettingsOverlayModal } from '../SettingsOverlayShells';
import type { ProviderDiscoverModalState } from './useProviderDiscover';

interface ModelsDiscoverModalProps {
	/** 弹窗状态 */
	modal: ProviderDiscoverModalState;
	/** 关闭弹窗 */
	onClose: () => void;
	/** 确认导入 */
	onImport: () => void;
}

/**
 * 模型发现结果确认弹窗
 */
export function ModelsDiscoverModal(props: ModelsDiscoverModalProps) {
	const { modal, onClose, onImport } = props;
	const { t } = useI18n();

	/** 弹窗底部操作区 */
	const footer = (
		<div className="ref-settings-provider-search-modal-actions">
			<button type="button" className="ref-settings-remove-model" onClick={onClose}>
				{t('settings.searchProviderModelsClose')}
			</button>
			{modal.addedCount > 0 ? (
				<button type="button" className="ref-settings-add-model ref-settings-provider-search-btn" onClick={onImport}>
					{t('settings.searchProviderModelsConfirm')}
				</button>
			) : null}
		</div>
	);

	return (
		<SettingsOverlayModal
			open
			onClose={onClose}
			title={t('settings.searchProviderModelsTitle')}
			width={520}
			footer={footer}
		>
			<div className="ref-settings-provider-search-modal-copy">
				<p className="ref-settings-lead ref-settings-a-search-copy">
					{t('settings.searchProviderModelsSummary', {
						totalCount: modal.totalDiscovered,
						providerName: modal.providerName,
					})}
				</p>
				{modal.duplicateCount > 0 ? (
					<p className="ref-settings-field-hint ref-settings-a-hint-flush">
						{t('settings.searchProviderModelsFiltered', {
							duplicateCount: modal.duplicateCount,
						})}
					</p>
				) : null}
				<p className="ref-settings-field-hint ref-settings-a-hint-flush">
					{modal.addedCount > 0
						? t('settings.searchProviderModelsImportReady', {
								addedCount: modal.addedCount,
							})
						: t('settings.searchProviderModelsNothingNew')}
				</p>
			</div>

			<div className="ref-settings-provider-search-stats">
				<div className="ref-settings-provider-search-stat-row">
					<span>{t('settings.providerName')}</span>
					<strong>{modal.providerName}</strong>
				</div>
				<div className="ref-settings-provider-search-stat-row">
					<span>{t('settings.searchProviderModelsFoundLabel')}</span>
					<strong>{String(modal.totalDiscovered)}</strong>
				</div>
				<div className="ref-settings-provider-search-stat-row">
					<span>{t('settings.searchProviderModelsDuplicateLabel')}</span>
					<strong>{String(modal.duplicateCount)}</strong>
				</div>
				<div className="ref-settings-provider-search-stat-row">
					<span>{t('settings.searchProviderModelsImportableLabel')}</span>
					<strong>{String(modal.addedCount)}</strong>
				</div>
			</div>
		</SettingsOverlayModal>
	);
}
