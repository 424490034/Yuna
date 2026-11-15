import { memo } from 'react';
import type { TFunction } from '../../i18n';
import { SearchPanel } from './SearchPanel';
import type { EditorLeftSidebarProps } from './editorLeftSidebarTypes';

/** 搜索分节 props（侧栏公共 props + 文案 + 激活态） */
export interface EditorSearchSidebarSectionProps extends EditorLeftSidebarProps {
	/** 文案函数 */
	t: TFunction;
	/** shell 与工作区是否就绪 */
	hasShellAndWorkspace: boolean;
	/** 当前是否处于搜索视图 */
	active: boolean;
}

/** 搜索分节：分节标题 + 搜索面板（未打开工作区时展示占位） */
export const EditorSearchSidebarSection = memo(function EditorSearchSidebarSection({
	t,
	hasShellAndWorkspace,
	active,
	shell,
	explorerFindScope,
	setExplorerFindScope,
	searchSeedQuery,
	onSearchSeedConsumed,
	openTabs,
	replaceInActiveBuffer,
	onOpenMatchAtLine,
	onAfterContentReplace,
	onAddCursorsAtMatches,
	notifySearch,
	rootNameOf,
	openSettingsPage,
	setWorkspacePickerOpen,
}: EditorSearchSidebarSectionProps) {
	return (
		<>
			<div className="ref-editor-sidebar-section-bar">
				<div className="ref-editor-sidebar-section-title">
					<span className="ref-editor-sidebar-section-name">{t('app.tabSearch')}</span>
				</div>
			</div>
			{hasShellAndWorkspace ? (
				<SearchPanel
					active={active}
					shell={shell}
					findScope={explorerFindScope}
					onClearFindScope={() => setExplorerFindScope(null)}
					seedQuery={searchSeedQuery}
					onSeedConsumed={onSearchSeedConsumed}
					openTabs={openTabs}
					replaceInActiveBuffer={replaceInActiveBuffer}
					onOpenMatch={onOpenMatchAtLine}
					onAfterReplace={onAfterContentReplace}
					onAddCursorsAtMatches={onAddCursorsAtMatches}
					notify={notifySearch}
					rootNameOf={rootNameOf}
					openSettingsPage={openSettingsPage}
				/>
			) : (
				<div className="ref-editor-sidebar-scroll ref-editor-sidebar-scroll--list">
					<div className="ref-editor-sidebar-empty">
						<p className="ref-editor-sidebar-empty-copy">{t('app.explorerPlaceholder')}</p>
						<button
							type="button"
							className="ref-open-workspace ref-open-workspace--inline"
							onClick={() => setWorkspacePickerOpen(true)}
						>
							{t('app.openWorkspace')}
						</button>
					</div>
				</div>
			)}
		</>
	);
});
