/**
 * SCM Graph / Repositories 分节测试 — 标题渲染、默认展开态与折叠切换。
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../../agent-chat/src/i18n';
import type { GraphShell } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/graph/types';
import { ScmGraphSection } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/views/ScmGraphSection';
import { ScmRepositoriesSection } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/views/ScmRepositoriesSection';

// 提交历史视图桩：仅保留挂载标记，避免真实数据请求
jest.mock('../../../../../../../../../agent-chat/src/components/sidebar/scm/graph/ScmGraphView', () => ({
	ScmGraphView: () => <div data-testid="graph-view" />,
}));

// 存储库视图桩：仅保留挂载标记，避免真实工件渲染
jest.mock('../../../../../../../../../agent-chat/src/components/sidebar/scm/repositories/ScmRepositoriesView', () => ({
	ScmRepositoriesView: () => <div data-testid="repos-view" />,
}));

/** shell 桩：所有调用返回成功 */
function makeShell() {
	const invoke = jest.fn(async () => ({ ok: true }));
	return { shell: { invoke } as unknown as GraphShell, invoke };
}

describe('SCM 分节渲染', () => {
	it('Graph 分节默认展开并渲染标题', () => {
		const { shell } = makeShell();
		render(
			<I18nProvider>
				<ScmGraphSection
					shell={shell}
					rootKey="main"
					repos={[{ rootKey: 'main', name: 'yuna' }]}
					active
					onRootKeyChange={jest.fn()}
					refreshGit={jest.fn()}
					onActionError={jest.fn()}
					onActionInfo={jest.fn()}
					onOpenCommitFile={jest.fn()}
				/>
			</I18nProvider>,
		);

		expect(screen.getByText('图表')).toBeInTheDocument();
		expect(screen.getByTestId('graph-view')).toBeInTheDocument();

		fireEvent.click(screen.getByRole('button', { name: /图表/ }));
		expect(screen.queryByTestId('graph-view')).toBeNull();
	});

	it('Repositories 分节默认折叠，展开后渲染内容', async () => {
		const { shell, invoke } = makeShell();
		render(
			<I18nProvider>
				<ScmRepositoriesSection
					shell={shell}
					repos={[{ rootKey: 'main', name: 'yuna', branch: 'main' }]}
					repoInputs={[{ rootKey: 'main', name: 'yuna', isRepo: true }]}
					refreshSignal={0}
					onRefreshStatus={jest.fn()}
					onActionError={jest.fn()}
				/>
			</I18nProvider>,
		);

		expect(screen.getByText('存储库')).toBeInTheDocument();
		expect(screen.queryByTestId('repos-view')).toBeNull();

		fireEvent.click(screen.getByRole('button', { name: /存储库/ }));
		expect(screen.getByTestId('repos-view')).toBeInTheDocument();

		// 展开即触发工件加载
		await waitFor(() => expect(invoke).toHaveBeenCalledWith('git:listBranchesDetailed', 'main'));
	});
});
