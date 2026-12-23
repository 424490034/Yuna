/**
 * ScmTimelineView 测试：文件头、提交列表渲染、行点击差异、右键菜单与比较弹窗。
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../../agent-chat/src/i18n';
import { ScmTimelineView } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/timeline/ScmTimelineView';
import type { TimelineCommit, TimelineShell } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/timeline/types';

/** 构造提交桩 */
function makeCommit(hash: string, overrides: Partial<TimelineCommit> = {}): TimelineCommit {
	return { hash, author: 'tester', date: '2026-01-01T00:00:00Z', subject: `commit ${hash}`, ...overrides };
}

// EditorThemeModal 挂载要求窗口根容器存在
beforeAll(() => {
	const root = document.createElement('div');
	root.id = 'root';
	document.body.appendChild(root);
});

/** 构造 shell 桩 */
function makeShell(commits: TimelineCommit[] = [makeCommit('abc1234567')]) {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'git:fileHistory') {
			return { ok: true, commits };
		}
		if (channel === 'git:diffRefs') {
			return { ok: true, diff: 'diff --git a/src/a.ts b/src/a.ts' };
		}
		return {};
	});
	return { shell: { invoke } as unknown as TimelineShell, invoke };
}

/** 渲染视图并等待首屏 */
async function renderView(shell: TimelineShell, overrides: Partial<{ onClose: () => void; onOpenCommitDiff: (hash: string, rootKey: string) => void; onError: (message: string) => void }> = {}) {
	const onClose = overrides.onClose ?? jest.fn();
	const onOpenCommitDiff = overrides.onOpenCommitDiff ?? jest.fn();
	const onError = overrides.onError ?? jest.fn();
	const view = render(
		<I18nProvider>
			<ScmTimelineView shell={shell} rootKey="main" rel="src/a.ts" onClose={onClose} onOpenCommitDiff={onOpenCommitDiff} onError={onError} />
		</I18nProvider>,
	);
	await waitFor(() => expect(view.container.querySelector('.ref-scm-gv-row')).not.toBeNull());
	return { ...view, onClose, onOpenCommitDiff, onError };
}

describe('ScmTimelineView 基础渲染', () => {
	it('渲染文件头与提交行（短 ID/主题/作者）', async () => {
		const { shell } = makeShell();
		const { container } = await renderView(shell);

		expect(screen.getByText('a.ts')).toBeInTheDocument();
		expect(screen.getByText('src')).toBeInTheDocument();
		expect(screen.getByText('abc1234')).toBeInTheDocument();
		expect(screen.getByText('commit abc1234567')).toBeInTheDocument();
		expect(container.querySelectorAll('.ref-scm-gv-row')).toHaveLength(1);
	});

	it('拉取中展示 loading，空列表展示空态', async () => {
		let release: () => void = () => {};
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const invoke = jest.fn(async () => {
			await gate;
			return { ok: true, commits: [] };
		});
		const view = render(
			<I18nProvider>
				<ScmTimelineView shell={{ invoke } as unknown as TimelineShell} rootKey="main" rel="src/a.ts" onClose={jest.fn()} onOpenCommitDiff={jest.fn()} onError={jest.fn()} />
			</I18nProvider>,
		);
		expect(screen.getByText('加载中…')).toBeInTheDocument();
		release();
		expect(await screen.findByText('该文件没有提交历史')).toBeInTheDocument();
		view.unmount();
	});

	it('点击提交行打开提交级差异', async () => {
		const { shell } = makeShell();
		const { onOpenCommitDiff } = await renderView(shell, {});

		fireEvent.click(screen.getByText('commit abc1234567'));
		expect(onOpenCommitDiff).toHaveBeenCalledWith('abc1234567', 'main');
	});

	it('关闭按钮触发 onClose', async () => {
		const { shell } = makeShell();
		const { onClose } = await renderView(shell, {});

		fireEvent.click(screen.getByTitle('关闭'));
		expect(onClose).toHaveBeenCalledTimes(1);
	});
});

describe('ScmTimelineView 右键菜单', () => {
	it('右键打开菜单并支持打开差异与复制', async () => {
		const { shell } = makeShell();
		const { container, onOpenCommitDiff } = await renderView(shell);
		const row = container.querySelector('.ref-scm-gv-row') as HTMLElement;

		fireEvent.contextMenu(row);
		expect(screen.getByText('打开提交差异')).toBeInTheDocument();
		expect(screen.getByText('与当前版本比较')).toBeInTheDocument();
		expect(screen.getByText('复制提交 ID')).toBeInTheDocument();
		expect(screen.getByText('复制提交消息')).toBeInTheDocument();

		fireEvent.click(screen.getByText('打开提交差异'));
		expect(onOpenCommitDiff).toHaveBeenCalledWith('abc1234567', 'main');
	});

	it('与当前版本比较拉取 diffRefs 并打开只读弹窗', async () => {
		const { shell, invoke } = makeShell();
		const { container } = await renderView(shell);

		fireEvent.contextMenu(container.querySelector('.ref-scm-gv-row') as HTMLElement);
		fireEvent.click(screen.getByText('与当前版本比较'));

		await waitFor(() =>
			expect(invoke).toHaveBeenCalledWith('git:diffRefs', { base: 'abc1234567', target: 'HEAD', rel: 'src/a.ts' }, 'main'),
		);
		expect(await screen.findByText('diff --git a/src/a.ts b/src/a.ts')).toBeInTheDocument();
	});
});
