/**
 * SCM 标题动作弹窗集合：选择器、重命名、新增远程、创建标签、创建工作树与危险确认。
 */

import { useI18n } from '../../../../i18n';
import { ScmStashMessageModal } from '../ScmStashMessageModal';
import { ScmNameModal } from '../views/ScmNameModal';
import { ScmCloneFlow } from './clone/ScmCloneFlow';
import { ScmTitleConfirmModal } from './ScmTitleConfirmModal';
import { ScmTitleInputModal } from './ScmTitleInputModal';
import { ScmTitlePickerModal } from './ScmTitlePickerModal';
import { ScmTitleRemoteModal } from './ScmTitleRemoteModal';
import { ScmTitleWorktreeModal } from './ScmTitleWorktreeModal';
import type { ScmTitleMenuActionsResult } from './useScmTitleMenuActions';

/** 弹窗集合入参 */
export interface ScmTitleMenuDialogsProps {
	/** 标题动作状态 */
	actions: ScmTitleMenuActionsResult;
}

/** 弹窗集合 */
export function ScmTitleMenuDialogs({ actions }: ScmTitleMenuDialogsProps) {
	const { t } = useI18n();
	return (
		<>
			<ScmTitlePickerModal
				open={actions.picker !== null}
				title={actions.picker?.title ?? ''}
				options={actions.picker?.options ?? []}
				loading={actions.pickerLoading}
				busy={actions.busy}
				onCancel={actions.cancelPicker}
				onSelect={actions.submitPicker}
			/>
			<ScmTitleInputModal
				open={actions.renameTarget !== null}
				title={t('scm.renameBranch')}
				placeholder={t('scm.newBranchPlaceholder')}
				initialValue={actions.renameTarget ?? ''}
				busy={actions.busy}
				onCancel={actions.cancelRename}
				onSubmit={actions.submitRename}
			/>
			<ScmTitleInputModal
				open={actions.branchFromPoint !== null}
				title={t('scm.action.createBranchFrom')}
				placeholder={t('scm.newBranchPlaceholder')}
				initialValue=""
				busy={actions.busy}
				onCancel={actions.cancelBranchName}
				onSubmit={actions.submitBranchName}
			/>
			<ScmTitleRemoteModal
				open={actions.addRemoteOpen}
				busy={actions.busy}
				onCancel={actions.closeAddRemote}
				onSubmit={actions.submitAddRemote}
			/>
			<ScmNameModal
				open={actions.createTagOpen}
				title={t('scm.graph.createTag')}
				namePlaceholder={t('scm.tagNamePlaceholder')}
				withMessage
				messagePlaceholder={t('scm.tagMessagePlaceholder')}
				okText={t('scm.confirmOk')}
				busy={actions.busy}
				onCancel={actions.closeCreateTag}
				onSubmit={actions.submitCreateTag}
			/>
			<ScmTitleWorktreeModal
				open={actions.createWorktreeOpen}
				busy={actions.busy}
				onCancel={actions.closeCreateWorktree}
				onSubmit={actions.submitCreateWorktree}
			/>
			<ScmStashMessageModal
				open={actions.stashVariant !== null}
				variant={actions.stashVariant ?? 'changes'}
				busy={actions.busy}
				onCancel={actions.closeStash}
				onSubmit={actions.submitStash}
			/>
			<ScmCloneFlow clone={actions.clone} busy={actions.busy} />
			<ScmTitleConfirmModal
				open={actions.confirm !== null}
				title={actions.confirm?.title ?? ''}
				body={actions.confirm?.body ?? ''}
				busy={actions.busy}
				onOk={actions.acceptConfirm}
				onCancel={actions.cancelConfirm}
			/>
		</>
	);
}
