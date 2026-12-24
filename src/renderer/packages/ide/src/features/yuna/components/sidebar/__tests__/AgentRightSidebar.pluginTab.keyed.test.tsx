/**
 * AgentRightSidebar 插件 tab 面板：官方 main 面板映射为 keyed 槽位（sidebar.right.tab），
 * 右侧栏按 cellKey 渲染选中插件正文，避免插件面板空白。
 */
import { render, screen } from '@testing-library/react';

jest.mock('../../../../../../../agent-chat/src/components/shell/appShellContexts', () => ({
	useAppShellChromeCore: () => ({ t: (key: string) => key, shell: undefined }),
	useAppShellSettings: () => ({ modelPickerItems: [] }),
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

import { pluginSlotRegistry } from '../../../../../../../agent-chat/src/extensions/pluginSlotsCore';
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
		pluginTabPluginId: 'user:test-main',
		...overrides,
	} as unknown as AgentRightSidebarProps;
}

afterEach(() => {
	pluginSlotRegistry.dispose('user:test-main');
});

describe('AgentRightSidebar 插件 tab（keyed main 面板）', () => {
	it('按 cellKey 渲染选中 keyed 插件面板正文', () => {
		pluginSlotRegistry.register({
			slotId: 'sidebar.right.tab',
			pluginId: 'user:test-main',
			kind: 'keyed',
			cellKey: 'panel-a',
			entryId: 'panel-a',
			options: { key: 'panel-a', id: 'panel-a' },
			meta: { title: () => 'Panel A' },
			renderer: () => <div data-testid="plugin-panel-content">Panel body</div>,
		});

		render(<AgentRightSidebar {...buildProps()} />);
		expect(screen.getByTestId('plugin-panel-content')).toBeTruthy();
	});
});
