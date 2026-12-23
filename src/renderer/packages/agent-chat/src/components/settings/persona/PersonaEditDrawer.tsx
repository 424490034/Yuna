/**
 * 人设编辑抽屉：内部分区承载行为档位（预设）与工作区规则/人格文件。
 */
import { Drawer } from 'antd';
import { useI18n } from '../../../i18n';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';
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
		<Drawer
			open={open}
			title={t('persona.edit')}
			width={640}
			destroyOnHidden
			onClose={onClose}
			rootClassName="ref-builtin-drawer"
			getContainer={getYunaRootPopupContainer}
		>
			<div className="ref-settings-panel ref-settings-panel--agent">
				<PersonaPresetCard shell={shell} personaId={personaId} onChanged={onChanged} />
				<PersonaTargetsCard shell={shell} personaId={personaId} />
			</div>
		</Drawer>
	);
}
