/**
 * AgentLeftSidebar 底部设置行：官方 slots 锚点、插件动作入口上下文与设置行落位。
 */
import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import {
	AgentLeftSidebar,
	type AgentLeftSidebarProps,
	type AgentSidebarWorkspace,
} from '../../../../../../../agent-chat/src/components/sidebar/AgentLeftSidebar';
import { pluginSlotRegistry } from '../../../../../../../agent-chat/src/extensions/pluginSlotsCore';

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

/** 构造最小侧栏入参 */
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

afterEach(() => {
	pluginSlotRegistry.dispose('user:footer');
	pluginSlotRegistry.dispose('user:session-action');
});

describe('AgentLeftSidebar 底部设置行', () => {
	it('输出 sidebar.settings 座位与 settings.launcher 锚点，设置按钮位于锚点内', () => {
		const { container } = render(<AgentLeftSidebar {...makeProps()} />);
		const seat = container.querySelector('[data-slot="sidebar.settings"]');
		const anchor = container.querySelector('[data-slot="settings.launcher"]');
		expect(seat).not.toBeNull();
		expect(anchor).not.toBeNull();
		expect(seat?.contains(anchor)).toBe(true);
		expect(anchor?.contains(screen.getByRole('button', { name: 'app.settings' }))).toBe(true);
	});

	it('sidebar.session.action HOC 包装现有新建会话按钮并保留 children', () => {
		let receivedWide: unknown;
		pluginSlotRegistry.register({
			slotId: 'sidebar.session.action',
			pluginId: 'user:session-action',
			kind: 'hoc',
			renderer: (ctx) => {
				receivedWide = (ctx as unknown as { wide?: unknown }).wide;
				return <div data-testid="session-action-hoc" />;
			},
		});
		render(<AgentLeftSidebar {...makeProps()} />);
		const hoc = screen.getByTestId('session-action-hoc');
		expect(receivedWide).toBe(true);
		expect(hoc.querySelector('[data-slot-children="sidebar.session.action"]') ?? hoc).toBeTruthy();
		expect(hoc.textContent ?? '').toContain('app.newAgent');
	});
	it('sidebar.footer.action 收到 wide=true 并与设置槽纵向分层，不占用设置入口宽度', () => {
		let receivedWide: unknown;
		pluginSlotRegistry.register({
			slotId: 'sidebar.footer.action',
			pluginId: 'user:footer',
			renderer: (ctx) => {
				receivedWide = (ctx as unknown as { wide?: unknown }).wide;
				return <span data-testid="footer-action">action</span>;
			},
		});
		const { container } = render(<AgentLeftSidebar {...makeProps()} />);
		const seat = container.querySelector('[data-slot="sidebar.settings"]');
		expect(receivedWide).toBe(true);
		const action = screen.getByTestId('footer-action');
		expect(seat?.contains(action)).toBe(false);
		expect(container.querySelector('.ref-left-footer--agent')?.contains(action)).toBe(true);
		expect(container.querySelector('[data-plugin-slot="sidebar.footer.action"]')).not.toBeNull();
	});
});
