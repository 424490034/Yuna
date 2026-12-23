/**
 * scmActionMenu 测试：头部动作顺序、分组子菜单顺序与可选分组裁剪。
 */

import { createTranslate } from '../../../../../../../../../agent-chat/src/i18n';
import type { ScmMenuItem } from '../../../../../../../../../agent-chat/src/components/sidebar/ScmContextMenu';
import { buildScmActionMenuItems, type ScmActionMenuHandlers } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/titleMenu/scmActionMenu';

const t = createTranslate('zh-CN');

/** 构造全部动作回调 */
function createHandlers(overrides: Partial<ScmActionMenuHandlers> = {}): ScmActionMenuHandlers {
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
		...overrides,
	};
}

/** 构造菜单入参 */
function createInput(
	overrides: { handlers?: ScmActionMenuHandlers; showWorktrees?: boolean; referenceRootCount?: number } = {},
) {
	return {
		t,
		viewMenuItems: [{ key: 'viewTree', label: 'tree' }] as ScmMenuItem[],
		allowNoVerifyCommit: true,
		onCommitCommand: jest.fn(),
		onChangesCommand: jest.fn(),
		handlers: overrides.handlers ?? createHandlers(),
		showWorktrees: overrides.showWorktrees,
		referenceRootCount: overrides.referenceRootCount,
	};
}

/** 取 key 列表 */
function keys(items: ScmMenuItem[]): string[] {
	return items.map((item) => item.key);
}

/** 按 key 取子菜单 */
function childrenOf(items: ScmMenuItem[], key: string): ScmMenuItem[] {
	return items.find((item) => item.key === key)?.children ?? [];
}

describe('SCM 标题动作菜单', () => {
	it('头部按拉取、推送、克隆、检出、抓取排序', () => {
		const items = buildScmActionMenuItems(createInput());
		expect(keys(items).slice(0, 5)).toEqual([
			'headerPull',
			'headerPush',
			'headerClone',
			'headerCheckout',
			'headerFetch',
		]);
	});

	it('克隆菜单项文案与回调绑定', () => {
		const handlers = createHandlers();
		const items = buildScmActionMenuItems(createInput({ handlers }));
		const cloneItem = items.find((item) => item.key === 'headerClone');
		expect(cloneItem?.label).toBe('克隆…');
		cloneItem?.onClick?.();
		expect(handlers.onClone).toHaveBeenCalledTimes(1);
	});

	it('分组顺序与折叠项完整', () => {
		const items = buildScmActionMenuItems(createInput());
		expect(keys(items)).toEqual([
			'headerPull',
			'headerPush',
			'headerClone',
			'headerCheckout',
			'headerFetch',
			'viewSort',
			'commitGroup',
			'changesGroup',
			'pullPushGroup',
			'branchGroup',
			'remotesGroup',
			'stashGroup',
			'tagsGroup',
			'worktreesGroup',
			'repositoriesGroup',
			'showGitOutput',
		]);
	});

	it('分支子菜单按合并、变基、检出、分离检出、创建、从起点创建、重命名、删除、删除远程、发布排序', () => {
		const items = buildScmActionMenuItems(createInput());
		expect(keys(childrenOf(items, 'branchGroup'))).toEqual([
			'merge',
			'rebase',
			'checkout',
			'checkoutDetached',
			'create',
			'createFrom',
			'rename',
			'delete',
			'deleteRemote',
			'publish',
		]);
	});

	it('分支子菜单分离检出与从起点创建回调触发', () => {
		const handlers = createHandlers();
		const items = buildScmActionMenuItems(createInput({ handlers }));
		const branchItems = childrenOf(items, 'branchGroup');
		branchItems.find((item) => item.key === 'checkoutDetached')?.onClick?.();
		branchItems.find((item) => item.key === 'createFrom')?.onClick?.();
		expect(handlers.onCheckoutDetached).toHaveBeenCalledTimes(1);
		expect(handlers.onCreateBranchFrom).toHaveBeenCalledTimes(1);
		// 文案走新增 i18n 键
		expect(branchItems.find((item) => item.key === 'checkoutDetached')?.label).toBe('检出（分离 HEAD）…');
		expect(branchItems.find((item) => item.key === 'createFrom')?.label).toBe('从…创建分支…');
	});

	it('远程、标签、储藏与工作树子菜单项完整', () => {
		const items = buildScmActionMenuItems(createInput());
		expect(keys(childrenOf(items, 'remotesGroup'))).toEqual(['addRemote', 'removeRemote']);
		expect(keys(childrenOf(items, 'tagsGroup'))).toEqual(['createTag', 'deleteTag', 'deleteRemoteTag', 'pushTags']);
		expect(keys(childrenOf(items, 'stashGroup'))).toEqual([
			'stash',
			'stashIncludeUntracked',
			'stashStaged',
			'viewStashes',
			'applyLatest',
			'popLatest',
			'clearAll',
		]);
		expect(keys(childrenOf(items, 'worktreesGroup'))).toEqual(['createWorktree', 'openWorktree', 'deleteWorktree']);
	});

	it('储藏子菜单三变体回调分别触发', () => {
		const handlers = createHandlers();
		const items = buildScmActionMenuItems(createInput({ handlers }));
		const stashItems = childrenOf(items, 'stashGroup');
		stashItems[0]?.onClick?.();
		stashItems[1]?.onClick?.();
		stashItems[2]?.onClick?.();
		expect(handlers.onStashChanges).toHaveBeenCalledTimes(1);
		expect(handlers.onStashIncludeUntracked).toHaveBeenCalledTimes(1);
		expect(handlers.onStashStaged).toHaveBeenCalledTimes(1);
	});

	it('清空所有储藏项 danger 标记且回调触发', () => {
		const handlers = createHandlers();
		const items = buildScmActionMenuItems(createInput({ handlers }));
		const clearItem = childrenOf(items, 'stashGroup').find((item) => item.key === 'clearAll');
		expect(clearItem?.danger).toBe(true);
		expect(clearItem?.label).toBe('清空所有储藏…');
		clearItem?.onClick?.();
		expect(handlers.onClearAllStashes).toHaveBeenCalledTimes(1);
	});

	it('拉取推送子菜单按同步、同步变基、从远端拉取、拉取、拉取变基、推送、推送到远端、强制推送、抓取排序', () => {
		const items = buildScmActionMenuItems(createInput());
		expect(keys(childrenOf(items, 'pullPushGroup'))).toEqual([
			'sync',
			'syncRebase',
			'pullFrom',
			'pull',
			'pullRebase',
			'push',
			'pushTo',
			'forcePush',
			'fetch',
		]);
	});

	it('拉取推送子菜单变体回调分别触发', () => {
		const handlers = createHandlers();
		const items = buildScmActionMenuItems(createInput({ handlers }));
		const pullPushItems = childrenOf(items, 'pullPushGroup');
		pullPushItems.forEach((item) => item.onClick?.());
		expect(handlers.onSync).toHaveBeenCalledTimes(1);
		expect(handlers.onSyncRebase).toHaveBeenCalledTimes(1);
		expect(handlers.onPullFrom).toHaveBeenCalledTimes(1);
		expect(handlers.onPull).toHaveBeenCalledTimes(1);
		expect(handlers.onPullRebase).toHaveBeenCalledTimes(1);
		expect(handlers.onPush).toHaveBeenCalledTimes(1);
		expect(handlers.onPushTo).toHaveBeenCalledTimes(1);
		expect(handlers.onForcePush).toHaveBeenCalledTimes(1);
		expect(handlers.onFetch).toHaveBeenCalledTimes(1);
	});

	it('头部动作回调触发对应处理函数', () => {
		const handlers = createHandlers();
		const items = buildScmActionMenuItems(createInput({ handlers }));
		items[0]?.onClick?.();
		items[1]?.onClick?.();
		items[2]?.onClick?.();
		items[3]?.onClick?.();
		items[4]?.onClick?.();
		expect(handlers.onPull).toHaveBeenCalledTimes(1);
		expect(handlers.onPush).toHaveBeenCalledTimes(1);
		expect(handlers.onClone).toHaveBeenCalledTimes(1);
		expect(handlers.onCheckout).toHaveBeenCalledTimes(1);
		expect(handlers.onFetch).toHaveBeenCalledTimes(1);
	});

	it('隐藏工作树时省略对应分组', () => {
		const items = buildScmActionMenuItems(createInput({ showWorktrees: false }));
		expect(keys(items)).not.toContain('worktreesGroup');
		expect(keys(items)).toContain('showGitOutput');
	});

	it('存储库分组位于工作树分组之后且含关闭存储库两项', () => {
		const handlers = createHandlers();
		const items = buildScmActionMenuItems(createInput({ handlers, referenceRootCount: 3 }));
		const groupKeys = keys(items);
		expect(groupKeys.indexOf('repositoriesGroup')).toBeGreaterThan(groupKeys.indexOf('worktreesGroup'));
		expect(groupKeys.indexOf('repositoriesGroup')).toBeLessThan(groupKeys.indexOf('showGitOutput'));
		const repoItems = childrenOf(items, 'repositoriesGroup');
		expect(keys(repoItems)).toEqual(['closeRepository', 'closeOtherRepositories']);
		expect(repoItems.every((item) => !item.disabled)).toBe(true);
		// 文案走既有 i18n 键
		expect(repoItems[0]?.label).toBe('关闭存储库');
		expect(repoItems[1]?.label).toBe('关闭其他存储库');
		// 回调绑定
		repoItems[0]?.onClick?.();
		repoItems[1]?.onClick?.();
		expect(handlers.onCloseRepository).toHaveBeenCalledTimes(1);
		expect(handlers.onCloseOtherRepositories).toHaveBeenCalledTimes(1);
	});

	it('无参考根时关闭存储库两项禁用', () => {
		const items = buildScmActionMenuItems(createInput({ referenceRootCount: 0 }));
		const repoItems = childrenOf(items, 'repositoriesGroup');
		expect(repoItems.map((item) => item.disabled)).toEqual([true, true]);
	});

	it('仅一个参考根时仅关闭其他存储库禁用', () => {
		const items = buildScmActionMenuItems(createInput({ referenceRootCount: 1 }));
		const repoItems = childrenOf(items, 'repositoriesGroup');
		expect(repoItems.map((item) => item.disabled)).toEqual([false, true]);
	});
});
