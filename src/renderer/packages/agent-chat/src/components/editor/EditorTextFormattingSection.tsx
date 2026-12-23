/**
 * EditorTextFormattingSection — 编辑器设置「文本与格式」分区（只读预览：隐藏 Tab/空格等编辑相关项）。
 */

import { useI18n } from '../../i18n';
import { VoidSelect } from '../common/VoidSelect';
import type { EditorSettings } from './EditorSettingsPanel';

/** 分区入参 */
type Props = {
	/** 已归一的编辑器设置 */
	value: EditorSettings;
	/** 局部更新设置 */
	onPatch: (patch: Partial<EditorSettings>) => void;
};

export function EditorTextFormattingSection({ value: v, onPatch }: Props) {
	const { t } = useI18n();

	return (
		<section className="ref-settings-agent-section" aria-labelledby="editor-text-h">
			<h2 id="editor-text-h" className="ref-settings-agent-section-title">{t('editorSettings.textFormatting')}</h2>

			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.wordWrap')}</span>
				<VoidSelect
					ariaLabel={t('editorSettings.wordWrap')}
					value={v.wordWrap}
					onChange={(s) => onPatch({ wordWrap: s as EditorSettings['wordWrap'] })}
					options={[
						{ value: 'off', label: t('editorSettings.optOff') },
						{ value: 'on', label: t('editorSettings.optOn') },
						{ value: 'wordWrapColumn', label: t('editorSettings.optWordWrapColumn') },
						{ value: 'bounded', label: t('editorSettings.optBounded') },
					]}
				/>
			</label>

			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.renderWhitespace')}</span>
				<VoidSelect
					ariaLabel={t('editorSettings.renderWhitespace')}
					value={v.renderWhitespace}
					onChange={(s) => onPatch({ renderWhitespace: s as EditorSettings['renderWhitespace'] })}
					options={[
						{ value: 'none', label: t('editorSettings.optNone') },
						{ value: 'boundary', label: t('editorSettings.optBoundary') },
						{ value: 'all', label: t('editorSettings.optAll') },
					]}
				/>
			</label>
		</section>
	);
}
