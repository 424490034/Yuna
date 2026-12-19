import { useCallback, useMemo, type Dispatch, type MutableRefObject, type ReactNode, type RefObject, type SetStateAction } from 'react';
import { isKnownSettingsNavRequest, type SettingsNavRequest } from '../types/settingsNav';
import { getDshSettingsShellStore } from '../extensions/dshRuntime/dshSettingsShellStore';
import type { TFunction } from '../i18n';
import type { ThreadInfo } from '../types/threadTypes';
import type { AgentLeftSidebarProps, AgentSidebarWorkspace } from '../components/sidebar/AgentLeftSidebar';

export type UseAgentLeftSidebarPropsParams = {
	t: TFunction;
	agentSidebarWorkspaces: AgentSidebarWorkspace[];
	renderThreadItem: (thread: ThreadInfo, threadListWorkspace: string) => ReactNode;
	editingWorkspacePath: string | null;
	editingWorkspaceNameDraft: string;
	setEditingWorkspaceNameDraft: Dispatch<SetStateAction<string>>;
	workspaceNameDraftRef: MutableRefObject<string>;
	workspaceNameInputRef: RefObject<HTMLInputElement | null>;
	commitWorkspaceAliasEdit: () => void;
	cancelWorkspaceAliasEdit: () => void;
	handleWorkspacePrimaryAction: (path: string) => void;
	/** 项目分组展开/收起：仅切换展开态，不切换工作区 */
	onWorkspaceDisclosureToggle: (path: string) => void;
	workspaceMenuPath: string | null;
	closeWorkspaceMenu: () => void;
	openWorkspaceMenu: (path: string, anchor: HTMLButtonElement) => void;
	onNewThread: () => void | Promise<void>;
	onNewThreadForWorkspace: (path: string) => void | Promise<void>;
	/** 为指定工作区（主项目）绑定参考项目 */
	onBindReferenceForWorkspace: (mainPath: string) => void;
	/** 移除当前工作区的参考项目 */
	onRemoveReferenceForWorkspace: (rootKey: string) => void;
	/** 绑定/移除请求进行中 */
	referenceActionBusy: boolean;
	/** 刷新项目数据（folder 列表 + 最近列表 + refs 记忆） */
	onRefreshWorkspaces: () => void | Promise<void>;
	setWorkspacePickerOpen: Dispatch<SetStateAction<boolean>>;
	openQuickOpen: (seed?: string) => void;
	openSettingsPage: (nav: SettingsNavRequest) => void;
	/** 设置对话框是否已打开，传给官方 settings.launcher owner props */
	settingsPageOpen?: boolean;
	/** 打开指定官方引导步骤；由设置壳的真实状态控制器提供 */
	openDshOnboarding: (id: string) => void;
	openUniversalTerminal: () => void;
	showSkillsNav?: boolean;
	showAutomationNav?: boolean;
};

export function useAgentLeftSidebarProps(p: UseAgentLeftSidebarPropsParams): AgentLeftSidebarProps {
	const onWorkspaceNameDraftChange = useCallback(
		(value: string) => {
			p.setEditingWorkspaceNameDraft(value);
			p.workspaceNameDraftRef.current = value;
		},
		[p]
	);

	const openWorkspacePicker = useCallback(() => {
		p.setWorkspacePickerOpen(true);
	}, [p]);

	const openPluginSettings = useCallback(() => {
		p.openSettingsPage('marketplace');
	}, [p]);

	const openGeneralSettings = useCallback((sectionId?: string) => {
		if (sectionId === undefined) {
			p.openSettingsPage('general');
			getDshSettingsShellStore().create().actions.openSection('general');
			return;
		}
		if (isKnownSettingsNavRequest(sectionId)) {
			p.openSettingsPage(sectionId);
			getDshSettingsShellStore().create().actions.openSection(sectionId);
			return;
		}
		getDshSettingsShellStore().create().actions.openSection(sectionId);
	}, [p]);

	const openSkillsSettings = useCallback(() => {
		p.openSettingsPage('marketplace');
	}, [p]);

	const openUniversalTerminal = useCallback(() => {
		p.openUniversalTerminal();
	}, [p]);

	const onNewThread = useCallback(() => {
		void p.onNewThread();
	}, [p]);

	const onNewThreadForWorkspace = useCallback(
		(path: string) => {
			void p.onNewThreadForWorkspace(path);
		},
		[p]
	);

	const onBindReferenceForWorkspace = useCallback(
		(mainPath: string) => {
			p.onBindReferenceForWorkspace(mainPath);
		},
		[p]
	);

	const onRemoveReferenceForWorkspace = useCallback(
		(rootKey: string) => {
			p.onRemoveReferenceForWorkspace(rootKey);
		},
		[p]
	);

	const onRefreshWorkspaces = useCallback(() => {
		void p.onRefreshWorkspaces();
	}, [p]);

	const openQuickOpen = useCallback(() => {
		p.openQuickOpen();
	}, [p]);

	return useMemo(
		() => ({
			t: p.t,
			agentSidebarWorkspaces: p.agentSidebarWorkspaces,
			renderThreadItem: p.renderThreadItem,
			editingWorkspacePath: p.editingWorkspacePath,
			editingWorkspaceNameDraft: p.editingWorkspaceNameDraft,
			workspaceNameInputRef: p.workspaceNameInputRef,
			onWorkspaceNameDraftChange,
			commitWorkspaceAliasEdit: p.commitWorkspaceAliasEdit,
			cancelWorkspaceAliasEdit: p.cancelWorkspaceAliasEdit,
			handleWorkspacePrimaryAction: p.handleWorkspacePrimaryAction,
			onWorkspaceDisclosureToggle: p.onWorkspaceDisclosureToggle,
			workspaceMenuPath: p.workspaceMenuPath,
			closeWorkspaceMenu: p.closeWorkspaceMenu,
			openWorkspaceMenu: p.openWorkspaceMenu,
			onNewThread,
			onNewThreadForWorkspace,
			onBindReferenceForWorkspace,
			onRemoveReferenceForWorkspace,
			referenceActionBusy: p.referenceActionBusy,
			onRefreshWorkspaces,
			openWorkspacePicker,
			openQuickOpen,
			openPluginSettings,
			openGeneralSettings,
			openDshOnboarding: p.openDshOnboarding,
			settingsPageOpen: p.settingsPageOpen === true,
			openSkillsSettings: p.showSkillsNav !== false ? openSkillsSettings : undefined,
			openUniversalTerminal: p.showAutomationNav !== false ? openUniversalTerminal : undefined,
		}),
		[
			p.t,
			p.agentSidebarWorkspaces,
			p.renderThreadItem,
			p.editingWorkspacePath,
			p.editingWorkspaceNameDraft,
			p.workspaceNameInputRef,
			onWorkspaceNameDraftChange,
			p.commitWorkspaceAliasEdit,
			p.cancelWorkspaceAliasEdit,
			p.handleWorkspacePrimaryAction,
			p.onWorkspaceDisclosureToggle,
			p.workspaceMenuPath,
			p.closeWorkspaceMenu,
			p.openWorkspaceMenu,
			onNewThread,
			onNewThreadForWorkspace,
			onBindReferenceForWorkspace,
			onRemoveReferenceForWorkspace,
			p.referenceActionBusy,
			onRefreshWorkspaces,
			openWorkspacePicker,
			openQuickOpen,
			openPluginSettings,
			openGeneralSettings,
			p.openDshOnboarding,
			p.settingsPageOpen,
			p.showSkillsNav,
			p.showAutomationNav,
			openSkillsSettings,
			openUniversalTerminal,
		]
	);
}
