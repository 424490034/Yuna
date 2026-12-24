/**
 * 分支摘要卡测试：
 * 真实 branch_summary 条目解析、无摘要不渲染、默认收起、展开/收起、来源与详情展示。
 */
import { fireEvent, render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { BranchSummaryCard } from '../../../../../../../agent-chat/src/components/panel/BranchSummaryCard';
import {
	branchSummaryMetaFromEntry,
	type BranchSummaryEntryShape,
} from '../../../../../../../agent-chat/src/types/threadTypes';

/** 构造真实 branch_summary 条目形状（本地分叉起点以 parentId 记录） */
function makeEntry(overrides: BranchSummaryEntryShape = {}): BranchSummaryEntryShape {
	return {
		parentId: 'm3',
		summary: '分叉摘要正文',
		...overrides,
	};
}

/** 渲染分支摘要卡并返回根元素 */
function renderCard(entry: BranchSummaryEntryShape) {
	// info 走真实条目解析链路，确保渲染数据来源与运行时一致
	const meta = branchSummaryMetaFromEntry(entry);
	if (!meta) {
		throw new Error('分支摘要元数据解析失败');
	}
	const utils = render(
		<I18nProvider>
			<BranchSummaryCard meta={meta} />
		</I18nProvider>,
	);
	const root = utils.container.querySelector<HTMLElement>('.ref-msg-compaction');
	if (!root) {
		throw new Error('分支摘要卡未渲染');
	}
	return { ...utils, root };
}

/** 真实条目：默认收起并展示标题与来源分支 */
it('真实分支摘要条目默认收起并展示标题与来源', () => {
	const { root } = renderCard(makeEntry());
	const anchor = root.querySelector<HTMLButtonElement>('.ref-msg-compaction-anchor');
	expect(anchor?.getAttribute('aria-expanded')).toBe('false');
	expect(root.querySelector('.ref-msg-compaction-title')?.textContent).toBe('分支摘要');
	expect(root.querySelector('[data-role="branch-summary-source"]')?.textContent).toBe('来自 m3');
	expect(root.querySelector('[data-role="branch-summary-body"]')).toBeNull();
});

/** 无摘要：解析返回空且组件不渲染空卡 */
it('无摘要不渲染卡片', () => {
	expect(branchSummaryMetaFromEntry(makeEntry({ summary: '' }))).toBeNull();
	const { container } = render(
		<I18nProvider>
			<BranchSummaryCard meta={{ summary: '   ' }} />
		</I18nProvider>,
	);
	expect(container.querySelector('.ref-msg-compaction')).toBeNull();
});

/** 展开/收起：点击锚线行切换摘要正文可见性 */
it('点击锚线行切换展开与收起', () => {
	const { root } = renderCard(makeEntry());
	const anchor = root.querySelector<HTMLButtonElement>('.ref-msg-compaction-anchor');
	if (!anchor) {
		throw new Error('锚线行未渲染');
	}
	fireEvent.click(anchor);
	expect(anchor.getAttribute('aria-expanded')).toBe('true');
	expect(root.querySelector('.ref-msg-compaction-body')?.textContent).toBe('分叉摘要正文');
	fireEvent.click(anchor);
	expect(anchor.getAttribute('aria-expanded')).toBe('false');
	expect(root.querySelector('[data-role="branch-summary-body"]')).toBeNull();
});

/** 来源优先取 fromId，展开后展示可选详情 */
it('来源优先取 fromId 并展示详情', () => {
	const { root } = renderCard(makeEntry({ fromId: 'entry-42', details: '附加详情' }));
	expect(root.querySelector('[data-role="branch-summary-source"]')?.textContent).toBe('来自 entry-42');
	const anchor = root.querySelector<HTMLButtonElement>('.ref-msg-compaction-anchor');
	if (!anchor) {
		throw new Error('锚线行未渲染');
	}
	fireEvent.click(anchor);
	expect(root.querySelector('[data-role="branch-summary-details"]')?.textContent).toBe('附加详情');
});
