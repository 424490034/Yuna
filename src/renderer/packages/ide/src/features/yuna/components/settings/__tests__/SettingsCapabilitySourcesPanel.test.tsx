/**
 * 能力源面板渲染测试：来源分组展示与整源启停回调。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../i18n/I18nContext';
import { defaultAgentCustomization } from '../../../types/agentSettingsTypes';
import { SettingsCapabilitySourcesPanel } from '../SettingsCapabilitySourcesPanel';

/** 能力源 RPC 调用器（跨渲染稳定，便于断言重拉次数） */
const mockCall = jest.fn().mockResolvedValue({ ok: true });

jest.mock('../../../apis/ecosystem', () => ({
	useEcosystemRpc: () => ({
		data: {
			capabilitySources: {
				generatedAt: 1,
				errors: [],
				availability: {
					user: 'probe_failed',
					workspace: 'available',
					plugin: 'unprobed',
					legacy: 'available',
				},
				groups: [
					{ source: 'user', enabled: true, entries: [], counts: {} },
					{
						source: 'workspace',
						enabled: true,
						counts: { rule: 1 },
						entries: [
							{
								kind: 'rule',
								name: 'AGENTS.md',
								source: 'workspace',
								enabled: true,
							},
						],
					},
					{ source: 'plugin', enabled: true, entries: [], counts: {} },
					{ source: 'legacy', enabled: true, entries: [], counts: {} },
				],
			},
		},
		loading: false,
		error: null,
		call: mockCall,
	}),
}));

beforeEach(() => {
	mockCall.mockClear();
});

describe('SettingsCapabilitySourcesPanel', () => {
	it('按来源展示条目并回写整源启停覆盖', () => {
		const onChange = jest.fn();
		render(
			<I18nProvider>
				<SettingsCapabilitySourcesPanel
					value={defaultAgentCustomization()}
					onChange={onChange}
				/>
			</I18nProvider>,
		);
		expect(screen.getByText('工作区')).toBeTruthy();
		expect(screen.getByText('AGENTS.md')).toBeTruthy();
		fireEvent.click(screen.getAllByRole('switch')[0]);
		expect(onChange).toHaveBeenCalledWith(
			expect.objectContaining({
				capabilitySourceOverrides: expect.objectContaining({ user: false }),
			}),
		);
	});

	it('按四态展示来源状态：探测失败与未探测可区分', () => {
		render(
			<I18nProvider>
				<SettingsCapabilitySourcesPanel
					value={defaultAgentCustomization()}
					onChange={jest.fn()}
				/>
			</I18nProvider>,
		);
		expect(screen.getByText('探测失败')).toBeTruthy();
		expect(screen.getByText('未探测')).toBeTruthy();
		expect(screen.getByText('该来源探测失败，已按保守策略回退。')).toBeTruthy();
		expect(screen.getByText('该来源尚未探测，首次使用时才会扫描。')).toBeTruthy();
	});

	it('能力源标题只渲染一次', () => {
		render(
			<I18nProvider>
				<SettingsCapabilitySourcesPanel
					value={defaultAgentCustomization()}
					onChange={jest.fn()}
				/>
			</I18nProvider>,
		);
		expect(screen.getAllByRole('heading', { name: '能力源' })).toHaveLength(1);
	});

	it('覆盖表变更后重新拉取快照并携带最新覆盖', async () => {
		const value = defaultAgentCustomization();
		const { rerender } = render(
			<I18nProvider>
				<SettingsCapabilitySourcesPanel value={value} onChange={jest.fn()} />
			</I18nProvider>,
		);
		await waitFor(() => expect(mockCall).toHaveBeenCalledTimes(1));
		const nextValue = {
			...value,
			capabilitySourceOverrides: { user: false },
		};
		rerender(
			<I18nProvider>
				<SettingsCapabilitySourcesPanel value={nextValue} onChange={jest.fn()} />
			</I18nProvider>,
		);
		await waitFor(() => expect(mockCall).toHaveBeenCalledTimes(2));
		expect(mockCall).toHaveBeenLastCalledWith('getState', {
			capabilitySourceOverrides: { user: false },
		});
	});
});
