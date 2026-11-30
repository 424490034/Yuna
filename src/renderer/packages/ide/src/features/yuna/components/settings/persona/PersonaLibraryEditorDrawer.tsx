/**
 * 库人设编辑抽屉：承载名称、注入方式与核心人格正文编辑。
 */
import type { ReactNode } from 'react';
import { useI18n } from '../../../i18n';
import { SettingsOverlayDrawer } from '../SettingsOverlayShells';
import { PersonaLibraryEditor } from './PersonaLibraryEditor';

interface Props {
	/** 是否打开 */
	open: boolean;
	/** 关闭抽屉 */
	onClose: () => void;
	/** yunaShell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 人设标识 */
	personaId: string;
	/** 是否只读 */
	readOnly: boolean;
	/** 保存完成 */
	onSaved: () => void;
	/** 抽屉附加分区（如工作区规则与人格文件） */
	extraContent?: ReactNode;
}

/**
 * 库人设编辑抽屉
 */
export function PersonaLibraryEditorDrawer({
	open,
	onClose,
	shell,
	personaId,
	readOnly,
	onSaved,
	extraContent,
}: Props) {
	const { t } = useI18n();
	return (
		<SettingsOverlayDrawer open={open} title={t('persona.edit')} width={560} onClose={onClose}>
			<PersonaLibraryEditor
				shell={shell}
				personaId={personaId}
				readOnly={readOnly}
				onSaved={onSaved}
			/>
			{extraContent}
		</SettingsOverlayDrawer>
	);
}
