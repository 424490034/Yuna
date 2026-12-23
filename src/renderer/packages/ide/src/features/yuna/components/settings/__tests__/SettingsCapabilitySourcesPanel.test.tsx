/**
 * 能力源面板渲染测试：来源卡片折叠展开、四态提示、整源启停与刷新。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { defaultAgentCustomization } from '../../../../../../../agent-chat/src/types/agentSettingsTypes';
import { SettingsCapabilitySourcesPanel } from '../../../../../../../agent-chat/src/components/settings/SettingsCapabilitySourcesPanel';

/** 能力源 RPC 调用器（跨渲染稳定，便于断言重拉次数） */
const mockCall = jest.fn().mockResolvedValue({ ok: true });

jest.mock('../../../../../../../agent-chat/src/apis/ecosystem', () => ({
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

/** 渲染能力源面板 */
function renderPanel(onChange: (next: ReturnType<typeof defaultAgentCustomization>) => void = jest.fn()) {
	return render(
		<I18nProvider>
			<SettingsCapabilitySourcesPanel value={defaultAgentCustomization()} onChange={onChange} />
		</I18nProvider>,
	);
}

describe('SettingsCapabilitySourcesPanel', () => {
	it('来源卡片默认折叠，展开后按类型列出条目并可再次收起', () => {
		renderPanel();
		const toggle = screen.getByRole('button', { name: /工作区/ });
		expect(toggle.getAttribute('aria-expanded')).toBe('false');
		expect(screen.queryByText('AGENTS.md')).toBeNull();
		fireEvent.click(toggle);
		expect(toggle.getAttribute('aria-expanded')).toBe('true');
		expect(screen.getByText('AGENTS.md')).toBeTruthy();
		fireEvent.click(toggle);
		expect(toggle.getAttribute('aria-expanded')).toBe('false');
		expect(screen.queryByText('AGENTS.md')).toBeNull();
	});

	it('来源启停仍回写整源覆盖', () => {
		const onChange = jest.fn();
		renderPanel(onChange);
		fireEvent.click(screen.getAllByRole('switch')[0]);
		expect(onChange).toHaveBeenCalledWith(
			expect.objectContaining({
				capabilitySourceOverrides: expect.objectContaining({ user: false }),
			}),
		);
	});

	it('按四态展示来源状态：探测失败与未探测可区分', () => {
		renderPanel();
		expect(screen.getByText('探测失败')).toBeTruthy();
		expect(screen.getByText('未探测')).toBeTruthy();
		expect(screen.getByText('该来源探测失败，已按保守策略回退。')).toBeTruthy();
		expect(screen.getByText('该来源尚未探测，首次使用时才会扫描。')).toBeTruthy();
	});

	it('来源禁用时展示禁用提示', () => {
		const value = {
			...defaultAgentCustomization(),
			capabilitySourceOverrides: { workspace: false },
		};
		render(
			<I18nProvider>
				<SettingsCapabilitySourcesPanel value={value} onChange={jest.fn()} />
			</I18nProvider>,
		);
		expect(screen.getByText('该来源已禁用，条目不会注入后续轮次')).toBeTruthy();
	});

	it('刷新按钮重新拉取快照并携带当前覆盖表', async () => {
		renderPanel();
		await waitFor(() => expect(mockCall).toHaveBeenCalledTimes(1));
		fireEvent.click(screen.getByRole('button', { name: /刷\s*新/ }));
		await waitFor(() => expect(mockCall).toHaveBeenCalledTimes(2));
		expect(mockCall).toHaveBeenLastCalledWith('getState', {
			capabilitySourceOverrides: {},
		});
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
