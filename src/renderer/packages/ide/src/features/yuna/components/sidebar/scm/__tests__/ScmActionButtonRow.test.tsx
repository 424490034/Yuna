/**
 * ScmActionButtonRow 测试：主按钮类型决定下拉箭头显隐与菜单开关。
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { ScmActionButtonRow, type ScmActionButtonRowProps } from '../../../../../../../../agent-chat/src/components/sidebar/scm/ScmActionButtonRow';

/** 构造动作行属性 */
function makeProps(overrides: Partial<ScmActionButtonRowProps> = {}): ScmActionButtonRowProps {
	return {
		primaryKind: 'commit',
		primaryTitle: '提交更改',
		primaryIcon: 'check',
		primaryDisabled: false,
		commitDisabled: false,
		running: false,
		commitAction: 'commit',
		canAmend: true,
		onPrimary: jest.fn(),
		onCancel: jest.fn(),
		onCommitAction: jest.fn(),
		...overrides,
	};
}

/** 渲染动作行 */
function renderRow(props: ScmActionButtonRowProps) {
	return render(
		<I18nProvider>
			<ScmActionButtonRow {...props} />
		</I18nProvider>,
	);
}

describe('ScmActionButtonRow 下拉箭头', () => {
	it.each<ScmActionButtonRowProps['primaryKind']>(['publish', 'sync', 'continueMerge', 'continueRebase', 'commitDetached'])(
		'%s 主按钮不渲染下拉箭头',
		(kind) => {
			const { container } = renderRow(makeProps({ primaryKind: kind }));

			expect(container.querySelector('.ref-scmv-action-more')).toBeNull();
		},
	);

	it.each<ScmActionButtonRowProps['primaryKind']>(['commit', 'commitPush', 'commitSync'])(
		'%s 主按钮渲染下拉箭头',
		(kind) => {
			const { container } = renderRow(makeProps({ primaryKind: kind }));

			expect(container.querySelector('.ref-scmv-action-more')).not.toBeNull();
		},
	);

	it('提交类主按钮可打开四项提交菜单', () => {
		const { container } = renderRow(makeProps());

		fireEvent.click(container.querySelector('.ref-scmv-action-more') as HTMLElement);

		expect(screen.getByRole('menuitem', { name: /提交更改/ })).toBeInTheDocument();
	});

	it('主按钮类型切换时收起已打开菜单', () => {
		const { container, rerender } = renderRow(makeProps());

		fireEvent.click(container.querySelector('.ref-scmv-action-more') as HTMLElement);
		expect(screen.getByRole('menuitem', { name: /提交更改/ })).toBeInTheDocument();

		rerender(
			<I18nProvider>
				<ScmActionButtonRow {...makeProps({ primaryKind: 'publish' })} />
			</I18nProvider>,
		);

		expect(screen.queryByRole('menuitem', { name: /提交更改/ })).toBeNull();
	});
});
