/**
 * ScmCommitMultiDiffView 测试：文件列表加载、选中切换、键盘关闭、空列表与二进制提示。
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../../agent-chat/src/i18n';
import { ScmCommitMultiDiffView } from '../ScmCommitMultiDiffView';
import type { GraphFileChange, GraphShell } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/graph/types';

// diff 渲染桩：直接输出文本，避免测试加载着色器
jest.mock('../../../../editor/ScmMultiDiffFileDiff', () => ({
	MultiDiffFileDiff: ({ diff }: { diff: string }) => <div data-testid="commit-diff">{diff}</div>,
}));

/** 默认变更文件（修改 + 新增） */
const DEFAULT_FILES: GraphFileChange[] = [
	{ status: 'M', rel: 'src/a.ts' },
	{ status: 'A', rel: 'src/b.ts' },
];

/** 构造 shell 桩：返回文件列表与逐文件 diff */
function makeShell(files: GraphFileChange[], binary = false) {
	const invoke = jest.fn(async (channel: string, ...args: unknown[]) => {
		if (channel === 'git:showCommit') {
			return { ok: true, commit: { subject: '示例提交' }, files };
		}
		if (channel === 'git:commitDiff') {
			const rel = String(args[1] ?? '');
			return binary ? { ok: true, diff: '', isBinary: true } : { ok: true, diff: `diff for ${rel}`, isBinary: false };
		}
		return {};
	});
	return { shell: { invoke } as unknown as GraphShell, invoke };
}

/** 渲染提交差异浮层 */
function renderView(shell: GraphShell | undefined, onClose = jest.fn()) {
	return render(
		<I18nProvider>
			<ScmCommitMultiDiffView shell={shell} rootKey="main" hash="abc1234" onClose={onClose} />
		</I18nProvider>,
	);
}

describe('ScmCommitMultiDiffView', () => {
	it('加载文件列表并默认展示首个文件 diff', async () => {
		const { shell, invoke } = makeShell(DEFAULT_FILES);
		renderView(shell);

		expect(await screen.findByText('a.ts')).toBeInTheDocument();
		expect(screen.getByText('b.ts')).toBeInTheDocument();
		expect(screen.getByText('示例提交')).toBeInTheDocument();
		expect(invoke).toHaveBeenCalledWith('git:showCommit', 'abc1234', 'main');
		expect(await screen.findByTestId('commit-diff')).toHaveTextContent('diff for src/a.ts');
	});

	it('点击与键盘切换文件时重新拉取对应 diff', async () => {
		const { shell, invoke } = makeShell(DEFAULT_FILES);
		renderView(shell);
		await screen.findByText('a.ts');
		const view = screen.getByTestId('scm-commit-multidiff-view');

		fireEvent.click(screen.getByText('b.ts'));
		await waitFor(() =>
			expect(invoke).toHaveBeenCalledWith('git:commitDiff', 'abc1234', 'src/b.ts', 'main'),
		);
		expect(await screen.findByTestId('commit-diff')).toHaveTextContent('diff for src/b.ts');

		fireEvent.keyDown(view, { key: 'ArrowUp' });
		await waitFor(() =>
			expect(invoke).toHaveBeenCalledWith('git:commitDiff', 'abc1234', 'src/a.ts', 'main'),
		);
		expect(await screen.findByTestId('commit-diff')).toHaveTextContent('diff for src/a.ts');
	});

	it('Escape 关闭浮层', async () => {
		const { shell } = makeShell(DEFAULT_FILES);
		const onClose = jest.fn();
		renderView(shell, onClose);
		await screen.findByText('a.ts');

		fireEvent.keyDown(screen.getByTestId('scm-commit-multidiff-view'), { key: 'Escape' });
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('提交无变更文件时展示空态', async () => {
		const { shell, invoke } = makeShell([]);
		renderView(shell);

		expect(await screen.findByText('该提交无变更文件')).toBeInTheDocument();
		expect(invoke).not.toHaveBeenCalledWith('git:commitDiff', expect.anything(), expect.anything(), 'main');
	});

	it('二进制文件展示不可预览提示', async () => {
		const { shell } = makeShell(DEFAULT_FILES, true);
		renderView(shell);

		expect(await screen.findByText('a.ts')).toBeInTheDocument();
		expect(await screen.findByText('二进制文件，暂不显示 diff。')).toBeInTheDocument();
	});
});
