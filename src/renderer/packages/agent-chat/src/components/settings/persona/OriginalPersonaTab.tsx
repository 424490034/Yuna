/**
 * 主库人设 Tab：保留人设库、行为档位、角色卡、世界书与工作区规则全部能力。
 */
import { useCallback, useMemo, useState } from 'react';
import { useI18n } from '../../../i18n';
import { SettingsTabBody, SettingsTabGroup, type SettingsTabDefinition } from '../settingsTabGroup';
import { PersonaEditDrawer } from './PersonaEditDrawer';
import { PersonaGlobalTab } from './PersonaGlobalTab';
import { PersonaPresetCard } from './PersonaPresetCard';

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
	const [editOpen, setEditOpen] = useState(false);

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

	/** 编辑人设：选中并打开编辑抽屉 */
	const handleEdit = useCallback((id: string) => {
		setSelectedId(id);
		setEditOpen(true);
	}, []);

	/** 关闭编辑抽屉 */
	const handleEditClose = useCallback(() => {
		setEditOpen(false);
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
							<div className="ref-persona-toolbar">
								<button
									type="button"
									className="ref-settings-agent-new-btn ref-settings-agent-new-btn--emph"
									onClick={() => handleEdit(selectedId)}
								>
									{t('persona.edit')}
								</button>
							</div>
							<PersonaPresetCard
								shell={shell}
								personaId={selectedId}
								onChanged={onChanged}
								readOnly
							/>
						</>
					) : (
						<p className="ref-settings-agent-card-desc">{t('persona.selectHint')}</p>
					)}
				</div>
			</SettingsTabBody>
			<PersonaEditDrawer
				open={editOpen && selectedId !== ''}
				onClose={handleEditClose}
				shell={shell}
				personaId={selectedId}
				onChanged={onChanged}
			/>
		</>
	);
}
