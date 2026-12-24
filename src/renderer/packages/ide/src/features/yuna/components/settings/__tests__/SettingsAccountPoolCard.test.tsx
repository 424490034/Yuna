/**
 * SettingsAccountPoolCard.test — 账户池默认渲染、保存参数、校验拒绝与统计展示。
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { defaultAgentCustomization, type AgentCustomization } from '../../../../../../../agent-chat/src/types/agentSettingsTypes';
import { SettingsAccountPoolCard } from '../../../../../../../agent-chat/src/components/settings/SettingsAccountPoolCard';

/** 平台账户替身 */
const mockRefresh = jest.fn(async () => undefined);

jest.mock('../../../../../../../agent-chat/src/hooks/useOpenClawAccounts', () => ({
	useOpenClawAccounts: () => ({
		accounts: [
			{ id: 'a1', name: '账户 A' },
			{ id: 'a2', name: '账户 B' },
		],
		loading: false,
		refresh: mockRefresh,
	}),
}));

/** 待决 promise（非统计用例挂起请求，避免异步状态更新落在 act 之外） */
function pendingResponse(): Promise<never> {
	return new Promise<never>(() => undefined);
}

/** 账户池统计成功响应 */
function resolvedPoolStats() {
	return {
		data: {
			ok: true,
			accountPools: {
				pools: [{ poolId: 'p1', active: 1, usedThisMinute: 3, sessions: 2, accounts: [] }],
				leases: 1,
			},
		},
	};
}

/** 账户池统计替身 */
const mockPoolStatsFetch = jest.fn();

jest.mock('../../../../../../../agent-chat/src/apis/agentRuntime', () => ({
	useAgentAccountPoolStatsRpc: () => [{}, mockPoolStatsFetch],
}));

/** 渲染卡片 */
function renderCard(value: AgentCustomization) {
	const onChange = jest.fn();
	render(
		<I18nProvider>
			<SettingsAccountPoolCard value={value} onChange={onChange} />
		</I18nProvider>,
	);
	return { onChange };
}

/** 含一个账户池的智能体设置 */
function valueWithPool(accounts: string[]): AgentCustomization {
	return {
		...defaultAgentCustomization(),
		accountPools: {
			pools: {
				p1: {
					id: 'p1',
					label: '主池',
					accounts,
					limits: { maxConcurrent: 1, maxPerMinute: 60, maxPerSession: 10 },
				},
			},
			defaultPoolId: 'p1',
			subagentPools: {},
		},
	};
}

describe('SettingsAccountPoolCard', () => {
	beforeEach(() => {
		mockPoolStatsFetch.mockReset();
		mockPoolStatsFetch.mockImplementation(pendingResponse);
		mockRefresh.mockClear();
	});

	it('未配置池时展示空态与统计区', async () => {
		renderCard(defaultAgentCustomization());
		expect(screen.getByTestId('settings-account-pool-card')).toBeInTheDocument();
		expect(screen.getByText('尚未配置账户池。')).toBeInTheDocument();
		expect(await screen.findByTestId('account-pool-stats')).toBeInTheDocument();
	});

	it('保存时回传归一化账户池设置', async () => {
		const { onChange } = renderCard(defaultAgentCustomization());
		// info 新增账户池打开编辑抽屉，填写后在抽屉内保存草稿
		fireEvent.click(screen.getByRole('button', { name: '新增账户池' }));
		const body = await waitFor(() => {
			const el = document.querySelector('.ant-drawer-body');
			if (!el) {
				throw new Error('pool editor drawer not open');
			}
			return el as HTMLElement;
		});
		const drawer = within(body);
		fireEvent.change(drawer.getByLabelText('池 id'), { target: { value: 'team' } });
		fireEvent.change(drawer.getByLabelText('展示名'), { target: { value: '团队池' } });
		const accountChip = drawer.getByText('账户 A').closest('button');
		expect(accountChip).not.toBeNull();
		if (accountChip) {
			fireEvent.click(accountChip);
		}
		fireEvent.change(drawer.getByLabelText('并发上限'), { target: { value: '2' } });
		fireEvent.click(drawer.getByRole('button', { name: '保存' }));
		// info 抽屉保存后回到卡片，点击卡片整体保存触发 onChange
		fireEvent.click(screen.getByRole('button', { name: '保存账户池' }));

		expect(onChange).toHaveBeenCalledTimes(1);
		expect(onChange).toHaveBeenCalledWith(
			expect.objectContaining({
				accountPools: expect.objectContaining({
					pools: {
						team: {
							id: 'team',
							label: '团队池',
							accounts: ['a1'],
							limits: { maxConcurrent: 2, maxPerMinute: 0, maxPerSession: 0 },
						},
					},
				}),
			}),
		);
	});

	it('未知账户阻止提交并展示提示', () => {
		const { onChange } = renderCard(valueWithPool(['ghost']));
		fireEvent.click(screen.getByRole('button', { name: '保存账户池' }));
		expect(onChange).not.toHaveBeenCalled();
		expect(screen.getByTestId('account-pool-validation-error')).toHaveTextContent(
			'账户池 p1 引用未知账户: ghost',
		);
	});

	it('展示账户池运行时统计', async () => {
		mockPoolStatsFetch.mockImplementation(async () => resolvedPoolStats());
		renderCard(valueWithPool(['a1']));
		const cell = await screen.findByTestId('account-pool-stats-p1');
		expect(cell).toHaveTextContent('并发 1 · 每分钟 3 · 会话 2');
		expect(screen.getByTestId('account-pool-stats')).toHaveTextContent('在途租约');
		await waitFor(() => expect(mockPoolStatsFetch).toHaveBeenCalled());
	});
});
