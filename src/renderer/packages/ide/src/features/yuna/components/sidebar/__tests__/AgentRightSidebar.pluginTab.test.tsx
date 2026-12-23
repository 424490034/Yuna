/**
 * AgentRightSidebar 插件 tab 面板用例：关闭按钮与左缘宽度拖拽手柄交互。
 */

import { fireEvent, render, screen } from '@testing-library/react';

jest.mock('../../../../../../../agent-chat/src/components/shell/appShellContexts', () => ({
	useAppShellChromeCore: () => ({ t: (key: string) => key, shell: undefined }),
	useAppShellSettings: () => ({ modelPickerItems: [] }),
}));

jest.mock('../../../../../../../agent-chat/src/extensions/usePluginSlotRegistrations', () => ({
	usePluginSlotRegistrations: () => [
		{
			slotId: 'sidebar.right.tab',
			pluginId: 'demo-plugin',
			meta: { title: 'Demo Tab' },
			renderer: () => null,
		},
	],
}));

jest.mock('../../../../../../../agent-chat/src/extensions/PluginSlotOutlet', () => ({
	PluginSlotOutlet: ({ pluginId }: { pluginId?: string }) => (
		<div data-testid="plugin-slot-outlet" data-plugin-id={pluginId} />
	),
}));

// info 侧栏模块静态引入 markdown 渲染链，测试仅覆盖插件 tab 分支，桩替代避免无关 ESM 依赖加载
jest.mock('../../../../../../../agent-chat/src/components/panel/ChatMarkdown', () => ({
	ChatMarkdown: () => null,
}));

// info 桩替代非当前分支子面板，避免其重依赖（import.meta / 图标资源）进入测试模块图
jest.mock('../../../../../../../agent-chat/src/components/sidebar/AgentFilePreviewPanel', () => ({ AgentFilePreviewPanel: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/sidebar/AgentAiChangesPanel', () => ({ AgentAiChangesPanel: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentSessionPanel', () => ({ AgentSessionPanel: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/TeamRoleWorkflowPanel', () => ({ TeamRoleWorkflowPanel: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/asyncJobs/AsyncJobsPanel', () => ({ AsyncJobsPanel: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/sidebar/EditorLeftSidebar', () => ({ EditorLeftSidebarGitPane: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/common/VoidSelect', () => ({ VoidSelect: () => null }));

import { AgentRightSidebar, type AgentRightSidebarProps } from '../../../../../../../agent-chat/src/components/sidebar/AgentRightSidebar';

/** 最小必填 props（仅 plugin-tab 分支消费的字段生效） */
function buildProps(overrides: Partial<AgentRightSidebarProps> = {}): AgentRightSidebarProps {
	return {
		open: true,
		view: 'plugin-tab',
		hasAgentPlanSidebarContent: false,
		closeSidebar: jest.fn(),
		openView: jest.fn(),
		workspaceRoot: '/workspace-a',
		currentThreadId: 'thread-1',
		pluginTabPluginId: 'demo-plugin',
		...overrides,
	} as unknown as AgentRightSidebarProps;
}

describe('AgentRightSidebar plugin-tab 面板', () => {
	it('头部展示插件标题、关闭按钮可关闭右栏', () => {
		const closeSidebar = jest.fn();
		render(<AgentRightSidebar {...buildProps({ closeSidebar })} />);

		expect(screen.getByText('Demo Tab')).toBeTruthy();
		const closeButton = screen.getByRole('button', { name: 'common.close' });
		fireEvent.click(closeButton);
		expect(closeSidebar).toHaveBeenCalledTimes(1);
		expect(screen.getByTestId('plugin-slot-outlet').getAttribute('data-plugin-id')).toBe('demo-plugin');
	});

	it('左缘拖拽手柄支持拖动与双击复位', () => {
		const onResizeStart = jest.fn();
		const onResizeReset = jest.fn();
		render(
			<AgentRightSidebar
				{...buildProps({ onResizeStart, onResizeReset })}
			/>,
		);

		const handle = screen.getByRole('separator', { name: 'app.resizeRightAria' });
		fireEvent.mouseDown(handle);
		expect(onResizeStart).toHaveBeenCalledTimes(1);
		fireEvent.doubleClick(handle);
		expect(onResizeReset).toHaveBeenCalledTimes(1);
	});

	it('未提供拖拽入口时不渲染手柄', () => {
		render(<AgentRightSidebar {...buildProps({ open: true, view: 'plugin-tab' })} />);
		expect(screen.queryByRole('separator', { name: 'app.resizeRightAria' })).toBeNull();
	});

	it('收起时不渲染插件面板内容', () => {
		render(<AgentRightSidebar {...buildProps({ open: false })} />);
		expect(screen.queryByText('Demo Tab')).toBeNull();
		expect(screen.queryByTestId('plugin-slot-outlet')).toBeNull();
	});
});
