/** Agent 左栏导航：技能 / 插件按钮跳转设置-市场 */
import { createRef } from 'react';
import { renderHook } from '@testing-library/react';
import type { SettingsNavRequest } from '../../../../../../agent-chat/src/types/settingsNav';
import { useAgentLeftSidebarProps, type UseAgentLeftSidebarPropsParams } from '../../../../../../agent-chat/src/hooks/useAgentLeftSidebarProps';

/** 构造最小 hook 入参 */
function makeParams(openSettingsPage: (nav: SettingsNavRequest) => void): UseAgentLeftSidebarPropsParams {
	const noop = () => undefined;
	return {
		t: ((key: string) => key) as UseAgentLeftSidebarPropsParams['t'],
		agentSidebarWorkspaces: [],
		renderThreadItem: () => null,
		editingWorkspacePath: null,
		editingWorkspaceNameDraft: '',
		setEditingWorkspaceNameDraft: noop,
		workspaceNameDraftRef: { current: '' },
		workspaceNameInputRef: createRef<HTMLInputElement>(),
		commitWorkspaceAliasEdit: noop,
		cancelWorkspaceAliasEdit: noop,
		handleWorkspacePrimaryAction: noop,
		onWorkspaceDisclosureToggle: noop,
		workspaceMenuPath: null,
		closeWorkspaceMenu: noop,
		openWorkspaceMenu: noop,
		onNewThread: noop,
		onNewThreadForWorkspace: noop,
		onBindReferenceForWorkspace: noop,
		onRemoveReferenceForWorkspace: noop,
		referenceActionBusy: false,
		onRefreshWorkspaces: noop,
		setWorkspacePickerOpen: noop,
		openQuickOpen: noop,
		openSettingsPage,
		openDshOnboarding: noop,
		openUniversalTerminal: noop,
	};
}

it('技能按钮跳转设置-市场', () => {
	const openSettingsPage = jest.fn();
	const { result } = renderHook(() => useAgentLeftSidebarProps(makeParams(openSettingsPage)));
	result.current.openSkillsSettings?.();
	expect(openSettingsPage).toHaveBeenCalledWith('marketplace');
});

it('插件按钮跳转设置-市场', () => {
	const openSettingsPage = jest.fn();
	const { result } = renderHook(() => useAgentLeftSidebarProps(makeParams(openSettingsPage)));
	result.current.openPluginSettings();
	expect(openSettingsPage).toHaveBeenCalledWith('marketplace');
});
