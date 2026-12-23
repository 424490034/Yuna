/**
 * ServiceListPanel 单测 — 常驻服务列表视图。
 *
 * 覆盖：主题 class（ref-service-list*）渲染；三种动作各自的在途态与不可重复触发；
 * 并发动作互不影响；列举失败清空条目；动作状态播报（aria-live）；运行时长按分钟级呈现。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { ServiceListPanel } from '../../../../../../../agent-chat/src/components/services/ServiceListPanel';

/** RPC 调用记录 */
const calls: { action: string; args?: unknown[] }[] = [];

/** 在途门：键 → 挂起句柄（存在时该键对应的请求等待释放） */
const gates = new Map<string, { promise: Promise<void> }>();

/** 模拟的 RPC 响应（按动作分派；函数形式按入参动态返回） */
const responses: Record<string, unknown> = {};

/** 构造可手动释放的挂起门 */
function createGate(): { promise: Promise<void>; release: () => void } {
	let release: () => void = () => undefined;
	const promise = new Promise<void>((resolve) => {
		release = () => resolve();
	});
	return { promise, release: () => release() };
}

/** 默认服务条目（两条，用于验证条目之间互不影响） */
const DEFAULT_SERVICES = [
	{ name: 'dev-server', state: 'ready', mode: 'persist', pid: 4242, startedAt: Date.now() - 5000, ready: true },
	{ name: 'web-worker', state: 'running', mode: 'session', pid: 4243, startedAt: Date.now() - 2000, ready: true },
];

jest.mock('../../../../../../../agent-chat/src/apis/service', () => {
	/** 模拟一次 RPC 调用：命中在途门时挂起，等待测试释放 */
	const request = async (config: { data: { action: string; args?: unknown[] } }) => {
		calls.push({ action: config.data.action, args: config.data.args });
		const key = `${config.data.action}:${String(config.data.args?.[0] ?? '')}`;
		const gate = gates.get(key) ?? gates.get(config.data.action);
		if (gate) await gate.promise;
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

/** 渲染面板（含 i18n 上下文） */
function renderPanel(threadId?: string) {
	return render(
		<I18nProvider>
			<ServiceListPanel threadId={threadId} />
		</I18nProvider>,
	);
}

/** 定位指定服务的动作按钮 */
function actionButton(container: HTMLElement, serviceName: string, action: string): HTMLButtonElement {
	const item = container.querySelector(`[data-service-name="${serviceName}"]`);
	const button = item?.querySelector(`[data-action="${action}"]`);
	if (!(button instanceof HTMLButtonElement)) {
		throw new Error(`未找到服务 ${serviceName} 的动作按钮 ${action}`);
	}
	return button;
}

/** 等待面板渲染出指定服务名 */
async function waitForService(name: string): Promise<void> {
	await waitFor(() => expect(screen.getByText(name)).toBeTruthy());
}

/** 等待指定按钮进入在途态 */
async function waitForLoading(button: HTMLButtonElement): Promise<void> {
	await waitFor(() => expect(button.getAttribute('data-loading')).toBe('true'));
}

/** 三种动作的在途态用例 */
const ACTION_CASES = [
	{ action: 'logs', gate: 'services:logs' },
	{ action: 'restart', gate: 'services:restart' },
	{ action: 'stop', gate: 'services:stop' },
];

describe('ServiceListPanel 常驻服务列表', () => {
	beforeEach(() => {
		calls.length = 0;
		gates.clear();
		responses['services:capability'] = { ok: true, enabled: true };
		responses['services:list'] = { ok: true, services: DEFAULT_SERVICES };
		responses['services:logs'] = { ok: true, text: 'listening on 3000' };
		responses['services:stop'] = { ok: true, statusText: 'dev-server — exited' };
		responses['services:restart'] = { ok: true, statusText: 'dev-server — running' };
	});

	it('能力开启时渲染服务条目（名称、状态、模式）', async () => {
		renderPanel();
		await waitForService('dev-server');
		expect(screen.getByText(/ready/)).toBeTruthy();
		expect(screen.getByText(/persist/)).toBeTruthy();
	});

	it('面板各元素使用 ref-service-list* 主题 class', async () => {
		const { container } = renderPanel();
		await waitForService('dev-server');
		const root = container.querySelector('[data-testid="service-list-panel"]');
		expect(root?.classList.contains('ref-service-list')).toBe(true);
		expect(container.querySelector('.ref-service-list-head')).toBeTruthy();
		expect(container.querySelector('.ref-service-list-item')).toBeTruthy();
		expect(container.querySelector('.ref-service-list-dot[data-tone="ready"]')).toBeTruthy();
		expect(container.querySelector('.ref-service-list-name')).toBeTruthy();
		expect(container.querySelector('.ref-service-list-meta')).toBeTruthy();
		expect(container.querySelector('.ref-service-list-actions')).toBeTruthy();
		expect(container.querySelectorAll('.ref-service-list-btn')).toHaveLength(6);
	});

	it('无服务且无错误时整卡隐藏（不再展示空态文案）', async () => {
		responses['services:list'] = { ok: true, services: [] };
		const { container } = renderPanel();
		await waitFor(() => {
			expect(calls.some((call) => call.action === 'services:list')).toBe(true);
		});
		expect(container.querySelector('[data-testid="service-list-panel"]')).toBeNull();
		expect(container.querySelector('.ref-service-list-empty')).toBeNull();
	});

	it('守护进程不可用时展示错误原因', async () => {
		responses['services:list'] = { ok: false, error: 'service status unavailable: daemon not reachable' };
		const { container } = renderPanel();
		await waitFor(() => {
			expect(screen.getByTestId('service-list-error').textContent).toContain('daemon not reachable');
		});
		expect(container.querySelector('.ref-service-list-error')).toBeTruthy();
	});

	it('点击停止按钮触发停止动作', async () => {
		const { container } = renderPanel();
		await waitForService('dev-server');
		fireEvent.click(actionButton(container, 'dev-server', 'stop'));
		await waitFor(() => {
			expect(calls.some((call) => call.action === 'services:stop' && call.args?.[0] === 'dev-server')).toBe(true);
		});
	});

	it.each(ACTION_CASES)(
		'$action 动作在途时按钮呈现在途态且不可重复触发，其它条目不受影响',
		async ({ action, gate }) => {
			const pending = createGate();
			gates.set(gate, pending);
			const { container } = renderPanel();
			await waitForService('dev-server');
			const button = actionButton(container, 'dev-server', action);
			fireEvent.click(button);
			await waitForLoading(button);
			// 在途按钮保留 tab 序列（用 aria-disabled 而非 disabled），并带 aria-busy
			expect(button.disabled).toBe(false);
			expect(button.getAttribute('aria-disabled')).toBe('true');
			expect(button.getAttribute('aria-busy')).toBe('true');
			// 同条目的其它按钮同时置为不可用，避免同条目并发操作
			expect(actionButton(container, 'dev-server', 'logs').getAttribute('aria-disabled')).toBe('true');
			expect(actionButton(container, 'dev-server', 'restart').getAttribute('aria-disabled')).toBe('true');
			// 其它条目不受影响
			const other = actionButton(container, 'web-worker', action);
			expect(other.getAttribute('aria-disabled')).toBe('false');
			expect(other.getAttribute('data-loading')).toBeNull();
			// 在途期间重复点击不产生第二次请求
			fireEvent.click(button);
			expect(calls.filter((call) => call.action === gate).length).toBe(1);
			pending.release();
			await waitFor(() => {
				expect(button.getAttribute('data-loading')).toBeNull();
			});
		},
	);

	it('不同服务的并发动作互不影响：先完成的动作不清除另一条目的在途态', async () => {
		const gateA = createGate();
		const gateB = createGate();
		gates.set('services:stop:dev-server', gateA);
		gates.set('services:stop:web-worker', gateB);
		const { container } = renderPanel();
		await waitForService('dev-server');
		const stopA = actionButton(container, 'dev-server', 'stop');
		const stopB = actionButton(container, 'web-worker', 'stop');
		fireEvent.click(stopA);
		await waitForLoading(stopA);
		fireEvent.click(stopB);
		await waitForLoading(stopB);
		// 两条目各自保持自己的在途态
		expect(stopA.getAttribute('data-loading')).toBe('true');
		expect(stopB.getAttribute('data-loading')).toBe('true');
		// 先完成的动作只清自己的在途态
		gateA.release();
		await waitFor(() => {
			expect(stopA.getAttribute('data-loading')).toBeNull();
		});
		expect(stopB.getAttribute('data-loading')).toBe('true');
		// 仍在途的条目不可重复触发
		fireEvent.click(stopB);
		expect(calls.filter((call) => call.action === 'services:stop' && call.args?.[0] === 'web-worker').length).toBe(1);
		gateB.release();
		await waitFor(() => {
			expect(stopB.getAttribute('data-loading')).toBeNull();
		});
	});

	it('列举失败时清空上一轮条目', async () => {
		const { container } = renderPanel();
		await waitForService('dev-server');
		responses['services:list'] = { ok: false, error: 'daemon not reachable' };
		fireEvent.click(actionButton(container, 'dev-server', 'stop'));
		await waitFor(() => {
			expect(screen.getByTestId('service-list-error')).toBeTruthy();
		});
		expect(screen.queryByText('dev-server')).toBeNull();
	});

	it('动作状态通过 aria-live 状态区播报', async () => {
		const pending = createGate();
		gates.set('services:stop:dev-server', pending);
		const { container } = renderPanel();
		await waitForService('dev-server');
		const status = screen.getByTestId('service-list-status');
		expect(status.getAttribute('aria-live')).toBe('polite');
		fireEvent.click(actionButton(container, 'dev-server', 'stop'));
		await waitFor(() => {
			expect(status.textContent).toContain('正在停止 dev-server');
		});
		pending.release();
		await waitFor(() => {
			expect(status.textContent).toContain('已停止 dev-server');
		});
	});

	it('运行时长按分钟级呈现（不随秒级时钟刷新）', async () => {
		const { container } = renderPanel();
		await waitForService('dev-server');
		const meta = container.querySelector('.ref-service-list-meta');
		expect(meta?.textContent).toMatch(/\d+m/);
		expect(meta?.textContent).not.toMatch(/\d+s/);
	});
});
