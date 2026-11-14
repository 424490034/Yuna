import { memo, useMemo } from 'react';
import { ReferenceScmGroup } from './ReferenceScmGroup';
import type { UseReferenceGitActionsResult } from '../../hooks/useReferenceGitActions';
import type { GitSyncSummary } from '../../hooks/useGitIntegration';
import type { ScmViewMode, ScmViewSortKey } from '../../hooks/useScmViewPrefs';
import type { GitPathStatusMap } from '../../explorer/types';
import type { YunaFolder } from '../../utils/workspaceFolders';

/** shell 句柄（非空别名） */
type Shell = NonNullable<Window['yunaShell']>;

/** 参考仓库分组列表 props（多根 SCM：逐参考组，与主项目组同级） */
export interface ScmReferenceGroupsProps {
	shell: Shell | undefined;
	/** 多根 folder 列表（绝对路径查找） */
	folders: YunaFolder[];
	/** 可见参考仓库列表（已过滤隐藏仓库） */
	referenceFolders: YunaFolder[];
	/** 参考根变更列表（rootKey → rels） */
	changedPaths: Record<string, string[]>;
	/** 参考根路径状态（rootKey → pathStatus） */
	pathStatus: Record<string, GitPathStatusMap>;
	/** 参考根是否仓库（rootKey → 布尔） */
	isRepo: Record<string, boolean>;
	/** 参考根领先/落后摘要（rootKey → sync） */
	syncStatus: Record<string, GitSyncSummary>;
	/** 参考组写操作集合 */
	actions: UseReferenceGitActionsResult;
	/** 变更列表视图模式 */
	viewMode: ScmViewMode;
	/** 列表模式排序键 */
	sortKey: ScmViewSortKey;
	/** 是否自动定位活动文件 */
	autoReveal: boolean;
	/** 活动编辑器相对路径 */
	activeRel: string;
	/** 活动编辑器所属 rootKey */
	activeRootKey: string;
	/** 打开参考文件 */
	onOpenFile: (rel: string, rootKey: string) => void;
	/** 打开参考 HEAD diff */
	onOpenChange: (rel: string, rootKey: string) => void;
	/** 打开参考合并编辑器 */
	onOpenMergeEditor: (rel: string, rootKey: string) => void;
	/** 打开参考聚合多文件差异 */
	onOpenMultiDiff: (rels: readonly string[], rootKey: string) => void;
}

/** 参考仓库分组列表：仓库行（折叠头 + 行内操作）+ 行内提交框 + 三分区分组列表 */
export const ScmReferenceGroups = memo(function ScmReferenceGroups({
	shell,
	folders,
	referenceFolders,
	changedPaths,
	pathStatus,
	isRepo,
	syncStatus,
	actions,
	viewMode,
	sortKey,
	autoReveal,
	activeRel,
	activeRootKey,
	onOpenFile,
	onOpenChange,
	onOpenMergeEditor,
	onOpenMultiDiff,
}: ScmReferenceGroupsProps) {
	// 参考组渲染：仓库根无论有无变更均展示（多根 SCM 聚合语义）；非仓库根灰态
	const groups = useMemo(
		() =>
			referenceFolders.map((ref) => (
				<ReferenceScmGroup
					key={ref.rootKey}
					folder={ref}
					shell={shell}
					paths={changedPaths[ref.rootKey] ?? []}
					pathStatus={pathStatus[ref.rootKey] ?? {}}
					isRepo={isRepo[ref.rootKey]}
					busy={actions.busyByRoot[ref.rootKey] === true}
					actions={actions}
					onOpenFile={onOpenFile}
					onOpenChange={onOpenChange}
					onOpenMergeEditor={onOpenMergeEditor}
					copyPath={(rel, rootKey) => {
						const folder = folders.find((f) => f.rootKey === rootKey);
						if (folder) {
							void shell?.invoke('clipboard:writeText', `${folder.absPath}/${rel}`);
						}
					}}
					reveal={(rel, rootKey) => {
						const folder = folders.find((f) => f.rootKey === rootKey);
						if (folder) {
							void shell?.invoke('shell:revealAbsolutePath', `${folder.absPath}/${rel}`);
						}
					}}
					viewMode={viewMode}
					sortKey={sortKey}
					onOpenMultiDiff={(rels, rootKey) => onOpenMultiDiff(rels, rootKey)}
					revealRel={autoReveal && activeRootKey === ref.rootKey ? activeRel : undefined}
					sync={syncStatus[ref.rootKey]}
				/>
			)),
		[
			referenceFolders,
			shell,
			changedPaths,
			pathStatus,
			isRepo,
			actions,
			onOpenFile,
			onOpenChange,
			onOpenMergeEditor,
			folders,
			viewMode,
			sortKey,
			onOpenMultiDiff,
			autoReveal,
			activeRel,
			activeRootKey,
			syncStatus,
		]
	);
	return <>{groups}</>;
});
