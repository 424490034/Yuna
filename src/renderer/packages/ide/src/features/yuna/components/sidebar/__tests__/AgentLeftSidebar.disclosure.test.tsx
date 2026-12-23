/**
 * AgentLeftSidebar 项目分组：箭头只切换展开/收起，行其余区域保持项目主操作。
 */
import { createRef } from 'react';
import { fireEvent, render } from '@testing-library/react';
import {
	AgentLeftSidebar,
	type AgentLeftSidebarProps,
	type AgentSidebarWorkspace,
} from '../../../../../../../agent-chat/src/components/sidebar/AgentLeftSidebar';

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

describe('AgentLeftSidebar 项目分组展开箭头', () => {
	it('点击箭头只切换展开/收起，不触发项目切换', () => {
		const props = makeProps();
		const { getByRole } = render(<AgentLeftSidebar {...props} />);

		fireEvent.click(getByRole('button', { name: 'app.collapseProjectGroup' }));

		expect(props.onWorkspaceDisclosureToggle).toHaveBeenCalledWith('/ws/a');
		expect(props.handleWorkspacePrimaryAction).not.toHaveBeenCalled();
	});

	it('箭头按钮上的回车/空格不会冒泡触发行主操作', () => {
		const props = makeProps();
		const { getByRole } = render(<AgentLeftSidebar {...props} />);
		const disclosure = getByRole('button', { name: 'app.collapseProjectGroup' });

		fireEvent.keyDown(disclosure, { key: 'Enter' });
		fireEvent.keyDown(disclosure, { key: ' ' });

		expect(props.handleWorkspacePrimaryAction).not.toHaveBeenCalled();
	});

	it('点击行其余区域仍触发项目主操作', () => {
		const props = makeProps();
		const { container } = render(<AgentLeftSidebar {...props} />);
		const row = container.querySelector('.ref-agent-workspace-row');
		expect(row).not.toBeNull();

		fireEvent.click(row!);

		expect(props.handleWorkspacePrimaryAction).toHaveBeenCalledWith('/ws/a');
		expect(props.onWorkspaceDisclosureToggle).not.toHaveBeenCalled();
	});
});
