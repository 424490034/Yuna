import { memo, useMemo } from 'react';
import type { TFunction } from '../../i18n';
import { ExplorerCodicon, CodiconCode } from '../../explorer/ExplorerCodicon';
import { ExplorerIconFonts } from '../../explorer/fileIcons';
import { ExplorerUndoConfirmDialog } from '../../explorer/components/ExplorerRecoveryDialogs';
import { EditorOpenEditorsSection } from './EditorOpenEditorsSection';
import { EditorWorkspaceExplorerGate } from './EditorWorkspaceExplorerGate';
import { EditorExplorerSectionBar } from './EditorExplorerSidebarToolbar';
import { ScmContextMenu } from './ScmContextMenu';
import { useExplorerSidebarSectionState } from './useExplorerSidebarSectionState';
import type { EditorLeftSidebarProps } from './editorLeftSidebarTypes';
import '../../explorer/styles/vscodeExplorerChrome.css';

/** 资源管理器分节 props（侧栏公共 props + 文案） */
export interface EditorExplorerSidebarSectionProps extends EditorLeftSidebarProps {
	/** 文案函数 */
	t: TFunction;
	/** shell 与工作区是否就绪 */
	hasShellAndWorkspace: boolean;
}

/** 资源管理器分节：标题操作菜单 + Open Editors + 合并树 + 空白拖入追加参考根 */
export const EditorExplorerSidebarSection = memo(function EditorExplorerSidebarSection({
	t,
	hasShellAndWorkspace,
	shell,
	workspace,
	ipcOk,
	folders,
	editorSettings,
	editorExplorerCollapsed,
	toggleEditorExplorerCollapsed,
	editorSidebarRevealTarget,
	editorExplorerScrollRef,
	workspaceExplorerActions,
	referenceActionDeps,
	explorerClipboard,
	setExplorerClipboard,
	openTabs,
	onExplorerOpenFile,
	onExplorerReferenceOpenFile,
	referencePathStatus,
	onRemoveReferenceFolder,
	onReorderReferenceFolders,
	referenceRootsEditable,
	notifyError,
	isReadonlyRel,
	onDontAskExplorerDelete,
	focusEditor,
	explorerTreeRef,
	setWorkspacePickerOpen,
	revealWorkspaceInOs,
	onNewUntitledFile,
	onToggleEditorGroupLayout,
	referenceActionBusy,
	onAddReferenceFolder,
	setEditorLeftSidebarView,
	setExplorerFindScope,
	activeTabId,
	onActivateOpenEditor,
	onCloseOpenEditor,
	onCloseAllOpenEditors,
	onSaveAllOpenEditors,
	savingOpenEditors,
	savingGroupId,
	closingGroupId,
	onReorderOpenEditors,
	openEditorGroups,
	onSaveOpenEditorGroup,
	onCloseOpenEditorGroup,
	onUnpinOpenEditor,
	onDropOpenEditorsExternal,
}: EditorExplorerSidebarSectionProps) {
	// 主项目失联（exists=false）：主树降级灰态提示，不再渲染文件树（不发起 fs 请求）
	const mainFolderMissing = useMemo(
		() => folders.some((f) => f.kind === 'main' && f.exists === false),
		[folders]
	);
	const {
		explorerHeaderMenu,
		setExplorerHeaderMenu,
		resolveTabAbsPath,
		resolveDroppedFilePath,
		collapseAllTrees,
		refreshAllTrees,
		undoMenu,
		handleExplorerFindInFolder,
		handleSidebarDragOver,
		handleSidebarDrop,
		explorerHeaderMenuItems,
	} = useExplorerSidebarSectionState({
		t,
		shell,
		workspace,
		folders,
		editorSettings,
		explorerTreeRef,
		referenceActionBusy,
		onAddReferenceFolder,
		setEditorLeftSidebarView,
		setExplorerFindScope,
		setWorkspacePickerOpen,
		revealWorkspaceInOs,
		onNewUntitledFile,
		onToggleEditorGroupLayout,
	});

	return (
		<div className="yuna-explorer-chrome">
			<ExplorerIconFonts />
			{/* 视图标题行：视图名 +「…」工作区操作菜单（面板头部与分节栏分离） */}
			<div className="ref-editor-pane-header">
				<span className="ref-editor-pane-header-title">{t('app.tabExplorer')}</span>
				<button
					type="button"
					className="ref-editor-pane-header-more"
					title={t('app.explorerHeaderMore')}
					aria-label={t('app.explorerHeaderMore')}
					onClick={(event) => {
						const rect = event.currentTarget.getBoundingClientRect();
						event.currentTarget.blur();
						setExplorerHeaderMenu({ x: rect.left, y: rect.bottom + 2 });
					}}
				>
					<ExplorerCodicon code={CodiconCode.ellipsis} />
				</button>
			</div>
			{/* 已打开的编辑器分节（explorer.openEditors；位于工作区文件树上方） */}
			{editorSettings?.explorerOpenEditorsVisible !== false && hasShellAndWorkspace ? (
				<EditorOpenEditorsSection
					tabs={openTabs}
					activeTabId={activeTabId}
					onActivate={onActivateOpenEditor}
					onClose={onCloseOpenEditor}
					onCloseAll={onCloseAllOpenEditors}
					onSaveAll={onSaveAllOpenEditors}
					saving={savingOpenEditors}
					savingGroupId={savingGroupId}
					closingGroupId={closingGroupId}
					onReorder={onReorderOpenEditors}
					// info 拖出到编辑器区开档：按 tab 归属根拼绝对路径（未知根返回 null 不写 uri-list）
					resolveTabAbsPath={resolveTabAbsPath}
					// info OS 拖入兜底：仅 Files 无 uri-list 时解析文件名路径
					resolveDroppedFilePath={resolveDroppedFilePath}
					// info 多分组视图：组头保存/关闭组与行内固定预览
					groups={openEditorGroups}
					onSaveGroup={onSaveOpenEditorGroup}
					onCloseGroup={onCloseOpenEditorGroup}
					onUnpin={onUnpinOpenEditor}
					onDropExternal={onDropOpenEditorsExternal}
					// info 列表最大可见行数（0 表示不限制）
					minVisible={editorSettings?.explorerOpenEditorsMinVisible ?? 0}
				/>
			) : null}
			<EditorExplorerSectionBar
				t={t}
				hasShellAndWorkspace={hasShellAndWorkspace}
				mainFolderMissing={mainFolderMissing}
				collapsed={editorExplorerCollapsed}
				onToggleCollapsed={toggleEditorExplorerCollapsed}
				explorerTreeRef={explorerTreeRef}
				onRefreshAll={refreshAllTrees}
				onCollapseAll={collapseAllTrees}
			/>
			<div
				ref={editorExplorerScrollRef}
				className="ref-editor-sidebar-scroll ref-editor-sidebar-scroll--explorer"
				onDragOver={handleSidebarDragOver}
				onDrop={handleSidebarDrop}
			>
				{hasShellAndWorkspace ? (
					<div className={`ref-editor-section-body ${editorExplorerCollapsed ? 'is-collapsed' : ''}`}>
						{/* info 多根合并单树（VS Code 排列）：主项目 + 参考项目为相邻顶级节点；失联根灰态行内呈现 */}
						<EditorWorkspaceExplorerGate
							shell={shell!}
							workspace={workspace!}
							editorSidebarRevealTarget={editorSidebarRevealTarget}
							workspaceExplorerActions={workspaceExplorerActions}
							referenceActionDeps={referenceActionDeps}
							folders={folders}
							referencePathStatus={referencePathStatus}
							onExplorerOpenFile={onExplorerOpenFile}
							onExplorerReferenceOpenFile={onExplorerReferenceOpenFile}
							treeRef={explorerTreeRef}
							clipboard={explorerClipboard}
							setClipboard={setExplorerClipboard}
							onFindInFolder={handleExplorerFindInFolder}
							onRemoveReferenceFolder={onRemoveReferenceFolder}
							editorSettings={editorSettings}
							openTabs={openTabs}
							onReorderReferenceFolders={onReorderReferenceFolders}
							referenceRootsEditable={referenceRootsEditable}
							notifyError={notifyError}
							isReadonlyRel={isReadonlyRel}
							onDontAskDelete={onDontAskExplorerDelete}
							focusEditor={focusEditor}
						/>
					</div>
				) : (
					<div className="ref-editor-sidebar-empty">
						<p className="ref-editor-sidebar-empty-copy">{t('app.explorerPlaceholder')}</p>
						<button
							type="button"
							className="ref-open-workspace ref-open-workspace--inline"
							onClick={() => setWorkspacePickerOpen(true)}
						>
							{t('app.openWorkspace')}
						</button>
						<div className="ref-ipc-hint">{ipcOk}</div>
					</div>
				)}
			</div>
			{/* 视图标题「…」菜单（坐标定位弹层） */}
			{explorerHeaderMenu ? (
				<ScmContextMenu
					x={explorerHeaderMenu.x}
					y={explorerHeaderMenu.y}
					items={explorerHeaderMenuItems}
					onClose={() => setExplorerHeaderMenu(null)}
				/>
			) : null}
			{/* 撤销/重做确认（explorer.confirmUndo；菜单与键盘共用同一弹窗范式） */}
			<ExplorerUndoConfirmDialog
				pending={undoMenu.pendingConfirm}
				onConfirm={undoMenu.confirmPending}
				onCancel={undoMenu.cancelPending}
			/>
		</div>
	);
});
