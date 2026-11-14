/**
 * ExplorerReadonlySettingsSection — 资源管理器设置（只读 glob、git 装饰、隐藏项与嵌套规则文本）。
 */

import { useEffect, useState } from 'react';
import { formatGlobList, parseGlobList } from '../../../../../../../../shared/ide/explorerGlob';
import { formatFileNestingPatterns, parseFileNestingPatterns } from '../../explorer/explorerSettings';
import { useI18n } from '../../i18n';
import type { EditorSettings } from './EditorSettingsPanel';

/** 分区入参 */
type Props = {
	/** 已归一的编辑器设置 */
	value: EditorSettings;
	/** 局部更新设置 */
	onPatch: (patch: Partial<EditorSettings>) => void;
};

export function ExplorerReadonlySettingsSection({ value: v, onPatch }: Props) {
	const { t } = useI18n();
	// 文本域草稿（失焦落地，避免逐字符触发资源管理器重拉）
	const [filesExcludeDraft, setFilesExcludeDraft] = useState(() => formatGlobList(v.explorerFilesExcludePatterns));
	const [nestingPatternsDraft, setNestingPatternsDraft] = useState(() =>
		formatFileNestingPatterns(v.explorerFileNestingPatterns)
	);
	// 只读 glob 文本域草稿（失焦落地）
	const [readonlyIncludeDraft, setReadonlyIncludeDraft] = useState(() => formatGlobList(v.filesReadonlyInclude));
	const [readonlyExcludeDraft, setReadonlyExcludeDraft] = useState(() => formatGlobList(v.filesReadonlyExclude));
	// info 外部设置变化时同步草稿（失焦落地期间不会触发）
	useEffect(() => {
		setFilesExcludeDraft(formatGlobList(v.explorerFilesExcludePatterns));
	}, [v.explorerFilesExcludePatterns]);
	useEffect(() => {
		setNestingPatternsDraft(formatFileNestingPatterns(v.explorerFileNestingPatterns));
	}, [v.explorerFileNestingPatterns]);
	useEffect(() => {
		setReadonlyIncludeDraft(formatGlobList(v.filesReadonlyInclude));
	}, [v.filesReadonlyInclude]);
	useEffect(() => {
		setReadonlyExcludeDraft(formatGlobList(v.filesReadonlyExclude));
	}, [v.filesReadonlyExclude]);

	return (
		<>
			<div className="ref-settings-search-field">
				<label className="ref-settings-git-label" htmlFor="files-readonly-include">
					{t('editorSettings.filesReadonlyInclude')}
				</label>
				<textarea
					id="files-readonly-include"
					className="ref-settings-search-textarea"
					value={readonlyIncludeDraft}
					rows={3}
					spellCheck={false}
					onChange={(e) => setReadonlyIncludeDraft(e.target.value)}
					onBlur={() => onPatch({ filesReadonlyInclude: parseGlobList(readonlyIncludeDraft) })}
				/>
				<p className="ref-settings-agent-card-desc">{t('editorSettings.filesReadonlyIncludeDesc')}</p>
			</div>

			<div className="ref-settings-search-field">
				<label className="ref-settings-git-label" htmlFor="files-readonly-exclude">
					{t('editorSettings.filesReadonlyExclude')}
				</label>
				<textarea
					id="files-readonly-exclude"
					className="ref-settings-search-textarea"
					value={readonlyExcludeDraft}
					rows={3}
					spellCheck={false}
					onChange={(e) => setReadonlyExcludeDraft(e.target.value)}
					onBlur={() => onPatch({ filesReadonlyExclude: parseGlobList(readonlyExcludeDraft) })}
				/>
				<p className="ref-settings-agent-card-desc">{t('editorSettings.filesReadonlyExcludeDesc')}</p>
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.explorerGitDecorationsColors')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerGitDecorationsColorsDesc')}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={v.explorerGitDecorationsColors}
						className={`ref-settings-toggle ${v.explorerGitDecorationsColors ? 'is-on' : ''}`}
						onClick={() => onPatch({ explorerGitDecorationsColors: !v.explorerGitDecorationsColors })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.explorerGitDecorationsBadges')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerGitDecorationsBadgesDesc')}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={v.explorerGitDecorationsBadges}
						className={`ref-settings-toggle ${v.explorerGitDecorationsBadges ? 'is-on' : ''}`}
						onClick={() => onPatch({ explorerGitDecorationsBadges: !v.explorerGitDecorationsBadges })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.explorerExcludeGitIgnore')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerExcludeGitIgnoreDesc')}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={v.explorerExcludeGitIgnore}
						className={`ref-settings-toggle ${v.explorerExcludeGitIgnore ? 'is-on' : ''}`}
						onClick={() => onPatch({ explorerExcludeGitIgnore: !v.explorerExcludeGitIgnore })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-search-field">
				<label className="ref-settings-git-label" htmlFor="explorer-files-exclude">
					{t('editorSettings.explorerFilesExclude')}
				</label>
				<textarea
					id="explorer-files-exclude"
					className="ref-settings-search-textarea"
					value={filesExcludeDraft}
					rows={4}
					spellCheck={false}
					placeholder={t('editorSettings.explorerFilesExcludePlaceholder')}
					onChange={(e) => setFilesExcludeDraft(e.target.value)}
					onBlur={() => onPatch({ explorerFilesExcludePatterns: parseGlobList(filesExcludeDraft) })}
				/>
				<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerFilesExcludeDesc')}</p>
			</div>

			<div className="ref-settings-search-field">
				<label className="ref-settings-git-label" htmlFor="explorer-nesting-patterns">
					{t('editorSettings.explorerFileNestingPatterns')}
				</label>
				<textarea
					id="explorer-nesting-patterns"
					className="ref-settings-search-textarea"
					value={nestingPatternsDraft}
					rows={5}
					spellCheck={false}
					onChange={(e) => setNestingPatternsDraft(e.target.value)}
					onBlur={() => onPatch({ explorerFileNestingPatterns: parseFileNestingPatterns(nestingPatternsDraft) })}
				/>
				<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerFileNestingPatternsDesc')}</p>
			</div>
		</>
	);
}
