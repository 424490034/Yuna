/**
 * 自动重试进行状态行测试：
 * 无重试不渲染；展示次数/上限与原因；有 deadline 时展示倒计时；无 deadline 不展示倒计时。
 */
import { render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import type { AutoRetryStatusSnapshot } from '../../../../../../../agent-chat/src/hooks/autoRetryStore';
import { ComposerRetryStatusBar } from '../ComposerRetryStatusBar';

/** 基线重试快照（第 1/3 次，网络波动） */
function makeRetry(overrides: Partial<AutoRetryStatusSnapshot> = {}): AutoRetryStatusSnapshot {
	return {
		attempt: 1,
		maxAttempts: 3,
		reason: 'network',
		...overrides,
	};
}

/** 无重试：零痕迹（渲染 null） */
it('无重试时不渲染状态行', () => {
	const { container } = render(
		<I18nProvider>
			<ComposerRetryStatusBar retry={null} />
		</I18nProvider>,
	);
	expect(container.querySelector('[data-role="auto-retry-status"]')).toBeNull();
});

/** 有重试：展示次数/上限与原因 */
it('渲染重试次数/上限与原因', () => {
	const { container } = render(
		<I18nProvider>
			<ComposerRetryStatusBar retry={makeRetry()} />
		</I18nProvider>,
	);
	const bar = container.querySelector('[data-role="auto-retry-status"]');
	expect(bar).not.toBeNull();
	expect(bar?.textContent).toContain('1');
	expect(bar?.textContent).toContain('3');
	expect(bar?.textContent).toContain('网络波动');
});

/** 有 deadline：展示秒级倒计时（上限向上取整） */
it('有 deadline 时展示倒计时', () => {
	const deadlineEpochMs = Date.now() + 3000;
	const { container } = render(
		<I18nProvider>
			<ComposerRetryStatusBar retry={makeRetry({ deadlineEpochMs })} />
		</I18nProvider>,
	);
	const bar = container.querySelector('[data-role="auto-retry-status"]');
	expect(bar?.textContent).toContain('秒后继续');
});

/** 无 deadline：只显示次数/原因，不显示倒计时 */
it('无 deadline 时不展示倒计时', () => {
	const { container } = render(
		<I18nProvider>
			<ComposerRetryStatusBar retry={makeRetry()} />
		</I18nProvider>,
	);
	const bar = container.querySelector('[data-role="auto-retry-status"]');
	expect(bar?.textContent).not.toContain('秒后继续');
});
