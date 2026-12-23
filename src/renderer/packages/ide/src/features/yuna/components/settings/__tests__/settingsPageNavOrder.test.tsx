/**
 * settingsPageNavOrder.test — 设置页导航按显式分区常量渲染，搜索/跳转仍按 id 工作。
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { SettingsPageProps } from '../../../../../../../agent-chat/src/types/settingsNav';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { SETTINGS_NAV_ORDER } from '../../../../../../../agent-chat/src/components/settings/settingsSectionOrder';
import { SettingsPageContent } from '../../../../../../../agent-chat/src/components/settings/SettingsPageContent';
import { pluginSlotRegistry } from '../../../../../../../agent-chat/src/extensions/pluginSlotsCore';
import { getDshSettingsShellStore, resetDshSettingsShellForTest } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshSettingsShellStore';

// 面板宿主桩：仅验证壳层导航，不加载真实业务面板
jest.mock('../../../../../../../agent-chat/src/components/settings/settingsPanelHosts', () => ({
	AgentsPanelHost: () => null,
	ExternalCallsPanelHost: () => null,
	GeneralPanelHost: () => null,
	ModelsPanelHost: () => null,
	SearchPanelHost: () => null,
	ToolsPanelHost: () => null,
}));

jest.mock('../../../../../../../agent-chat/src/components/settings/settingsAggregateHosts', () => ({
	EcosystemPanelHost: () => null,
	MarketPanelHost: () => null,
}));

// 全局搜索桩：点击后向壳层派发一个按 id 的跳转目标
jest.mock('../../../../../../../agent-chat/src/components/settings/SettingsGlobalSearch', () => {
	const React = jest.requireActual<typeof import('react')>('react');
	return {
		SettingsGlobalSearch: (props: {
			onNavigate: (target: { nav: string; tab?: string }) => void;
		}) =>
			React.createElement(
				'button',
				{
					type: 'button',
					'data-testid': 'global-search-nav',
					onClick: () => props.onNavigate({ nav: 'models', tab: 'plan' }),
				},
				'search',
			),
	};
});

/** 渲染壳层内容（仅保留结构性入参） */
function renderContent(initialNav: SettingsPageProps['initialNav']) {
	return render(
		<I18nProvider>
			<SettingsPageContent
				onClose={() => {}}
				initialNav={initialNav}
				shell={null}
				workspaceOpen={false}
			/>
		</I18nProvider>,
	);
}

/** 读取侧栏渲染出的导航 id 顺序 */
function readNavOrder(container: HTMLElement): string[] {
	return Array.from(container.querySelectorAll('[data-settings-nav-id]')).map(
		(element) => element.getAttribute('data-settings-nav-id') ?? '',
	);
}

describe('设置页导航顺序', () => {
	afterEach(() => {
		act(() => {
			pluginSlotRegistry.dispose('test:nav-refresh');
			resetDshSettingsShellForTest();
		});
	});

	it('侧栏按显式分区常量顺序渲染全部导航', () => {
		const { container } = renderContent('general');
		expect(readNavOrder(container)).toEqual([...SETTINGS_NAV_ORDER]);
	});

	it('深链跳转仍按导航 id 定位（与顺序无关）', () => {
		const { container } = renderContent('tools?tab=codeCli');
		const active = container.querySelector('.ref-settings-nav-row.is-active');
		expect(active?.getAttribute('data-settings-nav-id')).toBe('tools');
	});

	it('插件槽位刷新不会重复消费旧的通用设置落点', async () => {
		resetDshSettingsShellForTest();
		getDshSettingsShellStore().create().actions.openSection('general');
		const { container } = renderContent('general');
		fireEvent.click(container.querySelector('[data-settings-nav-id="ecosystem"]')!);
		await waitFor(() => {
			expect(container.querySelector('.ref-settings-nav-row.is-active')?.getAttribute('data-settings-nav-id')).toBe('ecosystem');
		});
		act(() => {
			pluginSlotRegistry.register({
				slotId: 'settings.section',
				pluginId: 'test:nav-refresh',
				entryId: 'test-nav-refresh',
				renderer: () => null,
			});
		});
		await waitFor(() => {
			expect(container.querySelector('.ref-settings-nav-row.is-active')?.getAttribute('data-settings-nav-id')).toBe('ecosystem');
		});
	});

	it('搜索结果跳转仍按 id 切换导航', async () => {
		const { container } = renderContent('general');
		fireEvent.click(screen.getByTestId('global-search-nav'));
		await waitFor(() => {
			const active = container.querySelector('.ref-settings-nav-row.is-active');
			expect(active?.getAttribute('data-settings-nav-id')).toBe('models');
		});
	});
});
