/**
 * EditorGroupsSection — 编辑器设置「分组与标签行为」分区（含自动定位与排除 glob）。
 */

import { useEffect, useState } from 'react';
import { formatGlobList, parseGlobList } from '../../../../../../../../shared/ide/explorerGlob';
import { useI18n } from '../../i18n';
import { VoidSelect } from '../common/VoidSelect';
import type { EditorSettings } from './EditorSettingsPanel';
import { EditorTabInteractionSettings } from './tabs/EditorTabInteractionSettings';

/** 分区入参 */
type Props = {
	/** 已归一的编辑器设置 */
	value: EditorSettings;
	/** 局部更新设置 */
	onPatch: (patch: Partial<EditorSettings>) => void;
};

export function EditorGroupsSection({ value: v, onPatch }: Props) {
	const { t } = useI18n();
	// 文本域草稿（失焦落地，避免逐字符触发资源管理器重拉）
	const [autoRevealExcludeDraft, setAutoRevealExcludeDraft] = useState(() =>
		formatGlobList(v.explorerAutoRevealExclude)
	);
	// info 外部设置变化时同步草稿（失焦落地期间不会触发）
	useEffect(() => {
		setAutoRevealExcludeDraft(formatGlobList(v.explorerAutoRevealExclude));
	}, [v.explorerAutoRevealExclude]);

	return (
		<section className="ref-settings-agent-section" aria-labelledby="editor-groups-h">
			<h2 id="editor-groups-h" className="ref-settings-agent-section-title">{t('editorSettings.groups')}</h2>

			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.showTabs')}</span>
				<VoidSelect
					ariaLabel={t('editorSettings.showTabs')}
					value={v.showTabs}
					onChange={(s) => onPatch({ showTabs: s as EditorSettings['showTabs'] })}
					options={[
						{ value: 'multiple', label: 'multiple' },
						{ value: 'single', label: 'single' },
						{ value: 'none', label: 'none' },
					]}
				/>
			</label>

			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.tabSizing')}</span>
				<VoidSelect
					ariaLabel={t('editorSettings.tabSizing')}
					value={v.tabSizing}
					onChange={(s) => onPatch({ tabSizing: s as EditorSettings['tabSizing'] })}
					options={[
						{ value: 'fit', label: 'fit' },
						{ value: 'shrink', label: 'shrink' },
						{ value: 'fixed', label: 'fixed' },
					]}
				/>
			</label>

			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.pinnedTabSizing')}</span>
				<VoidSelect
					ariaLabel={t('editorSettings.pinnedTabSizing')}
					value={v.pinnedTabSizing}
					onChange={(s) => onPatch({ pinnedTabSizing: s as EditorSettings['pinnedTabSizing'] })}
					options={[
						{ value: 'normal', label: 'normal' },
						{ value: 'compact', label: 'compact' },
						{ value: 'shrink', label: 'shrink' },
					]}
				/>
			</label>

			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.splitDirection')}</span>
				<VoidSelect
					ariaLabel={t('editorSettings.splitDirection')}
					value={v.openSideBySideDirection}
					onChange={(s) => onPatch({ openSideBySideDirection: s as EditorSettings['openSideBySideDirection'] })}
					options={[
						{ value: 'right', label: 'right' },
						{ value: 'down', label: 'down' },
					]}
				/>
			</label>

			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.splitSizing')}</span>
				<VoidSelect
					ariaLabel={t('editorSettings.splitSizing')}
					value={v.splitSizing}
					onChange={(s) => onPatch({ splitSizing: s as EditorSettings['splitSizing'] })}
					options={[
						{ value: 'auto', label: 'auto' },
						{ value: 'distribute', label: 'distribute' },
						{ value: 'split', label: 'split' },
					]}
				/>
			</label>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.highlightModified')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.highlightModifiedDesc')}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={v.highlightModifiedTabs}
						className={`ref-settings-toggle ${v.highlightModifiedTabs ? 'is-on' : ''}`}
						onClick={() => onPatch({ highlightModifiedTabs: !v.highlightModifiedTabs })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.enablePreview')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.enablePreviewDesc')}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={v.enablePreview}
						className={`ref-settings-toggle ${v.enablePreview ? 'is-on' : ''}`}
						onClick={() => onPatch({ enablePreview: !v.enablePreview })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.restoreViewState')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.restoreViewStateDesc')}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={v.restoreViewState}
						className={`ref-settings-toggle ${v.restoreViewState ? 'is-on' : ''}`}
						onClick={() => onPatch({ restoreViewState: !v.restoreViewState })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.closeEmptyGroups')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.closeEmptyGroupsDesc')}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={v.closeEmptyGroups}
						className={`ref-settings-toggle ${v.closeEmptyGroups ? 'is-on' : ''}`}
						onClick={() => onPatch({ closeEmptyGroups: !v.closeEmptyGroups })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.explorerAutoReveal')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerAutoRevealDesc')}</p>
					</div>
					<VoidSelect
						ariaLabel={t('editorSettings.explorerAutoReveal')}
						value={v.explorerAutoReveal}
						onChange={(s) => onPatch({ explorerAutoReveal: s as EditorSettings['explorerAutoReveal'] })}
						options={[
							{ value: 'off', label: t('editorSettings.optRevealOff') },
							{ value: 'on', label: t('editorSettings.optRevealOn') },
							{ value: 'focusNoScroll', label: t('editorSettings.optRevealNoScroll') },
						]}
					/>
				</div>
			</div>

			{/* tab 细节交互设置卡（独立存键持久化，见 editorTabSettings） */}
		<EditorTabInteractionSettings />

		<div className="ref-settings-search-field">
				<label className="ref-settings-git-label" htmlFor="explorer-auto-reveal-exclude">
					{t('editorSettings.explorerAutoRevealExclude')}
				</label>
				<textarea
					id="explorer-auto-reveal-exclude"
					className="ref-settings-search-textarea"
					value={autoRevealExcludeDraft}
					rows={3}
					spellCheck={false}
					onChange={(e) => setAutoRevealExcludeDraft(e.target.value)}
					onBlur={() => onPatch({ explorerAutoRevealExclude: parseGlobList(autoRevealExcludeDraft) })}
				/>
				<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerAutoRevealExcludeDesc')}</p>
			</div>
		</section>
	);
}
