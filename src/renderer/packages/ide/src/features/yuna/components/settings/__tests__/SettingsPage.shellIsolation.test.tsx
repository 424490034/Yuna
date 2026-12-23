/**
 * SettingsPage.shellIsolation.test — 设置字段变化不重渲染壳层/导航，结构性 props 变化才重组壳层。
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

// 壳层观测：统计内容组件渲染次数与可选 structural 入参
const mockShell = {
	renders: 0,
	threadId: undefined as string | null | undefined,
};

jest.mock('../../../../../../../agent-chat/src/components/settings/SettingsPageContent', () => ({
	SettingsPageContent: (props: { threadId?: string | null }) => {
		mockShell.renders += 1;
		mockShell.threadId = props.threadId;
		return <div data-testid="shell">SHELL</div>;
	},
}));

import { SettingsPage } from '../../../../../../../agent-chat/src/components/settings/SettingsPage';
import { createSettingsPageProps } from './helpers/settingsPagePropsFixture';

describe('SettingsPage 壳层隔离', () => {
	beforeEach(() => {
		mockShell.renders = 0;
		mockShell.threadId = undefined;
	});

	it('设置域字段变化不重渲染壳层内容', () => {
		const base = createSettingsPageProps({ initialNav: 'general' });
		const view = render(<SettingsPage {...base} />);
		expect(screen.getByTestId('shell')).toBeInTheDocument();
		expect(mockShell.renders).toBe(1);

		view.rerender(<SettingsPage {...base} defaultModel="model-b" />);
		expect(mockShell.renders).toBe(1);

		view.rerender(
			<SettingsPage {...base} defaultModel="model-b" startupWindowPreference="agent" />,
		);
		expect(mockShell.renders).toBe(1);
	});

	it('结构性 props 变化才重组壳层内容', () => {
		const base = createSettingsPageProps({ initialNav: 'general' });
		const view = render(<SettingsPage {...base} />);
		expect(mockShell.renders).toBe(1);

		view.rerender(<SettingsPage {...base} threadId="thread-2" />);
		expect(mockShell.renders).toBe(2);
		expect(mockShell.threadId).toBe('thread-2');
	});
});
