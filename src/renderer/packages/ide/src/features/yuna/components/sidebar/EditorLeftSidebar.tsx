import { memo, useCallback, useEffect, useMemo, useState, type DragEvent, type RefObject } from 'react';
import {
	useAppShellChromeCore,
	useAppShellGitActions,
	useAppShellGitFiles,
	useAppShellGitMeta,
	useAppShellWorkspace,
} from '../shell/appShellContexts';
import { FileTypeIcon } from '../common/fileTypeIcons';
import { GitUnavailableState } from '../common/gitBadge';
import { classifyGitUnavailableReason, type GitUnavailableReason } from '../../utils/gitAvailability';
import { useI18n } from '../../i18n';
import {
	IconArrowUpRight,
	IconChevron,
	IconExplorer,
	IconGitSCM,
	IconNewFile,
	IconNewFolder,
	IconPlugin,
	IconRefresh,
	IconSearch,
} from '../common/icons';
import type { SettingsNavId } from '../settings/SettingsPage';
import { EditorGitScmPathList } from '../common/GitScmVirtualLists';
import { WorkspaceExplorer, type WorkspaceExplorerActions } from './WorkspaceExplorer';
import type { YunaFolder } from '../../utils/workspaceFolders';

type Shell = NonNullable<Window['yunaShell']>;
type SearchResult = { rel: string; fileName: string; dir: string };

/** 资源管理器 Git 刷新：仅订阅 Git Actions（稳定引用），fullStatus 大对象更新时不重渲。 */
const EditorExplorerGitRefreshButton = memo(function EditorExplorerGitRefreshButton() {
	const { t } = useAppShellChromeCore();
	const { refreshGit } = useAppShellGitActions();
	return (
		<button
			type="button"
			className="ref-editor-sidebar-action"
			aria-label={t('app.explorerRefreshAria')}
			title={t('common.refresh')}
			onClick={refreshGit}
		>
			<IconRefresh />
		</button>
	);
});

/** 活动栏 Git 标签：只刷新轻状态，预览由 Git 面板缺口检测后后台补齐。 */
const EditorGitTabButton = memo(function EditorGitTabButton({
	isActive,
	onActivate,
}: {
	isActive: boolean;
	onActivate: () => void;
}) {
	const { t } = useAppShellChromeCore();
	const { refreshGit } = useAppShellGitActions();
	return (
		<button
			type="button"
			className={`ref-editor-sidebar-tab ${isActive ? 'is-active' : ''}`}
			title={t('app.tabGit')}
			aria-label={t('app.tabGit')}
			aria-pressed={isActive}
			onClick={() => {
				onActivate();
				void refreshGit();
			}}
		>
			<IconGitSCM />
		</button>
	);
});

/** 仅挂载于 Git 视图时订阅 Git context，与 explorer/search 重渲解耦。 */
const EditorLeftSidebarGitPane = memo(function EditorLeftSidebarGitPane({
	folders,
	hasShellAndWorkspace,
	workspaceBasename,
	editorSidebarSelectedRel,
	onExplorerOpenFile,
	onExplorerReferenceOpenFile,
	setWorkspacePickerOpen,
}: {
	/** 多根 folder 列表（主项目 + 参考项目；参考项目用于 SCM 分组） */
	folders: YunaFolder[];
	hasShellAndWorkspace: boolean;
	workspaceBasename: string;
	editorSidebarSelectedRel: string;
	onExplorerOpenFile: (rel: string) => void;
	onExplorerReferenceOpenFile: (rel: string, rootKey: string) => void;
	setWorkspacePickerOpen: (v: boolean) => void;
}) {
	const { t } = useAppShellChromeCore();
	const { workspace } = useAppShellWorkspace();
	const { refreshGit, refreshReferenceStatus } = useAppShellGitActions();
	const { gitLines, gitStatusOk, diffLoading } = useAppShellGitMeta();
	const { gitChangedPaths, gitPathStatus, diffPreviews, loadGitDiffPreviews, referenceChangedPaths } =
		useAppShellGitFiles();

	// 参考项目列表（SCM 分组：主项目组 + 逐参考组，对齐 VS Code 多根 SCM 语义）
	const referenceFolders = useMemo(() => folders.filter((f) => f.kind === 'reference'), [folders]);

	// info Git 视图挂载时拉取全部参考根的只读状态（含变更列表；非仓库根自动置空隐藏）
	useEffect(() => {
		if (!hasShellAndWorkspace) {
			return;
		}
		for (const ref of referenceFolders) {
			void refreshReferenceStatus(ref.rootKey);
		}
	}, [hasShellAndWorkspace, referenceFolders, refreshReferenceStatus]);

	const gitUnavailableReason: GitUnavailableReason = gitStatusOk
		? 'none'
		: classifyGitUnavailableReason(gitLines[0]);
	const hasMissingGitPreviews = gitChangedPaths.some((path) => diffPreviews[path] == null);

	useEffect(() => {
		if (
			!hasShellAndWorkspace ||
			!gitStatusOk ||
			gitChangedPaths.length === 0 ||
			diffLoading ||
			!hasMissingGitPreviews
		) {
			return;
		}
		void loadGitDiffPreviews();
	}, [
		hasShellAndWorkspace,
		workspace,
		gitStatusOk,
		gitChangedPaths,
		diffLoading,
		hasMissingGitPreviews,
		loadGitDiffPreviews,
	]);

	/** 参考组行渲染：组头（名称 + 计数）+ 简化变更列表（只读打开，不加载 diff 预览） */
	const renderReferenceGroup = useCallback(
		(ref: YunaFolder) => {
			const paths = referenceChangedPaths[ref.rootKey] ?? [];
			if (paths.length === 0) {
				// info 非仓库或无变更的参考根不占 SCM 空间（对齐 VS Code：非 git 文件夹不出现）
				return null;
			}
			return (
				<div className="ref-scm-ref-group" key={ref.rootKey}>
					<div className="ref-scm-group-head">
						<span className="ref-scm-group-name" title={ref.name}>
							{ref.name}
						</span>
						<span className="ref-scm-group-count">{paths.length}</span>
					</div>
					<div className="ref-editor-sidebar-file-list">
						{paths.map((rel) => {
							const normalizedRel = rel.replace(/\\/g, '/');
							const fileName = normalizedRel.includes('/')
								? normalizedRel.slice(normalizedRel.lastIndexOf('/') + 1)
								: normalizedRel;
							const dir = normalizedRel.includes('/')
								? normalizedRel.slice(0, normalizedRel.lastIndexOf('/'))
								: ref.name;
							return (
								<button
									key={rel}
									type="button"
									className="ref-editor-sidebar-file-row"
									onClick={() => onExplorerReferenceOpenFile(rel, ref.rootKey)}
									title={`${ref.name} • ${normalizedRel}`}
								>
									<span className="ref-editor-sidebar-file-icon" aria-hidden>
										<FileTypeIcon fileName={fileName} isDirectory={false} />
									</span>
									<span className="ref-editor-sidebar-file-main">
										<span className="ref-editor-sidebar-file-name">{fileName}</span>
										<span className="ref-editor-sidebar-file-path">{dir}</span>
									</span>
								</button>
							);
						})}
					</div>
				</div>
			);
		},
		[referenceChangedPaths, onExplorerReferenceOpenFile]
	);

	const hasRefChanges = referenceFolders.some((ref) => (referenceChangedPaths[ref.rootKey] ?? []).length > 0);

	return (
		<>
			<div className="ref-editor-sidebar-section-bar">
				<div className="ref-editor-sidebar-section-title">
					<span className="ref-editor-sidebar-section-name">{t('app.tabGit')}</span>
				</div>
				{hasShellAndWorkspace ? (
					<div className="ref-editor-sidebar-section-actions">
						<button
							type="button"
							className="ref-editor-sidebar-action"
							aria-label={t('app.explorerRefreshAria')}
							title={t('common.refresh')}
							onClick={() => {
								void refreshGit();
								// info 刷新时同步重拉全部参考根的只读状态
								for (const ref of referenceFolders) {
									void refreshReferenceStatus(ref.rootKey);
								}
							}}
						>
							<IconRefresh />
						</button>
					</div>
				) : null}
			</div>
			{!hasShellAndWorkspace ? (
				<div className="ref-editor-sidebar-scroll ref-editor-sidebar-scroll--list">
					<div className="ref-editor-sidebar-file-list">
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
				</div>
			) : (
				<div className="ref-editor-sidebar-scroll ref-editor-sidebar-scroll--list">
					{/* info 主项目 git 异常时不再整体屏蔽：参考组仍独立展示（对齐 VS Code 多根 SCM 聚合语义） */}
					{gitUnavailableReason !== 'none' ? (
						<div className="ref-editor-sidebar-file-list">
							<div className="ref-editor-sidebar-empty">
								<GitUnavailableState t={t} reason={gitUnavailableReason} detail={gitLines[0] ?? ''} />
							</div>
						</div>
					) : gitChangedPaths.length > 0 ? (
						<div className="ref-scm-main-group">
							<div className="ref-scm-group-head">
								<span className="ref-scm-group-name" title={workspace ?? undefined}>
									{workspaceBasename}
								</span>
								<span className="ref-scm-group-count">{gitChangedPaths.length}</span>
							</div>
							<EditorGitScmPathList
								paths={gitChangedPaths}
								gitPathStatus={gitPathStatus}
								workspaceBasename={workspaceBasename}
								editorSidebarSelectedRel={editorSidebarSelectedRel.replace(/\\/g, '/')}
								onExplorerOpenFile={onExplorerOpenFile}
								t={t}
							/>
						</div>
					) : null}
					{/* 参考项目组 × N（有变更才显示） */}
					{referenceFolders.map((ref) => renderReferenceGroup(ref))}
					{/* 全部无变更的空态 */}
					{gitUnavailableReason === 'none' && gitChangedPaths.length === 0 && !hasRefChanges ? (
						<div className="ref-editor-sidebar-file-list">
							<div className="ref-editor-sidebar-empty">
								<p className="ref-editor-sidebar-empty-copy">{t('app.gitNoChanges')}</p>
							</div>
						</div>
					) : null}
				</div>
			)}
		</>
	);
});

/** 仅订阅 Git Files，使资源管理器装饰与左侧栏其它区（search/git tab）在 fullStatus 时解耦 */
const EditorWorkspaceExplorerGate = memo(function EditorWorkspaceExplorerGate({
	shell,
	workspace,
	editorSidebarSelectedRel,
	workspaceExplorerActions,
	onExplorerOpenFile,
}: {
	shell: Shell;
	workspace: string;
	editorSidebarSelectedRel: string;
	workspaceExplorerActions: WorkspaceExplorerActions | null;
	onExplorerOpenFile: (rel: string) => void;
}) {
	const { gitPathStatus } = useAppShellGitFiles();
	const { treeEpoch } = useAppShellGitMeta();
	return (
		<WorkspaceExplorer
			key={workspace}
			shell={shell}
			pathStatus={gitPathStatus}
			selectedRel={editorSidebarSelectedRel}
			treeEpoch={treeEpoch}
			onOpenFile={onExplorerOpenFile}
			directoryIconMode="hidden"
			indentBase={0}
			indentStep={8}
			explorerActions={workspaceExplorerActions}
		/>
	);
});

interface EditorLeftSidebarProps {
	shell: Shell | undefined;
	workspace: string | null;
	workspaceBasename: string;
	ipcOk: string;
	editorLeftSidebarView: 'explorer' | 'search' | 'git';
	setEditorLeftSidebarView: (v: 'explorer' | 'search' | 'git') => void;
	editorExplorerCollapsed: boolean;
	toggleEditorExplorerCollapsed: () => void;
	editorSidebarWorkspaceLabel: string;
	editorSidebarSelectedRel: string;
	editorExplorerScrollRef: RefObject<HTMLDivElement | null>;
	workspaceExplorerActions: WorkspaceExplorerActions | null;
	editorSidebarSearchQuery: string;
	setEditorSidebarSearchQuery: (q: string) => void;
	normalizedEditorSidebarSearchQuery: string;
	editorSidebarSearchResults: SearchResult[];
	editorSidebarSearchInputRef: RefObject<HTMLInputElement | null>;
	fileMenuNewFile: () => void;
	revealWorkspaceInOs: (path: string) => void;
	onExplorerOpenFile: (rel: string) => void;
	setWorkspacePickerOpen: (v: boolean) => void;
	openSettingsPage: (nav: SettingsNavId) => void;
	/** 多根 folder 列表（主项目 + 参考项目） */
	folders: YunaFolder[];
	/** 参考项目增删请求进行中（按钮 loading） */
	referenceActionBusy: boolean;
	/** 添加参考项目（toast 由父层统一反馈），返回成功与否 */
	onAddReferenceFolder: (absPath: string) => Promise<boolean>;
	/** 移除参考项目（toast 由父层统一反馈） */
	onRemoveReferenceFolder: (rootKey: string) => Promise<boolean>;
	/** 打开参考项目内文件（编辑器 tab 携带 rootKey） */
	onExplorerReferenceOpenFile: (rel: string, rootKey: string) => void;
	/** 参考项目只读 git 徽标（rootKey → pathStatus；仅驱动树行徽标） */
	referencePathStatus: Record<string, Record<string, { xy: string; label: string }>>;
	/** 参考项目徽标状态刷新（添加/折叠展开时调用） */
	onRefreshReferenceStatus: (rootKey: string) => void;
}

export const EditorLeftSidebar = memo(function EditorLeftSidebar({
	shell,
	workspace,
	workspaceBasename,
	ipcOk,
	editorLeftSidebarView,
	setEditorLeftSidebarView,
	editorExplorerCollapsed,
	toggleEditorExplorerCollapsed,
	editorSidebarWorkspaceLabel,
	editorSidebarSelectedRel,
	editorExplorerScrollRef,
	workspaceExplorerActions,
	editorSidebarSearchQuery,
	setEditorSidebarSearchQuery,
	normalizedEditorSidebarSearchQuery,
	editorSidebarSearchResults,
	editorSidebarSearchInputRef,
	fileMenuNewFile,
	revealWorkspaceInOs,
	onExplorerOpenFile,
	setWorkspacePickerOpen,
	openSettingsPage,
	folders,
	referenceActionBusy,
	onAddReferenceFolder,
	onRemoveReferenceFolder,
	onExplorerReferenceOpenFile,
	referencePathStatus,
	onRefreshReferenceStatus,
}: EditorLeftSidebarProps) {
	const { t } = useI18n();
	const hasShellAndWorkspace = Boolean(shell && workspace);
	const activateGitView = useCallback(() => {
		setEditorLeftSidebarView('git');
	}, [setEditorLeftSidebarView]);

	// 参考项目列表（主项目不在此渲染，主 section 恒在顶部）
	const referenceFolders = useMemo(() => folders.filter((f) => f.kind === 'reference'), [folders]);
	// 参考项目 section 折叠状态（rootKey 集合，默认展开）
	const [collapsedRefKeys, setCollapsedRefKeys] = useState<ReadonlySet<string>>(new Set());
	// 拖拽悬停高亮（仅 Files 类型触发）
	const [dragOver, setDragOver] = useState(false);
	// 添加参考项目弹层选择器请求进行中
	const [pickerBusy, setPickerBusy] = useState(false);

	/** 拖拽悬停：仅当拖入包含文件时显示可投放态 */
	const handleDragOver = useCallback((e: DragEvent<HTMLDivElement>) => {
		if (!Array.from(e.dataTransfer.types).includes('Files')) {
			return;
		}
		e.preventDefault();
		setDragOver(true);
	}, []);

	/** 拖离/放下后清除高亮 */
	const handleDragLeave = useCallback(() => {
		setDragOver(false);
	}, []);

	/** 放下：取首个文件的真实路径（目录校验由主进程完成），交由父层添加并反馈 */
	const handleDrop = useCallback(
		async (e: DragEvent<HTMLDivElement>) => {
			e.preventDefault();
			setDragOver(false);
			const file = e.dataTransfer.files?.[0];
			if (!file || !shell) {
				return;
			}
			const absPath = shell.getPathForFile?.(file) ?? null;
			if (!absPath) {
				return;
			}
			await onAddReferenceFolder(absPath);
		},
		[shell, onAddReferenceFolder]
	);

	/** "+" 按钮：原生目录选择 → 添加为参考项目 */
	const handlePickReferenceFolder = useCallback(async () => {
		if (!shell || pickerBusy || referenceActionBusy) {
			return;
		}
		setPickerBusy(true);
		try {
			const r = (await shell.invoke('workspace:pickFolder')) as {
				ok?: boolean;
				canceled?: boolean;
				path?: string;
			};
			if (r?.ok && r.path) {
				await onAddReferenceFolder(r.path);
			}
		} finally {
			setPickerBusy(false);
		}
	}, [shell, pickerBusy, referenceActionBusy, onAddReferenceFolder]);

	/** 切换参考项目 section 折叠 */
	const toggleRefCollapsed = useCallback((rootKey: string) => {
		setCollapsedRefKeys((prev) => {
			const next = new Set(prev);
			if (next.has(rootKey)) {
				next.delete(rootKey);
			} else {
				next.add(rootKey);
			}
			return next;
		});
	}, []);

	return (
		<div className="ref-left-editor-nest">
			<div className="ref-editor-activity-bar" aria-label={t('app.rightSidebarViews')}>
				<button
					type="button"
					className={`ref-editor-sidebar-tab ${editorLeftSidebarView === 'explorer' ? 'is-active' : ''}`}
					title={t('app.tabExplorer')}
					aria-label={t('app.tabExplorer')}
					aria-pressed={editorLeftSidebarView === 'explorer'}
					onClick={() => setEditorLeftSidebarView('explorer')}
				>
					<IconExplorer />
				</button>
				<button
					type="button"
					className={`ref-editor-sidebar-tab ${editorLeftSidebarView === 'search' ? 'is-active' : ''}`}
					title={t('app.tabSearch')}
					aria-label={t('app.tabSearch')}
					aria-pressed={editorLeftSidebarView === 'search'}
					onClick={() => setEditorLeftSidebarView('search')}
				>
					<IconSearch />
				</button>
				<EditorGitTabButton
					isActive={editorLeftSidebarView === 'git'}
					onActivate={activateGitView}
				/>
				<div className="ref-editor-activity-spacer" aria-hidden />
				<button
					type="button"
					className="ref-editor-sidebar-tab"
					title={t('settings.nav.plugins')}
					aria-label={t('settings.nav.plugins')}
					onClick={() => openSettingsPage('plugins')}
				>
					<IconPlugin />
				</button>
				<button
					type="button"
					className="ref-editor-sidebar-tab"
					title={t('app.openWorkspace')}
					aria-label={t('app.openWorkspace')}
					onClick={() => setWorkspacePickerOpen(true)}
				>
					<IconChevron />
				</button>
			</div>

			<div className="ref-editor-sidebar-pane">
				{editorLeftSidebarView === 'explorer' ? (
					<>
						<div className="ref-editor-sidebar-section-bar">
							<button
								type="button"
								className="ref-editor-sidebar-section-toggle"
								onClick={(event) => {
									event.currentTarget.blur();
									toggleEditorExplorerCollapsed();
								}}
								aria-expanded={!editorExplorerCollapsed}
							>
								<div className="ref-editor-sidebar-section-title">
									<IconChevron className="ref-editor-sidebar-section-chevron" />
									<span className="ref-editor-sidebar-section-name">{editorSidebarWorkspaceLabel}</span>
								</div>
							</button>
							{hasShellAndWorkspace ? (
								<div className="ref-editor-sidebar-section-actions">
									<button
										type="button"
										className="ref-editor-sidebar-action"
										title={t('app.fileMenu.newFile')}
										aria-label={t('app.fileMenu.newFile')}
										onClick={fileMenuNewFile}
									>
										<IconNewFile />
									</button>
									<button
										type="button"
										className="ref-editor-sidebar-action"
										title={t('app.addReferenceFolderTitle')}
										aria-label={t('app.addReferenceFolderTitle')}
										disabled={referenceActionBusy || pickerBusy}
										onClick={() => {
											void handlePickReferenceFolder();
										}}
									>
										<IconNewFolder />
									</button>
									<button
										type="button"
										className="ref-editor-sidebar-action"
										title={t('app.openWorkspace')}
										aria-label={t('app.openWorkspace')}
										onClick={() => setWorkspacePickerOpen(true)}
									>
										<IconChevron />
									</button>
									<EditorExplorerGitRefreshButton />
									<button
										type="button"
										className="ref-editor-sidebar-action"
										title={t('app.workspaceMenuOpenInExplorer')}
										aria-label={t('app.workspaceMenuOpenInExplorer')}
										onClick={() => revealWorkspaceInOs(workspace!)}
									>
										<IconArrowUpRight />
									</button>
								</div>
							) : null}
						</div>
						<div
							ref={editorExplorerScrollRef}
							className={`ref-editor-sidebar-scroll ref-editor-sidebar-scroll--explorer ${
								editorExplorerCollapsed ? 'is-collapsed' : ''
							} ${dragOver ? 'is-drag-over' : ''}`}
							onDragOver={handleDragOver}
							onDragLeave={handleDragLeave}
							onDrop={(e) => {
								void handleDrop(e);
							}}
						>
							{hasShellAndWorkspace ? (
								<>
									<EditorWorkspaceExplorerGate
										shell={shell!}
										workspace={workspace!}
										editorSidebarSelectedRel={editorSidebarSelectedRel}
										workspaceExplorerActions={workspaceExplorerActions}
										onExplorerOpenFile={onExplorerOpenFile}
									/>
									{referenceFolders.map((ref) => {
										const refCollapsed = collapsedRefKeys.has(ref.rootKey);
										return (
											<div className="ref-reference-section" key={ref.rootKey}>
												<div className="ref-reference-section-bar">
													<button
														type="button"
														className="ref-reference-section-toggle"
														onClick={() => {
															toggleRefCollapsed(ref.rootKey);
															// info 展开时刷新只读徽标（懒加载，避免无谓轮询）
															if (collapsedRefKeys.has(ref.rootKey)) {
																onRefreshReferenceStatus(ref.rootKey);
															}
														}}
														aria-expanded={!refCollapsed}
													>
														<IconChevron className={`ref-editor-sidebar-section-chevron ${refCollapsed ? 'is-collapsed' : ''}`} />
														<span className="ref-reference-section-name">{ref.name}</span>
													</button>
													<span className="ref-reference-badge">{t('app.referenceBadge')}</span>
													<button
														type="button"
														className="ref-reference-remove"
														title={t('app.referenceRemoveTitle')}
														aria-label={t('app.referenceRemoveTitle')}
														disabled={referenceActionBusy}
														onClick={() => {
															void onRemoveReferenceFolder(ref.rootKey);
														}}
													>
														×
													</button>
												</div>
												{!refCollapsed ? (
													<WorkspaceExplorer
														shell={shell!}
														pathStatus={referencePathStatus[ref.rootKey] ?? {}}
														selectedRel=""
														treeEpoch={0}
														onOpenFile={(rel) => onExplorerReferenceOpenFile(rel, ref.rootKey)}
														directoryIconMode="hidden"
														indentBase={0}
														indentStep={8}
														rootKey={ref.rootKey}
													/>
												) : null}
											</div>
										);
									})}
									{dragOver ? (
										<div className="ref-reference-drop-hint">{t('app.dropToAddReference')}</div>
									) : null}
								</>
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
					</>
				) : null}

				{editorLeftSidebarView === 'search' ? (
					<>
						<div className="ref-editor-sidebar-section-bar">
							<div className="ref-editor-sidebar-section-title">
								<span className="ref-editor-sidebar-section-name">{t('app.tabSearch')}</span>
							</div>
						</div>
						<div className="ref-editor-sidebar-search-field">
							<IconSearch className="ref-editor-sidebar-search-icon" />
							<input
								ref={editorSidebarSearchInputRef}
								type="search"
								value={editorSidebarSearchQuery}
								onChange={(e) => setEditorSidebarSearchQuery(e.target.value)}
								className="ref-editor-sidebar-search-input"
								placeholder={t('app.editorSidebarSearchPlaceholder')}
								aria-label={t('app.tabSearch')}
							/>
						</div>
						<div className="ref-editor-sidebar-scroll ref-editor-sidebar-scroll--list">
							<div className="ref-editor-sidebar-file-list">
								{!hasShellAndWorkspace ? (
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
								) : !normalizedEditorSidebarSearchQuery ? (
									<div className="ref-editor-sidebar-empty">
										<p className="ref-editor-sidebar-empty-copy">{t('app.editorSidebarSearchHint')}</p>
									</div>
								) : editorSidebarSearchResults.length === 0 ? (
									<div className="ref-editor-sidebar-empty">
										<p className="ref-editor-sidebar-empty-copy">{t('app.editorSidebarSearchEmpty')}</p>
									</div>
								) : (
									editorSidebarSearchResults.map((result) => (
										<button
											key={result.rel}
											type="button"
											className={`ref-editor-sidebar-file-row ${editorSidebarSelectedRel === result.rel ? 'is-active' : ''}`}
											onClick={() => onExplorerOpenFile(result.rel)}
											title={result.rel}
										>
											<span className="ref-editor-sidebar-file-icon" aria-hidden>
												<FileTypeIcon fileName={result.fileName} isDirectory={false} />
											</span>
											<span className="ref-editor-sidebar-file-main">
												<span className="ref-editor-sidebar-file-name">{result.fileName}</span>
												<span className="ref-editor-sidebar-file-path">{result.dir || workspaceBasename}</span>
											</span>
										</button>
									))
								)}
							</div>
						</div>
					</>
				) : null}

				{editorLeftSidebarView === 'git' ? (
					<EditorLeftSidebarGitPane
						folders={folders}
						hasShellAndWorkspace={hasShellAndWorkspace}
						workspaceBasename={workspaceBasename}
						editorSidebarSelectedRel={editorSidebarSelectedRel}
						onExplorerOpenFile={onExplorerOpenFile}
						onExplorerReferenceOpenFile={onExplorerReferenceOpenFile}
						setWorkspacePickerOpen={setWorkspacePickerOpen}
					/>
				) : null}
			</div>
		</div>
	);
});
