/**
 * 后台任务结果投递卡片收起/展开交互测试：
 * 默认收起仅标题行；点击标题行切换；外部 ref-aside-expand 事件自动展开；重挂载按 jobId 恢复展开态。
 */
import { act, fireEvent, render } from '@testing-library/react';
import { I18nProvider } from '../../../i18n/I18nContext';
import { ASIDE_EXPAND_EVENT, AsyncJobAsideCard } from '../AsyncJobAsideCard';
import type { ChatAsyncJobMeta } from '../../../types/threadTypes';

/** 构造任务元数据基线 */
function makeMeta(overrides: Partial<ChatAsyncJobMeta> = {}): ChatAsyncJobMeta {
	return {
		jobId: 'job-1',
		type: 'command',
		status: 'completed',
		startTime: 1700000000000,
		label: 'pnpm test',
		...overrides,
	};
}

/** 渲染卡片并返回根元素与查询函数 */
function renderCard(meta: ChatAsyncJobMeta, content = '命令输出文本') {
	const utils = render(
		<I18nProvider>
			<AsyncJobAsideCard meta={meta} content={content} />
		</I18nProvider>,
	);
	const root = utils.container.querySelector<HTMLElement>('.ref-msg-aside');
	if (!root) {
		throw new Error('卡片根节点未渲染');
	}
	return { ...utils, root };
}

/** 默认收起：仅标题行可见，正文与 jobId 隐藏 */
it('默认收起仅展示标题行与状态徽标', () => {
	const { root } = renderCard(makeMeta());
	const head = root.querySelector<HTMLButtonElement>('.ref-msg-aside-head');
	expect(head?.getAttribute('aria-expanded')).toBe('false');
	expect(root.querySelector('.ref-msg-aside-title')?.textContent).toBe('后台任务');
	expect(root.querySelector('.ref-msg-aside-badge')?.textContent).toBe('已完成');
	expect(root.querySelector('.ref-msg-aside-label')).toBeNull();
	expect(root.querySelector('.ref-msg-aside-body')).toBeNull();
	expect(root.querySelector('.ref-msg-aside-foot')).toBeNull();
});

/** 点击标题行展开：正文/label/jobId 出现，再次点击收起 */
it('点击标题行整行切换展开与收起', () => {
	const { root } = renderCard(makeMeta());
	const head = root.querySelector<HTMLButtonElement>('.ref-msg-aside-head');
	if (!head) {
		throw new Error('标题行未渲染');
	}
	fireEvent.click(head);
	expect(head.getAttribute('aria-expanded')).toBe('true');
	expect(root.querySelector('.ref-msg-aside-label')?.textContent).toBe('pnpm test');
	expect(root.querySelector('.ref-msg-aside-body')?.textContent).toBe('命令输出文本');
	expect(root.querySelector('.ref-msg-aside-foot')?.textContent).toBe('job-1');
	fireEvent.click(head);
	expect(head.getAttribute('aria-expanded')).toBe('false');
	expect(root.querySelector('.ref-msg-aside-body')).toBeNull();
});

/** 外部展开请求事件：派发后卡片自动展开（toast 跳转定位链路） */
it('监听 ref-aside-expand 事件自动展开', () => {
	const { root } = renderCard(makeMeta());
	expect(root.querySelector('.ref-msg-aside-body')).toBeNull();
	// info 原生事件触发的状态更新需包裹 act，确保 React 完成渲染后再断言
	act(() => {
		root.dispatchEvent(new CustomEvent(ASIDE_EXPAND_EVENT));
	});
	expect(root.querySelector('.ref-msg-aside-head')?.getAttribute('aria-expanded')).toBe('true');
	expect(root.querySelector('.ref-msg-aside-body')?.textContent).toBe('命令输出文本');
});

/** 重挂载恢复：同 jobId 卸载后重新挂载保持展开态，不同 jobId 不受影响 */
it('重挂载时按 jobId 恢复手动展开态', () => {
	const first = renderCard(makeMeta({ jobId: 'job-keep' }));
	const head = first.root.querySelector<HTMLButtonElement>('.ref-msg-aside-head');
	if (!head) {
		throw new Error('标题行未渲染');
	}
	fireEvent.click(head);
	first.unmount();

	const restored = renderCard(makeMeta({ jobId: 'job-keep' }));
	expect(restored.root.querySelector('.ref-msg-aside-head')?.getAttribute('aria-expanded')).toBe('true');
	restored.unmount();

	const other = renderCard(makeMeta({ jobId: 'job-other' }));
	expect(other.root.querySelector('.ref-msg-aside-head')?.getAttribute('aria-expanded')).toBe('false');
});
