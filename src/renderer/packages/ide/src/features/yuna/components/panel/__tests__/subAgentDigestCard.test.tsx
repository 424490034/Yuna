/**
 * 子代理结果汇总条交互测试：默认一行收起，点击展开完整原文，再次点击收起。
 */
import { fireEvent, render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { SubAgentDigestCard } from '../../../../../../../agent-chat/src/components/panel/SubAgentDigestCard';

/** 渲染汇总条并返回根节点与查询函数 */
function renderCard(content = '子代理原样回复：SUBAGENT-OK') {
	const utils = render(
		<I18nProvider>
			<SubAgentDigestCard content={content} />
		</I18nProvider>,
	);
	const root = utils.container.querySelector<HTMLElement>('[data-role="subagent-digest"]');
	if (!root) {
		throw new Error('汇总条根节点未渲染');
	}
	return { ...utils, root };
}

/** 默认收起：仅标题行与展开提示可见，完整原文隐藏 */
it('默认收起仅展示标题行与展开提示', () => {
	const { root } = renderCard();
	const head = root.querySelector<HTMLButtonElement>('.ref-msg-aside-head');
	expect(head?.getAttribute('aria-expanded')).toBe('false');
	expect(root.querySelector('.ref-msg-aside-title')?.textContent).toBe('已汇总子代理结果');
	expect(root.querySelector('.ref-msg-subagent-digest-action')?.textContent).toBe('（展开）');
	expect(root.querySelector('.ref-msg-subagent-digest-body')).toBeNull();
});

/** 点击标题行展开：完整原文出现，提示切换为收起 */
it('点击标题行展开完整原文并切换提示文案', () => {
	const content = '子代理原样回复：SUBAGENT-OK';
	const { root } = renderCard(content);
	const head = root.querySelector<HTMLButtonElement>('.ref-msg-aside-head');
	if (!head) {
		throw new Error('标题行未渲染');
	}
	fireEvent.click(head);
	expect(head.getAttribute('aria-expanded')).toBe('true');
	expect(root.querySelector('.ref-msg-subagent-digest-body')?.textContent).toBe(content);
	expect(root.querySelector('.ref-msg-subagent-digest-action')?.textContent).toBe('（收起）');
	fireEvent.click(head);
	expect(head.getAttribute('aria-expanded')).toBe('false');
	expect(root.querySelector('.ref-msg-subagent-digest-body')).toBeNull();
});
