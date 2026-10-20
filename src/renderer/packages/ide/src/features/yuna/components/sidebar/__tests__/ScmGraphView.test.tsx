/**
 * ScmGraphView 保活挂载重拉测试 — active false→true（视图重新可见）时重拉首页，
 * 隐藏期间不重复请求；与重新挂载同语义（保活修复提交画布陈旧）。
 * 虚拟滚动桩：jsdom 无布局尺寸，沿用 ExplorerTree 测试的 useVirtualizer 全量产出桩。
 */

import { render, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../i18n/I18nContext';
import { ScmGraphView } from '../ScmGraphView';

type Shell = NonNullable<Window['yunaShell']>;

// 虚拟滚动桩：按 count 全量产出虚拟项
jest.mock('@tanstack/react-virtual', () => ({
	useVirtualizer: (opts: { count: number }) => ({
		getTotalSize: () => opts.count * 24,
		getVirtualItems: () =>
			Array.from({ length: opts.count }, (_, i) => ({ index: i, start: i * 24, size: 24 })),
		scrollToIndex: jest.fn(),
	}),
}));

// 上游差异分组桩：自身请求 git:logRange，与 active 重拉无关，隔离后仅观测 git:logGraph
jest.mock('../ScmIncomingOutgoing', () => ({
	ScmIncomingOutgoing: () => null,
}));

// 提交内容视图桩：避免经 fileTypeIcons 引入 react-dom/server（jsdom 下产生悬挂句柄）
jest.mock('../ScmCommitContentView', () => ({
	ScmCommitContentView: () => null,
}));

/** 单条提交桩（字段形状与 GraphCommit 一致） */
function makeCommit(hash: string) {
	return {
		hash,
		parents: [] as string[],
		author: 'tester',
		date: 0,
		subject: `commit ${hash}`,
		body: '',
		refs: [],
		isHead: true,
	};
}

/** shell 桩：git:logGraph 返回单条提交首屏 */
function makeShell() {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'git:logGraph') {
			return { ok: true, commits: [makeCommit('hash-1')] };
		}
		return {};
	});
	return { invoke } as unknown as Shell;
}

describe('ScmGraphView active 重拉', () => {
	it('active=false 切回 true：重拉首页（offset 0）', async () => {
		const shell = makeShell();
		const { rerender } = render(
			<I18nProvider>
				<ScmGraphView shell={shell} rootKey="main" active={true} />
			</I18nProvider>,
		);
		// 挂载即拉首页
		await waitFor(() => expect(shell.invoke).toHaveBeenCalledTimes(1));
		expect(shell.invoke).toHaveBeenNthCalledWith(1, 'git:logGraph', 20, 0, '', 'main');

		// 隐藏：不产生新请求
		rerender(
			<I18nProvider>
				<ScmGraphView shell={shell} rootKey="main" active={false} />
			</I18nProvider>,
		);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(shell.invoke).toHaveBeenCalledTimes(1);

		// 重新可见：重拉首页
		rerender(
			<I18nProvider>
				<ScmGraphView shell={shell} rootKey="main" active={true} />
			</I18nProvider>,
		);
		await waitFor(() => expect(shell.invoke).toHaveBeenCalledTimes(2));
		expect(shell.invoke).toHaveBeenNthCalledWith(2, 'git:logGraph', 20, 0, '', 'main');
	});

	it('active 保持 true 的重渲：不重复拉取', async () => {
		const shell = makeShell();
		const { rerender } = render(
			<I18nProvider>
				<ScmGraphView shell={shell} rootKey="main" active={true} />
			</I18nProvider>,
		);
		await waitFor(() => expect(shell.invoke).toHaveBeenCalledTimes(1));

		rerender(
			<I18nProvider>
				<ScmGraphView shell={shell} rootKey="main" active={true} />
			</I18nProvider>,
		);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(shell.invoke).toHaveBeenCalledTimes(1);
	});
});
