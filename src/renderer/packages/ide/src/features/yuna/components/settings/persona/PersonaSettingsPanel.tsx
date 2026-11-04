/** 人设设置页：预设 Tab（行为档位），后续人设能力继续在此扩展 Tab */
import { useState } from 'react';
import { useI18n } from '../../../i18n';
import { SettingsTabBody, SettingsTabGroup, type SettingsTabDefinition } from '../settingsTabGroup';
import { SettingsTabPanel } from '../settingsTabBar.styles';
import { PersonaPresetCard } from './PersonaPresetCard';

/** 人设页 Tab id */
type PersonaTabId = 'preset';

type Props = {
	/** yunaShell（行为档位 RPC 读写） */
	shell: NonNullable<Window['yunaShell']> | null;
};

/** 人设设置页 */
export function PersonaSettingsPanel({ shell }: Props) {
	const { t } = useI18n();
	const [tab, setTab] = useState<PersonaTabId>('preset');

	/** Tab 文案定义（后续人设能力在此追加） */
	const tabs: SettingsTabDefinition<PersonaTabId>[] = [
		{ id: 'preset', label: t('settings.tab.personaPreset') },
	];

	return (
		<SettingsTabPanel>
			<SettingsTabGroup tabs={tabs} active={tab} onChange={setTab} ariaLabel={t('settings.tabsAria')} />
			<SettingsTabBody hidden={tab !== 'preset'}>
				<div className="ref-settings-panel ref-settings-panel--agent">
					<PersonaPresetCard shell={shell} />
				</div>
			</SettingsTabBody>
		</SettingsTabPanel>
	);
}
