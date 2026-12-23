/**
 * ExplorerSettingsSection — 编辑器设置「资源管理器」分区入口（行为/操作/只读三类子分区组装）。
 */

import { useI18n } from '../../i18n';
import { ExplorerBehaviorSettingsSection } from './ExplorerBehaviorSettingsSection';
import { ExplorerOperationSettingsSection } from './ExplorerOperationSettingsSection';
import { ExplorerReadonlySettingsSection } from './ExplorerReadonlySettingsSection';
import type { EditorSettings } from './EditorSettingsPanel';

/** 分区入参 */
type Props = {
	/** 已归一的编辑器设置 */
	value: EditorSettings;
	/** 局部更新设置 */
	onPatch: (patch: Partial<EditorSettings>) => void;
};

export function ExplorerSettingsSection(props: Props) {
	const { t } = useI18n();

	return (
		<section className="ref-settings-agent-section" aria-labelledby="editor-explorer-h">
			<h2 id="editor-explorer-h" className="ref-settings-agent-section-title">{t('editorSettings.explorerSection')}</h2>

			<ExplorerBehaviorSettingsSection {...props} />
			<ExplorerOperationSettingsSection {...props} />
			<ExplorerReadonlySettingsSection {...props} />
		</section>
	);
}
