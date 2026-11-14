/**
 * EditorDisplaySection — 编辑器设置「显示」分区（行号、小地图、粘性滚动等）。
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

export function EditorDisplaySection({ value: v, onPatch }: Props) {
	const { t } = useI18n();

	return (
		<section className="ref-settings-agent-section" aria-labelledby="editor-display-h">
			<h2 id="editor-display-h" className="ref-settings-agent-section-title">{t('editorSettings.display')}</h2>

			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.lineNumbers')}</span>
				<VoidSelect
					ariaLabel={t('editorSettings.lineNumbers')}
					value={v.lineNumbers}
					onChange={(s) => onPatch({ lineNumbers: s as EditorSettings['lineNumbers'] })}
					options={[
						{ value: 'on', label: t('editorSettings.optOn') },
						{ value: 'off', label: t('editorSettings.optOff') },
						{ value: 'relative', label: t('editorSettings.optRelative') },
					]}
				/>
			</label>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.minimap')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.minimapDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.minimap ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.minimap}
						onClick={() => onPatch({ minimap: !v.minimap })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.bracketColorization')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.bracketColorizationDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.bracketPairColorization ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.bracketPairColorization}
						onClick={() => onPatch({ bracketPairColorization: !v.bracketPairColorization })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.smoothScrolling')}</div>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.smoothScrolling ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.smoothScrolling}
						onClick={() => onPatch({ smoothScrolling: !v.smoothScrolling })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.blame')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.blameDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.blameEnabled ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.blameEnabled}
						onClick={() => onPatch({ blameEnabled: !v.blameEnabled })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.stickyScroll')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.stickyScrollDesc')}</p>
					</div>
					<div className="ref-settings-agent-card-controls">
						<label className="ref-settings-field ref-settings-field--compact ref-settings-field--inline">
							<span className="ref-visually-hidden">{t('editorSettings.stickyScrollMaxLineCount')}</span>
							<input
								type="number"
								min={1}
								max={20}
								aria-label={t('editorSettings.stickyScrollMaxLineCount')}
								value={v.stickyScrollMaxLineCount}
								onChange={(e) => {
									const n = Number(e.target.value);
									if (Number.isFinite(n) && n >= 1 && n <= 20) onPatch({ stickyScrollMaxLineCount: n });
								}}
							/>
						</label>
						<button
							type="button"
							className={`ref-settings-toggle ${v.stickyScroll ? 'is-on' : ''}`}
							role="switch"
							aria-checked={v.stickyScroll}
							onClick={() => onPatch({ stickyScroll: !v.stickyScroll })}
						>
							<span className="ref-settings-toggle-knob" />
						</button>
					</div>
				</div>
			</div>
		</section>
	);
}
