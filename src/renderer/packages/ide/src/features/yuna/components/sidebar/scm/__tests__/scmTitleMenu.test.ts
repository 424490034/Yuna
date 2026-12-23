/**
 * scmTitleMenu 测试：标题溢出菜单的动作分组与可选动作裁剪。
 */

import { createTranslate } from '../../../../../../../../agent-chat/src/i18n';
import { buildScmTitleMenuItems } from '../../../../../../../../agent-chat/src/components/sidebar/scm/scmTitleMenu';

const t = createTranslate('zh-CN');

/** 构造菜单基础入参 */
function baseInput(overrides: Partial<Parameters<typeof buildScmTitleMenuItems>[0]> = {}) {
	return {
		t,
		repos: [{ rootKey: 'main', name: 'main' }],
		hiddenRepos: [],
		viewMode: 'tree' as const,
		sortKey: 'path' as const,
		alwaysShowActions: false,
		autoReveal: true,
		onToggleRepo: jest.fn(),
		onViewMode: jest.fn(),
		onSortKey: jest.fn(),
		onToggleAlwaysShowActions: jest.fn(),
		onToggleAutoReveal: jest.fn(),
		...overrides,
	};
}

/** 取菜单项 key 列表 */
function keys(items: ReturnType<typeof buildScmTitleMenuItems>): string[] {
	return items.map((item) => item.key);
}

describe('SCM 标题动作菜单', () => {
	it('提供回调时按分组追加网络、提交与分支储藏动作', () => {
		const onPull = jest.fn();
		const onPush = jest.fn();
		const onFetch = jest.fn();
		const onCheckout = jest.fn();
		const onCommit = jest.fn();
		const onOpenChanges = jest.fn();
		const onOpenBranch = jest.fn();
		const onStash = jest.fn();
		const onShowGitOutput = jest.fn();
		const items = buildScmTitleMenuItems(
			baseInput({ onPull, onPush, onFetch, onCheckout, onCommit, onOpenChanges, onOpenBranch, onStash, onShowGitOutput })
		);

		expect(keys(items).slice(0, 9)).toEqual([
			'pull',
			'push',
			'fetch',
			'checkout',
			'commit',
			'openChanges',
			'openBranch',
			'stash',
			'showGitOutput',
		]);
		expect(items[3]?.separatorBefore).toBe(true);
		expect(items[6]?.separatorBefore).toBe(true);
	});

	it('未提供动作回调时不渲染对应菜单项', () => {
		const items = buildScmTitleMenuItems(baseInput());
		expect(keys(items)).not.toContain('pull');
		expect(keys(items)).not.toContain('commit');
		expect(keys(items)).not.toContain('showGitOutput');
	});
});
