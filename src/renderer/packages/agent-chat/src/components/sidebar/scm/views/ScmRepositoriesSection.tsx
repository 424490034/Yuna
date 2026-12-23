/**
 * SCM Repositories 分节 — 多仓库工件视图与仓库/引用级操作接线。
 *
 * 工件经 useScmRepositoriesData 延迟加载；操作成功后刷新工件与 Git 状态。
 */

import { useState } from 'react';
import { useI18n } from '../../../../i18n';
import { ScmGroupModals } from '../ScmGroupModals';
import { ScmRepositoriesView } from '../repositories/ScmRepositoriesView';
import type { ScmRepositoriesRepoInput, ScmRepositoriesRepoView } from '../repositories/types';
import type { GraphShell } from '../graph/types';
import { ScmDiffTextModal } from '../compare/ScmDiffTextModal';
import { ScmNameModal } from './ScmNameModal';
import { ScmRefCompareModal } from './ScmRefCompareModal';
import { ScmSectionShell } from './ScmSectionShell';
import { useScmRepositoriesActions } from './useScmRepositoriesActions';

/** Repositories 分节属性 */
export interface ScmRepositoriesSectionProps {
	/** shell 调用入口 */
	shell: GraphShell | undefined;
	/** 仓库展示模型 */
	repos: readonly ScmRepositoriesRepoView[];
	/** 仓库工件加载入参 */
	repoInputs: readonly ScmRepositoriesRepoInput[];
	/** 工件刷新信号（Git 状态刷新后自增） */
	refreshSignal: number;
	/** 刷新仓库状态（缺省全部） */
	onRefreshStatus(rootKey?: string): void;
	/** 错误提示 */
	onActionError(message: string): void;
}

/** SCM Repositories 分节 */
export function ScmRepositoriesSection({
	shell,
	repos,
	repoInputs,
	refreshSignal,
	onRefreshStatus,
	onActionError,
}: ScmRepositoriesSectionProps) {
	const { t } = useI18n();
	// 分节展开态（默认折叠）
	const [expanded, setExpanded] = useState(false);
	const data = useScmRepositoriesActions({
		shell,
		repoInputs,
		expanded,
		refreshSignal,
		onRefreshStatus,
		onActionError,
	});

	// 标题行刷新按钮
	const refreshButton = (
		<button
			type="button"
			className="ref-scmv-section-refresh"
			title={t('scm.action.refresh')}
			aria-label={t('scm.action.refresh')}
			onClick={data.refreshAll}
		>
			⟳
		</button>
	);

	return (
		<>
			<ScmSectionShell
				title={t('scm.title.repositories')}
				expanded={expanded}
				onToggle={() => setExpanded((value) => !value)}
				actions={refreshButton}
				bodyClassName="ref-scmv-section-body--repos"
			>
				<ScmRepositoriesView
					repos={repos}
					byRoot={data.byRoot}
					loadingByRoot={data.loadingByRoot}
					errorByRoot={data.errorByRoot}
					actions={data.actions}
					onRefreshRepo={data.refreshRepo}
				/>
			</ScmSectionShell>
			<ScmNameModal
				open={data.branchFrom !== null}
				title={t('scm.createBranchFrom')}
				namePlaceholder={t('scm.newBranchPlaceholder')}
				okText={t('scm.commit')}
				busy={data.busy}
				onCancel={data.cancelBranch}
				onSubmit={data.submitBranch}
			/>
			<ScmNameModal
				open={data.renameTarget !== null}
				title={t('scm.renameBranch')}
				namePlaceholder={t('scm.newBranchPlaceholder')}
				initialName={data.renameTarget?.oldName ?? ''}
				okText={t('scm.confirmOk')}
				busy={data.busy}
				onCancel={data.cancelRename}
				onSubmit={({ name }) => data.submitRename(name)}
			/>
			<ScmNameModal
				open={data.tagRootKey !== null}
				title={t('scm.graph.createTag')}
				namePlaceholder={t('scm.tagNamePlaceholder')}
				withMessage
				messagePlaceholder={t('scm.tagMessagePlaceholder')}
				busy={data.busy}
				onCancel={data.cancelTag}
				onSubmit={data.submitTag}
			/>
			<ScmGroupModals
				danger={{
					open: data.confirm !== null,
					title: data.confirm?.title ?? '',
					body: data.confirm?.body ?? '',
					busy: data.confirmBusy,
					onOk: data.confirmOk,
					onCancel: data.cancelConfirm,
				}}
			/>
			<ScmRefCompareModal
				shell={shell}
				target={data.compareTarget}
				onClose={data.closeCompare}
			/>
			<ScmDiffTextModal {...data.stashViewModal} onClose={data.closeStashView} />
		</>
	);
}
