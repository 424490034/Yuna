import { useCallback, useState } from 'react';
import { useI18n } from '../../i18n';

function IconChevronSub({ className }: { className?: string }) {
	return (
		<svg className={className} width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
			<path d="M6 4l4 4-4 4V4z" />
		</svg>
	);
}

function IconCloseX({ className }: { className?: string }) {
	return (
		<svg className={className} width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
			<path d="M8 8.707l3.646 3.647.708-.708L8.707 8l3.647-3.646-.708-.708L8 7.293 4.354 3.646l-.708.708L7.293 8l-3.647 3.646.708.708L8 8.707z" />
		</svg>
	);
}

export type MenubarFileMenuProps = {
	onClose: () => void;
	isDesktopShell: boolean;
	hasWorkspace: boolean;
	folderRecents: string[];
	/** 最近打开统一条目（MRU 序，目录与 .yuna-workspace 文件混排） */
	recentEntries: Array<{ path: string; kind: 'folder' | 'workspace' }>;
	/** 当前打开的工作区主项目路径（命中时条目打点标记） */
	currentWorkspace: string | null;
	canSave: boolean;
	canEditorClose: boolean;
	canCloseFolder: boolean;
	shortcutSave: string;
	onNewFile: () => void;
	onNewWindow: () => void;
	onNewEditorWindow: () => void;
	onOpenFile: () => void;
	onOpenFolder: () => void;
	onOpenRecentPath: (absPath: string) => void;
	onRemoveRecent: (absPath: string) => void;
	onClearRecents: () => void;
	onSave: () => void;
	onSaveAs: () => void;
	onRevert: () => void;
	onCloseEditor: () => void;
	onCloseFolder: () => void;
	onQuit: () => void;
};

/** 菜单内最近条目最大展示数（对齐 VS Code MAX_MENU_RECENT_ENTRIES） */
const MAX_MENU_RECENT_ENTRIES = 10;

/** 路径拆为「名称 + 父路径」（对齐 VS Code splitRecentLabel 的 Quick Pick 展示语义） */
function splitRecentPath(p: string): { name: string; parent: string } {
	const norm = p.replace(/\\/g, '/');
	const idx = norm.lastIndexOf('/');
	if (idx <= 0) {
		return { name: p, parent: '' };
	}
	// info Windows 盘根（如 D:/foo）保留盘符到父路径
	const isDriveRoot = idx === 2;
	return {
		name: norm.slice(idx + 1) || p,
		parent: isDriveRoot ? norm.slice(0, 3) : norm.slice(0, idx),
	};
}

/** 工作区文件条目展示名：去 .yuna-workspace 后缀（对齐 VS Code getWorkspaceLabel） */
function workspaceDisplayName(p: string): string {
	const base = p.replace(/\\/g, '/').split('/').pop() ?? p;
	return base.replace(/\.yuna-workspace$/i, '');
}

export function MenubarFileMenu({
	onClose,
	isDesktopShell,
	hasWorkspace,
	folderRecents,
	recentEntries,
	currentWorkspace,
	canSave,
	canEditorClose,
	canCloseFolder,
	shortcutSave,
	onNewFile,
	onNewWindow,
	onNewEditorWindow,
	onOpenFile,
	onOpenFolder,
	onOpenRecentPath,
	onRemoveRecent,
	onClearRecents,
	onSave,
	onSaveAs,
	onRevert,
	onCloseEditor,
	onCloseFolder,
	onQuit,
}: MenubarFileMenuProps) {
	const { t } = useI18n();
	const [recentOpen, setRecentOpen] = useState(false);

	const needWs = !isDesktopShell || !hasWorkspace;

	/** 关闭整个菜单（先收子菜单再回调外层关闭） */
	const closeAll = useCallback(() => {
		setRecentOpen(false);
		onClose();
	}, [onClose]);

	/** 统一条目列表：优先消费 recents（MRU 序混排），兜底回落 folderRecents（旧数据源） */
	const items = (
		recentEntries.length > 0
			? recentEntries
			: folderRecents.map((p) => ({ path: p, kind: 'folder' as const }))
	).slice(0, MAX_MENU_RECENT_ENTRIES);

	/** 当前工作区路径归一化（Windows 大小写 + 反斜杠） */
	const normalizedCurrent = currentWorkspace?.replace(/\\/g, '/').toLowerCase() ?? null;

	return (
		<div className="ref-menu-dropdown ref-menu-dropdown--with-submenu" role="menu" aria-label={t('app.fileMenu.aria')}>
			<button
				type="button"
				role="menuitem"
				className="ref-menu-dropdown-item ref-menu-dropdown-item--row"
				disabled={needWs}
				onClick={() => {
					onNewFile();
					closeAll();
				}}
			>
				<span>{t('app.fileMenu.newFile')}</span>
			</button>
			<button
				type="button"
				role="menuitem"
				className="ref-menu-dropdown-item ref-menu-dropdown-item--row"
				disabled={!isDesktopShell}
				onClick={() => {
					onNewWindow();
					closeAll();
				}}
			>
				<span>{t('app.fileMenu.newWindow')}</span>
			</button>
			<button
				type="button"
				role="menuitem"
				className="ref-menu-dropdown-item ref-menu-dropdown-item--row"
				disabled={!isDesktopShell}
				onClick={() => {
					onNewEditorWindow();
					closeAll();
				}}
			>
				<span>{t('app.fileMenu.newEditorWindow')}</span>
			</button>
			<div className="ref-menu-dropdown-sep" role="separator" />
			<button
				type="button"
				role="menuitem"
				className="ref-menu-dropdown-item ref-menu-dropdown-item--row"
				disabled={needWs}
				onClick={() => {
					onOpenFile();
					closeAll();
				}}
			>
				<span>{t('app.fileMenu.openFile')}</span>
			</button>
			<button
				type="button"
				role="menuitem"
				className="ref-menu-dropdown-item ref-menu-dropdown-item--row"
				disabled={!isDesktopShell}
				onClick={() => {
					onOpenFolder();
					closeAll();
				}}
			>
				<span>{t('app.fileMenu.openFolder')}</span>
			</button>
			<div
				className="ref-menu-submenu-wrap"
				onMouseEnter={() => setRecentOpen(true)}
				onMouseLeave={() => setRecentOpen(false)}
			>
				<button
					type="button"
					className="ref-menu-dropdown-item ref-menu-dropdown-item--submenu-parent"
					disabled={!isDesktopShell}
					aria-expanded={recentOpen}
					aria-haspopup="menu"
					onFocus={() => setRecentOpen(true)}
				>
					<span>{t('app.fileMenu.openRecent')}</span>
					<IconChevronSub className="ref-menu-submenu-chevron" />
				</button>
				{recentOpen && isDesktopShell ? (
					<div className="ref-menu-submenu" role="menu" aria-label={t('app.fileMenu.openRecent')}>
						{items.length === 0 ? (
							<div className="ref-menu-submenu-empty">{t('app.fileMenu.openRecentEmpty')}</div>
						) : (
							items.map((entry) => {
								const isWs = entry.kind === 'workspace';
								const name = isWs ? workspaceDisplayName(entry.path) : splitRecentPath(entry.path).name;
								const parent = isWs ? splitRecentPath(entry.path).parent : splitRecentPath(entry.path).parent;
								const isCurrent =
									normalizedCurrent !== null &&
									entry.path.replace(/\\/g, '/').toLowerCase() === normalizedCurrent;
								return (
									<div
										key={entry.path}
										className={`ref-menu-recent-item${isCurrent ? ' is-current' : ''}`}
									>
										<button
											type="button"
											role="menuitem"
											className="ref-menu-recent-item-main"
											title={entry.path}
											onClick={() => {
												onOpenRecentPath(entry.path);
												closeAll();
											}}
										>
											<span className="ref-menu-recent-name">
												{name}
												{isWs ? (
													<span className="ref-menu-recent-wsbadge">
														{t('app.workspaceBadge')}
													</span>
												) : null}
												{isCurrent ? <span className="ref-menu-recent-dot" aria-hidden /> : null}
											</span>
											{parent ? (
												<span className="ref-menu-recent-parent">{parent}</span>
											) : null}
										</button>
										<button
											type="button"
											className="ref-menu-recent-remove"
											aria-label={t('app.fileMenu.removeRecent')}
											title={t('app.fileMenu.removeRecent')}
											onClick={(e) => {
												e.stopPropagation();
												onRemoveRecent(entry.path);
											}}
										>
											<IconCloseX />
										</button>
									</div>
								);
							})
						)}
						{items.length > 0 ? (
							<>
								<div className="ref-menu-dropdown-sep" role="separator" />
								<button
									type="button"
									role="menuitem"
									className="ref-menu-dropdown-item ref-menu-recent-clear"
									onClick={() => {
										onClearRecents();
										closeAll();
									}}
								>
									<span>{t('app.fileMenu.clearRecents')}</span>
								</button>
							</>
						) : null}
					</div>
				) : null}
			</div>
			<div className="ref-menu-dropdown-sep" role="separator" />
			<button
				type="button"
				role="menuitem"
				className="ref-menu-dropdown-item ref-menu-dropdown-item--row"
				disabled={!canSave}
				onClick={() => {
					onSave();
					closeAll();
				}}
			>
				<span>{t('app.fileMenu.save')}</span>
				<kbd className="ref-menu-kbd">{shortcutSave}</kbd>
			</button>
			<button
				type="button"
				role="menuitem"
				className="ref-menu-dropdown-item ref-menu-dropdown-item--row"
				disabled={needWs || !canSave}
				onClick={() => {
					onSaveAs();
					closeAll();
				}}
			>
				<span>{t('app.fileMenu.saveAs')}</span>
			</button>
			<button
				type="button"
				role="menuitem"
				className="ref-menu-dropdown-item ref-menu-dropdown-item--row"
				disabled={!canSave}
				onClick={() => {
					onRevert();
					closeAll();
				}}
			>
				<span>{t('app.fileMenu.revertFile')}</span>
			</button>
			<div className="ref-menu-dropdown-sep" role="separator" />
			<button
				type="button"
				role="menuitem"
				className="ref-menu-dropdown-item ref-menu-dropdown-item--row"
				disabled={!canEditorClose}
				onClick={() => {
					onCloseEditor();
					closeAll();
				}}
			>
				<span>{t('app.fileMenu.closeEditor')}</span>
			</button>
			<button
				type="button"
				role="menuitem"
				className="ref-menu-dropdown-item ref-menu-dropdown-item--row"
				disabled={!canCloseFolder}
				onClick={() => {
					onCloseFolder();
					closeAll();
				}}
			>
				<span>{t('app.fileMenu.closeFolder')}</span>
			</button>
			<div className="ref-menu-dropdown-sep" role="separator" />
			<button
				type="button"
				role="menuitem"
				className="ref-menu-dropdown-item ref-menu-dropdown-item--row"
				disabled={!isDesktopShell}
				onClick={() => {
					onQuit();
					closeAll();
				}}
			>
				<span>{t('app.fileMenu.quit')}</span>
			</button>
		</div>
	);
}
