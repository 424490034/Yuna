/**
 * SettingsAgentTransportCard.test — 传输设置卡默认值与开关回调。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { defaultAgentCustomization, type AgentCustomization } from '../../../../../../../agent-chat/src/types/agentSettingsTypes';
import { SettingsAgentTransportCard } from '../../../../../../../agent-chat/src/components/settings/SettingsAgentTransportCard';

/** 渲染卡片 */
function renderCard(value: AgentCustomization) {
	const onChange = jest.fn();
	render(
		<I18nProvider>
			<SettingsAgentTransportCard value={value} onChange={onChange} />
		</I18nProvider>,
	);
	return { onChange };
}

describe('SettingsAgentTransportCard', () => {
	it('缺省关闭时只渲染两个开关，不展示细分字段', () => {
		renderCard(defaultAgentCustomization());
		expect(screen.getByTestId('settings-agent-transport-card')).toBeInTheDocument();
		expect(
			screen.queryByLabelText('空闲超时'),
		).not.toBeInTheDocument();
		expect(
			screen.getByRole('switch', { name: '启用 Responses WebSocket' }),
		).toHaveAttribute('aria-checked', 'false');
		expect(
			screen.getByRole('switch', { name: '启用 Anthropic message-threads' }),
		).toHaveAttribute('aria-checked', 'false');
	});

	it('开启 WebSocket 时回传完整传输字段', () => {
		const { onChange } = renderCard(defaultAgentCustomization());
		fireEvent.click(screen.getByRole('switch', { name: '启用 Responses WebSocket' }));
		expect(onChange).toHaveBeenCalledWith(
			expect.objectContaining({
				responsesWebSocket: expect.objectContaining({
					enabled: true,
					idleTimeoutMs: 30000,
					fallbackEnabled: true,
					maxReconnect: 2,
				}),
			}),
		);
	});

	it('开启 message-threads 后展示失效重建开关', () => {
		renderCard({
			...defaultAgentCustomization(),
			anthropicMessageThreads: { enabled: true, rebuildOnInvalid: true },
		});
		expect(
			screen.getByRole('switch', { name: '启用失效重建' }),
		).toHaveAttribute('aria-checked', 'true');
	});
});
