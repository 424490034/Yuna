/**
 * scmRepositoriesMenu 测试：本地/远端分支菜单顺序与动作接线。
 */

import { createTranslate } from '../../../../../i18n';
import type { ScmRepositoriesActions } from '../types';
import { buildScmArtifactMenuItems, type ScmArtifactMenuContext } from '../scmRepositoriesMenu';

const t = createTranslate('zh-CN');

/** 引用操作扩展动作 */
type RefOpsActions = Partial<ScmRepositoriesActions> & {
	/** 检出远端引用并建立本地跟踪分支 */
	onCheckoutRemoteBranch?(rootKey: string, ref: string): void;
	/** 删除远端分支 */
	onDeleteRemoteBranch?(rootKey: string, remote: string, branch: string): void;
	/** 合并分支到当前分支 */
	onMergeBranch?(rootKey: string, ref: string): void;
	/** 当前分支变基到指定引用 */
	onRebaseBranch?(rootKey: string, ref: string): void;
};
/** 构造动作桩 */
function makeActions(overrides: RefOpsActions = {}) {
	return {
		onCheckout: jest.fn(),
		onCreateBranchFrom: jest.fn(),
		onDeleteBranch: jest.fn(),
		onDeleteTag: jest.fn(),
		onCreateTag: jest.fn(),
		onStashApply: jest.fn(),
		onStashPop: jest.fn(),
		onStashDrop: jest.fn(),
		onOpenWorktree: jest.fn(),
		onDeleteWorktree: jest.fn(),
		onCompare: jest.fn(),
		...overrides,
	};
}

/** 构造菜单上下文 */
function makeContext(
	groupId: ScmArtifactMenuContext['groupId'],
	actions: ScmRepositoriesActions,
	overrides: Partial<ScmArtifactMenuContext['item']> = {},
): ScmArtifactMenuContext {
	return {
		t,
		rootKey: 'main',
		groupId,
		item: { id: 'item:dev', label: 'dev', ref: 'dev', ...overrides },
		actions,
	};
}

describe('scmRepositoriesMenu 本地分支', () => {
	it('按检出、创建、合并、变基、重命名、比较、删除排序', () => {
		const actions = makeActions({
			onMergeBranch: jest.fn(),
			onRebaseBranch: jest.fn(),
			onRenameBranch: jest.fn(),
		});
		const items = buildScmArtifactMenuItems(makeContext('branches', actions));

		expect(items.map((item) => item.key)).toEqual([
			'checkout',
			'createBranchFrom',
			'mergeBranch',
			'rebaseBranch',
			'renameBranch',
			'compare',
			'deleteBranch',
		]);
		expect(items.find((item) => item.key === 'mergeBranch')?.label).toBe(t('scm.action.mergeBranch'));
		expect(items.find((item) => item.key === 'rebaseBranch')?.label).toBe(t('scm.action.rebaseBranch'));
		expect(items.find((item) => item.key === 'renameBranch')?.label).toBe(t('scm.renameBranch'));
	});

	it('重命名回传根标识与引用名且不区分当前分支', () => {
		const onRenameBranch = jest.fn();
		const actions = makeActions({ onRenameBranch });

		const items = buildScmArtifactMenuItems(makeContext('branches', actions));
		items.find((item) => item.key === 'renameBranch')?.onClick?.();
		expect(onRenameBranch).toHaveBeenCalledWith('main', 'dev');

		const currentItems = buildScmArtifactMenuItems(makeContext('branches', actions, { current: true }));
		expect(currentItems.find((item) => item.key === 'renameBranch')?.disabled).toBeFalsy();
		currentItems.find((item) => item.key === 'renameBranch')?.onClick?.();
		expect(onRenameBranch).toHaveBeenCalledWith('main', 'dev');
	});

	it('合并、变基与比较回传根标识与引用名', () => {
		const onMergeBranch = jest.fn();
		const onRebaseBranch = jest.fn();
		const onCompare = jest.fn();
		const actions = { ...makeActions({ onCompare }), onMergeBranch, onRebaseBranch };
		const items = buildScmArtifactMenuItems(makeContext('branches', actions));

		for (const key of ['mergeBranch', 'rebaseBranch', 'compare']) {
			items.find((item) => item.key === key)?.onClick?.();
		}

		expect(onMergeBranch).toHaveBeenCalledWith('main', 'dev');
		expect(onRebaseBranch).toHaveBeenCalledWith('main', 'dev');
		expect(onCompare).toHaveBeenCalledWith('main', 'dev');
	});

	it('缺少合并/变基/重命名动作时不渲染对应菜单项', () => {
		const actions = makeActions();
		const items = buildScmArtifactMenuItems(makeContext('branches', actions));

		expect(items.map((item) => item.key)).toEqual([
			'checkout',
			'createBranchFrom',
			'compare',
			'deleteBranch',
		]);
	});

	it('当前分支禁用检出、合并、变基与删除，保留创建分支、重命名与比较', () => {
		const actions = {
			...makeActions(),
			onMergeBranch: jest.fn(),
			onRebaseBranch: jest.fn(),
			onRenameBranch: jest.fn(),
		};
		const items = buildScmArtifactMenuItems(makeContext('branches', actions, { current: true }));

		for (const key of ['checkout', 'mergeBranch', 'rebaseBranch', 'deleteBranch']) {
			expect(items.find((item) => item.key === key)?.disabled).toBe(true);
		}
		expect(items.find((item) => item.key === 'createBranchFrom')?.disabled).toBeFalsy();
		expect(items.find((item) => item.key === 'renameBranch')?.disabled).toBeFalsy();
		expect(items.find((item) => item.key === 'compare')?.disabled).toBeFalsy();
		expect(items.find((item) => item.key === 'deleteBranch')?.danger).toBe(true);
	});

	it('非当前分支删除可用、标记危险并回传分支名', () => {
		const onDeleteBranch = jest.fn();
		const actions = { ...makeActions({ onDeleteBranch }), onMergeBranch: jest.fn(), onRebaseBranch: jest.fn() };
		const items = buildScmArtifactMenuItems(makeContext('branches', actions));
		const item = items.find((entry) => entry.key === 'deleteBranch');

		item?.onClick?.();
		expect(item?.danger).toBe(true);
		expect(item?.disabled).toBeFalsy();
		expect(onDeleteBranch).toHaveBeenCalledWith('main', 'dev');
	});
});

describe('scmRepositoriesMenu 远端分支', () => {
	/** 构造远端引用全量动作 */
	function makeRemoteActions(overrides: RefOpsActions = {}) {
		return makeActions({
			onCheckoutRemoteBranch: jest.fn(),
			onDeleteRemoteBranch: jest.fn(),
			onMergeBranch: jest.fn(),
			onRebaseBranch: jest.fn(),
			...overrides,
		});
	}

	it('按跟踪检出、分离检出、创建分支、合并、变基、比较、删除远端排序', () => {
		const actions = makeRemoteActions();
		const items = buildScmArtifactMenuItems(
			makeContext('remoteBranches', actions, { ref: 'origin/feature/x', label: 'origin/feature/x' }),
		);

		expect(items.map((item) => item.key)).toEqual([
			'checkoutRemote',
			'checkout',
			'createBranchFrom',
			'mergeBranch',
			'rebaseBranch',
			'compare',
			'deleteRemoteBranch',
		]);
		expect(items.map((item) => item.label)).toEqual([
			t('scm.checkout'),
			t('scm.checkoutCommit'),
			t('scm.createBranchFrom'),
			t('scm.action.mergeBranch'),
			t('scm.action.rebaseBranch'),
			t('scm.compareRef'),
			t('scm.action.deleteRemoteBranch'),
		]);
	});

	it('跟踪检出回传完整远端引用', () => {
		const onCheckoutRemoteBranch = jest.fn();
		const actions = makeRemoteActions({ onCheckoutRemoteBranch });
		const items = buildScmArtifactMenuItems(
			makeContext('remoteBranches', actions, { ref: 'origin/feature/x', label: 'origin/feature/x' }),
		);

		items.find((item) => item.key === 'checkoutRemote')?.onClick?.();
		expect(onCheckoutRemoteBranch).toHaveBeenCalledWith('main', 'origin/feature/x');
	});

	it('分离检出与创建分支保留原有接线', () => {
		const onCheckout = jest.fn();
		const onCreateBranchFrom = jest.fn();
		const actions = makeRemoteActions({ onCheckout, onCreateBranchFrom });
		const items = buildScmArtifactMenuItems(
			makeContext('remoteBranches', actions, { ref: 'origin/dev', label: 'origin/dev' }),
		);

		items.find((item) => item.key === 'checkout')?.onClick?.();
		items.find((item) => item.key === 'createBranchFrom')?.onClick?.();
		expect(onCheckout).toHaveBeenCalledWith('main', 'origin/dev');
		expect(onCreateBranchFrom).toHaveBeenCalledWith('main', 'origin/dev');
	});

	it('合并与变基回传完整远端引用', () => {
		const onMergeBranch = jest.fn();
		const onRebaseBranch = jest.fn();
		const actions = makeRemoteActions({ onMergeBranch, onRebaseBranch });
		const items = buildScmArtifactMenuItems(
			makeContext('remoteBranches', actions, { ref: 'origin/dev', label: 'origin/dev' }),
		);

		for (const key of ['mergeBranch', 'rebaseBranch']) {
			items.find((item) => item.key === key)?.onClick?.();
		}

		expect(onMergeBranch).toHaveBeenCalledWith('main', 'origin/dev');
		expect(onRebaseBranch).toHaveBeenCalledWith('main', 'origin/dev');
	});

	it('删除远端拆分远端名与分支名并标记危险', () => {
		const onDeleteRemoteBranch = jest.fn();
		const actions = makeRemoteActions({ onDeleteRemoteBranch });
		const items = buildScmArtifactMenuItems(
			makeContext('remoteBranches', actions, { ref: 'origin/feature/x', label: 'origin/feature/x' }),
		);
		const item = items.find((entry) => entry.key === 'deleteRemoteBranch');

		item?.onClick?.();
		expect(item?.danger).toBe(true);
		expect(onDeleteRemoteBranch).toHaveBeenCalledWith('main', 'origin', 'feature/x');
	});

	it('缺少远端扩展动作时退化为分离检出、创建分支与比较', () => {
		const actions = makeActions();
		const items = buildScmArtifactMenuItems(
			makeContext('remoteBranches', actions, { ref: 'origin/dev', label: 'origin/dev' }),
		);

		expect(items.map((item) => item.key)).toEqual(['checkout', 'createBranchFrom', 'compare']);
	});
});
