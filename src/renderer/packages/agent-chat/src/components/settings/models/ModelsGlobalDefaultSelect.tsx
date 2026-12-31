/**
 * 全局默认模型选择：合并本地与平台全部模型，绑定 defaultModel 持久化。
 */

import { useMemo } from 'react';
import { providerDisplayLabel, type UserLlmProvider, type UserModelEntry } from '../../../utils/modelCatalog';
import { providerDisabledPolicyKeyOf, collectDisabledProviderKeys } from '../../../utils/providerDisabledFilter';
import type { ProviderPoliciesSettings } from '../../../types/providerPolicyTypes';
import { useI18n } from '../../../i18n';
import { VoidSelect, type VoidSelectOption } from '../../common/VoidSelect';

interface ModelsGlobalDefaultSelectProps {
	/** 全量模型条目（本地 + 平台） */
	modelEntries: UserModelEntry[];
	/** 全量提供商（本地 + 平台，用于标签前缀） */
	providers: UserLlmProvider[];
	/** 当前默认模型 id */
	value: string;
	/** 默认模型写回 */
	onChange: (id: string) => void;
	/** provider 级策略（停用提供商的模型从候选剔除） */
	providerPolicies?: ProviderPoliciesSettings;
}

/**
 * 全局默认模型选择
 */
export function ModelsGlobalDefaultSelect(props: ModelsGlobalDefaultSelectProps) {
	const { modelEntries, providers, value, onChange, providerPolicies } = props;
	const { t } = useI18n();

	// info 已停用提供商策略键集合（停用提供商的模型从候选剔除）
	const disabledKeys = useMemo(
		() => collectDisabledProviderKeys(providers, providerPolicies),
		[providers, providerPolicies],
	);

	// info IDE 全局默认模型下拉选项：合并本地与平台未停用模型，标签带提供商前缀便于区分
	const globalDefaultModelOptions = useMemo(() => {
		// info 可选候选：未命中停用策略键的模型条目（孤儿条目直接按 providerId 命中）
		const candidates = modelEntries.filter((m) => {
			const provider = providers.find((p) => p.id === m.providerId);
			const policyKey = provider ? providerDisabledPolicyKeyOf(provider) : m.providerId;
			return !disabledKeys.has(policyKey);
		});
		const modelOptions = candidates.map((m) => {
			const providerName = providerDisplayLabel(m.providerId, providers);
			const modelName = (m.displayName ?? '').trim() || m.requestName || m.id;
			return {
				value: m.id,
				label: providerName ? `${providerName} · ${modelName}` : modelName,
			};
		});
		const options: VoidSelectOption[] = [{ value: '', label: t('settings.globalDefaultModelNone') }, ...modelOptions];
		// info 当前默认模型属于停用提供商时，补一个置灰回显项，避免触发器裸显模型 id
		const currentValue = value.trim();
		if (currentValue && !candidates.some((m) => m.id === currentValue)) {
			const hit = modelEntries.find((m) => m.id === currentValue);
			if (hit) {
				const providerName = providerDisplayLabel(hit.providerId, providers);
				const modelName = (hit.displayName ?? '').trim() || hit.requestName || hit.id;
				const base = providerName ? `${providerName} · ${modelName}` : modelName;
				options.push({
					value: hit.id,
					disabled: true,
					label: `${base}${t('settings.providerToggle.disabledSuffix')}`,
				});
			}
		}
		return options;
	}, [modelEntries, providers, value, disabledKeys, t]);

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
