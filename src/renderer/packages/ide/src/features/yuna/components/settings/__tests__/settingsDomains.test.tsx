/**
 * settingsDomains.test — 设置域拆片：域值隔离、值同步与仅当前面板重渲染。
 */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { memo } from 'react';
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
import {
	SettingsDomainsProvider,
	useGeneralSettingsDomain,
	useModelsSettingsDomain,
	type GeneralSettingsDomain,
	type ModelsSettingsDomain,
} from '../../../../../../../agent-chat/src/components/settings/settingsDomains';

/** 面板渲染观测状态 */
const mockPanels = {
	generalRenders: 0,
	modelsRenders: 0,
	generalStartup: '' as string,
	modelsDefault: '' as string,
};

/** 通用面板桩：记录渲染次数与启动窗口偏好 */
jest.mock('../../../../../../../agent-chat/src/components/settings/general/GeneralSettingsPanel', () => ({
	GeneralSettingsPanel: (props: { startupWindowPreference: string }) => {
		mockPanels.generalRenders += 1;
		mockPanels.generalStartup = props.startupWindowPreference;
		return <div>GENERAL_PANEL:{props.startupWindowPreference}</div>;
	},
}));

/** 模型面板桩：记录渲染次数与默认模型 */
jest.mock('../../../../../../../agent-chat/src/components/settings/models/ModelsSettingsPanel', () => ({
	ModelsSettingsPanel: (props: { defaultModel: string }) => {
		mockPanels.modelsRenders += 1;
		mockPanels.modelsDefault = props.defaultModel;
		return <div>MODELS_PANEL:{props.defaultModel}</div>;
	},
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

/** 渲染设置页（含 i18n 上下文） */
function renderPage(props: SettingsPageProps) {
	return render(
		<I18nProvider>
			<SettingsPage {...props} />
		</I18nProvider>,
	);
}

describe('设置域拆片', () => {
	it('无关域变化只更新所属域引用，其他域消费者不重渲染', () => {
		const counts = { general: 0, models: 0 };
		let lastGeneral: GeneralSettingsDomain | null = null;
		let lastModels: ModelsSettingsDomain | null = null;
		/** 通用域探针（memo 无 props：仅域值变化时重渲染） */
		const GeneralProbe = memo(function GeneralProbe() {
			const domain = useGeneralSettingsDomain();
			counts.general += 1;
			lastGeneral = domain;
			return <span data-testid="general-probe">{domain.startupWindowPreference}</span>;
		});
		/** 模型域探针（memo 无 props：仅域值变化时重渲染） */
		const ModelsProbe = memo(function ModelsProbe() {
			const domain = useModelsSettingsDomain();
			counts.models += 1;
			lastModels = domain;
			return <span data-testid="models-probe">{domain.defaultModel}</span>;
		});
		const base = createProps();
		const view = render(
			<SettingsDomainsProvider value={base}>
				<GeneralProbe />
				<ModelsProbe />
			</SettingsDomainsProvider>,
		);
		expect(screen.getByTestId('general-probe')).toHaveTextContent(String(base.startupWindowPreference));
		expect(screen.getByTestId('models-probe')).toHaveTextContent('model-a');
		const prevGeneral = lastGeneral;
		const prevModels = lastModels;
		counts.general = 0;
		counts.models = 0;

		view.rerender(
			<SettingsDomainsProvider value={{ ...base, defaultModel: 'model-b' }}>
				<GeneralProbe />
				<ModelsProbe />
			</SettingsDomainsProvider>,
		);

		expect(counts.general).toBe(0);
		expect(counts.models).toBe(1);
		expect(lastGeneral).toBe(prevGeneral);
		expect(lastModels).not.toBe(prevModels);
		expect(screen.getByTestId('models-probe')).toHaveTextContent('model-b');

		counts.general = 0;
		counts.models = 0;
		view.rerender(
			<SettingsDomainsProvider value={{ ...base, defaultModel: 'model-b', startupWindowPreference: 'agent' }}>
				<GeneralProbe />
				<ModelsProbe />
			</SettingsDomainsProvider>,
		);

		expect(counts.general).toBe(1);
		expect(counts.models).toBe(0);
		expect(screen.getByTestId('general-probe')).toHaveTextContent('agent');
	});

	it('设置页模型域变化时仅模型面板接收新值', async () => {
		mockPanels.modelsRenders = 0;
		const base = createProps({ initialNav: 'models', defaultModel: 'model-a' });
		const view = renderPage(base);
		expect(await screen.findByText('MODELS_PANEL:model-a')).toBeInTheDocument();
		const rendersAfterMount = mockPanels.modelsRenders;

		view.rerender(
			<I18nProvider>
				<SettingsPage {...base} defaultModel="model-b" />
			</I18nProvider>,
		);

		expect(await screen.findByText('MODELS_PANEL:model-b')).toBeInTheDocument();
		expect(mockPanels.modelsRenders).toBe(rendersAfterMount + 1);
		expect(mockPanels.modelsDefault).toBe('model-b');
	});

	it('设置页无关域变化不重渲染当前通用面板，通用域变化即时同步', async () => {
		mockPanels.generalRenders = 0;
		const base = createProps({ initialNav: 'general', defaultModel: 'model-a' });
		const view = renderPage(base);
		expect(await screen.findByText(/^GENERAL_PANEL:/)).toBeInTheDocument();
		const rendersAfterMount = mockPanels.generalRenders;

		view.rerender(
			<I18nProvider>
				<SettingsPage {...base} defaultModel="model-b" />
			</I18nProvider>,
		);
		expect(mockPanels.generalRenders).toBe(rendersAfterMount);

		view.rerender(
			<I18nProvider>
				<SettingsPage
					{...base}
					defaultModel="model-b"
					startupWindowPreference="agent"
					onChangeStartupWindowPreference={base.onChangeStartupWindowPreference}
				/>
			</I18nProvider>,
		);
		expect(await screen.findByText(/^GENERAL_PANEL:agent$/)).toBeInTheDocument();
		expect(mockPanels.generalRenders).toBe(rendersAfterMount + 1);
		expect(mockPanels.generalStartup).toBe('agent');
	});
});
