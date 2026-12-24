/**
 * ScmRefCompareModal 测试：比较弹窗保持无底部按钮并渲染差异内容。
 */

import { render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../../agent-chat/src/i18n';
import type { GraphShell } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/graph/types';
import { ScmRefCompareModal } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/views/ScmRefCompareModal';

/** 窗口根容器（弹窗挂载目标） */
let root: HTMLDivElement;

// 每个用例挂载独立根容器
beforeEach(() => {
	root = document.createElement('div');
	root.id = 'root';
	document.body.appendChild(root);
});

// 用例结束清理根容器
afterEach(() => {
	root.remove();
});

describe('ScmRefCompareModal 弹窗渲染', () => {
	it('渲染差异内容且不出现底部按钮', async () => {
		const invoke = jest.fn(async () => ({ ok: true, diff: '+新增行\n-删除行' }));
		const shell = { invoke } as unknown as GraphShell;

		render(
			<I18nProvider>
				<ScmRefCompareModal
					shell={shell}
					target={{ base: 'main', target: 'feat', rootKey: 'main' }}
					onClose={jest.fn()}
				/>
			</I18nProvider>,
		);

		expect(await screen.findByText('+新增行')).toBeInTheDocument();
		expect(invoke).toHaveBeenCalledWith('git:diffRefs', { base: 'main', target: 'feat' }, 'main');
		expect(screen.queryByRole('button', { name: '取消' })).toBeNull();
		expect(screen.queryByRole('button', { name: '确认' })).toBeNull();
	});
});
