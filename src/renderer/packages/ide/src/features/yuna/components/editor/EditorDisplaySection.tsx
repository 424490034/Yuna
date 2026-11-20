/**
 * EditorDisplaySection — 编辑器设置「显示」分区（行号、小地图、粘性滚动、面包屑等）。
 */

import { useI18n } from '../../i18n';
import { VoidSelect } from '../common/VoidSelect';
import { useBreadcrumbSettings } from '../../hooks/useBreadcrumbSettings';
import type { BreadcrumbDisplayMode } from '../../utils/breadcrumbSettings';
import type { EditorSettings } from './EditorSettingsPanel';

/** 分区入参 */
type Props = {
	/** 已归一的编辑器设置 */
	value: EditorSettings;
	/** 局部更新设置 */
	onPatch: (patch: Partial<EditorSettings>) => void;
};

/** 面包屑三态选项（官方 on/off/last 枚举） */
const BREADCRUMB_MODE_OPTIONS: Array<{ value: BreadcrumbDisplayMode; labelKey: string }> = [
	{ value: 'on', labelKey: 'editorSettings.breadcrumbModeOn' },
	{ value: 'off', labelKey: 'editorSettings.breadcrumbModeOff' },
	{ value: 'last', labelKey: 'editorSettings.breadcrumbModeLast' },
];

export function EditorDisplaySection({ value: v, onPatch }: Props) {
	const { t } = useI18n();
	// 面包屑配置流（独立持久化键；官方 breadcrumbs.filePath/symbolPath/icons 三项）
	const breadcrumb = useBreadcrumbSettings();

	return (
		<section className="ref-settings-agent-section" aria-labelledby="editor-display-h">
			<h2 id="editor-display-h" className="ref-settings-agent-section-title">{t('editorSettings.display')}</h2>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.breadcrumbsEnabled')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.breadcrumbsEnabledDesc')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${v.breadcrumbsEnabled ? 'is-on' : ''}`}
						role="switch"
						aria-checked={v.breadcrumbsEnabled}
						onClick={() => onPatch({ breadcrumbsEnabled: !v.breadcrumbsEnabled })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			{v.breadcrumbsEnabled ? (
				<>
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('editorSettings.breadcrumbFilePath')}</span>
						<VoidSelect
							ariaLabel={t('editorSettings.breadcrumbFilePath')}
							value={breadcrumb.settings.filePath}
							onChange={(s) => breadcrumb.patch({ filePath: s as BreadcrumbDisplayMode })}
							options={BREADCRUMB_MODE_OPTIONS.map((opt) => ({
								value: opt.value,
								label: t(opt.labelKey),
							}))}
						/>
					</label>

					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('editorSettings.breadcrumbSymbolPath')}</span>
						<VoidSelect
							ariaLabel={t('editorSettings.breadcrumbSymbolPath')}
							value={breadcrumb.settings.symbolPath}
							onChange={(s) => breadcrumb.patch({ symbolPath: s as BreadcrumbDisplayMode })}
							options={BREADCRUMB_MODE_OPTIONS.map((opt) => ({
								value: opt.value,
								label: t(opt.labelKey),
							}))}
						/>
					</label>

					<div className="ref-settings-agent-card">
						<div className="ref-settings-agent-card-row">
							<div>
								<div className="ref-settings-agent-card-title">{t('editorSettings.breadcrumbIcons')}</div>
								<p className="ref-settings-agent-card-desc">{t('editorSettings.breadcrumbIconsDesc')}</p>
							</div>
							<button
								type="button"
								className={`ref-settings-toggle ${breadcrumb.settings.icons ? 'is-on' : ''}`}
								role="switch"
								aria-checked={breadcrumb.settings.icons}
								onClick={() => breadcrumb.patch({ icons: !breadcrumb.settings.icons })}
							>
								<span className="ref-settings-toggle-knob" />
							</button>
						</div>
					</div>
				</>
			) : null}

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
