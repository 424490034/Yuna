import type { RoleModelSettings } from '../../types/agentSettingsTypes';
import type { UserModelEntry, UserLlmProvider } from '../../utils/modelCatalog';
import { providerDisplayLabel } from '../../utils/modelCatalog';
import { useI18n } from '../../i18n';
import { VoidSelect } from '../common/VoidSelect';

type Props = {
	value: RoleModelSettings;
	onChange: (next: RoleModelSettings) => void;
	modelEntries: UserModelEntry[];
	modelProviders?: UserLlmProvider[];
};

/** 角色配置行描述（key 与 i18n 键、RoleModelSettings 字段一一对应） */
const ROLE_ROWS: Array<{ key: keyof RoleModelSettings; labelKey: string; descKey: string }> = [
	{ key: 'title', labelKey: 'settings.roleModels.title.label', descKey: 'settings.roleModels.title.desc' },
	{ key: 'memory', labelKey: 'settings.roleModels.memory.label', descKey: 'settings.roleModels.memory.desc' },
	{ key: 'summary', labelKey: 'settings.roleModels.summary.label', descKey: 'settings.roleModels.summary.desc' },
];

export function SettingsRoleModelsPanel({ value, onChange, modelEntries, modelProviders = [] }: Props) {
	const { t } = useI18n();

	// info 模型条目下拉选项（模型名 + 提供商展示，沿用团队面板范式）
	const modelOptions = modelEntries.map((entry) => {
		const providerName = providerDisplayLabel(entry.providerId, modelProviders);
		const modelName = (entry.displayName ?? '').trim() || entry.requestName || entry.id;
		return {
			value: entry.id,
			label: providerName ? `${modelName} (${providerName})` : modelName,
		};
	});

	// info 角色行更新：空值（继承会话模型）落 undefined 保持存储干净
	const setRoleModel = (key: keyof RoleModelSettings, modelId: string) => {
		onChange({ ...value, [key]: modelId.trim() || undefined });
	};

	return (
		<div className="ref-settings-panel ref-settings-panel--role-models">
			<p className="ref-settings-lead">{t('settings.roleModels.lead')}</p>
			<section className="ref-settings-team-section">
				<div className="ref-settings-team-shell">
					<div className="ref-settings-team-section-head">
						<div>
							<h3 className="ref-settings-team-section-title">{t('settings.roleModels.sectionTitle')}</h3>
							<p className="ref-settings-proxy-hint" style={{ margin: '6px 0 0' }}>
								{t('settings.roleModels.sectionDesc')}
							</p>
						</div>
					</div>
					<div className="ref-settings-team-policy">
						{ROLE_ROWS.map((row) => {
							const current = (value[row.key] ?? '').trim();
							return (
								<label key={row.key} className="ref-settings-field" style={{ gridColumn: '1 / -1' }}>
									<span>{t(row.labelKey)}</span>
									<VoidSelect
										variant="compact"
										ariaLabel={t(row.labelKey)}
										value={current}
										onChange={(next) => setRoleModel(row.key, next)}
										options={[
											{ value: '', label: t('settings.roleModels.inheritSession') },
											...modelOptions,
										]}
									/>
									<span className="ref-settings-team-policy-hint">{t(row.descKey)}</span>
								</label>
							);
						})}
					</div>
				</div>
			</section>
		</div>
	);
}
