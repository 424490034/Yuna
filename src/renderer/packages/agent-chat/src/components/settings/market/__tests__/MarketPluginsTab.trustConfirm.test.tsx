import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

/** 安装任务 start 桩 */
const mockStart = jest.fn(async (_params: unknown): Promise<void> => undefined);
/** 安装任务运行态（用例可切换） */
const mockInstallState = { running: false };
/** 风险确认弹框桩 */
const mockConfirm = jest.fn();

jest.mock('../../../../i18n', () => {
	// 稳定性关键：t 函数引用跨渲染不变，避免依赖 t 的 useCallback/effect 反复重建触发循环
	const t = (key: string): string => key;
	return { useI18n: () => ({ t }) };
});

jest.mock('../../SettingsOverlayShells', () => ({
	settingsOverlayConfirm: (options: unknown) => mockConfirm(options),
}));

jest.mock('../../plugins/usePluginInstallJob', () => ({
	usePluginInstallJob: () => ({
		job: null,
		activeParams: null,
		starting: false,
		cancelling: false,
		running: mockInstallState.running,
		start: mockStart,
		cancel: jest.fn(),
		retry: jest.fn(),
		answerBuildApproval: jest.fn(),
	}),
}));

jest.mock('../MarketGridCard', () => ({
	MarketChips: () => null,
	MarketEmpty: ({ text }: { text: string }) => <div>{text}</div>,
	MarketGrid: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
	MarketGridCard: ({ name, action }: { name?: string; action?: ReactNode }) => (
		<div data-testid="market-card">
			<span>{name}</span>
			{action}
		</div>
	),
	MarketGridSkeleton: () => null,
}));

jest.mock('../MarketFeaturedSection', () => ({
	MarketFeaturedSection: () => null,
}));

jest.mock('../../plugins/PluginInstallProgressCard', () => ({
	PluginInstallProgressCard: () => null,
}));

jest.mock('../../../../extensions/PluginSlotOutlet', () => ({
	PluginSlotOutlet: () => null,
}));

jest.mock('../../../common/VoidSelect', () => ({
	VoidSelect: () => null,
}));

import { MarketPluginsTab } from '../MarketPluginsTab';

/** 构造最小平台 shell：市场状态返回一个待安装插件条目 */
function buildShell(): NonNullable<Window['yunaShell']> {
	const invoke = jest.fn(async (channel: string): Promise<unknown> => {
		if (channel === 'plugins:getState') {
			return {
				ok: true,
				marketplaces: [
					{
						name: 'demo-market',
						canRefresh: false,
						plugins: [
							{
								name: 'dsh-context',
								description: 'context insights',
								sourceKind: 'marketplace',
								version: '0.97.0',
								tags: [],
								installs: [],
							},
						],
					},
				],
				installed: [],
				caseConflicts: [],
			};
		}
		if (channel === 'plugins:pickUserDirectory') {
			return { ok: true, path: 'D:\\plugins\\dropped-plugin' };
		}
		return { ok: true };
	});
	return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

/** 构造组件必填 props */
function buildProps(overrides: Record<string, unknown> = {}) {
	return {
		shell: buildShell(),
		workspaceOpen: true,
		dropDir: null,
		onClearDropDir: jest.fn(),
		localInstallSignal: 0,
		...overrides,
	} as Parameters<typeof MarketPluginsTab>[0];
}

/** 从最近一次确认调用取 options 并执行 onOk */
async function acceptLastConfirm(): Promise<void> {
	const options = mockConfirm.mock.calls.at(-1)?.[0] as { onOk?: () => Promise<void> };
	await act(async () => {
		await options.onOk?.();
	});
}

beforeEach(() => {
	mockStart.mockClear();
	mockConfirm.mockClear();
	mockInstallState.running = false;
});

afterEach(() => {
	cleanup();
});

describe('MarketPluginsTab 安装前风险确认', () => {
	it('拖入本地插件目录先弹可信来源确认，确认后才发起安装任务', async () => {
		const onClearDropDir = jest.fn();
		render(<MarketPluginsTab {...buildProps({ dropDir: 'D:\\plugins\\my-dsh-plugin', onClearDropDir })} />);
		await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
		const options = mockConfirm.mock.calls[0]?.[0] as {
			title: string;
			content: string;
			okText: string;
			onOk: () => Promise<void>;
		};
		expect(options.title).toBe('settings.plugins.installTrustTitle');
		expect(options.content).toBe('settings.plugins.installTrustContent');
		expect(options.okText).toBe('settings.plugins.installTrustConfirm');
		expect(mockStart).not.toHaveBeenCalled();
		expect(onClearDropDir).toHaveBeenCalledTimes(1);
		await acceptLastConfirm();
		expect(mockStart).toHaveBeenCalledWith({ pluginName: 'D:\\plugins\\my-dsh-plugin', scope: 'user' });
	});

	it('页头本地安装选择目录后先确认，确认后以 user 范围安装', async () => {
		const props = buildProps();
		const { rerender } = render(<MarketPluginsTab {...props} />);
		rerender(<MarketPluginsTab {...props} localInstallSignal={1} />);
		await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
		expect(mockStart).not.toHaveBeenCalled();
		await acceptLastConfirm();
		expect(mockStart).toHaveBeenCalledWith({ pluginName: 'D:\\plugins\\dropped-plugin', scope: 'user' });
	});

	it('市场卡片安装同样先确认，确认后携带市场来源与作用域', async () => {
		render(<MarketPluginsTab {...buildProps()} />);
		const installButton = await screen.findByRole('button', { name: 'market.card.install' });
		fireEvent.click(installButton);
		await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
		expect(mockStart).not.toHaveBeenCalled();
		await acceptLastConfirm();
		expect(mockStart).toHaveBeenCalledWith({
			marketplaceName: 'demo-market',
			pluginName: 'dsh-context',
			scope: 'user',
		});
	});

	it('安装任务运行中不重复弹确认', async () => {
		mockInstallState.running = true;
		render(<MarketPluginsTab {...buildProps({ dropDir: 'D:\\plugins\\my-dsh-plugin' })} />);
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(mockConfirm).not.toHaveBeenCalled();
		expect(mockStart).not.toHaveBeenCalled();
	});
});
