/**
 * ScmRepositoriesView 测试：仓库列表、展开、分组顺序、右键菜单回调与空/加载态。
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../../agent-chat/src/i18n';
import { ScmRepositoriesView, type ScmRepositoriesViewProps } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/repositories/ScmRepositoriesView';
import type {
	ScmArtifactGroupId,
	ScmArtifactItem,
	ScmRepositoriesActions,
	ScmRepositoriesByRoot,
	ScmRepositoryArtifactGroup,
} from '../../../../../../../../../agent-chat/src/components/sidebar/scm/repositories/types';

/** 构造工件条目 */
function makeItem(label: string, overrides: Partial<ScmArtifactItem> = {}): ScmArtifactItem {
	return { id: `item:${label}`, label, ...overrides };
}

/** 构造五个固定顺序的分组 */
function makeGroups(
	overrides: Partial<Record<ScmArtifactGroupId, ScmArtifactItem[]>> = {},
): ScmRepositoryArtifactGroup[] {
	return [
		{ id: 'branches', labelKey: 'Branches', items: overrides.branches ?? [] },
		{ id: 'remoteBranches', labelKey: 'Remote Branches', items: overrides.remoteBranches ?? [] },
		{ id: 'tags', labelKey: 'Tags', items: overrides.tags ?? [] },
		{ id: 'stashes', labelKey: 'Stashes', items: overrides.stashes ?? [] },
		{ id: 'worktrees', labelKey: 'Worktrees', items: overrides.worktrees ?? [] },
	];
}

/** 构造完整动作集合 */
function makeActions(overrides: Partial<ScmRepositoriesActions> = {}): ScmRepositoriesActions {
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

/** 构造默认数据 */
function makeByRoot(): ScmRepositoriesByRoot {
	return {
		main: makeGroups({
			branches: [makeItem('main', { current: true, ref: 'main' }), makeItem('dev', { ref: 'dev' })],
			remoteBranches: [makeItem('origin/main', { ref: 'origin/main', description: 'origin' })],
			tags: [makeItem('v1.0.0', { ref: 'v1.0.0', description: 'release' })],
			stashes: [makeItem('stash@{0}', { ref: 'stash@{0}', message: 'wip', description: 'wip' })],
			worktrees: [makeItem('/repo/wt', { ref: 'feature', description: 'feature' })],
		}),
		demo: makeGroups({ branches: [makeItem('dev', { current: true, ref: 'dev' })] }),
	};
}

/** 构造视图属性 */
function makeProps(overrides: Partial<ScmRepositoriesViewProps> = {}): ScmRepositoriesViewProps {
	return {
		repos: [
			{
				rootKey: 'main',
				name: 'yuna',
				branch: 'main',
				sync: { hasUpstream: true, ahead: 2, behind: 1, upstream: 'origin/main' },
				totalChanges: 3,
			},
			{ rootKey: 'demo', name: 'demo', branch: 'dev' },
		],
		byRoot: makeByRoot(),
		loadingByRoot: {},
		actions: makeActions(),
		...overrides,
	};
}

/** 渲染视图并返回容器与属性 */
function renderView(overrides: Partial<ScmRepositoriesViewProps> = {}) {
	const props = makeProps(overrides);
	const view = render(
		<I18nProvider>
			<ScmRepositoriesView {...props} />
		</I18nProvider>,
	);
	return { ...view, props };
}

/** 按文案查找分组内条目 */
function findItem(container: HTMLElement, groupId: ScmArtifactGroupId, text: string): HTMLElement {
	const items = Array.from(container.querySelectorAll<HTMLElement>(`.ref-scmv-repos-item[data-group="${groupId}"]`));
	const target = items.find((item) => item.textContent?.includes(text));
	if (!target) {
		throw new Error(`missing item ${text} in ${groupId}`);
	}
	return target;
}

describe('ScmRepositoriesView 仓库列表', () => {
	it('渲染两个仓库的名称、分支与同步计数', () => {
		const { container } = renderView();
		const names = Array.from(container.querySelectorAll('.ref-scmv-repos-repo-name')).map(
			(node) => node.textContent,
		);

		expect(names).toEqual(['yuna', 'demo']);
		expect(container.querySelectorAll('.ref-scmv-repos-repo')).toHaveLength(2);
		expect(container.querySelector('.ref-scmv-repos-repo-branch')).toHaveTextContent('main');
		expect(container.querySelector('.ref-scmv-repos-sync')).toHaveTextContent('↓1');
		expect(container.querySelector('.ref-scmv-repos-sync')).toHaveTextContent('↑2');
		expect(container.querySelector('.ref-scmv-repos-repo-count')).toHaveTextContent('3');
	});

	it('点击仓库头展开并通知加载，再次点击折叠', () => {
		const onExpandRepo = jest.fn();
		const { container } = renderView({ onExpandRepo });
		const head = container.querySelector('.ref-scmv-repos-repo-head') as HTMLElement;

		expect(container.querySelector('.ref-scmv-repos-body')).toBeNull();
		fireEvent.click(head);
		expect(onExpandRepo).toHaveBeenCalledWith('main');
		expect(container.querySelector('.ref-scmv-repos-body')).not.toBeNull();

		fireEvent.click(head);
		expect(container.querySelector('.ref-scmv-repos-body')).toBeNull();
	});
});

describe('ScmRepositoriesView 工件分组', () => {
	it('展开后按固定顺序渲染五个分组', () => {
		const { container } = renderView();
		fireEvent.click(container.querySelector('.ref-scmv-repos-repo-head') as HTMLElement);
		const groups = Array.from(container.querySelectorAll('.ref-scmv-repos-group'));

		expect(groups.map((group) => group.getAttribute('data-group'))).toEqual([
			'branches',
			'remoteBranches',
			'tags',
			'stashes',
			'worktrees',
		]);
		expect(groups[0]).toHaveTextContent('main');
		expect(groups[2]).toHaveTextContent('v1.0.0');
		expect(groups[3]).toHaveTextContent('wip');
	});

	it('标签分组的新建按钮触发 onCreateTag', () => {
		const onCreateTag = jest.fn();
		const { container } = renderView({ actions: makeActions({ onCreateTag }) });
		fireEvent.click(container.querySelector('.ref-scmv-repos-repo-head') as HTMLElement);
		fireEvent.click(container.querySelector('.ref-scmv-repos-group-action') as HTMLElement);

		expect(onCreateTag).toHaveBeenCalledWith('main');
	});
});

describe('ScmRepositoriesView 条目菜单', () => {
	it('分支条目右键菜单回传删除分支', () => {
		const onDeleteBranch = jest.fn();
		const { container } = renderView({ actions: makeActions({ onDeleteBranch }) });
		fireEvent.click(container.querySelector('.ref-scmv-repos-repo-head') as HTMLElement);
		fireEvent.contextMenu(findItem(container, 'branches', 'dev'));
		fireEvent.click(screen.getByRole('menuitem', { name: /删除分支/ }));

		expect(onDeleteBranch).toHaveBeenCalledWith('main', 'dev');
	});

	it('储藏条目右键菜单回传应用序号', () => {
		const onStashApply = jest.fn();
		const { container } = renderView({ actions: makeActions({ onStashApply }) });
		fireEvent.click(container.querySelector('.ref-scmv-repos-repo-head') as HTMLElement);
		fireEvent.contextMenu(findItem(container, 'stashes', 'stash@{0}'));
		fireEvent.click(screen.getByRole('menuitem', { name: /应用储藏/ }));

		expect(onStashApply).toHaveBeenCalledWith('main', 0);
	});

	it('标签与工作树菜单分别回传删除和打开', () => {
		const onDeleteTag = jest.fn();
		const onOpenWorktree = jest.fn();
		const { container } = renderView({ actions: makeActions({ onDeleteTag, onOpenWorktree }) });
		fireEvent.click(container.querySelector('.ref-scmv-repos-repo-head') as HTMLElement);

		fireEvent.contextMenu(findItem(container, 'tags', 'v1.0.0'));
		fireEvent.click(screen.getByRole('menuitem', { name: /删除标签/ }));
		expect(onDeleteTag).toHaveBeenCalledWith('main', 'v1.0.0');

		fireEvent.contextMenu(findItem(container, 'worktrees', '/repo/wt'));
		fireEvent.click(screen.getByRole('menuitem', { name: /打开工作树/ }));
		expect(onOpenWorktree).toHaveBeenCalledWith('main', '/repo/wt');
	});
});

describe('ScmRepositoriesView 空态与加载态', () => {
	it('无工件时展示空占位', () => {
		const { container } = renderView({ byRoot: { main: [] } });
		fireEvent.click(container.querySelector('.ref-scmv-repos-repo-head') as HTMLElement);

		expect(container.querySelector('.ref-scmv-repos-empty')).toHaveTextContent('—');
		expect(container.querySelector('.ref-scmv-repos-group')).toBeNull();
	});

	it('加载中展示加载文案且不渲染分组', () => {
		const { container } = renderView({ byRoot: {}, loadingByRoot: { main: true } });
		fireEvent.click(container.querySelector('.ref-scmv-repos-repo-head') as HTMLElement);

		expect(container.querySelector('.ref-scmv-repos-loading')).toHaveTextContent('加载中');
		expect(container.querySelector('.ref-scmv-repos-group')).toBeNull();
	});
});
