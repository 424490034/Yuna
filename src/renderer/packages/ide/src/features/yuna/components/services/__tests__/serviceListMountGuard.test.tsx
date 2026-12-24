/**
 * serviceListMountGuard.test — 常驻服务面板的挂载与会话作用域守卫。
 *
 * 面板是会话视图：只在存在对话的会话渲染，无对话的新会话不出现常驻服务面板；
 * 能力开关关闭时不渲染面板；会话切换后不复用上一会话的服务条目与日志正文。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { ServiceListMount, ServiceListPanel } from '../../../../../../../agent-chat/src/components/services/ServiceListPanel';

/** RPC 调用记录 */
const calls: { action: string; args?: unknown[] }[] = [];

/** 模拟的 RPC 响应（按动作分派；函数形式按入参动态返回） */
const responses: Record<string, unknown> = {};

/** 默认服务条目（用于验证会话切换后不复用上一会话数据） */
const DEFAULT_SERVICES = [
	{ name: 'dev-server', state: 'ready', mode: 'persist', pid: 4242, startedAt: Date.now() - 5000, ready: true },
	{ name: 'web-worker', state: 'running', mode: 'session', pid: 4243, startedAt: Date.now() - 2000, ready: true },
];

jest.mock('../../../../../../../agent-chat/src/apis/service', () => {
	/** 模拟一次 RPC 调用 */
	const request = async (config: { data: { action: string; args?: unknown[] } }) => {
		calls.push({ action: config.data.action, args: config.data.args });
		const payload = responses[config.data.action];
		const data = typeof payload === 'function' ? payload(config.data.args) : payload;
		return { data: data ?? { ok: false, error: 'x' } };
	};
	return {
		buildServiceBody: (action: string, args: unknown[] = []) => ({ action, args, yunaWinId: 'win-test' }),
		useListServices: () => [{}, request],
		useReadServiceLogs: () => [{}, request],
		useStopService: () => [{}, request],
		useRestartService: () => [{}, request],
	};
});

/** 聊天面板源码路径（用于校验挂载接线） */
const CHAT_PANEL_PATH = join(
	'src/renderer/packages/agent-chat/src/components/panel/AgentChatPanel.tsx',
);

/** 定位指定服务的动作按钮 */
function actionButton(container: HTMLElement, serviceName: string, action: string): HTMLButtonElement {
	const item = container.querySelector(`[data-service-name="${serviceName}"]`);
	const button = item?.querySelector(`[data-action="${action}"]`);
	if (!(button instanceof HTMLButtonElement)) {
		throw new Error(`未找到服务 ${serviceName} 的动作按钮 ${action}`);
	}
	return button;
}

describe('常驻服务面板挂载守卫', () => {
	beforeEach(() => {
		calls.length = 0;
		responses['services:capability'] = { ok: true, enabled: true };
		responses['services:list'] = { ok: true, services: [] };
		responses['services:logs'] = { ok: true, text: 'listening on 3000' };
	});

	it('无对话时不挂载常驻服务面板', () => {
		const { container } = render(
			<I18nProvider>
				<ServiceListMount hasConversation={false} threadId="thread-1" />
			</I18nProvider>,
		);
		expect(container.querySelector('[data-testid="service-list-panel"]')).toBeNull();
		expect(container.querySelector('.ref-service-list')).toBeNull();
	});

	it('有对话时挂载常驻服务面板', async () => {
		responses['services:list'] = { ok: true, services: DEFAULT_SERVICES };
		const { container } = render(
			<I18nProvider>
				<ServiceListMount hasConversation threadId="thread-1" />
			</I18nProvider>,
		);
		await waitFor(() => {
			expect(screen.getByTestId('service-list-panel')).toBeTruthy();
		});
		expect(container.querySelector('.ref-service-list')).toBeTruthy();
	});

	it('有对话但无服务时整卡隐藏', async () => {
		// beforeEach 已将 services:list 置为空列表
		const { container } = render(
			<I18nProvider>
				<ServiceListMount hasConversation threadId="thread-1" />
			</I18nProvider>,
		);
		await waitFor(() => {
			expect(calls.some((call) => call.action === 'services:list')).toBe(true);
		});
		expect(container.querySelector('[data-testid="service-list-panel"]')).toBeNull();
	});

	it('聊天面板按 hasConversation 驱动面板挂载', () => {
		const source = readFileSync(CHAT_PANEL_PATH, 'utf8');
		expect(source).toContain('<ServiceListMount hasConversation={hasConversation}');
	});

	it('能力关闭时不渲染任何内容', async () => {
		responses['services:capability'] = { ok: false, enabled: false };
		const { container } = render(
			<I18nProvider>
				<ServiceListMount hasConversation threadId="thread-1" />
			</I18nProvider>,
		);
		await waitFor(() => {
			expect(calls.some((call) => call.action === 'services:capability')).toBe(true);
		});
		expect(container.querySelector('[data-testid="service-list-panel"]')).toBeNull();
	});

	it('列举请求透传会话 threadId', async () => {
		render(
			<I18nProvider>
				<ServiceListMount hasConversation threadId="thread-1001" />
			</I18nProvider>,
		);
		await waitFor(() => {
			expect(calls.some((call) => call.action === 'services:list' && call.args?.[0] === 'thread-1001')).toBe(true);
		});
	});

	it('切换会话后不复用上一会话的服务条目与日志正文', async () => {
		responses['services:list'] = (args: unknown[]) => ({
			ok: true,
			services:
				args?.[0] === 'thread-1' ? DEFAULT_SERVICES : [{ ...DEFAULT_SERVICES[0], name: 'other-server' }],
		});
		const { container, rerender } = render(
			<I18nProvider>
				<ServiceListPanel threadId="thread-1" />
			</I18nProvider>,
		);
		await waitFor(() => {
			expect(screen.getByText('dev-server')).toBeTruthy();
		});
		fireEvent.click(actionButton(container, 'dev-server', 'logs'));
		await waitFor(() => {
			expect(screen.getByTestId('service-list-logs').textContent).toContain('listening on 3000');
		});
		rerender(
			<I18nProvider>
				<ServiceListPanel threadId="thread-2" />
			</I18nProvider>,
		);
		await waitFor(() => {
			expect(screen.getByText('other-server')).toBeTruthy();
		});
		expect(screen.queryByText('dev-server')).toBeNull();
		expect(screen.queryByTestId('service-list-logs')).toBeNull();
	});
});
