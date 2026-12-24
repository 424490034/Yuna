/**
 * ExplorerOperationSettingsSection — 资源管理器设置（操作类：已打开编辑器、粘贴/撤销、拖入、复制路径、删除与缩进）。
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

export function ExplorerOperationSettingsSection({ value: v, onPatch }: Props) {
	const { t } = useI18n();

	return (
		<>
			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.explorerOpenEditorsVisible')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerOpenEditorsVisibleDesc')}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={v.explorerOpenEditorsVisible}
						className={`ref-settings-toggle ${v.explorerOpenEditorsVisible ? 'is-on' : ''}`}
						onClick={() => onPatch({ explorerOpenEditorsVisible: !v.explorerOpenEditorsVisible })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.explorerOpenEditorsMinVisible')}</span>
				<input
					type="number"
					min={0}
					max={20}
					value={v.explorerOpenEditorsMinVisible}
					onChange={(e) => {
						const n = Number(e.target.value);
						if (Number.isFinite(n) && n >= 0 && n <= 20) onPatch({ explorerOpenEditorsMinVisible: n });
					}}
				/>
			</label>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.explorerConfirmPasteNative')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerConfirmPasteNativeDesc')}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={v.explorerConfirmPasteNative}
						className={`ref-settings-toggle ${v.explorerConfirmPasteNative ? 'is-on' : ''}`}
						onClick={() => onPatch({ explorerConfirmPasteNative: !v.explorerConfirmPasteNative })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.explorerEnableUndo')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerEnableUndoDesc')}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={v.explorerEnableUndo}
						className={`ref-settings-toggle ${v.explorerEnableUndo ? 'is-on' : ''}`}
						onClick={() => onPatch({ explorerEnableUndo: !v.explorerEnableUndo })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.explorerConfirmUndo')}</span>
				<VoidSelect
					ariaLabel={t('editorSettings.explorerConfirmUndo')}
					value={v.explorerConfirmUndo}
					onChange={(s) => onPatch({ explorerConfirmUndo: s as EditorSettings['explorerConfirmUndo'] })}
					options={[
						{ value: 'verbose', label: t('editorSettings.explorerConfirmUndoOptVerbose') },
						{ value: 'default', label: t('editorSettings.explorerConfirmUndoOptDefault') },
						{ value: 'light', label: t('editorSettings.explorerConfirmUndoOptLight') },
					]}
				/>
			</label>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.explorerExpandSingleFolderWorkspaces')}</div>
						<p className="ref-settings-agent-card-desc">
							{t('editorSettings.explorerExpandSingleFolderWorkspacesDesc')}
						</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={v.explorerExpandSingleFolderWorkspaces}
						className={`ref-settings-toggle ${v.explorerExpandSingleFolderWorkspaces ? 'is-on' : ''}`}
						onClick={() => onPatch({ explorerExpandSingleFolderWorkspaces: !v.explorerExpandSingleFolderWorkspaces })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.explorerAutoOpenDroppedFile')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.explorerAutoOpenDroppedFileDesc')}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={v.explorerAutoOpenDroppedFile}
						className={`ref-settings-toggle ${v.explorerAutoOpenDroppedFile ? 'is-on' : ''}`}
						onClick={() => onPatch({ explorerAutoOpenDroppedFile: !v.explorerAutoOpenDroppedFile })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.explorerCopyPathSeparator')}</span>
				<VoidSelect
					ariaLabel={t('editorSettings.explorerCopyPathSeparator')}
					value={v.explorerCopyPathSeparator}
					onChange={(s) => onPatch({ explorerCopyPathSeparator: s as EditorSettings['explorerCopyPathSeparator'] })}
					options={[
						{ value: 'auto', label: t('editorSettings.explorerCopyPathSeparatorOptAuto') },
						{ value: '/', label: t('editorSettings.explorerCopyPathSeparatorOptForwardSlash') },
						{ value: '\\', label: t('editorSettings.explorerCopyPathSeparatorOptBackslash') },
					]}
				/>
			</label>

			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.explorerCopyRelativePathSeparator')}</span>
				<VoidSelect
					ariaLabel={t('editorSettings.explorerCopyRelativePathSeparator')}
					value={v.explorerCopyRelativePathSeparator}
					onChange={(s) =>
						onPatch({ explorerCopyRelativePathSeparator: s as EditorSettings['explorerCopyRelativePathSeparator'] })
					}
					options={[
						{ value: 'auto', label: t('editorSettings.explorerCopyRelativePathSeparatorOptAuto') },
						{ value: '/', label: t('editorSettings.explorerCopyRelativePathSeparatorOptForwardSlash') },
						{ value: '\\', label: t('editorSettings.explorerCopyRelativePathSeparatorOptBackslash') },
					]}
				/>
			</label>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">{t('editorSettings.filesEnableTrash')}</div>
						<p className="ref-settings-agent-card-desc">{t('editorSettings.filesEnableTrashDesc')}</p>
					</div>
					<button
						type="button"
						role="switch"
						aria-checked={v.filesEnableTrash}
						className={`ref-settings-toggle ${v.filesEnableTrash ? 'is-on' : ''}`}
						onClick={() => onPatch({ filesEnableTrash: !v.filesEnableTrash })}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>

			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.workbenchTreeIndent')}</span>
				<input
					type="number"
					min={4}
					max={40}
					value={v.workbenchTreeIndent}
					onChange={(e) => {
						const n = Number(e.target.value);
						if (Number.isFinite(n) && n >= 4 && n <= 40) onPatch({ workbenchTreeIndent: n });
					}}
				/>
			</label>

			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('editorSettings.workbenchTreeRenderIndentGuides')}</span>
				<VoidSelect
					ariaLabel={t('editorSettings.workbenchTreeRenderIndentGuides')}
					value={v.workbenchTreeRenderIndentGuides}
					onChange={(s) =>
						onPatch({
							workbenchTreeRenderIndentGuides: s as EditorSettings['workbenchTreeRenderIndentGuides'],
						})
					}
					options={[
						{ value: 'always', label: t('editorSettings.workbenchTreeRenderIndentGuidesOptAlways') },
						{ value: 'onHover', label: t('editorSettings.workbenchTreeRenderIndentGuidesOptOnHover') },
						{ value: 'none', label: t('editorSettings.workbenchTreeRenderIndentGuidesOptNone') },
					]}
				/>
			</label>
		</>
	);
}
