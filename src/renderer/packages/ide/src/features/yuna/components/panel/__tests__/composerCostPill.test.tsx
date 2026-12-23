import { fireEvent, render } from '@testing-library/react';
import { ComposerCostPill } from '../../../../../../../agent-chat/src/components/panel/ComposerCostPill';

/** 翻译桩：直接返回 key，便于断言行标签 */
const t = (key: string): string => key;

const baseProps = {
	sessionCost: 1.23,
	turnCost: 0.05,
	currency: 'USD' as const,
	buckets: { cacheRead: 0.2, cacheWrite: 0.3, input: 0.5, output: 0.23 },
	tokens: { cacheRead: 128_512, cacheWrite: 0, input: 9_425, output: 587 },
	saved: 0.7,
	forkBaseline: null,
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

// 有 fork 基线：本次费用后括号展示分叉前旧花费
it('有 fork 基线时展示本次与分叉前花费', () => {
	const { getByRole } = render(
		<ComposerCostPill {...baseProps} forkBaseline={{ own: 2, subagents: 1 }} />
	);
	expect(getByRole('button').textContent).toBe('cost.pill.prefix $1.23 [$3.00]');
});

// 无 fork 基线：保持既有展示，不出现旧花费括号
it('无 fork 基线时保持原展示', () => {
	const { getByRole } = render(<ComposerCostPill {...baseProps} />);
	expect(getByRole('button').textContent).toBe('cost.pill.prefix $1.23');
});

// 缺费用数据：整块隐藏，不显示假 0
it('缺费用数据时隐藏 pill', () => {
	const { container } = render(
		<ComposerCostPill
			{...baseProps}
			sessionCost={null}
			forkBaseline={{ own: 5, subagents: 0 }}
		/>
	);
	expect(container.firstChild).toBeNull();
});

// tooltip 展示本次与分叉前的完整金额（四位小数）
it('tooltip 展示本次与分叉前完整金额', () => {
	const { getByRole } = render(
		<ComposerCostPill
			{...baseProps}
			sessionCost={1.23456}
			forkBaseline={{ own: 2, subagents: 1.5 }}
		/>
	);
	const title = getByRole('button').getAttribute('title') ?? '';
	expect(title).toContain('cost.pill.currentLabel: $1.2346');
	expect(title).toContain('cost.pill.forkBaselineLabel: $3.5000');
});

// 分叉后本次从 0 起算：基线大于本次时不得出现负值
it('分叉后本次归零且旧花费不产生负值', () => {
	const { getByRole } = render(
		<ComposerCostPill {...baseProps} sessionCost={0} forkBaseline={{ own: 5, subagents: 0 }} />
	);
	const text = getByRole('button').textContent ?? '';
	expect(text).toBe('cost.pill.prefix $0.00 [$5.00]');
	expect(text).not.toContain('-$');
});

// 基线合计非正（含负值）时不展示旧花费，避免伪造旧账
it('基线合计非正时不展示旧花费', () => {
	const { getByRole } = render(
		<ComposerCostPill {...baseProps} forkBaseline={{ own: -2, subagents: 0 }} />
	);
	expect(getByRole('button').textContent).toBe('cost.pill.prefix $1.23');
});

// 本次费用为负（异常数据）时按 0 展示，不出现负值
it('本次费用为负时按 0 展示', () => {
	const { getByRole } = render(
		<ComposerCostPill {...baseProps} sessionCost={-1} forkBaseline={{ own: 5, subagents: 0 }} />
	);
	const text = getByRole('button').textContent ?? '';
	expect(text).toBe('cost.pill.prefix $0.00 [$5.00]');
	expect(text).not.toContain('-$');
});
