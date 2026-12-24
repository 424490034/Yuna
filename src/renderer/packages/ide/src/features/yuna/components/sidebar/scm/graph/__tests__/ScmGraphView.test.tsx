/**
 * ScmGraphView 测试：首页渲染、空态、文件展开、工具栏与提交上下文菜单回调。
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../../agent-chat/src/i18n';
import { ScmGraphView, type ScmGraphViewProps } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/graph/ScmGraphView';
import type { GraphShell } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/graph/types';
import type { GraphCommit } from '../../../../../../../../../agent-chat/src/types/scmGraph';

// 虚拟滚动桩：按 count 全量产出虚拟项
jest.mock('@tanstack/react-virtual', () => ({
	useVirtualizer: (options: { count: number }) => ({
		getTotalSize: () => options.count * 24,
		getVirtualItems: () =>
			Array.from({ length: options.count }, (_, index) => ({ index, start: index * 24, size: 24 })),
		measureElement: () => undefined,
		scrollToIndex: jest.fn(),
	}),
}));

/** 提交桩 */
function makeCommit(hash: string, overrides: Partial<GraphCommit> = {}): GraphCommit {
	return {
		hash,
		parents: [],
		author: 'tester',
		date: 0,
		subject: `commit ${hash}`,
		body: '',
		refs: [],
		isHead: false,
		...overrides,
	};
}

/** 默认提交（HEAD 分支 + 标签各一） */
function defaultCommits(): GraphCommit[] {
	return [
		makeCommit('hash-1', { isHead: true, refs: [{ name: 'main', kind: 'branch' }] }),
		makeCommit('hash-2', { refs: [{ name: 'v1.0.0', kind: 'tag' }] }),
	];
}

/** 构造 shell 桩 */
function makeShell(commits: GraphCommit[] = defaultCommits(), mergeBaseResp?: unknown) {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'git:logGraph') {
			return { ok: true, commits };
		}
		if (channel === 'git:logRange') {
			return { ok: true, incoming: [], outgoing: [] };
		}
		if (channel === 'git:showCommit') {
			return { ok: true, files: [{ status: 'M', rel: 'src/a.ts' }] };
		}
		if (channel === 'git:mergeBaseRef') {
			return mergeBaseResp ?? { ok: false, code: 'no-merge-base' };
		}
		return {};
	});
	return { shell: { invoke } as unknown as GraphShell, invoke };
}

/** 构造视图属性 */
function makeProps(shell: GraphShell, overrides: Partial<ScmGraphViewProps> = {}): ScmGraphViewProps {
	return {
		shell,
		rootKey: 'main',
		onCheckoutCommit: jest.fn(),
		onCreateBranch: jest.fn(),
		onCreateTag: jest.fn(),
		onCherryPick: jest.fn(),
		onRevert: jest.fn(),
		onCopy: jest.fn(),
		onCompare: jest.fn(),
		onOpenChanges: jest.fn(),
		onOpenFileChange: jest.fn(),
		onFetchAll: jest.fn(),
		onRefresh: jest.fn(),
		onError: jest.fn(),
		...overrides,
	};
}

/** 渲染视图并等待首屏 */
async function renderView(shell: GraphShell, overrides: Partial<ScmGraphViewProps> = {}) {
	const props = makeProps(shell, overrides);
	const view = render(
		<I18nProvider>
			<ScmGraphView {...props} />
		</I18nProvider>,
	);
	await waitFor(() => expect(view.container.querySelector('.ref-scm-gv-row')).not.toBeNull());
	return { ...view, props };
}

describe('ScmGraphView 基础渲染', () => {
	it('首屏拉取 20 条并渲染主题与引用徽章', async () => {
		const { shell, invoke } = makeShell();
		const { container } = await renderView(shell);

		expect(invoke).toHaveBeenCalledWith('git:logGraph', 20, 0, '', 'main');
		expect(screen.getByText('commit hash-1')).toBeInTheDocument();
		expect(screen.getByText('HEAD')).toBeInTheDocument();
		expect(screen.getByText('main')).toBeInTheDocument();
		expect(container.querySelectorAll('.ref-scm-gv-row')).toHaveLength(2);
	});

	it('无提交时展示空态', async () => {
		const { shell } = makeShell([]);
		render(
			<I18nProvider>
				<ScmGraphView {...makeProps(shell)} />
			</I18nProvider>,
		);

		expect(await screen.findByText('暂无提交历史')).toBeInTheDocument();
	});

	it('点击行展开文件，点击文件回传 hash 与路径', async () => {
		const { shell } = makeShell();
		const { container, props } = await renderView(shell);

		fireEvent.click(container.querySelector('.ref-scm-gv-row') as HTMLElement);
		expect(await screen.findByText('a.ts')).toBeInTheDocument();
		expect(shell.invoke).toHaveBeenCalledWith('git:showCommit', 'hash-1', 'main');

		fireEvent.click(screen.getByText('a.ts'));
		expect(props.onOpenFileChange).toHaveBeenCalledWith('hash-1', 'src/a.ts');
	});
});

describe('ScmGraphView 工具栏', () => {
	it('刷新与抓取全部触发回调，刷新同时重拉首页', async () => {
		const { shell, invoke } = makeShell();
		const { props } = await renderView(shell);

		fireEvent.click(screen.getByRole('button', { name: '刷新' }));
		expect(props.onRefresh).toHaveBeenCalledTimes(1);
		await waitFor(() => expect(invoke.mock.calls.filter((call) => call[0] === 'git:logGraph')).toHaveLength(2));

		fireEvent.click(screen.getByRole('button', { name: '抓取全部' }));
		expect(props.onFetchAll).toHaveBeenCalledTimes(1);
	});

	it('选择引用过滤后隐藏上游开关且不再读取上游差异', async () => {
		const { shell, invoke } = makeShell();
		await renderView(shell);
		expect(screen.getByRole('button', { name: '显示待拉取变更' })).toBeInTheDocument();

		fireEvent.click(screen.getByTitle('按引用过滤画布'));
		fireEvent.click(screen.getByRole('menuitem', { name: 'main' }));

		await waitFor(() =>
			expect(invoke).toHaveBeenCalledWith('git:logGraph', 20, 0, 'main', 'main'),
		);
		expect(screen.queryByRole('button', { name: '显示待拉取变更' })).toBeNull();
		expect(screen.queryByRole('button', { name: '显示待推送变更' })).toBeNull();
	});
});

describe('ScmGraphView 提交上下文菜单', () => {
	it('签出 / 创建分支 / 创建标签 / 拣选 / 还原 / 复制', async () => {
		const { shell } = makeShell();
		const { container, props } = await renderView(shell);
		const row = container.querySelector('.ref-scm-gv-row') as HTMLElement;

		/** 打开行菜单并点击指定项 */
		const clickItem = (name: RegExp) => {
			fireEvent.contextMenu(row);
			fireEvent.click(screen.getByRole('menuitem', { name }));
		};

		clickItem(/签出（已分离）/);
		expect(props.onCheckoutCommit).toHaveBeenCalledWith('hash-1');
		clickItem(/从提交创建分支/);
		expect(props.onCreateBranch).toHaveBeenCalledWith('hash-1');
		clickItem(/创建标签/);
		expect(props.onCreateTag).toHaveBeenCalledWith('hash-1');
		clickItem(/拣选此提交/);
		expect(props.onCherryPick).toHaveBeenCalledWith('hash-1');
		clickItem(/还原此提交/);
		expect(props.onRevert).toHaveBeenCalledWith('hash-1');
		clickItem(/复制提交 ID/);
		expect(props.onCopy).toHaveBeenCalledWith('hash-1');
		clickItem(/复制提交消息/);
		expect(props.onCopy).toHaveBeenCalledWith('commit hash-1');
	});

	it('比较动作回传目标引用', async () => {
		const { shell } = makeShell();
		const { container, props } = await renderView(shell);
		const row = container.querySelector('.ref-scm-gv-row') as HTMLElement;

		fireEvent.contextMenu(row);
		fireEvent.click(screen.getByRole('menuitem', { name: '与远端比较' }));
		expect(props.onCompare).toHaveBeenCalledWith('hash-1', '@{u}');
	});

	it('与合并基点比较：解析合并基成功后以 sha 打开比较', async () => {
		const { shell } = makeShell(defaultCommits(), { ok: true, sha: 'mbase123' });
		const { container, props } = await renderView(shell);
		const row = container.querySelector('.ref-scm-gv-row') as HTMLElement;

		fireEvent.contextMenu(row);
		fireEvent.click(screen.getByRole('menuitem', { name: '与合并基点比较' }));

		await waitFor(() => {
			expect(shell.invoke).toHaveBeenCalledWith('git:mergeBaseRef', { a: 'hash-1', b: '@{u}' }, 'main');
			expect(props.onCompare).toHaveBeenCalledWith('hash-1', 'mbase123');
		});
	});

	it('与合并基点比较：无合并基时提示失败且不打开比较', async () => {
		const { shell } = makeShell(defaultCommits(), { ok: false, code: 'no-merge-base' });
		const { container, props } = await renderView(shell);
		const row = container.querySelector('.ref-scm-gv-row') as HTMLElement;

		fireEvent.contextMenu(row);
		fireEvent.click(screen.getByRole('menuitem', { name: '与合并基点比较' }));

		await waitFor(() => {
			expect(props.onError).toHaveBeenCalledWith('无法计算合并基点（可能没有上游分支）');
			expect(props.onCompare).not.toHaveBeenCalled();
		});
	});
});
