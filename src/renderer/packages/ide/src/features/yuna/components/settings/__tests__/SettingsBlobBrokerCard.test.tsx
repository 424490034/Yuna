/**
 * SettingsBlobBrokerCard.test — 图像外链托管设置卡的渲染与开关回调。
 *
 * 统计 RPC 用 mock 替换，避免组件测试发起真实网络请求。
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import {
	defaultAgentCustomization,
	type AgentCustomization,
} from '../../../../../../../agent-chat/src/types/agentSettingsTypes';
import { SettingsBlobBrokerCard } from '../../../../../../../agent-chat/src/components/settings/SettingsBlobBrokerCard';

/** 统计 RPC mock：返回空统计 */
const mockFetchRpc = jest.fn(async () => ({
	data: {
		ok: true,
		stats: {
			entries: 0,
			hits: 0,
			uploads: 0,
			failures: 0,
			inlineBytes: 0,
			referenceBytes: 0,
			remoteBytes: 0,
			savedBytes: 0,
			failuresByReason: {},
			bySource: {},
			updatedAt: 0,
		},
	},
}));

jest.mock('../../../../../../../agent-chat/src/apis/blobBroker', () => ({
	useBlobBrokerRpc: () => [{}, mockFetchRpc],
}));

/** 渲染卡片并等待统计初始加载收敛 */
async function renderCard(value: AgentCustomization) {
	const onChange = jest.fn();
	render(
		<I18nProvider>
			<SettingsBlobBrokerCard value={value} onChange={onChange} />
		</I18nProvider>,
	);
	// info 统计 RPC 在挂载后异步回填，空 act 冲刷微任务避免 act 警告
	await act(async () => {});
	return { onChange };
}

describe('SettingsBlobBrokerCard', () => {
	it('缺省关闭时只渲染开关', async () => {
		await renderCard(defaultAgentCustomization());
		expect(screen.getByTestId('settings-blob-broker-card')).toBeInTheDocument();
		expect(
			screen.queryByLabelText(/上传器优先级/),
		).not.toBeInTheDocument();
	});

	it('点击开关回调携带 blobBroker.enabled=true', async () => {
		const { onChange } = await renderCard(defaultAgentCustomization());
		fireEvent.click(screen.getByRole('switch', { name: '启用图像外链托管' }));
		expect(onChange).toHaveBeenCalledWith(
			expect.objectContaining({
				blobBroker: expect.objectContaining({ enabled: true }),
			}),
		);
	});

	it('已保存自托管令牌只显示占位，不回显明文/密文', async () => {
		await renderCard({
			...defaultAgentCustomization(),
			blobBroker: {
				enabled: true,
				selfHosted: {
					endpoint: 'https://upload.example',
					token: 'safe:stored-ciphertext',
					fieldName: 'file',
				},
			},
		});
		// info 自托管凭据编辑已收敛到抽屉：打开抽屉后再断言令牌占位
		const endpoint = screen.getByLabelText('自托管上传端点');
		const row = endpoint.closest('.ref-settings-agent-card-row') as HTMLElement;
		fireEvent.click(within(row).getByRole('button', { name: '编辑' }));
		const body = await waitFor(() => {
			const el = document.querySelector('.ant-drawer-body');
			if (!el) {
				throw new Error('self-hosted drawer not open');
			}
			return el as HTMLElement;
		});
		const drawer = within(body);
		const tokenInput = drawer.getByLabelText('自托管令牌');
		expect(tokenInput).toHaveValue('');
		expect(tokenInput).toHaveAttribute('placeholder', '已保存（留空保持不变）');
		expect(drawer.getByText('清除已保存令牌')).toBeInTheDocument();
	});

	it('开启后渲染优先级、provider 文件、自托管、缓存与统计字段', async () => {
		await renderCard({
			...defaultAgentCustomization(),
			blobBroker: { enabled: true },
		});
		expect(screen.getByLabelText('上传器优先级')).toHaveValue(
			'provider-files,self-hosted',
		);
		expect(
			screen.getByRole('switch', { name: 'OpenAI Files' }),
		).toHaveAttribute('aria-checked', 'true');
		expect(
			screen.getByRole('switch', { name: 'Anthropic Files' }),
		).toHaveAttribute('aria-checked', 'true');
		expect(screen.getByLabelText('自托管上传端点')).toBeInTheDocument();
		expect(screen.getByLabelText('缓存容量（MB）')).toHaveValue(256);
		expect(screen.getByLabelText('缓存保留窗口（小时）')).toHaveValue(168);
		expect(await screen.findByTestId('blob-broker-stats')).toBeInTheDocument();
		// info 自托管令牌位于编辑抽屉内，打开后断言
		const endpoint = screen.getByLabelText('自托管上传端点');
		const row = endpoint.closest('.ref-settings-agent-card-row') as HTMLElement;
		fireEvent.click(within(row).getByRole('button', { name: '编辑' }));
		const body = await waitFor(() => {
			const el = document.querySelector('.ant-drawer-body');
			if (!el) {
				throw new Error('self-hosted drawer not open');
			}
			return el as HTMLElement;
		});
		expect(within(body).getByLabelText('自托管令牌')).toBeInTheDocument();
	});
});
