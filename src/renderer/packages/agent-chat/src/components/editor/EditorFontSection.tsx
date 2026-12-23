/**
 * EditorFontSection — 编辑器设置「字体」分区。
 */

import { useI18n } from '../../i18n';
import type { EditorSettings } from './EditorSettingsPanel';

/** 分区入参 */
type Props = {
	/** 已归一的编辑器设置 */
	value: EditorSettings;
	/** 局部更新设置 */
	onPatch: (patch: Partial<EditorSettings>) => void;
};

export function EditorFontSection({ value: v, onPatch }: Props) {
	const { t } = useI18n();

	return (
		<section className="ref-settings-agent-section" aria-labelledby="editor-font-h">
			<h2 id="editor-font-h" className="ref-settings-agent-section-title">{t('editorSettings.font')}</h2>

			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.fontSize')}</span>
				<input
					type="number"
					min={8}
					max={32}
					value={v.fontSize}
					onChange={(e) => {
						const n = Number(e.target.value);
						if (n >= 8 && n <= 32) onPatch({ fontSize: n });
					}}
				/>
			</label>

			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.fontFamily')}</span>
				<input
					value={v.fontFamily}
					onChange={(e) => onPatch({ fontFamily: e.target.value })}
					placeholder="ui-monospace, Menlo, Consolas, monospace"
				/>
			</label>
		</section>
	);
}
