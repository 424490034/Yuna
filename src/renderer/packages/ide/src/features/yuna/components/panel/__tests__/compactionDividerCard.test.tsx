/**
 * 压缩救援分隔线（细线 + 徽标）渲染测试：
 * 分隔线条目渲染徽标与 token 文案；非分隔线条目不受影响（识别函数排除）。
 */
import { fireEvent, render } from '@testing-library/react';
import { I18nProvider } from '../../../i18n/I18nContext';
import { CompactionDividerCard } from '../CompactionDividerCard';
import { isCompactionDividerMeta } from '../compactionDividerView';

/** 构造分隔线消息 meta（与主进程落库形态一致：meta.compactionDivider 承载数据） */
function makeDivider(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		compactionDivider: {
			kind: 'compaction_divider',
			level: 'summary',
			trigger: 'manual',
			tokensBefore: 100_000,
			tokensAfter: 20_000,
			freedTokens: 80_000,
			compressedCount: 12,
			keptCount: 4,
			at: 1700000000000,
			...overrides,
		},
	};
}

/** 分隔线徽标默认含「已压缩 + 前后 token」文案（数字千分位） */
it('分隔线渲染徽标与前→后 token 文案', () => {
	const meta = makeDivider();
	const { container } = render(
		<I18nProvider>
			<CompactionDividerCard meta={meta} />
		</I18nProvider>,
	);
	const root = container.querySelector('[data-role="compaction-divider"]');
	expect(root).not.toBeNull();
	const badge = root?.querySelector('[data-role="compaction-divider-badge"]');
	expect(badge?.textContent).toContain('已压缩');
	expect(badge?.textContent).toContain('100,000');
	expect(badge?.textContent).toContain('20,000');
});

/** token 数值非 number 时降级为无节省徽标（F2） */
it('token 字段非 number 时徽标不含节省数', () => {
	const meta = makeDivider({ tokensBefore: '100000', tokensAfter: 20_000, freedTokens: undefined });
	const { container } = render(
		<I18nProvider>
			<CompactionDividerCard meta={meta} />
		</I18nProvider>,
	);
	const badge = container.querySelector('[data-role="compaction-divider-badge"]');
	expect(badge?.textContent).not.toContain('释放');
});

/** 细线元素存在（Q1 形态：细线 + 左侧徽标） */
it('分隔线渲染细线元素', () => {
	const meta = makeDivider();
	const { container } = render(
		<I18nProvider>
			<CompactionDividerCard meta={meta} />
		</I18nProvider>,
	);
	expect(container.querySelector('[data-role="compaction-divider-line"]')).not.toBeNull();
});

/** 查看压缩前入口：onExpand 存在时渲染链接并回调 */
it('点击查看压缩前入口触发 onExpand 回调', () => {
	const meta = makeDivider();
	const onExpand = jest.fn();
	const { container } = render(
		<I18nProvider>
			<CompactionDividerCard meta={meta} onExpand={onExpand} />
		</I18nProvider>,
	);
	const link = container.querySelector<HTMLButtonElement>('[data-role="compaction-divider-expand"]');
	expect(link).not.toBeNull();
	fireEvent.click(link!);
	expect(onExpand).toHaveBeenCalledTimes(1);
});

/** onExpand 缺省时不渲染展开入口 */
it('无 onExpand 时不渲染展开入口', () => {
	const meta = makeDivider();
	const { container } = render(
		<I18nProvider>
			<CompactionDividerCard meta={meta} />
		</I18nProvider>,
	);
	expect(container.querySelector('[data-role="compaction-divider-expand"]')).toBeNull();
});

/** Loading 强制规则：跳回请求进行中入口按钮禁用且展示进行中文案 */
it('expanding 进行中入口禁用并展示恢复中文案', () => {
	const meta = makeDivider();
	const { container } = render(
		<I18nProvider>
			<CompactionDividerCard meta={meta} onExpand={() => {}} expanding />
		</I18nProvider>,
	);
	const link = container.querySelector<HTMLButtonElement>('[data-role="compaction-divider-expand"]');
	expect(link).not.toBeNull();
	expect(link?.disabled).toBe(true);
	expect(link?.textContent).toContain('恢复中');
});

/** AC5：showSavings=false 时徽标不含节省 token 数（仅前→后） */
it('showSavings 关闭时徽标不含节省数', () => {
	const meta = makeDivider();
	const { container } = render(
		<I18nProvider>
			<CompactionDividerCard meta={meta} showSavings={false} />
		</I18nProvider>,
	);
	const badge = container.querySelector('[data-role="compaction-divider-badge"]');
	expect(badge?.textContent).toContain('100,000');
	expect(badge?.textContent).not.toContain('80,000');
});

/** AC5：showDivider=false 时整块不渲染（返回 null） */
it('showDivider 关闭时不渲染分隔线', () => {
	const meta = makeDivider();
	const { container } = render(
		<I18nProvider>
			<CompactionDividerCard meta={meta} showDivider={false} />
		</I18nProvider>,
	);
	expect(container.querySelector('[data-role="compaction-divider"]')).toBeNull();
});

/** 识别函数：分隔线 meta 判定为真 */
it('识别函数对分隔线 meta 返回真', () => {
	const meta = makeDivider();
	expect(isCompactionDividerMeta(meta)).toBe(true);
});

/** 识别函数：普通压缩卡 meta（无分隔线键）不误判 */
it('识别函数对压缩卡 meta 返回假', () => {
	expect(isCompactionDividerMeta({ compaction: { level: 'summary', compressedCount: 1, keptCount: 1, at: 1 } })).toBe(false);
});

/** 识别函数：null/undefined/非对象安全返回假 */
it('识别函数对空值返回假', () => {
	expect(isCompactionDividerMeta(null)).toBe(false);
	expect(isCompactionDividerMeta(undefined)).toBe(false);
	expect(isCompactionDividerMeta('x')).toBe(false);
});
