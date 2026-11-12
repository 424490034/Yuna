/**
 * 能力源面板渲染测试：来源分组展示与整源启停回调。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../i18n/I18nContext';
import { defaultAgentCustomization } from '../../../types/agentSettingsTypes';
import { SettingsCapabilitySourcesPanel } from '../SettingsCapabilitySourcesPanel';

jest.mock('../../../apis/ecosystem', () => ({
	useEcosystemRpc: () => ({
		data: {
			capabilitySources: {
				generatedAt: 1,
				errors: [],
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
		call: jest.fn().mockResolvedValue({ ok: true }),
	}),
}));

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
});
