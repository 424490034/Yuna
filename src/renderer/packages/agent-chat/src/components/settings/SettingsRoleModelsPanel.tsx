import { useMemo } from 'react';
import type { RoleModelSettings } from '../../types/agentSettingsTypes';
import type { UserModelEntry, UserLlmProvider } from '../../utils/modelCatalog';
import { providerDisplayLabel } from '../../utils/modelCatalog';
import { providerDisabledPolicyKeyOf, collectDisabledProviderKeys } from '../../utils/providerDisabledFilter';
import type { ProviderPoliciesSettings } from '../../types/providerPolicyTypes';
import { useI18n } from '../../i18n';
import { VoidSelect, type VoidSelectOption } from '../common/VoidSelect';

type Props = {
	value: RoleModelSettings;
	onChange: (next: RoleModelSettings) => void;
	modelEntries: UserModelEntry[];
	modelProviders?: UserLlmProvider[];
	/** provider 级策略（停用提供商的模型从候选剔除） */
	providerPolicies?: ProviderPoliciesSettings;
};

/** 角色配置行描述（key 与 i18n 键、RoleModelSettings 字段一一对应） */
const ROLE_ROWS: Array<{ key: keyof RoleModelSettings; labelKey: string; descKey: string }> = [
	{ key: 'plugin', labelKey: 'settings.roleModels.plugin.label', descKey: 'settings.roleModels.plugin.desc' },
	{ key: 'title', labelKey: 'settings.roleModels.title.label', descKey: 'settings.roleModels.title.desc' },
	{ key: 'memory', labelKey: 'settings.roleModels.memory.label', descKey: 'settings.roleModels.memory.desc' },
	{ key: 'summary', labelKey: 'settings.roleModels.summary.label', descKey: 'settings.roleModels.summary.desc' },
	{ key: 'speech', labelKey: 'settings.roleModels.speech.label', descKey: 'settings.roleModels.speech.desc' },
	{ key: 'commit', labelKey: 'settings.roleModels.commit.label', descKey: 'settings.roleModels.commit.desc' },
	{ key: 'advisor', labelKey: 'settings.roleModels.advisor.label', descKey: 'settings.roleModels.advisor.desc' },
	{ key: 'judge', labelKey: 'settings.roleModels.judge.label', descKey: 'settings.roleModels.judge.desc' },
	{ key: 'vision', labelKey: 'settings.roleModels.vision.label', descKey: 'settings.roleModels.vision.desc' },
	{ key: 'translate', labelKey: 'settings.roleModels.translate.label', descKey: 'settings.roleModels.translate.desc' },
	{ key: 'formatClean', labelKey: 'settings.roleModels.formatClean.label', descKey: 'settings.roleModels.formatClean.desc' },
	{ key: 'formatBeautify', labelKey: 'settings.roleModels.formatBeautify.label', descKey: 'settings.roleModels.formatBeautify.desc' },
	{ key: 'plan', labelKey: 'settings.roleModels.plan.label', descKey: 'settings.roleModels.plan.desc' },
	{ key: 'implement', labelKey: 'settings.roleModels.implement.label', descKey: 'settings.roleModels.implement.desc' },
];

/** 通用设置内联的「辅助角色模型」区块（与「模型提供商标识」卡片同构：section + agent-card + field） */
export function SettingsRoleModelsPanel({ value, onChange, modelEntries, modelProviders = [], providerPolicies }: Props) {
	const { t } = useI18n();

	// info 已停用提供商策略键集合（停用提供商的模型从角色模型候选剔除）
	const disabledKeys = useMemo(
		() => collectDisabledProviderKeys(modelProviders, providerPolicies),
		[modelProviders, providerPolicies],
	);

	// info 模型条目下拉选项（模型名 + 提供商展示；停用提供商剔除，当前值命中时补置灰回显项防裸显 id）
	const modelOptions = useMemo(() => {
		const candidates = modelEntries.filter((entry) => {
			const provider = modelProviders.find((p) => p.id === entry.providerId);
			const policyKey = provider ? providerDisabledPolicyKeyOf(provider) : entry.providerId;
			return !disabledKeys.has(policyKey);
		});
		const options: VoidSelectOption[] = candidates.map((entry) => {
			const providerName = providerDisplayLabel(entry.providerId, modelProviders);
			const modelName = (entry.displayName ?? '').trim() || entry.requestName || entry.id;
			return {
				value: entry.id,
				label: providerName ? `${modelName} (${providerName})` : modelName,
			};
		});
		// info 各角色行当前值属于停用提供商时，补置灰回显项（同一值只补一次）
		const echoSeen = new Set<string>();
		for (const row of ROLE_ROWS) {
			const current = (value[row.key] ?? '').trim();
			if (!current || echoSeen.has(current) || candidates.some((entry) => entry.id === current)) {
				continue;
			}
			const hit = modelEntries.find((entry) => entry.id === current);
			if (!hit) {
				continue;
			}
			echoSeen.add(current);
			const providerName = providerDisplayLabel(hit.providerId, modelProviders);
			const modelName = (hit.displayName ?? '').trim() || hit.requestName || hit.id;
			const base = providerName ? `${modelName} (${providerName})` : modelName;
			options.push({
				value: hit.id,
				disabled: true,
				label: `${base}${t('settings.providerToggle.disabledSuffix')}`,
			});
		}
		return options;
	}, [modelEntries, modelProviders, value, disabledKeys, t]);

	// info 角色行更新：空值（继承会话模型）落 undefined 保持存储干净
	const setRoleModel = (key: keyof RoleModelSettings, modelId: string) => {
		onChange({ ...value, [key]: modelId.trim() || undefined });
	};

	return (
		<section className="ref-settings-section">
			<h2 className="ref-settings-subhead">{t('settings.roleModels.sectionTitle')}</h2>
			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-title">{t('settings.roleModels.sectionTitle')}</div>
				<p className="ref-settings-agent-card-desc ref-settings-a-desc-top">
					{t('settings.roleModels.lead')}
				</p>
				{ROLE_ROWS.map((row, index) => {
					const current = (value[row.key] ?? '').trim();
					return (
						<div
							key={row.key}
							className={`ref-settings-field${index === 0 ? ' ref-settings-field--card-lead' : ''}`}
						>
							<span>{t(row.labelKey)}</span>
							<VoidSelect
								ariaLabel={t(row.labelKey)}
								value={current}
								onChange={(next) => setRoleModel(row.key, next)}
								options={[
									{ value: '', label: t('settings.roleModels.inheritSession') },
									...modelOptions,
								]}
							/>
							<p className="ref-settings-field-hint">{t(row.descKey)}</p>
						</div>
					);
				})}
			</div>
		</section>
	);
}
