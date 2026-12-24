/**
 * find 语义检索结果卡测试：分数排序、段落折叠、元信息展示、缺字段隐藏与空结果。
 */
import { fireEvent, render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import type { ToolCallSegment } from '../../../../../../../agent-chat/src/utils/agentChatSegments';
import { AgentFindCard } from '../../../../../../../agent-chat/src/components/panel/AgentFindCard';
import { AgentToolCard } from '../../../../../../../agent-chat/src/components/panel/AgentToolCard';

/** 构造多段落命中样本 */
function makeHit(path: string, score: number, passageCount: number) {
	return {
		path,
		score,
		passages: Array.from({ length: passageCount }, (_, index) => ({
			start: index + 1,
			end: index + 2,
			score: 0.9 - index * 0.1,
			snippet: `${path} snippet ${index + 1}`,
		})),
	};
}

/** 渲染 find 结果卡 */
function renderFindCard(details: unknown) {
	return render(
		<I18nProvider>
			<AgentFindCard details={details} />
		</I18nProvider>,
	);
}

/** 构造工具调用段 */
function makeToolSegment(overrides: Partial<ToolCallSegment> = {}): ToolCallSegment {
	return {
		type: 'tool_call',
		name: 'find',
		args: { query: 'auth token refresh' },
		result: '3 hit(s) for "auth token refresh" (τ 0.20)',
		success: true,
		...overrides,
	};
}

/** 展开工具卡并返回容器 */
function renderExpandedToolCard(segment: ToolCallSegment) {
	const utils = render(
		<I18nProvider>
			<AgentToolCard segment={segment} />
		</I18nProvider>,
	);
	const header = utils.container.querySelector<HTMLButtonElement>('.ref-tool-card-header');
	if (!header) {
		throw new Error('工具卡标题未渲染');
	}
	fireEvent.click(header);
	return utils;
}

describe('AgentFindCard', () => {
	it('命中按 score 降序展示', () => {
		const { container } = renderFindCard({
			query: 'auth',
			hits: [makeHit('src/low.ts', 0.21, 1), makeHit('src/high.ts', 0.92, 1)],
		});
		const paths = Array.from(container.querySelectorAll('.ref-find-hit-path')).map(
			(node) => node.textContent,
		);
		expect(paths).toEqual(['high.ts', 'low.ts']);
	});

	it('段落默认折叠并可通过 +N 展开', () => {
		const { container } = renderFindCard({ hits: [makeHit('src/a.ts', 0.8, 5)] });
		expect(container.querySelectorAll('.ref-find-passage')).toHaveLength(3);
		const more = container.querySelector<HTMLButtonElement>('.ref-grep-more');
		expect(more?.textContent).toContain('+2');
		if (!more) {
			throw new Error('折叠按钮未渲染');
		}
		fireEvent.click(more);
		expect(container.querySelectorAll('.ref-find-passage')).toHaveLength(5);
	});

	it('展示 τ、tokens、耗时与费用', () => {
		const { container } = renderFindCard({
			threshold: 0.2,
			tokens: 1234,
			elapsedMs: 2500,
			cost: 0.0123,
			hits: [makeHit('src/a.ts', 0.8, 1)],
		});
		const text = container.textContent ?? '';
		expect(text).toContain('τ 0.20');
		expect(text).toContain('1234 tokens');
		expect(text).toContain('耗时 2.5s');
		expect(text).toContain('费用 $0.0123');
	});

	it('缺失字段不渲染对应元信息', () => {
		const { container } = renderFindCard({ hits: [makeHit('src/a.ts', 0.8, 1)] });
		const text = container.textContent ?? '';
		expect(text).not.toContain('τ ');
		expect(text).not.toContain('tokens');
		expect(text).not.toContain('耗时');
		expect(text).not.toContain('费用');
		expect(text).not.toContain('$');
	});

	it('空结果展示明确文案', () => {
		const { container } = renderFindCard({ query: 'nothing', hits: [] });
		expect(container.querySelector('.ref-grep-empty')?.textContent).toBe('未找到语义匹配');
	});

	it('无法解析的 details 不渲染卡片', () => {
		const { container } = renderFindCard({ unrelated: true });
		expect(container.querySelector('[data-testid="agent-find-card"]')).toBeNull();
	});
});

describe('AgentToolCard find 接入', () => {
	it('有 details 时渲染 find 专用卡', () => {
		const { container } = renderExpandedToolCard(
			makeToolSegment({ findDetails: { hits: [makeHit('src/a.ts', 0.8, 2)] } }),
		);
		expect(container.querySelector('[data-testid="agent-find-card"]')).not.toBeNull();
	});

	it('无 details 时回退通用卡且保留输出', () => {
		const { container } = renderExpandedToolCard(makeToolSegment());
		expect(container.querySelector('[data-testid="agent-find-card"]')).toBeNull();
		expect(container.querySelector('.ref-tool-card-body')?.textContent).toContain(
			'3 hit(s) for "auth token refresh"',
		);
	});
});
