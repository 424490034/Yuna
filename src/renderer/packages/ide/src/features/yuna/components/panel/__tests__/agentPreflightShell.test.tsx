/**
 * 过程区壳头文案回归：
 * 回合已结束、只剩后台任务在跑时显示「后台任务运行中，等待结果…」且不再转圈；
 * 回合内生成仍显示「正在分析…」并带 spinner；回合结束且无后台任务回到「分析完成」。
 */
import type { ComponentProps } from 'react';
import { render } from '@testing-library/react';
import { I18nProvider } from '../../../i18n/I18nContext';
import { AgentPreflightShell } from '../AgentPreflightShell';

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

it('回合内生成仍显示「正在分析…」并带 spinner', () => {
	const { container } = renderShell({ liveTurn: true, phase: 'thinking', hasOutcome: false });

	expect(container.querySelector('.ref-preflight-shell-summary')?.textContent).toBe('正在分析…');
	expect(container.querySelector('.ref-preflight-shell-spinner')).not.toBeNull();
	expect(container.querySelector('.ref-preflight-shell')?.classList.contains('is-pending')).toBe(true);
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
