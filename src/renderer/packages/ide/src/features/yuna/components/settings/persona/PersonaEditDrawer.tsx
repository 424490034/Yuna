/**
 * 人设编辑抽屉：内部分区承载行为档位（预设）与工作区规则/人格文件。
 */
import { useI18n } from '../../../i18n';
import { SettingsOverlayDrawer } from '../SettingsOverlayShells';
import { PersonaPresetCard } from './PersonaPresetCard';
import { PersonaTargetsCard } from './PersonaTargetsCard';

interface Props {
	/** 是否打开 */
	open: boolean;
	/** 关闭抽屉 */
	onClose: () => void;
	/** yunaShell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 人设标识 */
	personaId: string;
	/** 名称变更后刷新外层 */
	onChanged?: () => void;
}

/**
 * 人设编辑抽屉
 */
export function PersonaEditDrawer({ open, onClose, shell, personaId, onChanged }: Props) {
	const { t } = useI18n();
	return (
		<SettingsOverlayDrawer open={open} title={t('persona.edit')} width={640} onClose={onClose}>
			<div className="ref-settings-panel ref-settings-panel--agent">
				<PersonaPresetCard shell={shell} personaId={personaId} onChanged={onChanged} />
				<PersonaTargetsCard shell={shell} personaId={personaId} />
			</div>
		</SettingsOverlayDrawer>
	);
}
