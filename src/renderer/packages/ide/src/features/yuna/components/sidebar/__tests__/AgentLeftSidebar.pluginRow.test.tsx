/**
 * AgentLeftSidebar 动态插件行：sidebar.panellist 多条贡献横向排成图标按钮，
 * 点击打开对应 main 面板，不再在纵向侧栏里逐行堆叠。
 */
import { createRef } from 'react';
import { fireEvent, render } from '@testing-library/react';
import '@testing-library/jest-dom';
import {
	AgentLeftSidebar,
	type AgentLeftSidebarProps,
	type AgentSidebarWorkspace,
} from '../../../../../../../agent-chat/src/components/sidebar/AgentLeftSidebar';
import { pluginSlotRegistry } from '../../../../../../../agent-chat/src/extensions/pluginSlotsCore';
import { getDshSidebarRightService } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshSidebarRightService';

/** 单项目测试数据 */
const WORKSPACE: AgentSidebarWorkspace = {
	path: '/ws/a',
	name: 'a',
	parent: '',
	isCurrent: true,
	isCollapsed: false,
	isWorkspaceFile: false,
	refs: [],
	threadCount: 0,
	todayThreads: [],
	archivedThreads: [],
};

/**
 * 构造最小侧栏入参
 *
 * @param overrides 覆盖项
 * @returns 侧栏 props
 */
function makeProps(overrides?: Partial<AgentLeftSidebarProps>): AgentLeftSidebarProps {
	const noop = () => undefined;
	return {
		t: ((key: string) => key) as unknown as AgentLeftSidebarProps['t'],
		agentSidebarWorkspaces: [WORKSPACE],
		renderThreadItem: () => null,
		editingWorkspacePath: null,
		editingWorkspaceNameDraft: '',
		workspaceNameInputRef: createRef<HTMLInputElement>(),
		onWorkspaceNameDraftChange: noop,
		commitWorkspaceAliasEdit: noop,
		cancelWorkspaceAliasEdit: noop,
		handleWorkspacePrimaryAction: jest.fn(),
		onWorkspaceDisclosureToggle: jest.fn(),
		workspaceMenuPath: null,
		closeWorkspaceMenu: noop,
		openWorkspaceMenu: noop,
		onNewThread: noop,
		onNewThreadForWorkspace: noop,
		onBindReferenceForWorkspace: noop,
		onRemoveReferenceForWorkspace: noop,
		referenceActionBusy: false,
		onRefreshWorkspaces: noop,
		openWorkspacePicker: noop,
		openQuickOpen: noop,
		openPluginSettings: noop,
		openGeneralSettings: noop,
		openDshOnboarding: noop,
		...overrides,
	};
}

beforeEach(() => {
	pluginSlotRegistry.register({
		slotId: 'sidebar.panellist',
		pluginId: 'test:panellist-a',
		kind: 'list',
		entryId: 'panel-a',
		order: 1,
		options: { id: 'panel-a', order: 1 },
		meta: { title: () => 'Panel A' },
		renderer: () => <span data-testid="plugin-icon-a">A</span>,
	});
	pluginSlotRegistry.register({
		slotId: 'sidebar.panellist',
		pluginId: 'test:panellist-b',
		kind: 'list',
		entryId: 'panel-b',
		order: 2,
		options: { id: 'panel-b', order: 2, label: () => 'Panel B' },
		renderer: () => <span data-testid="plugin-icon-b">B</span>,
	});
	pluginSlotRegistry.register({
		slotId: 'sidebar.right.tab',
		pluginId: 'test:panellist-a',
		kind: 'keyed',
		entryId: 'panel-a',
		cellKey: 'panel-a',
		renderer: () => null,
	});
	pluginSlotRegistry.register({
		slotId: 'sidebar.right.tab',
		pluginId: 'test:panellist-b',
		kind: 'keyed',
		entryId: 'panel-b',
		cellKey: 'panel-b',
		renderer: () => null,
	});
});

afterEach(() => {
	pluginSlotRegistry.dispose('test:panellist-a');
	pluginSlotRegistry.dispose('test:panellist-b');
});

describe('AgentLeftSidebar 动态插件行', () => {
	it('sidebar.panellist 多条贡献在横向行容器内渲染为图标按钮，并打开对应 main 面板', () => {
		const openMainPanel = jest
			.spyOn(getDshSidebarRightService(), 'openMainPanel')
			.mockImplementation(() => undefined);
		try {
			const { container } = render(<AgentLeftSidebar {...makeProps()} />);
			const row = container.querySelector('.ref-agent-plugin-row');
			expect(row).not.toBeNull();
			const buttons = Array.from(
				row?.querySelectorAll<HTMLButtonElement>('button.ref-agent-plugin-row-item') ?? [],
			);
			expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual(['Panel A', 'Panel B']);
			expect(buttons.map((button) => button.textContent)).toEqual(['A', 'B']);

			fireEvent.click(buttons[0] as HTMLButtonElement);
			expect(openMainPanel).toHaveBeenCalledWith('panel-a');

			// info 会话态的 sidebar.chat.conversation 不进入该横排（仍独立渲染在行外）
			expect(row?.querySelector('[data-slot="sidebar.chat.conversation"]')).toBeNull();
		} finally {
			openMainPanel.mockRestore();
		}
	});

	it('无 panellist 贡献时不渲染动态插件行', () => {
		pluginSlotRegistry.dispose('test:panellist-a');
		pluginSlotRegistry.dispose('test:panellist-b');
		const { container } = render(<AgentLeftSidebar {...makeProps()} />);
		expect(container.querySelector('.ref-agent-plugin-row')).toBeNull();
	});
});
