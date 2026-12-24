/**
 * SettingsPage.navLazy.test — 设置页只挂载当前导航内容，切换时惰性加载目标面板。
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { SettingsPageProps } from '../../../../../../../agent-chat/src/types/settingsNav';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { DEFAULT_CAPABILITY_SETTINGS } from '../../../../../../../agent-chat/src/vendor/shared/ide/capabilitySettings';
import {
	DEFAULT_DOWNLOAD_PROXY_SETTINGS,
	DEFAULT_GLOBAL_PROXY_SETTINGS,
} from '../../../../../../../agent-chat/src/vendor/shared/ide/proxySettings';
import { defaultAgentCustomization } from '../../../../../../../agent-chat/src/types/agentSettingsTypes';
import { defaultEditorSettings } from '../../../../../../../agent-chat/src/components/editor/EditorSettingsPanel';
import { defaultProviderIdentitySettings } from '../../../../../../../agent-chat/src/utils/providerIdentitySettings';
import { DEFAULT_STARTUP_WINDOW_PREFERENCE } from '../../../../../../../agent-chat/src/utils/preferencesSettings';
import { defaultAppearanceSettings } from '../../../../../../../agent-chat/src/utils/appearanceSettings';

jest.mock('../../../../../../../agent-chat/src/components/settings/general/GeneralSettingsPanel', () => ({
	GeneralSettingsPanel: () => <div>GENERAL_PANEL</div>,
}));
jest.mock('../../../../../../../agent-chat/src/components/settings/models/ModelsSettingsPanel', () => ({
	ModelsSettingsPanel: () => <div>MODELS_PANEL</div>,
}));
jest.mock('../../../../../../../agent-chat/src/components/settings/agents/AgentsSettingsPanel', () => ({ AgentsSettingsPanel: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/settings/search/SearchSettingsPanel', () => ({ SearchSettingsPanel: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/settings/tools/ToolsSettingsPanel', () => ({ ToolsSettingsPanel: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/settings/pet/PetSettingsPanel', () => ({ PetSettingsPanel: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/settings/persona/PersonaSettingsPanel', () => ({ PersonaSettingsPanel: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/settings/external/SettingsExternalCallsPanel', () => ({ SettingsExternalCallsPanel: () => null }));

import { SettingsPage } from '../../../../../../../agent-chat/src/components/settings/SettingsPage';

/** 构造设置页最小属性 */
function createProps(overrides: Partial<SettingsPageProps> = {}): SettingsPageProps {
	return {
		onClose: jest.fn(),
		initialNav: 'general',
		defaultModel: 'test-model',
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

/** 渲染设置页 */
function renderPage() {
	return render(
		<I18nProvider>
			<SettingsPage {...createProps()} />
		</I18nProvider>,
	);
}

describe('SettingsPage 导航惰性挂载', () => {
	it('首帧只挂载当前导航内容', async () => {
		renderPage();
		expect(await screen.findByText('GENERAL_PANEL')).toBeInTheDocument();
		expect(screen.queryByText('MODELS_PANEL')).toBeNull();
	});

	it('切换导航后挂载目标面板并卸载旧面板', async () => {
		renderPage();
		expect(await screen.findByText('GENERAL_PANEL')).toBeInTheDocument();

		const nav = screen.getByRole('navigation');
		fireEvent.click(within(nav).getByRole('button', { name: '模型' }));

		expect(await screen.findByText('MODELS_PANEL')).toBeInTheDocument();
		expect(screen.queryByText('GENERAL_PANEL')).toBeNull();
	});
});
