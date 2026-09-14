import '../../utils/monacoSetup';
import '../../styles/editor-layout.css';
import Editor, { DiffEditor } from '@monaco-editor/react';
import type { editor as MonacoEditorNS } from 'monaco-editor';
import { memo, useCallback, useEffect, useRef, useState, type MouseEventHandler } from 'react';
import { BrandLogo } from '../common/BrandLogo';
import { ChatMarkdown } from '../panel/ChatMarkdown';
import { EditorFileBreadcrumb } from './EditorFileBreadcrumb';
import {
	EditorTabBar,
	type EditorTab,
	type MarkdownTabView,
} from './EditorTabBar';
import {
	editorSettingsToMonacoOptions,
	type EditorSettings,
} from './EditorSettingsPanel';
import { saveShortcutLabel } from '../common/quickOpenPalette';
import { languageFromFilePath } from '../common/fileTypeIcons';
import { isMarkdownEditorPath } from '../../utils/editorMarkdownView';
import { EDITOR_TERMINAL_H_MAX_RATIO, EDITOR_TERMINAL_H_MIN, type EditorInlineDiffState, type EditorPtySession } from '../../hooks/useEditorTabs';
import { IconCloseSmall, IconPlus, IconRefresh } from '../common/icons';
import type { TFunction } from '../../i18n';
import type { ModelPickerItem } from '../menus/ModelPickerDropdown';
import { PtyTerminalView } from './PtyTerminalView';
import { NewTerminalMenu } from '../menus/NewTerminalMenu';
import { TeamRoleWorkflowPanel } from '../panel/TeamRoleWorkflowPanel';
import { VoidSelect } from '../common/VoidSelect';
import {
	disposeLspBridge,
	refreshDiagnostics,
	registerLspBridge,
} from './lspBridge';
import type { TeamSessionState } from '../../hooks/useTeamSession';

export type EditorMainPanelProps = {
	t: TFunction;
	openTabs: EditorTab[];
	activeTabId: string | null;
	onSelectTab: (id: string) => void;
	onCloseTab: (id: string) => void;
	showEditorPlanDocumentInCenter: boolean;
	showEditorTeamWorkflowInCenter: boolean;
	planFileRelPath: string | null;
	planFilePath: string | null;
	editorPlanBuildModelId: string;
	setEditorPlanBuildModelId: (value: string) => void;
	modelPickerItems: ModelPickerItem[];
	planReviewIsBuilt: boolean;
	awaitingReply: boolean;
	editorCenterPlanCanBuild: boolean;
	onPlanBuild: (modelId: string) => void;
	editorCenterPlanMarkdown: string;
	filePath: string;
	markdownPaneMode: MarkdownTabView | null;
	setMarkdownPaneMode: (mode: MarkdownTabView) => void;
	onLoadFile: () => void;
	onSaveFile: () => void;
	/** 保存请求进行中：保存按钮置灰并显示旋转指示，防重复提交 */
	saveInProgress: boolean;
	showPlanFileEditorChrome: boolean;
	editorPlanFileIsBuilt: boolean;
	onExecutePlanFromEditor: (modelId: string) => void;
	markdownPreviewContent: string;
	activeEditorInlineDiff: EditorInlineDiffState | null;
	monacoChromeTheme: string;
	monacoOriginalDocumentPath: string;
	monacoDocumentPath: string;
	editorValue: string;
	onEditorValueChange: (value: string) => void;
	onMonacoMount: (
		editor: MonacoEditorNS.IStandaloneCodeEditor,
		monaco: typeof import('monaco-editor')
	) => void;
	onMonacoDiffMount: (
		diffEditor: MonacoEditorNS.IStandaloneDiffEditor,
		monaco: typeof import('monaco-editor')
	) => void;
	editorSettings: EditorSettings;
	openWorkspacePicker: () => void;
	editorTerminalVisible: boolean;
	beginResizeEditorTerminal: MouseEventHandler<HTMLDivElement>;
	editorTerminalHeightPx: number;
	editorTerminalSessions: EditorPtySession[];
	activeEditorTerminalId: string | null;
	setActiveEditorTerminalId: (id: string) => void;
	closeEditorTerminalSession: (id: string) => void;
	appendEditorTerminal: () => void;
	/** 新建 mise 终端（注入 CodeCli 工具环境） */
	onNewMiseTerminal: () => void;
	closeEditorTerminalPanel: () => void;
	onEditorTerminalSessionExit: (id: string) => void;
	teamSession: TeamSessionState | null;
	selectedTeamTaskId: string | null;
	onSelectTeamTask: (taskId: string) => void;
	workspaceRoot: string | null;
	onOpenTeamAgentFile: (
		relPath: string,
		revealLine?: number,
		revealEndLine?: number,
		options?: { diff?: string | null; allowReviewActions?: boolean }
	) => void;
	revertedPaths: ReadonlySet<string>;
	revertedChangeKeys: ReadonlySet<string>;
};

export const EditorMainPanel = memo(function EditorMainPanel({
	t,
	openTabs,
	activeTabId,
	onSelectTab,
	onCloseTab,
	showEditorPlanDocumentInCenter,
	showEditorTeamWorkflowInCenter,
	planFileRelPath,
	planFilePath,
	editorPlanBuildModelId,
	setEditorPlanBuildModelId,
	modelPickerItems,
	planReviewIsBuilt,
	awaitingReply,
	editorCenterPlanCanBuild,
	onPlanBuild,
	editorCenterPlanMarkdown,
	filePath,
	markdownPaneMode,
	setMarkdownPaneMode,
		onLoadFile,
		onSaveFile,
		saveInProgress,
	showPlanFileEditorChrome,
	editorPlanFileIsBuilt,
	onExecutePlanFromEditor,
	markdownPreviewContent,
	activeEditorInlineDiff,
	monacoChromeTheme,
	monacoOriginalDocumentPath,
	monacoDocumentPath,
	editorValue,
	onEditorValueChange,
	onMonacoMount,
	onMonacoDiffMount,
	editorSettings,
	openWorkspacePicker,
	editorTerminalVisible,
	beginResizeEditorTerminal,
	editorTerminalHeightPx,
	editorTerminalSessions,
	activeEditorTerminalId,
	setActiveEditorTerminalId,
	closeEditorTerminalSession,
	appendEditorTerminal,
	onNewMiseTerminal,
	closeEditorTerminalPanel,
	onEditorTerminalSessionExit,
	teamSession,
	selectedTeamTaskId,
	onSelectTeamTask,
	workspaceRoot,
	onOpenTeamAgentFile,
	revertedPaths,
	revertedChangeKeys,
}: EditorMainPanelProps) {
	// 当前文件是否为 markdown（markdownPaneMode 仅对 .md/.mdx 文件非空）
	const isMarkdownFile = isMarkdownEditorPath(filePath);
	// info 预览窗格保持只读；源码模式与普通文件可编辑
	const editorReadOnly = isMarkdownFile && markdownPaneMode === 'preview';
	// Monaco 编辑器实例引用（LSP 桥与诊断刷新共用）
	const lspEditorRef = useRef<MonacoEditorNS.IStandaloneCodeEditor | null>(null);
	// Monaco 命名空间引用（挂载回调第二参数，与 loader 同一实例）
	const lspMonacoRef = useRef<typeof import('monaco-editor') | null>(null);
	// 新建终端下拉菜单开关状态
	const [terminalMenuOpen, setTerminalMenuOpen] = useState(false);
	// 「+」按钮外层包裹引用（弹出菜单定位锚点 + 点击外部关闭判定）
	const terminalMenuWrapRef = useRef<HTMLDivElement | null>(null);

	// 点击菜单外部或 Escape 时关闭新建终端菜单
	useEffect(() => {
		if (!terminalMenuOpen) {
			return;
		}
		const handlePointerDown = (event: MouseEvent) => {
			if (terminalMenuWrapRef.current && !terminalMenuWrapRef.current.contains(event.target as Node)) {
				setTerminalMenuOpen(false);
			}
		};
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				setTerminalMenuOpen(false);
			}
		};
		document.addEventListener('mousedown', handlePointerDown);
		document.addEventListener('keydown', handleKeyDown);
		return () => {
			document.removeEventListener('mousedown', handlePointerDown);
			document.removeEventListener('keydown', handleKeyDown);
		};
	}, [terminalMenuOpen]);

	// 包装编辑器挂载回调：登记编辑器/Monaco 引用并注册主进程 LSP 桥（桥内部幂等，重复注册先清理旧注册）
	const handleMonacoMount = useCallback(
		(
			ed: MonacoEditorNS.IStandaloneCodeEditor,
			monacoNs: typeof import('monaco-editor')
		) => {
			lspEditorRef.current = ed;
			lspMonacoRef.current = monacoNs;
			const shellApi = window.yunaShell;
			if (shellApi) {
				registerLspBridge({
					shell: shellApi,
					monaco: monacoNs,
					getEditor: () => lspEditorRef.current,
					getWorkspaceRoot: () => workspaceRoot ?? '',
				});
			}
			onMonacoMount(ed, monacoNs);
		},
		[onMonacoMount, workspaceRoot]
	);

	// 组件卸载时清理 LSP 桥注册（hover/definition provider 一次性释放）
	useEffect(
		() => () => {
			disposeLspBridge();
			lspEditorRef.current = null;
			lspMonacoRef.current = null;
		},
		[]
	);

	// 文件路径或内容变更后防抖刷新主进程 LSP 诊断（覆盖加载/保存/编辑；RPC 失败静默降级保留内置诊断）
	useEffect(() => {
		const fp = filePath.trim();
		const shellApi = window.yunaShell;
		const monacoNs = lspMonacoRef.current;
		if (!fp || !shellApi || !monacoNs) {
			return undefined;
		}
		const timer = window.setTimeout(() => {
			void refreshDiagnostics(shellApi, monacoNs, lspEditorRef.current, fp);
		}, 600);
		return () => {
			window.clearTimeout(timer);
		};
	}, [filePath, editorValue, workspaceRoot]);

	return (
		<main
			className="ref-center ref-center--editor-workspace ref-center--editor-shell"
			aria-label={t('app.editorWorkspaceMainAria')}
		>
			<div className="ref-editor-center-split">
				<div className="ref-editor-split-top">
					<EditorTabBar
						tabs={openTabs}
						activeTabId={activeTabId}
						onSelect={onSelectTab}
						onClose={onCloseTab}
					/>
					{showEditorTeamWorkflowInCenter ? (
						<div className="ref-editor-canvas ref-editor-canvas--team-workflow">
							<TeamRoleWorkflowPanel
								t={t}
								session={teamSession}
								selectedTaskId={selectedTeamTaskId}
								onSelectTask={onSelectTeamTask}
								layout="editor-center"
								workspaceRoot={workspaceRoot}
								onOpenAgentFile={onOpenTeamAgentFile}
								revertedPaths={revertedPaths}
								revertedChangeKeys={revertedChangeKeys}
								allowAgentFileActions
							/>
						</div>
					) : showEditorPlanDocumentInCenter ? (
						<>
							<div className="ref-editor-bc-toolbar-row">
								<div className="ref-editor-bc-toolbar-inner">
									<div className="ref-editor-plan-draft-meta">
										<span className="ref-editor-plan-draft-label">{t('plan.review.label')}</span>
										<span
											className="ref-editor-plan-draft-path"
											title={planFileRelPath ?? planFilePath ?? undefined}
										>
											{planFileRelPath ?? planFilePath ?? t('app.planSidebarWaiting')}
										</span>
									</div>
									<div className="ref-editor-bc-actions">
										<div className="ref-editor-plan-chrome">
											<VoidSelect
												variant="compact"
												ariaLabel={t('plan.review.model')}
												value={editorPlanBuildModelId}
												disabled={planReviewIsBuilt || awaitingReply}
												onChange={setEditorPlanBuildModelId}
												options={[
													{ value: '', label: t('plan.review.pickModel'), disabled: true },
													...modelPickerItems.map((model) => ({
														value: model.id,
														label: model.label,
													})),
												]}
											/>
											{planReviewIsBuilt ? (
												<span className="ref-editor-plan-built" role="status">
													{t('app.planEditorBuilt')}
												</span>
											) : awaitingReply ? (
												<span className="ref-editor-plan-built" role="status">
													{t('app.planSidebarStreaming')}
												</span>
											) : (
												<button
													type="button"
													className="ref-editor-plan-build-btn"
													disabled={!editorCenterPlanCanBuild}
													onClick={() => onPlanBuild(editorPlanBuildModelId)}
												>
													{t('plan.review.build')}
												</button>
											)}
										</div>
									</div>
								</div>
							</div>
							<div className="ref-editor-canvas">
								<div className="ref-editor-pane">
									<div className="ref-editor-plan-preview-scroll">
										<div className="ref-editor-plan-preview-surface">
											<div className="ref-agent-plan-doc-markdown ref-agent-plan-preview-markdown">
												<ChatMarkdown content={editorCenterPlanMarkdown} />
											</div>
										</div>
									</div>
								</div>
							</div>
						</>
					) : filePath ? (
						<>
							<div className="ref-editor-bc-toolbar-row">
								<div className="ref-editor-bc-toolbar-inner">
									<EditorFileBreadcrumb filePath={filePath} />
									<div className="ref-editor-bc-actions">
										{markdownPaneMode != null ? (
											<div
												className="ref-editor-md-mode-toggle"
												role="group"
												aria-label={t('app.editorMarkdownModeAria')}
											>
												<button
													type="button"
													className={`ref-editor-md-mode-btn ${markdownPaneMode === 'source' ? 'is-active' : ''}`}
													onClick={() => setMarkdownPaneMode('source')}
												>
													{t('app.editorMarkdownSource')}
												</button>
												<button
													type="button"
													className={`ref-editor-md-mode-btn ${markdownPaneMode === 'preview' ? 'is-active' : ''}`}
													onClick={() => setMarkdownPaneMode('preview')}
												>
													{t('app.editorMarkdownPreview')}
												</button>
											</div>
										) : null}
										<button
											type="button"
											className="ref-icon-tile"
											aria-label={t('app.reloadFileAria')}
											onClick={onLoadFile}
										>
											<IconRefresh />
										</button>
										<button
										type="button"
										className={`ref-editor-save${saveInProgress ? ' is-saving' : ''}`}
										disabled={editorReadOnly || saveInProgress}
										aria-busy={saveInProgress}
										title={editorReadOnly ? t('app.editorReadOnlySaveHint') : saveShortcutLabel()}
										onClick={onSaveFile}
									>
										{t('common.save')}
									</button>
										{showPlanFileEditorChrome ? (
											<div className="ref-editor-plan-chrome">
												<VoidSelect
													variant="compact"
													ariaLabel={t('plan.review.model')}
													value={editorPlanBuildModelId}
													disabled={editorPlanFileIsBuilt}
													onChange={setEditorPlanBuildModelId}
													options={[
														{ value: '', label: t('plan.review.pickModel'), disabled: true },
														...modelPickerItems.map((model) => ({
															value: model.id,
															label: model.label,
														})),
													]}
												/>
												{editorPlanFileIsBuilt ? (
													<span className="ref-editor-plan-built" role="status">
														{t('app.planEditorBuilt')}
													</span>
												) : (
													<button
														type="button"
														className="ref-editor-plan-build-btn"
														disabled={
															awaitingReply ||
															!editorPlanBuildModelId.trim() ||
															modelPickerItems.length === 0
														}
														onClick={() => onExecutePlanFromEditor(editorPlanBuildModelId)}
													>
														{t('plan.review.build')}
													</button>
												)}
											</div>
										) : null}
									</div>
								</div>
							</div>
							<div className="ref-editor-canvas">
								<div
									className={`ref-editor-pane${markdownPaneMode === 'preview' ? ' ref-editor-pane--md-preview' : ''}`}
								>
									{markdownPaneMode === 'preview' ? (
										<div
											className="ref-editor-md-preview-scroll"
											role="document"
											aria-label={t('app.editorMarkdownPreview')}
										>
											<ChatMarkdown content={markdownPreviewContent} />
										</div>
									) : (
										<div className="ref-monaco-fill">
											{activeEditorInlineDiff ? (
												<DiffEditor
													key={`diff:${filePath}`}
													height="100%"
													theme={monacoChromeTheme}
													original={activeEditorInlineDiff.originalContent}
													modified={editorValue}
													originalModelPath={monacoOriginalDocumentPath}
													modifiedModelPath={monacoDocumentPath || filePath}
													language={languageFromFilePath(filePath)}
													onMount={onMonacoDiffMount}
													options={{
														...editorSettingsToMonacoOptions(editorSettings, true),
														renderSideBySide: false,
														originalEditable: false,
														enableSplitViewResizing: false,
														scrollbar: {
															verticalScrollbarSize: 8,
															horizontalScrollbarSize: 8,
															useShadows: false,
														},
													}}
												/>
											) : (
												<Editor
													key={filePath}
													height="100%"
													theme={monacoChromeTheme}
													path={monacoDocumentPath || filePath}
													language={languageFromFilePath(filePath)}
													value={editorValue}
													onChange={(value) => onEditorValueChange(value ?? '')}
													onMount={handleMonacoMount}
													options={{
														...editorSettingsToMonacoOptions(editorSettings, editorReadOnly),
														scrollbar: {
															verticalScrollbarSize: 8,
															horizontalScrollbarSize: 8,
															useShadows: false,
														},
													}}
												/>
											)}
										</div>
									)}
								</div>
							</div>
						</>
					) : (
						<div className="ref-editor-empty-state">
							<div className="ref-editor-empty-card">
								<BrandLogo className="ref-editor-empty-logo" size={28} />
								<div className="ref-editor-empty-copy">
									<strong className="ref-editor-empty-title">{t('app.editorEmptyTitle')}</strong>
									<p className="ref-editor-empty-description">{t('app.editorEmptyDescription')}</p>
								</div>
								<button
									type="button"
									className="ref-open-workspace ref-open-workspace--inline"
									onClick={openWorkspacePicker}
								>
									{t('app.openWorkspace')}
								</button>
							</div>
						</div>
					)}
				</div>
				{editorTerminalVisible ? (
					<>
						<div
							className="ref-editor-terminal-resize-handle"
							role="separator"
							aria-orientation="horizontal"
							aria-label={t('app.resizeEditorTerminalAria')}
							title={t('app.resizeEditorTerminalTitle')}
							onMouseDown={beginResizeEditorTerminal}
						/>
						<div
							className="ref-editor-split-bottom"
							style={{
								flex: `0 0 ${editorTerminalHeightPx}px`,
								minHeight: EDITOR_TERMINAL_H_MIN,
								maxHeight: `${Math.floor(window.innerHeight * EDITOR_TERMINAL_H_MAX_RATIO)}px`,
							}}
						>
							<div className="ref-editor-panel-terminal-tabs">
								<div className="ref-editor-terminal-tabs-scroll" role="tablist" aria-label={t('app.terminalTab')}>
									{editorTerminalSessions.map((session) => {
										const isActive = session.id === activeEditorTerminalId;
										return (
											<div
												key={session.id}
												className={`ref-editor-terminal-tab ${isActive ? 'is-active' : ''}`}
												role="presentation"
											>
												<button
													type="button"
													role="tab"
													aria-selected={isActive}
													className="ref-editor-terminal-tab-main"
													onClick={() => setActiveEditorTerminalId(session.id)}
												>
													{session.title}
												</button>
												<button
													type="button"
													className="ref-editor-terminal-tab-close"
													aria-label={t('app.closeTerminalTab')}
													onClick={(event) => {
														event.stopPropagation();
														closeEditorTerminalSession(session.id);
													}}
												>
													<IconCloseSmall />
												</button>
											</div>
										);
									})}
								</div>
								<span className="ref-editor-panel-tab-spacer" aria-hidden />
							{/* 新建终端下拉菜单（常规 / mise），复刻顶部菜单栏交互 */}
							<div className="ref-menu-dropdown-wrap" ref={terminalMenuWrapRef}>
								<button
									type="button"
									className={`ref-editor-terminal-icon-btn ${terminalMenuOpen ? 'is-active' : ''}`}
									title={t('app.newTerminalTitle')}
									aria-label={t('app.menuNewTerminal')}
									aria-haspopup="menu"
									aria-expanded={terminalMenuOpen}
									onClick={() => setTerminalMenuOpen((prev) => !prev)}
								>
									<IconPlus />
								</button>
								{terminalMenuOpen ? (
									<NewTerminalMenu
										anchorEl={terminalMenuWrapRef.current}
										onClose={() => setTerminalMenuOpen(false)}
										onNewTerminal={appendEditorTerminal}
										onNewMiseTerminal={onNewMiseTerminal}
									/>
								) : null}
							</div>
								<button
									type="button"
									className="ref-editor-terminal-icon-btn"
									title={t('app.closeTerminalPanel')}
									aria-label={t('app.closeTerminalPanel')}
									onClick={closeEditorTerminalPanel}
								>
									<IconCloseSmall />
								</button>
							</div>
							<div className="ref-editor-terminal-stack">
								{editorTerminalSessions.map((session) => (
									<div
										key={session.id}
										className={`ref-editor-terminal-pane ${session.id === activeEditorTerminalId ? 'is-active' : ''}`}
									>
										<PtyTerminalView
											sessionId={session.id}
											active={session.id === activeEditorTerminalId}
											compactChrome
											onSessionExit={() => onEditorTerminalSessionExit(session.id)}
										/>
									</div>
								))}
							</div>
						</div>
					</>
				) : null}
			</div>
		</main>
	);
});
