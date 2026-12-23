/** 编辑器空态引导（打开工作区）覆盖层；独立文件避免壳体静态依赖 Monaco。 */

import { BrandLogo } from '../common/BrandLogo';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';

/** 空态引导覆盖层 */
export function EditorEmptyStateOverlay({
	t,
	openWorkspacePicker,
}: {
	t: TFunction;
	openWorkspacePicker: () => void;
}) {
	return (
		<div className="ref-editor-empty-state">
			<div className="ref-editor-empty-card">
				<BrandLogo className="ref-editor-empty-logo" size={28} />
				<div className="ref-editor-empty-copy">
					<strong className="ref-editor-empty-title">{t('app.editorEmptyTitle')}</strong>
					<p className="ref-editor-empty-description">{t('app.editorEmptyDescription')}</p>
				</div>
				<button type="button" className="ref-open-workspace ref-open-workspace--inline" onClick={openWorkspacePicker}>
					{t('app.openWorkspace')}
				</button>
			</div>
		</div>
	);
}
