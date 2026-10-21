/**
 * ServiceListPanel 单测 — 常驻服务列表视图。
 *
 * 覆盖：能力关闭时不渲染；能力开启时渲染服务条目（名称/状态/模式）；
 * 空态；守护进程不可用时的错误提示；动作按钮触发对应 RPC。
 */
import { render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { I18nProvider } from '../../../i18n/I18nContext';
import { ServiceListPanel } from '../ServiceListPanel';

/** RPC 调��记录 */
const calls: { action: string; args?: unknown[] }[] = [];

/** 模拟的 RPC 响应（按动作分派） */
const responses: Record<string, unknown> = {
	'services:capability': { ok: true, enabled: true },
	'services:list': {
		ok: true,
		services: [
			{
				name: 'dev-server',
				state: 'ready',
				mode: 'persist',
				pid: 4242,
				startedAt: Date.now() - 5000,
				ready: true,
			},
		],
	},
	'services:logs': { ok: true, text: 'listening on 3000' },
	'services:stop': { ok: true, statusText: 'dev-server — exited' },
	'services:restart': { ok: true, statusText: 'dev-server — running' },
};

jest.mock('../../../apis/service', () => ({
	buildServiceBody: (action: string, args: unknown[] = []) => ({ action, args, yunaWinId: 'win-test' }),
	useListServices: () => [
		{},
		async (config: { data: { action: string; args?: unknown[] } }) => {
			calls.push({ action: config.data.action, args: config.data.args });
			return { data: responses[config.data.action] ?? { ok: false, error: 'x' } };
		},
	],
	useReadServiceLogs: () => [
		{},
		async (config: { data: { action: string; args?: unknown[] } }) => {
			calls.push({ action: config.data.action, args: config.data.args });
			return { data: responses[config.data.action] ?? { ok: false, error: 'x' } };
		},
	],
	useStopService: () => [
		{},
		async (config: { data: { action: string; args?: unknown[] } }) => {
			calls.push({ action: config.data.action, args: config.data.args });
			return { data: responses[config.data.action] ?? { ok: false, error: 'x' } };
		},
	],
	useRestartService: () => [
		{},
		async (config: { data: { action: string; args?: unknown[] } }) => {
			calls.push({ action: config.data.action, args: config.data.args });
			return { data: responses[config.data.action] ?? { ok: false, error: 'x' } };
		},
	],
}));

describe('ServiceListPanel 常驻服务列表', () => {
	beforeEach(() => {
		calls.length = 0;
		responses['services:capability'] = { ok: true, enabled: true };
		responses['services:list'] = {
			ok: true,
			services: [
				{
					name: 'dev-server',
					state: 'ready',
					mode: 'persist',
					pid: 4242,
					startedAt: Date.now() - 5000,
					ready: true,
				},
			],
		};
	});

	it('能力关闭时不渲染任何内容', async () => {
		responses['services:capability'] = { ok: true, enabled: false };
		const { container } = render(
			<I18nProvider>
				<ServiceListPanel />
			</I18nProvider>,
		);
		await waitFor(() => {
			expect(calls.some((call) => call.action === 'services:capability')).toBe(true);
		});
		expect(container.querySelector('[data-testid="service-list-panel"]')).toBeNull();
	});

	it('能力开启时渲染服务条目（名称、状态、模式）', async () => {
		render(
			<I18nProvider>
				<ServiceListPanel />
			</I18nProvider>,
		);
		await waitFor(() => {
			expect(screen.getByText('dev-server')).toBeTruthy();
		});
		expect(screen.getByText(/ready/)).toBeTruthy();
		expect(screen.getByText(/persist/)).toBeTruthy();
	});

	it('无服务时展示空态', async () => {
		responses['services:list'] = { ok: true, services: [] };
		render(
			<I18nProvider>
				<ServiceListPanel />
			</I18nProvider>,
		);
		await waitFor(() => {
			expect(screen.getByTestId('service-list-empty')).toBeTruthy();
		});
	});

	it('守护进程不可用时展示错误原因', async () => {
		responses['services:list'] = { ok: false, error: 'service status unavailable: daemon not reachable' };
		render(
			<I18nProvider>
				<ServiceListPanel />
			</I18nProvider>,
		);
		await waitFor(() => {
			expect(screen.getByTestId('service-list-error').textContent).toContain('daemon not reachable');
		});
	});

	it('点击停止按钮触发停止动作', async () => {
		render(
			<I18nProvider>
				<ServiceListPanel />
			</I18nProvider>,
		);
		await waitFor(() => {
			expect(screen.getByText('dev-server')).toBeTruthy();
		});
		screen.getByText('停止').click();
		await waitFor(() => {
			expect(
				calls.some((call) => call.action === 'services:stop' && call.args?.[0] === 'dev-server'),
			).toBe(true);
		});
	});
});
