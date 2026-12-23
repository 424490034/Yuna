import { memo, useCallback, useMemo, type RefObject } from 'react';
import { Dropdown } from 'antd';
import { useAppShellChromeCore } from '../shell/appShellContexts';
import type { TFunction } from '../../i18n';
import { ExplorerCodicon, CodiconCode } from '../../explorer/ExplorerCodicon';
import type { ExplorerSortOrder } from '../../explorer/explorerSort';
import { useExplorerSortPrefs, useExplorerSortLexicographic } from '../../explorer/explorerSortPrefs';
import type { ExplorerSortLexicographic } from '../../explorer/fileComparers';
import { getYunaRootPopupContainer } from '../../utils/yunaPopupContainer';
import type { WorkspaceExplorerHandle } from '../../explorer/types';

/** 资源管理器刷新按钮：刷新回调由父层注入（git 徽标 + 主树/参考树全量重拉）。 */
export const EditorExplorerGitRefreshButton = memo(function EditorExplorerGitRefreshButton({ onRefresh }: { onRefresh: () => void }) {
	const { t } = useAppShellChromeCore();
	return (
		<button
			type="button"
			className="ref-editor-sidebar-action"
			aria-label={t('app.explorerRefreshAria')}
			title={t('common.refresh')}
			onClick={onRefresh}
		>
			<ExplorerCodicon code={CodiconCode.refresh} />
		</button>
	);
});

/** 排序模式下拉（六种模式 + 字典序分组；modified 需主进程附带 mtime）。 */
export const EditorExplorerSortMenu = memo(function EditorExplorerSortMenu() {
	const { t } = useAppShellChromeCore();
	// 排序偏好（模块级外部 store + localStore 持久化）
	const { sortOrder, setSortOrder } = useExplorerSortPrefs();
	// 字典序偏好（default/upper/lower/unicode）
	const { lexicographic, setLexicographic } = useExplorerSortLexicographic();
	// 排序模式菜单项（勾选当前生效项）
	const items = useMemo(
		() => [
			{ key: 'default', label: `${sortOrder === 'default' ? '✓ ' : ''}${t('explorer.sortDefault')}` },
			{ key: 'mixed', label: `${sortOrder === 'mixed' ? '✓ ' : ''}${t('explorer.sortMixed')}` },
			{ key: 'filesFirst', label: `${sortOrder === 'filesFirst' ? '✓ ' : ''}${t('explorer.sortFilesFirst')}` },
			{ key: 'foldersNestsFiles', label: `${sortOrder === 'foldersNestsFiles' ? '✓ ' : ''}${t('explorer.sortFoldersNestsFiles')}` },
			{ key: 'type', label: `${sortOrder === 'type' ? '✓ ' : ''}${t('explorer.sortType')}` },
			{
				key: 'modified',
				label: `${sortOrder === 'modified' ? '✓ ' : ''}${t('explorer.sortModified')}`,
			},
			// 字典序分组：四项互斥勾选（写入独立持久化键）
			{
				type: 'group' as const,
				label: t('explorer.sortLexicographicGroup'),
				children: [
					{ key: 'lex:default', label: `${lexicographic === 'default' ? '✓ ' : ''}${t('explorer.sortLexicographicDefault')}` },
					{ key: 'lex:upper', label: `${lexicographic === 'upper' ? '✓ ' : ''}${t('explorer.sortLexicographicUpper')}` },
					{ key: 'lex:lower', label: `${lexicographic === 'lower' ? '✓ ' : ''}${t('explorer.sortLexicographicLower')}` },
					{ key: 'lex:unicode', label: `${lexicographic === 'unicode' ? '✓ ' : ''}${t('explorer.sortLexicographicUnicode')}` },
				],
			},
		],
		[t, sortOrder, lexicographic],
	);
	/** 菜单选择：lex: 前缀写字典序偏好，其余按排序模式切换 */
	const handleClick = useCallback(
		({ key }: { key: string }) => {
			if (key.startsWith('lex:')) {
				setLexicographic(key.slice(4) as ExplorerSortLexicographic);
				return;
			}
			setSortOrder(key as ExplorerSortOrder);
		},
		[setSortOrder, setLexicographic],
	);
	return (
		<Dropdown
			trigger={['click']}
			// info 挂载到窗口根容器：防跨窗口遮挡，且不被侧栏分节条 overflow 裁剪（Modal getContainer 同约定）
			getPopupContainer={getYunaRootPopupContainer}
			menu={{ items, onClick: handleClick }}
		>
			<button
				type="button"
				className="ref-editor-sidebar-action"
				title={t('explorer.sortTitle')}
				aria-label={t('explorer.sortTitle')}
			>
				<ExplorerCodicon code={CodiconCode.sortPrecedence} />
			</button>
		</Dropdown>
	);
});

/** 资源管理器分节栏 props（折叠开关 + 节头工具按钮） */
interface EditorExplorerSectionBarProps {
	t: TFunction;
	hasShellAndWorkspace: boolean;
	/** 主项目失联（节名灰态） */
	mainFolderMissing: boolean;
	/** 分节是否折叠 */
	collapsed: boolean;
	/** 切换折叠 */
	onToggleCollapsed: () => void;
	/** 资源管理器树命令句柄 */
	explorerTreeRef: RefObject<WorkspaceExplorerHandle | null>;
	/** 刷新 git 徽标 + 全量树 */
	onRefreshAll: () => void;
	/** 折叠全部已展开目录 */
	onCollapseAll: () => void;
}

/** 资源管理器分节栏（标题折叠 + 排序/新建/刷新/折叠全部工具按钮） */
export const EditorExplorerSectionBar = memo(function EditorExplorerSectionBar({
	t,
	hasShellAndWorkspace,
	mainFolderMissing,
	collapsed,
	onToggleCollapsed,
	explorerTreeRef,
	onRefreshAll,
	onCollapseAll,
}: EditorExplorerSectionBarProps) {
	return (
		<div className="ref-editor-sidebar-section-bar">
			<button
				type="button"
				className="ref-editor-sidebar-section-toggle"
				onClick={(event) => {
					event.currentTarget.blur();
					onToggleCollapsed();
				}}
				aria-expanded={!collapsed}
			>
				<div className="ref-editor-sidebar-section-title">
					<ExplorerCodicon code={CodiconCode.chevronDown} className="ref-editor-sidebar-section-chevron" />
					<span className={`ref-editor-sidebar-section-name ${mainFolderMissing ? 'is-missing' : ''}`}>
						{t('app.explorerWorkspaceSection')}
					</span>
				</div>
			</button>
			{hasShellAndWorkspace ? (
				<div className="ref-editor-sidebar-section-actions">
					{/* 节头工具按钮与主流编辑器一致：排序 / 新建文件 / 新建文件夹 / 刷新 / 折叠全部 */}
					<EditorExplorerSortMenu />
					<button
						type="button"
						className="ref-editor-sidebar-action"
						title={t('app.fileMenu.newFile')}
						aria-label={t('app.fileMenu.newFile')}
						onClick={() => explorerTreeRef.current?.beginCreate('file')}
					>
						<ExplorerCodicon code={CodiconCode.newFile} />
					</button>
					<button
						type="button"
						className="ref-editor-sidebar-action"
						title={t('explorer.ctx.newFolder')}
						aria-label={t('explorer.ctx.newFolder')}
						onClick={() => explorerTreeRef.current?.beginCreate('dir')}
					>
						<ExplorerCodicon code={CodiconCode.newFolder} />
					</button>
					<EditorExplorerGitRefreshButton onRefresh={onRefreshAll} />
					<button
						type="button"
						className="ref-editor-sidebar-action"
						title={t('explorer.collapseAllTitle')}
						aria-label={t('explorer.collapseAllTitle')}
						onClick={onCollapseAll}
					>
						<ExplorerCodicon code={CodiconCode.collapseAll} />
					</button>
				</div>
			) : null}
		</div>
	);
});
