/**
 * SCM 标题动作文案测试：中英文键存在且菜单标签可解析。
 */

import { createTranslate, loadMessagesEn } from '../../../../../../../../../agent-chat/src/i18n';
import { buildScmActionMenuItems, type ScmActionMenuHandlers } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/titleMenu/scmActionMenu';

const zh = createTranslate('zh-CN');
/** 英文翻译函数：语言包按需加载，beforeAll 中就绪 */
let en = createTranslate('zh-CN');

beforeAll(async () => {
	await loadMessagesEn();
	en = createTranslate('en');
});

/** 构造全部动作回调 */
function createHandlers(): ScmActionMenuHandlers {
	return {
		onSync: jest.fn(),
		onSyncRebase: jest.fn(),
		onPullFrom: jest.fn(),
		onPull: jest.fn(),
		onPullRebase: jest.fn(),
		onPush: jest.fn(),
		onPushTo: jest.fn(),
		onForcePush: jest.fn(),
		onClone: jest.fn(),
		onFetch: jest.fn(),
		onMerge: jest.fn(),
		onRebase: jest.fn(),
		onCheckout: jest.fn(),
		onCheckoutBranch: jest.fn(),
		onCheckoutDetached: jest.fn(),
		onCreateBranch: jest.fn(),
		onCreateBranchFrom: jest.fn(),
		onRenameBranch: jest.fn(),
		onDeleteBranch: jest.fn(),
		onDeleteRemoteBranch: jest.fn(),
		onPublishBranch: jest.fn(),
		onAddRemote: jest.fn(),
		onRemoveRemote: jest.fn(),
		onCreateTag: jest.fn(),
		onPushTags: jest.fn(),
		onDeleteTag: jest.fn(),
		onDeleteRemoteTag: jest.fn(),
		onStashChanges: jest.fn(),
		onStashIncludeUntracked: jest.fn(),
		onStashStaged: jest.fn(),
		onViewStashes: jest.fn(),
		onApplyLatestStash: jest.fn(),
		onPopLatestStash: jest.fn(),
		onClearAllStashes: jest.fn(),
		onCreateWorktree: jest.fn(),
		onOpenWorktree: jest.fn(),
		onDeleteWorktree: jest.fn(),
		onCloseRepository: jest.fn(),
		onCloseOtherRepositories: jest.fn(),
		onShowGitOutput: jest.fn(),
	};
}

describe('SCM 标题动作文案', () => {
	it('并行提交与储藏输入依赖的键存在', () => {
		expect(zh('scm.stashMessagePlaceholder')).toBe('储藏信息（可选）');
		expect(en('scm.stashMessagePlaceholder')).toBe('Stash message (optional)');
		expect(zh('scm.action.stashIncludeUntracked')).toBe('储藏（含未跟踪）');
		expect(en('scm.action.stashIncludeUntracked')).toBe('Stash (Include Untracked)');
		expect(zh('scm.action.stashStaged')).toBe('储藏（仅暂存）');
		expect(en('scm.action.stashStaged')).toBe('Stash Staged');
		expect(zh('scm.error.commitMessageRequired')).toBe('请提供提交信息');
		expect(en('scm.error.commitMessageRequired')).toBe('Please provide a commit message');
	});

	it('远端、标签与储藏分组标签可解析', () => {
		const items = buildScmActionMenuItems({
			t: zh,
			viewMenuItems: [],
			allowNoVerifyCommit: true,
			onCommitCommand: jest.fn(),
			onChangesCommand: jest.fn(),
			handlers: createHandlers(),
		});
		const groupLabels = items
			.filter((item) => ['remotesGroup', 'tagsGroup', 'stashGroup', 'worktreesGroup'].includes(item.key))
			.map((item) => item.label);
		expect(groupLabels).toEqual(['远程', '储藏', '标签', '工作树']);
	});
});
