/**
 * 过程区壳头文案与自动收起回归：
 * 回合已结束、只剩后台任务在跑时显示「后台任务运行中，等待结果…」且不再转圈；
 * 回合内生成显示「正在思考…」并带 spinner，请求诊断状态以括号并入同一行；
 * 首个结果出现即自动收起，把版面让给正文答案。
 */
import type { ComponentProps } from 'react';
import { act, render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { AgentPreflightShell } from '../../../../../../../agent-chat/src/components/panel/AgentPreflightShell';

/** 渲染壳并注入 i18n 上下文（children 由本函数固定注入） */
function renderShell(props: Omit<ComponentProps<typeof AgentPreflightShell>, 'children'>) {
	return render(
		<I18nProvider>
			<AgentPreflightShell {...props}>
				<span>过程内容</span>
			</AgentPreflightShell>
		</I18nProvider>,
	);
}

it('等后台任务时壳头显示「后台任务运行中」且不再转圈', () => {
	const { container } = renderShell({ liveTurn: false, hasOutcome: true, awaitingAsyncWork: true });

	expect(container.querySelector('.ref-preflight-shell-summary')?.textContent).toBe(
		'后台任务运行中，等待结果…',
	);
	expect(container.querySelector('.ref-preflight-shell')?.classList.contains('is-pending')).toBe(false);
	expect(container.querySelector('.ref-preflight-shell-spinner')).toBeNull();
});

it('回合内生成仍显示「正在思考…」并带 spinner', () => {
	const { container } = renderShell({ liveTurn: true, phase: 'thinking', hasOutcome: false });

	expect(container.querySelector('.ref-preflight-shell-summary')?.textContent).toBe('正在思考…');
	expect(container.querySelector('.ref-preflight-shell-spinner')).not.toBeNull();
	expect(container.querySelector('.ref-preflight-shell')?.classList.contains('is-pending')).toBe(true);
});

it('请求诊断状态以括号并入壳头同一行', () => {
	const { container } = renderShell({
		liveTurn: true,
		phase: 'thinking',
		hasOutcome: false,
		statusNote: '流静默 138s',
	});

	expect(container.querySelector('.ref-preflight-shell-status-note')?.textContent).toBe(
		'（流静默 138s）',
	);
});

it('首个结果出现即自动收起，且不吞掉壳内过程内容', async () => {
	const { container, rerender } = render(
		<I18nProvider>
			<AgentPreflightShell liveTurn hasOutcome={false} phase="thinking">
				<span>过程内容</span>
			</AgentPreflightShell>
		</I18nProvider>,
	);
	expect(container.querySelector('.ref-preflight-shell')?.getAttribute('data-state')).toBe('expanded');

	await act(async () => {
		rerender(
			<I18nProvider>
				<AgentPreflightShell liveTurn hasOutcome phase="streaming">
					<span>过程内容</span>
				</AgentPreflightShell>
			</I18nProvider>,
		);
	});

	expect(container.querySelector('.ref-preflight-shell')?.getAttribute('data-state')).toBe('collapsed');
});

it('用户手动展开后不再被自动收起', async () => {
	const { container, rerender } = render(
		<I18nProvider>
			<AgentPreflightShell liveTurn hasOutcome={false} phase="thinking">
				<span>过程内容</span>
			</AgentPreflightShell>
		</I18nProvider>,
	);
	const toggle = container.querySelector<HTMLButtonElement>('.ref-preflight-shell-toggle');
	await act(async () => {
		toggle?.click();
	});
	await act(async () => {
		toggle?.click();
	});
	expect(container.querySelector('.ref-preflight-shell')?.getAttribute('data-state')).toBe('expanded');

	await act(async () => {
		rerender(
			<I18nProvider>
				<AgentPreflightShell liveTurn hasOutcome phase="streaming">
					<span>过程内容</span>
				</AgentPreflightShell>
			</I18nProvider>,
		);
	});

	expect(container.querySelector('.ref-preflight-shell')?.getAttribute('data-state')).toBe('expanded');
});

it('回合结束且无后台任务时回到「分析完成」', () => {
	const { container } = renderShell({ liveTurn: false, hasOutcome: true });

	expect(container.querySelector('.ref-preflight-shell-summary')?.textContent).toBe('分析完成');
});

it('等后台任务时渲染「停止等待」入口并触发回调', () => {
	const onStopAwaitingAsyncWork = jest.fn();
	const { container } = renderShell({
		liveTurn: false,
		hasOutcome: true,
		awaitingAsyncWork: true,
		onStopAwaitingAsyncWork,
	});

	const stop = container.querySelector<HTMLButtonElement>('.ref-preflight-shell-stop');
	expect(stop).not.toBeNull();
	expect(stop?.getAttribute('aria-label')).toBe('停止等待');
	stop?.click();
	expect(onStopAwaitingAsyncWork).toHaveBeenCalledTimes(1);
});

it('非等待态不渲染「停止等待」入口', () => {
	const { container } = renderShell({
		liveTurn: true,
		hasOutcome: false,
		onStopAwaitingAsyncWork: jest.fn(),
	});

	expect(container.querySelector('.ref-preflight-shell-stop')).toBeNull();
});
