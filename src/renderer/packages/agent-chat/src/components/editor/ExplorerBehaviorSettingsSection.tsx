/**
 * ExplorerBehaviorSettingsSection — 资源管理器设置（行为类：打开/展开/查找/增量命名/压缩/排序/确认/拖拽/嵌套）。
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

export function ExplorerBehaviorSettingsSection({ value: v, onPatch }: Props) {
	const { t } = useI18n();

	return (
		<>
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.explorerOpenMode')}</span>
				<VoidSelect
					ariaLabel={t('editorSettings.explorerOpenMode')}
					value={v.explorerOpenMode}
					onChange={(s) => onPatch({ explorerOpenMode: s as EditorSettings['explorerOpenMode'] })}
					options={[
						{ value: 'singleClick', label: t('editorSettings.optSingleClick') },
						{ value: 'doubleClick', label: t('editorSettings.optDoubleClick') },
					]}
				/>
			</label>

			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.explorerExpandMode')}</span>
				<VoidSelect
					ariaLabel={t('editorSettings.explorerExpandMode')}
					value={v.explorerExpandMode}
					onChange={(s) => onPatch({ explorerExpandMode: s as EditorSettings['explorerExpandMode'] })}
					options={[
						{ value: 'singleClick', label: t('editorSettings.optSingleClick') },
						{ value: 'doubleClick', label: t('editorSettings.optDoubleClick') },
					]}
				/>
			</label>

			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.explorerFindMode')}</span>
				<VoidSelect
					ariaLabel={t('editorSettings.explorerFindMode')}
					value={v.explorerFindMode}
					onChange={(s) => onPatch({ explorerFindMode: s as EditorSettings['explorerFindMode'] })}
					options={[
						{ value: 'highlight', label: t('editorSettings.optFindHighlight') },
						{ value: 'filter', label: t('editorSettings.optFindFilter') },
					]}
				/>
			</label>

			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.explorerFindMatchType')}</span>
				<VoidSelect
					ariaLabel={t('editorSettings.explorerFindMatchType')}
					value={v.explorerFindMatchType}
					onChange={(s) => onPatch({ explorerFindMatchType: s as EditorSettings['explorerFindMatchType'] })}
					options={[
						{ value: 'fuzzy', label: t('editorSettings.optFindFuzzy') },
						{ value: 'contiguous', label: t('editorSettings.optFindContiguous') },
					]}
				/>
			</label>

			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.explorerIncrementalNaming')}</span>
				<VoidSelect
					ariaLabel={t('editorSettings.explorerIncrementalNaming')}
					value={v.explorerIncrementalNaming}
					onChange={(s) =>
						onPatch({ explorerIncrementalNaming: s as EditorSettings['explorerIncrementalNaming'] })
					}
					options={[
						{ value: 'simple', label: t('editorSettings.optNamingSimple') },
						{ value: 'smart', label: t('editorSettings.optNamingSmart') },
						{ value: 'disabled', label: t('editorSettings.optNamingDisabled') },
					]}
				/>
			</label>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.explorerCompactFolders')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerCompactFoldersDesc')}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={v.explorerCompactFolders}
						className={`ref-settings-toggle ${v.explorerCompactFolders ? 'is-on' : ''}`}
						onClick={() => onPatch({ explorerCompactFolders: !v.explorerCompactFolders })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.explorerSortOrderReverse')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerSortOrderReverseDesc')}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={v.explorerSortOrderReverse}
						className={`ref-settings-toggle ${v.explorerSortOrderReverse ? 'is-on' : ''}`}
						onClick={() => onPatch({ explorerSortOrderReverse: !v.explorerSortOrderReverse })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.explorerConfirmDelete')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerConfirmDeleteDesc')}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={v.explorerConfirmDelete}
						className={`ref-settings-toggle ${v.explorerConfirmDelete ? 'is-on' : ''}`}
						onClick={() => onPatch({ explorerConfirmDelete: !v.explorerConfirmDelete })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.explorerConfirmDragAndDrop')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerConfirmDragAndDropDesc')}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={v.explorerConfirmDragAndDrop}
						className={`ref-settings-toggle ${v.explorerConfirmDragAndDrop ? 'is-on' : ''}`}
						onClick={() => onPatch({ explorerConfirmDragAndDrop: !v.explorerConfirmDragAndDrop })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.explorerEnableDragAndDrop')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerEnableDragAndDropDesc')}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={v.explorerEnableDragAndDrop}
						className={`ref-settings-toggle ${v.explorerEnableDragAndDrop ? 'is-on' : ''}`}
						onClick={() => onPatch({ explorerEnableDragAndDrop: !v.explorerEnableDragAndDrop })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.explorerFileNesting')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerFileNestingDesc')}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={v.explorerFileNesting}
						className={`ref-settings-toggle ${v.explorerFileNesting ? 'is-on' : ''}`}
						onClick={() => onPatch({ explorerFileNesting: !v.explorerFileNesting })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.explorerFileNestingExpand')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerFileNestingExpandDesc')}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={v.explorerFileNestingExpand}
						className={`ref-settings-toggle ${v.explorerFileNestingExpand ? 'is-on' : ''}`}
						onClick={() => onPatch({ explorerFileNestingExpand: !v.explorerFileNestingExpand })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>
		</>
	);
}
