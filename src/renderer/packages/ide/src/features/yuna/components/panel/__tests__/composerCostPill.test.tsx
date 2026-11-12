import { fireEvent, render } from '@testing-library/react';
import { ComposerCostPill } from '../ComposerCostPill';

/** 翻译桩：直接返回 key，便于断言行标签 */
const t = (key: string): string => key;

const baseProps = {
	sessionCost: 1.23,
	turnCost: 0.05,
	currency: 'USD' as const,
	buckets: { cacheRead: 0.2, cacheWrite: 0.3, input: 0.5, output: 0.23 },
	tokens: { cacheRead: 128_512, cacheWrite: 0, input: 9_425, output: 587 },
	saved: 0.7,
	t,
};

// 浮框展示本轮、四桶与缓存节省，且四桶金额之和等于会话累计
it('展示本轮、缓存写入与缓存节省行', () => {
	const { getByRole, getByText, queryByText } = render(<ComposerCostPill {...baseProps} />);
	fireEvent.click(getByRole('button'));

	expect(getByText('cost.turn.label')).not.toBeNull();
	expect(getByText('cost.bucket.cacheWrite')).not.toBeNull();
	expect(getByText('cost.saved.label')).not.toBeNull();
	expect(queryByText(/—/)).toBeNull();
});

// 无本轮数据时展示占位符，而不是隐藏整行
it('本轮无数据时展示占位符', () => {
	const { getByRole, getByText } = render(<ComposerCostPill {...baseProps} turnCost={null} />);
	fireEvent.click(getByRole('button'));
	expect(getByText('—')).not.toBeNull();
});
