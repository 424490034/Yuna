/**
 * ScmGraphView 保活挂载重拉测试 — active false→true（视图重新可见）时重拉首页，
 * 隐藏期间不重复请求；与重新挂载同语义（保活修复提交画布陈旧）。
 * 首页并行拉取 git:logGraph + git:logRange（上游差异并入图行），断言按 channel 过滤计数。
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

/** shell 桩：git:logGraph 返回单条提交首屏，git:logRange 返回空上游差异 */
function makeShell() {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'git:logGraph') {
			return { ok: true, commits: [makeCommit('hash-1')] };
		}
		if (channel === 'git:logRange') {
			return { ok: true, incoming: [], outgoing: [] };
		}
		return {};
	});
	return { shell: { invoke } as unknown as Shell, invoke };
}

/** 仅统计 git:logGraph 调用（首页并行 logRange 不计入断言口径） */
function logGraphCalls(invoke: jest.Mock): unknown[][] {
	return invoke.mock.calls.filter((c) => c[0] === 'git:logGraph');
}

describe('ScmGraphView active 重拉', () => {
	it('active=false 切回 true：重拉首页（offset 0）', async () => {
		const { shell, invoke } = makeShell();
		const { rerender } = render(
			<I18nProvider>
				<ScmGraphView shell={shell} rootKey="main" active={true} />
			</I18nProvider>,
		);
		// 挂载即拉首页
		await waitFor(() => expect(logGraphCalls(invoke)).toHaveLength(1));
		expect(logGraphCalls(invoke)[0]).toEqual(['git:logGraph', 20, 0, '', 'main']);

		// 隐藏：不产生新请求
		rerender(
			<I18nProvider>
				<ScmGraphView shell={shell} rootKey="main" active={false} />
			</I18nProvider>,
		);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(logGraphCalls(invoke)).toHaveLength(1);

		// 重新可见：重拉首页
		rerender(
			<I18nProvider>
				<ScmGraphView shell={shell} rootKey="main" active={true} />
			</I18nProvider>,
		);
		await waitFor(() => expect(logGraphCalls(invoke)).toHaveLength(2));
		expect(logGraphCalls(invoke)[1]).toEqual(['git:logGraph', 20, 0, '', 'main']);
	});

	it('active 保持 true 的重渲：不重复拉取', async () => {
		const { shell, invoke } = makeShell();
		const { rerender } = render(
			<I18nProvider>
				<ScmGraphView shell={shell} rootKey="main" active={true} />
			</I18nProvider>,
		);
		await waitFor(() => expect(logGraphCalls(invoke)).toHaveLength(1));

		rerender(
			<I18nProvider>
				<ScmGraphView shell={shell} rootKey="main" active={true} />
			</I18nProvider>,
		);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(logGraphCalls(invoke)).toHaveLength(1);
	});
});
