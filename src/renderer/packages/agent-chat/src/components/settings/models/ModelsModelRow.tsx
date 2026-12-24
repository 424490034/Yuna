/**
 * 模型条目摘要行：显示名 / 请求名 + 默认、编辑、删除操作。
 */

import type { UserModelEntry } from '../../../utils/modelCatalog';
import { useI18n } from '../../../i18n';

/** 模型摘要行入参 */
export interface ModelsModelRowProps {
	/** 目标模型条目 */
	model: UserModelEntry;
	/** 是否平台只读模型 */
	isPlatformModel: boolean;
	/** 是否为当前默认模型 */
	isDefault: boolean;
	/** 设为默认模型 */
	onPickDefaultModel: (id: string) => void;
	/** 打开编辑抽屉 */
	onEdit: (id: string) => void;
	/** 请求删除（含确认） */
	onRemove: (model: UserModelEntry) => void;
}

/**
 * 模型条目摘要行
 */
export function ModelsModelRow(props: ModelsModelRowProps) {
	const { model, isPlatformModel, isDefault, onPickDefaultModel, onEdit, onRemove } = props;
	const { t } = useI18n();

	/** 行摘要：显示名优先，空值回退请求名 */
	const summaryName = (model.displayName ?? '').trim() || model.requestName.trim() || '—';
	/** 行摘要：请求名（空值占位） */
	const summaryRequestName = model.requestName.trim() || '—';

	return (
		<li
			data-model-id={model.id}
			className="ref-settings-user-model-card ref-settings-user-model-card--v2 ref-settings-user-model-card--nested"
		>
			<div className="ref-settings-model-v2-head">
				<div className="ref-settings-model-v2-name">
					<span className="ref-settings-model-v2-enable-label">{t('settings.displayName')}</span>
					<strong>{summaryName}</strong>
					<p className="ref-settings-field-hint">{summaryRequestName}</p>
				</div>
				<div className="ref-settings-model-v2-actions">
					{/* info 平台模型保留「平台」徽标，同时开放「设为默认」（IDE 全局默认模型可用平台模型） */}
					{isPlatformModel ? (
						<span className="ref-settings-default-pill">{t('settings.platformModelBadge')}</span>
					) : null}
					{isDefault ? (
						<span className="ref-settings-default-pill">{t('settings.defaultChat')}</span>
					) : (
						<button type="button" className="ref-settings-set-default" onClick={() => onPickDefaultModel(model.id)}>
							{t('settings.setDefault')}
						</button>
					)}
					{!isPlatformModel ? (
						<button type="button" className="ref-settings-set-default" onClick={() => onEdit(model.id)}>
							{t('settings.openclawEditBtn')}
						</button>
					) : null}
					{!isPlatformModel ? (
						<button
							type="button"
							className="ref-settings-remove-model"
							onClick={() => onRemove(model)}
							title={t('settings.removeModel')}
						>
							{t('settings.removeModel')}
						</button>
					) : null}
				</div>
			</div>
		</li>
	);
}
