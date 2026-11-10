/**
 * 人设设置页：主库人设 + 每个开源库一个独立 Tab + 顶部全局人设切换。
 */
import { useCallback, useMemo, useState } from 'react';
import { PERSONA_LIBRARIES } from '../../../../../../../../../shared/ide/personaSettings';
import { useI18n } from '../../../i18n';
import { SettingsTabBody, SettingsTabGroup, type SettingsTabDefinition } from '../settingsTabGroup';
import { SettingsTabPanel } from '../settingsTabBar.styles';
import { GlobalPersonaSwitcher } from './GlobalPersonaSwitcher';
import { OriginalPersonaTab } from './OriginalPersonaTab';
import { PersonaLibraryTab } from './PersonaLibraryTab';

/** 顶层 Tab id */
type PersonaTabId = 'original' | (typeof PERSONA_LIBRARIES)[number]['id'];

type Props = {
	/** yunaShell（人设 RPC 读写） */
	shell: NonNullable<Window['yunaShell']> | null;
};

/**
 * 人设设置页
 */
export function PersonaSettingsPanel({ shell }: Props) {
	const { t } = useI18n();
	const [tab, setTab] = useState<PersonaTabId>('original');
	const [refreshToken, setRefreshToken] = useState(0);

	/** Tab 文案定义 */
	const tabs = useMemo<SettingsTabDefinition<PersonaTabId>[]>(
		() => [
			{ id: 'original', label: t('persona.tab.original') },
			...PERSONA_LIBRARIES.map((library) => ({ id: library.id, label: library.name })),
		],
		[t],
	);

	/** 人设变更（刷新列表与全局切换器） */
	const handleChanged = useCallback(() => {
		setRefreshToken((value) => value + 1);
	}, []);

	return (
		<SettingsTabPanel>
			<GlobalPersonaSwitcher
				shell={shell}
				refreshToken={refreshToken}
				onChanged={handleChanged}
			/>
			<SettingsTabGroup
				tabs={tabs}
				active={tab}
				onChange={setTab}
				ariaLabel={t('settings.tabsAria')}
			/>
			<SettingsTabBody hidden={tab !== 'original'}>
				<OriginalPersonaTab
					shell={shell}
					refreshToken={refreshToken}
					onChanged={handleChanged}
				/>
			</SettingsTabBody>
			{PERSONA_LIBRARIES.map((library) => (
				<SettingsTabBody hidden={tab !== library.id} key={library.id}>
					<PersonaLibraryTab
						shell={shell}
						libraryId={library.id}
						libraryName={library.name}
						description={library.description}
						refreshToken={refreshToken}
						onChanged={handleChanged}
					/>
				</SettingsTabBody>
			))}
		</SettingsTabPanel>
	);
}
