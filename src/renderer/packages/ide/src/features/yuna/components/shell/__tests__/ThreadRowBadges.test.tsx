/**
 * 会话列表行徽标测试：
 * 当前会话展示 Current；fork 会话展示 Fork 且 title 为父会话标题；普通会话不渲染徽标；
 * 末轮状态与置顶按优先级展示，数据缺失隐藏且不重复。
 */
import { render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import type { ThreadTurnStatus } from '../../../../../../../agent-chat/src/types/threadTypes';
import { ThreadRowBadges } from '../../../../../../../agent-chat/src/components/shell/ThreadRowBadges';

/** 徽标组入参（与组件 Props 同构） */
type BadgeProps = {
	isCurrent: boolean;
	isFork: boolean;
	forkParentTitle?: string;
	turnStatus?: ThreadTurnStatus;
	pinned?: boolean;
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

/** 三种末轮状态分别渲染对应徽标 */
it('末轮状态渲染 Interrupted/Error/Aborted 徽标', () => {
	const cases: Array<[ThreadTurnStatus, string, string]> = [
		['interrupted', '.ref-thread-badge--interrupted', '已中断'],
		['error', '.ref-thread-badge--error', '错误'],
		['aborted', '.ref-thread-badge--aborted', '已中止'],
	];
	for (const [turnStatus, selector, label] of cases) {
		const { container, unmount } = renderBadges({ isCurrent: false, isFork: false, turnStatus });
		expect(container.querySelector(selector)?.textContent).toBe(label);
		unmount();
	}
});

/** 置顶会话渲染 Pinned 徽标 */
it('置顶会话渲染 Pinned 徽标', () => {
	const { container } = renderBadges({ isCurrent: false, isFork: false, pinned: true });
	expect(container.querySelector('.ref-thread-badge--pinned')?.textContent).toBe('置顶');
});

/** 多徽标按优先级顺序渲染，且超过上限时裁剪 Pinned */
it('多徽标按优先级渲染并裁剪低优先级', () => {
	const { container } = renderBadges({
		isCurrent: true,
		isFork: true,
		forkParentTitle: '父会话标题',
		turnStatus: 'error',
		pinned: true,
	});
	const order = [...container.querySelectorAll('.ref-thread-badge')].map((node) =>
		node.className.replace(/.*ref-thread-badge--/, ''),
	);
	expect(order).toEqual(['current', 'fork', 'error']);
	expect(container.querySelector('.ref-thread-badge--pinned')).toBeNull();
});

/** 无 fork 数据时不渲染 Fork，即便提供了父标题 */
it('无 fork 数据时不显示父标题 tooltip', () => {
	const { container } = renderBadges({
		isCurrent: false,
		isFork: false,
		forkParentTitle: '父会话标题',
	});
	expect(container.querySelector('.ref-thread-badge--fork')).toBeNull();
});

/** 徽标种类不重复（Current 行同时置顶也不会重复） */
it('徽标种类不重复', () => {
	const { container } = renderBadges({ isCurrent: true, isFork: false, pinned: true });
	const kinds = [...container.querySelectorAll('.ref-thread-badge')].map((node) =>
		node.className.replace(/.*ref-thread-badge--/, ''),
	);
	expect(new Set(kinds).size).toBe(kinds.length);
});
