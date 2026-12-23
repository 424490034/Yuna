/**
 * 活动分组结果卡溢出交互测试：默认只渲染前 8 行，底部提示剩余行数并支持展开/收起。
 */
import { fireEvent, render, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import type { ActivityGroupSegment, ActivityResultLine } from '../../../../../../../agent-chat/src/utils/agentChatSegments';
import { AgentActivityGroup } from '../../../../../../../agent-chat/src/components/panel/AgentActivityGroup';

/** 结果卡替换为轻量桩，避免测试加载 Monaco 依赖 */
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentResultCard', () => ({
	AgentResultCard: ({ lines }: { lines: ActivityResultLine[] }) => (
		<div data-testid="activity-result-card" data-line-count={lines.length} />
	),
}));

/** 媒体附件与本用例无关，直接置空 */
jest.mock('../../../../../../../agent-chat/src/components/panel/media/AgentMediaAttachments', () => ({
	AgentMediaAttachments: () => null,
}));

/** 高度动画在 jsdom 中无布局意义，简化为按 open 渲染 */
jest.mock('../../../../../../../agent-chat/src/components/common/AnimatedHeightReveal', () => ({
	AnimatedHeightReveal: ({ open, children }: { open: boolean; children: ReactNode }) =>
		open ? <div>{children}</div> : null,
}));

/** 构造指定结果行数的活动分组 */
function makeGroup(lineCount: number): ActivityGroupSegment {
	return {
		type: 'activity_group',
		pending: false,
		summary: 'Explored 1 file',
		items: [
			{
				type: 'activity',
				text: 'Read src/a.ts',
				status: 'success',
				resultKind: 'read',
				resultLines: Array.from({ length: lineCount }, (_, index) => ({
					text: `line-${index + 1}`,
				})),
			},
		],
	};
}

/** 渲染活动分组并注入 i18n 上下文 */
function renderGroup(lineCount: number) {
	return render(
		<I18nProvider>
			<AgentActivityGroup group={makeGroup(lineCount)} />
		</I18nProvider>,
	);
}

/** 展开活动行详情以渲染结果卡 */
function expandRow(container: HTMLElement): void {
	const rowToggle = container.querySelector<HTMLElement>('.ref-activity-group-row-top--toggle');
	if (!rowToggle) {
		throw new Error('活动行展开入口缺失');
	}
	fireEvent.click(rowToggle);
}

/** 等待懒加载结果卡渲染完成 */
async function waitForResultCard(container: HTMLElement): Promise<HTMLElement> {
	return waitFor(() => {
		const card = container.querySelector<HTMLElement>('[data-testid="activity-result-card"]');
		if (!card) {
			throw new Error('结果卡尚未渲染');
		}
		return card;
	});
}

/** 读取结果卡当前渲染行数 */
function resultLineCount(container: HTMLElement): string | null {
	return container.querySelector('[data-testid="activity-result-card"]')?.getAttribute('data-line-count') ?? null;
}

it('默认结果卡只渲染前 8 行并提示剩余行数', async () => {
	const { container } = renderGroup(12);
	expandRow(container);

	const card = await waitForResultCard(container);
	expect(card.getAttribute('data-line-count')).toBe('8');
	expect(container.querySelector('.ref-activity-result-overflow-text')?.textContent).toBe('还有 4 行');
	expect(
		container.querySelector('.ref-activity-result-overflow-toggle')?.getAttribute('aria-expanded'),
	).toBe('false');
});

it('展开后渲染全部结果行并显示总行数，再次点击可收起', async () => {
	const { container } = renderGroup(12);
	expandRow(container);
	await waitForResultCard(container);

	const toggle = container.querySelector<HTMLButtonElement>('.ref-activity-result-overflow-toggle');
	if (!toggle) {
		throw new Error('结果溢出展开按钮缺失');
	}

	fireEvent.click(toggle);
	await waitFor(() => expect(resultLineCount(container)).toBe('12'));
	expect(container.querySelector('.ref-activity-result-overflow-text')?.textContent).toBe('共 12 行');
	expect(toggle.getAttribute('aria-expanded')).toBe('true');

	fireEvent.click(toggle);
	await waitFor(() => expect(resultLineCount(container)).toBe('8'));
	expect(container.querySelector('.ref-activity-result-overflow-text')?.textContent).toBe('还有 4 行');
	expect(toggle.getAttribute('aria-expanded')).toBe('false');
});

it('结果行未超过 8 行时不渲染溢出提示', async () => {
	const { container } = renderGroup(8);
	expandRow(container);

	const card = await waitForResultCard(container);
	expect(card.getAttribute('data-line-count')).toBe('8');
	expect(container.querySelector('.ref-activity-result-overflow')).toBeNull();
});

it('点击分组头按 preview → expanded → collapsed → expanded 切换', () => {
	const { container } = renderGroup(2);
	const group = container.querySelector<HTMLElement>('.ref-activity-group');
	const header = container.querySelector<HTMLButtonElement>('.ref-activity-group-header');
	if (!group || !header) {
		throw new Error('活动分组或头部缺失');
	}
	expect(group.getAttribute('data-state')).toBe('preview');
	expect(header.getAttribute('aria-expanded')).toBe('true');

	fireEvent.click(header);
	expect(group.getAttribute('data-state')).toBe('expanded');
	expect(header.getAttribute('aria-expanded')).toBe('true');

	fireEvent.click(header);
	expect(group.getAttribute('data-state')).toBe('collapsed');
	expect(header.getAttribute('aria-expanded')).toBe('false');
	expect(container.querySelector('.ref-activity-group-collapse.is-open')).toBeNull();

	fireEvent.click(header);
	expect(group.getAttribute('data-state')).toBe('expanded');
	expect(header.getAttribute('aria-expanded')).toBe('true');
});
