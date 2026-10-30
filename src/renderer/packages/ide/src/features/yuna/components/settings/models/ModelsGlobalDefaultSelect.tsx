/**
 * 全局默认模型选择：合并本地与平台全部模型，绑定 defaultModel 持久化。
 */

import { useMemo } from 'react';
import { providerDisplayLabel, type UserLlmProvider, type UserModelEntry } from '../../../utils/modelCatalog';
import { useI18n } from '../../../i18n';
import { VoidSelect } from '../../common/VoidSelect';

interface ModelsGlobalDefaultSelectProps {
	/** 全量模型条目（本地 + 平台） */
	modelEntries: UserModelEntry[];
	/** 全量提供商（本地 + 平台，用于标签前缀） */
	providers: UserLlmProvider[];
	/** 当前默认模型 id */
	value: string;
	/** 默认模型写回 */
	onChange: (id: string) => void;
}

/**
 * 全局默认模型选择
 */
export function ModelsGlobalDefaultSelect(props: ModelsGlobalDefaultSelectProps) {
	const { modelEntries, providers, value, onChange } = props;
	const { t } = useI18n();

	// info IDE 全局默认模型下拉选项：合并本地与平台全部模型，标签带提供商前缀便于区分
	const globalDefaultModelOptions = useMemo(() => {
		const modelOptions = modelEntries.map((m) => {
			const providerName = providerDisplayLabel(m.providerId, providers);
			const modelName = (m.displayName ?? '').trim() || m.requestName || m.id;
			return {
				value: m.id,
				label: providerName ? `${providerName} · ${modelName}` : modelName,
			};
		});
		return [{ value: '', label: t('settings.globalDefaultModelNone') }, ...modelOptions];
	}, [modelEntries, providers, t]);

	return (
		// info IDE 全局默认模型：新建会话默认选中该模型（含平台模型），绑定 defaultModel 持久化
		<div className="ref-settings-global-default-model">
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('settings.globalDefaultModel')}</span>
				<VoidSelect
					ariaLabel={t('settings.globalDefaultModel')}
					value={value}
					onChange={onChange}
					options={globalDefaultModelOptions}
				/>
			</label>
			<p className="ref-settings-field-hint">{t('settings.globalDefaultModelHint')}</p>
		</div>
	);
}
