/**
 * SCM Graph 分节 — 仓库选择、提交历史视图与提交级写操作接线。
 *
 * 所有写操作经 shell 真实 RPC 执行，成功后刷新 Git 状态；
 * 比较动作打开只读差异弹窗（git:diffRefs）。
 */

import { useMemo, useState } from 'react';
import { Dropdown } from 'antd';
import { useI18n } from '../../../../i18n';
import { getYunaRootPopupContainer } from '../../../../utils/yunaPopupContainer';
import { ScmGraphView } from '../graph/ScmGraphView';
import type { GraphShell } from '../graph/types';
import { ScmNameModal } from './ScmNameModal';
import { ScmRefCompareModal } from './ScmRefCompareModal';
import { ScmSectionShell } from './ScmSectionShell';
import { useScmGraphActions } from './useScmGraphActions';

/** Graph 分节仓库选项 */
export interface ScmGraphRepoOption {
	/** 仓库根标识 */
	rootKey: string;
	/** 展示名 */
	name: string;
}

/** Graph 分节属性 */
export interface ScmGraphSectionProps {
	/** shell 调用入口 */
	shell: GraphShell | undefined;
	/** 当前画布仓库根 */
	rootKey: string;
	/** 可选仓库集合 */
	repos: readonly ScmGraphRepoOption[];
	/** 视图可见 */
	active: boolean;
	/** 变更文件视图模式 */
	historyViewMode?: 'tree' | 'list';
	/** 切换画布仓库 */
	onRootKeyChange(rootKey: string): void;
	/** 刷新 Git 状态 */
	refreshGit(): void | Promise<void>;
	/** 错误提示 */
	onActionError(message: string): void;
	/** 轻提示 */
	onActionInfo(message: string): void;
	/** 打开提交内文件差异 */
	onOpenCommitFile(rel: string, hash: string, rootKey: string): void;
	/** 打开提交级多文件差异（缺省回落到首个文件） */
	onOpenCommitDiff?(hash: string, rootKey: string): void;
}

/** SCM Graph 分节 */
export function ScmGraphSection({
	shell,
	rootKey,
	repos,
	active,
	historyViewMode,
	onRootKeyChange,
	refreshGit,
	onActionError,
	onActionInfo,
	onOpenCommitFile,
	onOpenCommitDiff,
}: ScmGraphSectionProps) {
	const { t } = useI18n();
	// 分节展开态（默认展开）
	const [expanded, setExpanded] = useState(true);
	const actions = useScmGraphActions({
		shell,
		rootKey,
		refreshGit,
		onActionError,
		onActionInfo,
		onOpenCommitFile,
		onOpenCommitDiff,
	});

	// 当前画布仓库（选择项失效时回落首个）
	const activeRepo = useMemo(
		() => repos.find((repo) => repo.rootKey === rootKey) ?? repos[0],
		[repos, rootKey],
	);

	/** 仓库选择菜单项 */
	const repoMenuItems = useMemo(
		() =>
			repos.map((repo) => ({
				key: repo.rootKey,
				label: repo.rootKey === activeRepo?.rootKey ? `✓ ${repo.name}` : repo.name,
			})),
		[repos, activeRepo],
	);

	// 标题行仓库选择器
	const repoPicker = activeRepo ? (
		<Dropdown
			trigger={['click']}
			getPopupContainer={getYunaRootPopupContainer}
			menu={{
				items: repoMenuItems,
				onClick: ({ key }) => onRootKeyChange(String(key)),
			}}
		>
			<button type="button" className="ref-scmv-graph-repo" title={t('scm.graphRepoPicker')}>
				{activeRepo.name}
			</button>
		</Dropdown>
	) : null;

	return (
		<>
			<ScmSectionShell
				title={t('scm.title.graph')}
				expanded={expanded}
				onToggle={() => setExpanded((value) => !value)}
				actions={repoPicker}
				bodyClassName="ref-scmv-section-body--graph"
			>
				<ScmGraphView
					shell={shell}
					rootKey={rootKey}
					active={active}
					historyViewMode={historyViewMode}
					{...actions.handlers}
				/>
			</ScmSectionShell>
			<ScmNameModal
				open={actions.branchTarget !== null}
				title={t('scm.createBranchFrom')}
				namePlaceholder={t('scm.newBranchPlaceholder')}
				okText={t('scm.commit')}
				busy={actions.busy}
				onCancel={actions.cancelBranch}
				onSubmit={actions.submitBranch}
			/>
			<ScmNameModal
				open={actions.tagTarget !== null}
				title={t('scm.graph.createTag')}
				namePlaceholder={t('scm.tagNamePlaceholder')}
				withMessage
				messagePlaceholder={t('scm.tagMessagePlaceholder')}
				busy={actions.busy}
				onCancel={actions.cancelTag}
				onSubmit={actions.submitTag}
			/>
			<ScmRefCompareModal
				shell={shell}
				target={actions.compareTarget}
				onClose={actions.closeCompare}
			/>
		</>
	);
}
