/**
 * 上下文压缩分隔线（折叠式锚线）交互测试：
 * 默认收起仅锚线行；点击锚线行展开摘要正文；历史压缩（superseded）正文降级为占位；
 * 死路告警常驻展示（不随展开态隐藏）。
 */
import { fireEvent, render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { CompactionNoticeCard } from '../../../../../../../agent-chat/src/components/panel/CompactionNoticeCard';
import type { ChatCompactionMeta } from '../../../../../../../agent-chat/src/types/threadTypes';

/** 构造压缩元数据基线 */
function makeMeta(overrides: Partial<ChatCompactionMeta> = {}): ChatCompactionMeta {
	return {
		level: 'summary',
		compressedCount: 12,
		keptCount: 4,
		freedTokens: 88_000,
		at: 1700000000000,
		...overrides,
	};
}

/** 渲染分隔线并返回根元素 */
function renderCard(meta: ChatCompactionMeta, content = '压缩摘要正文') {
	const utils = render(
		<I18nProvider>
			<CompactionNoticeCard meta={meta} content={content} />
		</I18nProvider>,
	);
	const root = utils.container.querySelector<HTMLElement>('.ref-msg-compaction');
	if (!root) {
		throw new Error('分隔线根节点未渲染');
	}
	return { ...utils, root };
}

/** 默认收起：仅锚线行可见，摘要正文隐藏 */
it('默认收起仅展示锚线行与徽标', () => {
	const { root } = renderCard(makeMeta());
	const anchor = root.querySelector<HTMLButtonElement>('.ref-msg-compaction-anchor');
	expect(anchor?.getAttribute('aria-expanded')).toBe('false');
	expect(root.querySelector('.ref-msg-compaction-title')?.textContent).toBe('上下文已压缩');
	expect(root.querySelector('.ref-msg-compaction-body')).toBeNull();
});

/** 徽标文案携带压缩条数与释放 token（badgeFreed 分支） */
it('徽标展示压缩条数与释放 token', () => {
	const { root } = renderCard(makeMeta());
	expect(root.querySelector('.ref-msg-aside-badge')?.textContent).toBe(
		'已移出模型上下文 12 条（原文保留）· 释放约 88000 tokens',
	);
});

/** 点击锚线行展开摘要正文，再次点击收起 */
it('点击锚线行切换展开/收起', () => {
	const { root } = renderCard(makeMeta());
	const anchor = root.querySelector<HTMLButtonElement>('.ref-msg-compaction-anchor');
	if (!anchor) {
		throw new Error('锚线行未渲染');
	}
	fireEvent.click(anchor);
	expect(anchor.getAttribute('aria-expanded')).toBe('true');
	expect(root.querySelector('.ref-msg-compaction-body')?.textContent).toBe('压缩摘要正文');
	fireEvent.click(anchor);
	expect(root.querySelector('.ref-msg-compaction-body')).toBeNull();
});

/** 历史压缩（被后续压缩取代）：展开后正文为占位文案而非旧摘要全文 */
it('历史压缩展开显示占位文案', () => {
	const { root } = renderCard(makeMeta({ superseded: true }));
	const anchor = root.querySelector<HTMLButtonElement>('.ref-msg-compaction-anchor');
	if (!anchor) {
		throw new Error('锚线行未渲染');
	}
	fireEvent.click(anchor);
	expect(root.querySelector('.ref-msg-compaction-body')?.textContent).toBe(
		'（该次压缩摘要已被后续压缩取代）',
	);
});

/** 附属说明行恒展示保留原文条数 */
it('附属说明行展示保留原文条数', () => {
	const { root } = renderCard(makeMeta());
	const metaRow = root.querySelector('[data-role="compaction-notice-meta"]');
	expect(metaRow?.textContent).toContain('保留原文 4 条');
});

/** 方法标签复用分隔线同一值域 */
it('附属说明行展示归一后的压缩方法', () => {
	const { root } = renderCard(makeMeta({ method: 'snapcompact' }));
	const metaRow = root.querySelector('[data-role="compaction-notice-meta"]');
	expect(metaRow?.textContent).toContain('快照压缩');
});

/** 前后 token 同时具备时展示对比文案 */
it('附属说明行展示前后 token 对比', () => {
	const { root } = renderCard(makeMeta({ tokensBefore: 100_000, tokensAfter: 20_000 }));
	const metaRow = root.querySelector('[data-role="compaction-notice-meta"]');
	expect(metaRow?.textContent).toContain('100,000 → 20,000 tokens');
});

/** snapcompact 帧数在方法匹配且帧数为正时展示 */
it('附属说明行展示 snapcompact 帧数', () => {
	const { root } = renderCard(makeMeta({ method: 'snapcompact', snapcompactFrames: 3 }));
	const metaRow = root.querySelector('[data-role="compaction-notice-meta"]');
	expect(metaRow?.textContent).toContain('快照帧 3 张');
});

/** 死路告警常驻：收起态也可见 */
it('死路告警在收起态常驻展示', () => {
	const { root } = renderCard(makeMeta({ deadEndWarning: '压缩后残余仍贴近阈值' }));
	expect(root.querySelector('.ref-msg-aside-warning')?.textContent).toBe('压缩后残余仍贴近阈值');
});
