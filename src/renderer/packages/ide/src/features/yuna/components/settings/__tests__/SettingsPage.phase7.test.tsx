/**
 * SettingsPage.phase7.test — 设置页七期导航挂载契约测试。
 *
 * 覆盖：七期导航进入白名单、设置页渲染七期面板、Hook 自动加载。
 */
import { act, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import type { SettingsPageProps } from '../../../../../../../agent-chat/src/types/settingsNav';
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
import type { UsePhase7SettingsState } from '../../../../../../../agent-chat/src/hooks/usePhase7Settings';
import {
	PHASE7_SETTINGS_DEFAULT_VALUES,
	PHASE7_SETTINGS_FIELDS,
	PHASE7_SETTINGS_SECTIONS,
	buildPhase7SettingsFromForm,
} from '../../../../../../../agent-chat/src/vendor/renderer/src/services/phase7SettingsModel';

/** Hook 替身 */
const mockUsePhase7Settings = jest.fn();

jest.mock('../../../../../../../agent-chat/src/hooks/usePhase7Settings', () => ({
	usePhase7Settings: (options?: { auto?: boolean }) => mockUsePhase7Settings(options),
}));

jest.mock('../../../../../../../agent-chat/src/components/settings/general/GeneralSettingsPanel', () => ({ GeneralSettingsPanel: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/settings/external/SettingsExternalCallsPanel', () => ({ SettingsExternalCallsPanel: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/settings/models/ModelsSettingsPanel', () => ({ ModelsSettingsPanel: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/settings/agents/AgentsSettingsPanel', () => ({ AgentsSettingsPanel: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/settings/search/SearchSettingsPanel', () => ({ SearchSettingsPanel: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/settings/tools/ToolsSettingsPanel', () => ({ ToolsSettingsPanel: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/settings/pet/PetSettingsPanel', () => ({ PetSettingsPanel: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/settings/persona/PersonaSettingsPanel', () => ({ PersonaSettingsPanel: () => null }));

import { SettingsPage } from '../../../../../../../agent-chat/src/components/settings/SettingsPage';

/** 构造 Hook 返回值 */
function createState(): UsePhase7SettingsState {
	// 扁平默认值
	const values = { ...PHASE7_SETTINGS_DEFAULT_VALUES };
	return {
		sections: PHASE7_SETTINGS_SECTIONS,
		fields: PHASE7_SETTINGS_FIELDS,
		values,
		normalized: buildPhase7SettingsFromForm(values),
		errors: {},
		dirty: false,
		loading: false,
		saving: false,
		loadError: null,
		saveError: null,
		lastSaveSucceeded: false,
		load: jest.fn(async () => ({ ok: true, values, error: null })),
		save: jest.fn(async () => ({ ok: true, error: null })),
		reset: jest.fn(),
		resetToDefaults: jest.fn(),
		setValue: jest.fn(),
		setValues: jest.fn(),
		validate: jest.fn(() => ({})),
	};
}

/** 构造设置页属性 */
function createProps(overrides: Partial<SettingsPageProps> = {}): SettingsPageProps {
	return {
		onClose: jest.fn(),
		initialNav: 'phase7',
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

/** 渲染设置页（包 i18n Provider） */
function renderPage(initialNav: SettingsPageProps['initialNav'] = 'phase7') {
	mockUsePhase7Settings.mockReturnValue(createState());
	return render(
		<I18nProvider>
			<SettingsPage {...createProps({ initialNav })} />
		</I18nProvider>,
	);
}

describe('SettingsPage 七期导航', () => {
	it('侧栏展示七期导航并渲染七期面板', async () => {
		renderPage('phase7');
		expect(screen.getByRole('button', { name: '扩展能力' })).toBeInTheDocument();
		expect(await screen.findByText('启用 Eval')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '保存' })).toBeInTheDocument();
	});

	it('进入七期导航时触发面板自动加载', async () => {
		renderPage('phase7');
		expect(await screen.findByText('启用 Eval')).toBeInTheDocument();
		expect(mockUsePhase7Settings).toHaveBeenCalledWith({ auto: true });
	});

	it('其他导航不渲染七期面板', async () => {
		renderPage('general');
		// info 懒加载面板在渲染后异步完成，先冲刷挂起资源再断言
		await act(async () => {});
		expect(screen.queryByText('启用 Eval')).toBeNull();
	});
});
