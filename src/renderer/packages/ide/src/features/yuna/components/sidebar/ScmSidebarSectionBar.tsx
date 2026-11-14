import { memo } from 'react';
import { Dropdown } from 'antd';
import type { TFunction } from '../../i18n';
import { IconRefresh } from '../common/icons';
import { getYunaRootPopupContainer } from '../../utils/yunaPopupContainer';
import type { ScmViewMode, ScmViewSortKey } from '../../hooks/useScmViewPrefs';

/** 源代码管理分节头 props */
export interface ScmSidebarSectionBarProps {
	/** 文案函数 */
	t: TFunction;
	/** shell 与工作区是否就绪 */
	hasShellAndWorkspace: boolean;
	/** 变更面板视图模式 */
	viewMode: ScmViewMode;
	/** 列表模式排序键 */
	sortKey: ScmViewSortKey;
	/** 切换视图模式 */
	onSetViewMode: (mode: ScmViewMode) => void;
	/** 切换排序键 */
	onSetSortKey: (key: ScmViewSortKey) => void;
	/** 刷新主项目与全部参考根状态 */
	onRefresh: () => void;
}

/** 源代码管理分节头：标题 + 树/列表切换 + 排序键 + 刷新 */
export const ScmSidebarSectionBar = memo(function ScmSidebarSectionBar({
	t,
	hasShellAndWorkspace,
	viewMode,
	sortKey,
	onSetViewMode,
	onSetSortKey,
	onRefresh,
}: ScmSidebarSectionBarProps) {
	return (
		<div className="ref-editor-sidebar-section-bar">
			<div className="ref-editor-sidebar-section-title">
				<span className="ref-editor-sidebar-section-name">{t('app.tabGit')}</span>
			</div>
			{hasShellAndWorkspace ? (
				<div className="ref-editor-sidebar-section-actions">
					{/* info 变更面板视图模式切换（树/列表互斥） */}
					<div className="ref-scm-view-toggle" role="group" aria-label={t('scm.viewSort.viewAsTree')}>
						<button
							type="button"
							className={`ref-scm-view-toggle-btn ${viewMode === 'tree' ? 'is-active' : ''}`}
							aria-pressed={viewMode === 'tree'}
							title={t('scm.viewSort.viewAsTree')}
							onClick={() => onSetViewMode('tree')}
						>
							⊞
						</button>
						<button
							type="button"
							className={`ref-scm-view-toggle-btn ${viewMode === 'list' ? 'is-active' : ''}`}
							aria-pressed={viewMode === 'list'}
							title={t('scm.viewSort.viewAsList')}
							onClick={() => onSetViewMode('list')}
						>
							☰
						</button>
					</div>
					{/* info 列表模式排序键子菜单（path/name/status；树模式固定目录优先 + 名称） */}
					<Dropdown
						trigger={['click']}
						// info 挂载到窗口根容器：防跨窗口遮挡，且不被工具条 overflow 裁剪（Modal getContainer 同约定）
						getPopupContainer={getYunaRootPopupContainer}
						menu={{
							items: [
								{ key: 'path', label: t('scm.viewSort.sortByPath') },
								{ key: 'name', label: t('scm.viewSort.sortByName') },
								{ key: 'status', label: t('scm.viewSort.sortByStatus') },
							],
							selectable: true,
							selectedKeys: [sortKey],
							onClick: ({ key }) => onSetSortKey(key as ScmViewSortKey),
						}}
					>
						<button
							type="button"
							className="ref-editor-sidebar-action"
							aria-label={t('scm.viewSort.sortByPath')}
							title={t('scm.viewSort.sortByPath')}
							disabled={viewMode !== 'list'}
						>
							↕
						</button>
					</Dropdown>
					<button
						type="button"
						className="ref-editor-sidebar-action"
						aria-label={t('app.explorerRefreshAria')}
						title={t('common.refresh')}
						onClick={onRefresh}
					>
						<IconRefresh />
					</button>
				</div>
			) : null}
		</div>
	);
});
