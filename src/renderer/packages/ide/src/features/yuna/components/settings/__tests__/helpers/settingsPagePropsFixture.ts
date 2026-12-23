/**
 * 设置页测试夹具：构造满足 SettingsPageProps 的最小属性，供域隔离相关测试复用。
 */

import type { SettingsPageProps } from '../../../../../../../../agent-chat/src/types/settingsNav';
import { DEFAULT_CAPABILITY_SETTINGS } from '../../../../../../../../../../shared/ide/capabilitySettings';
import {
	DEFAULT_DOWNLOAD_PROXY_SETTINGS,
	DEFAULT_GLOBAL_PROXY_SETTINGS,
} from '../../../../../../../../../../shared/ide/proxySettings';
import { defaultAgentCustomization } from '../../../../../../../../agent-chat/src/types/agentSettingsTypes';
import { defaultEditorSettings } from '../../../../../../../../agent-chat/src/components/editor/EditorSettingsPanel';
import { defaultProviderIdentitySettings } from '../../../../../../../../agent-chat/src/utils/providerIdentitySettings';
import { DEFAULT_STARTUP_WINDOW_PREFERENCE } from '../../../../../../../../agent-chat/src/utils/preferencesSettings';
import { defaultAppearanceSettings } from '../../../../../../../../agent-chat/src/utils/appearanceSettings';

/** 构造设置页最小属性（可按需覆盖字段） */
export function createSettingsPageProps(overrides: Partial<SettingsPageProps> = {}): SettingsPageProps {
	return {
		onClose: jest.fn(),
		initialNav: 'general',
		defaultModel: 'model-a',
		modelProviders: [],
		modelEntries: [],
		providerIdentity: defaultProviderIdentitySettings(),
		globalProxy: DEFAULT_GLOBAL_PROXY_SETTINGS,
		onChangeGlobalProxy: jest.fn(),
		downloadProxy: DEFAULT_DOWNLOAD_PROXY_SETTINGS,
		onChangeDownloadProxy: jest.fn(),
		onChangeModelProviders: jest.fn(),
		onChangeModelEntries: jest.fn(),
		onChangeProviderIdentity: jest.fn(),
		onPickDefaultModel: jest.fn(),
		agentCustomization: defaultAgentCustomization(),
		onChangeAgentCustomization: jest.fn(),
		teamSettings: {},
		onChangeTeamSettings: jest.fn(),
		roleModelSettings: {},
		onChangeRoleModelSettings: jest.fn(),
		botIntegrations: [],
		onChangeBotIntegrations: jest.fn(),
		capabilitySettings: DEFAULT_CAPABILITY_SETTINGS,
		onChangeCapabilitySettings: jest.fn(),
		startupWindowPreference: DEFAULT_STARTUP_WINDOW_PREFERENCE,
		onChangeStartupWindowPreference: jest.fn(),
		chatAutoScrollEnabled: true,
		onChangeChatAutoScrollEnabled: jest.fn(),
		editorSettings: defaultEditorSettings(),
		onChangeEditorSettings: jest.fn(),
		mcpServers: [],
		onChangeMcpServers: jest.fn(),
		mcpStatuses: [],
		onRefreshMcpStatuses: jest.fn(),
		onStartMcpServer: jest.fn(),
		onStopMcpServer: jest.fn(),
		onRestartMcpServer: jest.fn(),
		inheritedMcpServers: [],
		inheritedMcpStatuses: [],
		inheritedMcpOverrides: {},
		onToggleInheritedMcpServer: jest.fn(),
		onRefreshInheritedMcpStatuses: jest.fn(),
		shell: null,
		workspaceOpen: false,
		colorMode: 'dark',
		onChangeColorMode: jest.fn(),
		effectiveColorScheme: 'dark',
		appearanceSettings: defaultAppearanceSettings(),
		onChangeAppearanceSettings: jest.fn(),
		...overrides,
	};
}
