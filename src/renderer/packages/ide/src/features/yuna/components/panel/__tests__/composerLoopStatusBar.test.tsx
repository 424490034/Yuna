/**
 * 循环运行状态行测试（AK5）：
 * 无循环零痕迹；运行中渲染「循环运行中 第 N/上限轮」+ 停止入口；
 * 状态随 props 刷新；round 推进更新文案。
 */
import { fireEvent, render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { ComposerLoopStatusBar } from '../../../../../../../agent-chat/src/components/panel/ComposerLoopStatusBar';

/** 基线 props（运行中第 2 轮 / 上限 10） */
function makeProps(overrides: Partial<Parameters<typeof ComposerLoopStatusBar>[0]> = {}) {
	return {
		loop: { status: 'running' as const, round: 2, maxRounds: 10 },
		onStop: jest.fn(),
		stopping: false,
		...overrides,
	};
}

/** 无循环状态：零痕迹（渲染 null） */
it('无循环时不渲染任何内容', () => {
	const { container } = render(
		<I18nProvider>
			<ComposerLoopStatusBar {...makeProps({ loop: null })} />
		</I18nProvider>,
	);
	expect(container.querySelector('[data-role="loop-status-bar"]')).toBeNull();
});

/** 运行中：状态行展示轮次文案 */
it('运行中渲染轮次文案', () => {
	const { container } = render(
		<I18nProvider>
			<ComposerLoopStatusBar {...makeProps()} />
		</I18nProvider>,
	);
	const bar = container.querySelector('[data-role="loop-status-bar"]');
	expect(bar).not.toBeNull();
	expect(bar?.textContent).toContain('2');
	expect(bar?.textContent).toContain('10');
	expect(bar?.textContent).toContain('循环运行中');
});

/** 轮次推进：props 更新后文案随之刷新 */
it('轮次推进后文案刷新', () => {
	const { container, rerender } = render(
		<I18nProvider>
			<ComposerLoopStatusBar {...makeProps()} />
		</I18nProvider>,
	);
	rerender(
		<I18nProvider>
			<ComposerLoopStatusBar {...makeProps({ loop: { status: 'running', round: 3, maxRounds: 10 } })} />
		</I18nProvider>,
	);
	const bar = container.querySelector('[data-role="loop-status-bar"]');
	expect(bar?.textContent).toContain('3');
});

/** 停止入口：点击回调 onStop */
it('点击停止按钮触发 onStop', () => {
	const props = makeProps();
	const { container } = render(
		<I18nProvider>
			<ComposerLoopStatusBar {...props} />
		</I18nProvider>,
	);
	const stopBtn = container.querySelector<HTMLButtonElement>('[data-role="loop-status-stop"]');
	expect(stopBtn).not.toBeNull();
	fireEvent.click(stopBtn!);
	expect(props.onStop).toHaveBeenCalledTimes(1);
});

/** 停止请求进行中：按钮禁用（防重复提交） */
it('停止进行中按钮禁用', () => {
	const { container } = render(
		<I18nProvider>
			<ComposerLoopStatusBar {...makeProps({ stopping: true })} />
		</I18nProvider>,
	);
	const stopBtn = container.querySelector<HTMLButtonElement>('[data-role="loop-status-stop"]');
	expect(stopBtn?.disabled).toBe(true);
});

/** 停止请求进行中：文案切换为「停止中…」并同步 aria/title（loading 文案反馈） */
it('停止进行中文案切换为停止中', () => {
	const { container } = render(
		<I18nProvider>
			<ComposerLoopStatusBar {...makeProps({ stopping: true })} />
		</I18nProvider>,
	);
	const stopBtn = container.querySelector<HTMLButtonElement>('[data-role="loop-status-stop"]');
	expect(stopBtn?.textContent).toBe('停止中…');
	expect(stopBtn?.getAttribute('aria-label')).toBe('停止中…');
	expect(stopBtn?.getAttribute('title')).toBe('停止中…');
});

/** armed 状态（已启动待首个循环体）：同样渲染状态行 */
it('armed 状态渲染状态行', () => {
	const { container } = render(
		<I18nProvider>
			<ComposerLoopStatusBar
				{...makeProps({ loop: { status: 'armed' as const, round: 0, maxRounds: 5 } })}
			/>
		</I18nProvider>,
	);
	expect(container.querySelector('[data-role="loop-status-bar"]')).not.toBeNull();
});
