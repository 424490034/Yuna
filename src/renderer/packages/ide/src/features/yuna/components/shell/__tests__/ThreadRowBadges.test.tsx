/**
 * 会话列表行徽标测试：
 * 当前会话展示 Current；fork 会话展示 Fork 且 title 为父会话标题；普通会话不渲染徽标。
 */
import { render } from '@testing-library/react';
import { I18nProvider } from '../../../i18n/I18nContext';
import { ThreadRowBadges } from '../ThreadRowBadges';

/** 徽标组入参（与组件 Props 同构） */
type BadgeProps = {
	isCurrent: boolean;
	isFork: boolean;
	forkParentTitle?: string;
};

/** 渲染徽标组并返回容器 */
function renderBadges(props: BadgeProps) {
	return render(
		<I18nProvider>
			<ThreadRowBadges {...props} />
		</I18nProvider>,
	);
}

/** 当前会话展示 Current 徽标 */
it('当前会话展示 Current 徽标', () => {
	const { container } = renderBadges({ isCurrent: true, isFork: false });
	const badge = container.querySelector('.ref-thread-badge--current');
	expect(badge).not.toBeNull();
	expect(badge?.textContent).toBe('当前');
});

/** fork 会话展示 Fork 徽标，title 携带父会话标题 */
it('fork 会话展示 Fork 徽标并携带父标题提示', () => {
	const { container } = renderBadges({
		isCurrent: false,
		isFork: true,
		forkParentTitle: '父会话标题',
	});
	const badge = container.querySelector<HTMLElement>('.ref-thread-badge--fork');
	expect(badge).not.toBeNull();
	expect(badge?.textContent).toBe('分叉');
	expect(badge?.getAttribute('title')).toBe('从「父会话标题」分叉');
});

/** 父标题缺失时回落通用提示，不隐藏 Fork 徽标 */
it('父标题缺失时回落通用提示', () => {
	const { container } = renderBadges({ isCurrent: false, isFork: true });
	const badge = container.querySelector<HTMLElement>('.ref-thread-badge--fork');
	expect(badge?.getAttribute('title')).toBe('分叉会话');
});

/** 普通会话不渲染任何徽标（避免空节点参与布局） */
it('普通会话不渲染徽标', () => {
	const { container } = renderBadges({ isCurrent: false, isFork: false });
	expect(container.querySelector('.ref-thread-badges')).toBeNull();
	expect(container.querySelector('.ref-thread-badge')).toBeNull();
});
