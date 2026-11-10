/**
 * 主库人设 Tab：保留人设库、行为档位、角色卡、世界书与工作区规则全部能力。
 */
import { useCallback, useMemo, useState } from 'react';
import { useI18n } from '../../../i18n';
import { SettingsTabBody, SettingsTabGroup, type SettingsTabDefinition } from '../settingsTabGroup';
import { PersonaGlobalTab } from './PersonaGlobalTab';
import { PersonaPresetCard } from './PersonaPresetCard';
import { PersonaTargetsCard } from './PersonaTargetsCard';

/** 主 Tab 内部子页 */
type OriginalSubTab = 'global' | 'preset';

interface Props {
	/** yunaShell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 外部刷新令牌 */
	refreshToken?: number;
	/** 选中人设变化（用于全局切换器同步） */
	onChanged?: () => void;
}

/**
 * 主库人设面板
 */
export function OriginalPersonaTab({ shell, refreshToken, onChanged }: Props) {
	const { t } = useI18n();
	const [tab, setTab] = useState<OriginalSubTab>('global');
	const [selectedId, setSelectedId] = useState('');

	/** 子页定义 */
	const tabs = useMemo<SettingsTabDefinition<OriginalSubTab>[]>(
		() => [
			{ id: 'global', label: t('settings.tab.personaGlobal') },
			{ id: 'preset', label: t('settings.tab.personaPreset') },
		],
		[t],
	);

	/** 选择人设 */
	const handleSelect = useCallback(
		(id: string) => {
			setSelectedId(id);
			onChanged?.();
		},
		[onChanged],
	);

	/** 编辑人设 */
	const handleEdit = useCallback((id: string) => {
		setSelectedId(id);
		setTab('preset');
	}, []);

	return (
		<>
			<SettingsTabGroup tabs={tabs} active={tab} onChange={setTab} ariaLabel={t('settings.tabsAria')} />
			<SettingsTabBody hidden={tab !== 'global'}>
				<PersonaGlobalTab
					shell={shell}
					selectedId={selectedId}
					onSelect={handleSelect}
					onEdit={handleEdit}
					refreshToken={refreshToken}
					onChanged={onChanged}
				/>
			</SettingsTabBody>
			<SettingsTabBody hidden={tab !== 'preset'}>
				<div className="ref-settings-panel ref-settings-panel--agent">
					{selectedId ? (
						<>
							<PersonaPresetCard shell={shell} personaId={selectedId} onChanged={onChanged} />
							<PersonaTargetsCard shell={shell} personaId={selectedId} />
						</>
					) : (
						<p className="ref-settings-agent-card-desc">{t('persona.selectHint')}</p>
					)}
				</div>
			</SettingsTabBody>
		</>
	);
}
