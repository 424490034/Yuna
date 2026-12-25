/**
 * grep 结果卡渲染测试：空结果文案、单文件不分组、文件级 2 个折叠与行级 12 行折叠。
 */
import { act, render, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import type { ActivityResultLine } from '../../../../../../../agent-chat/src/utils/agentChatSegments';
import { colorizeSearchMatchLines } from '../../../../../../../agent-chat/src/utils/agentResultMonaco';
import { AgentGrepResultCard } from '../../../../../../../agent-chat/src/components/panel/AgentGrepResultCard';

// info 测试环境不加载 Monaco，着色直接返回无高亮
jest.mock('../../../../../../../agent-chat/src/utils/agentResultMonaco', () => ({
	colorizeSearchMatchLines: jest.fn(async (targets: readonly unknown[]) => targets.map(() => null)),
}));

/** 渲染 grep 结果卡 */
async function renderCard(lines: readonly ActivityResultLine[]) {
	const rendered = render(
		<I18nProvider>
			<AgentGrepResultCard lines={lines} />
		</I18nProvider>,
	);
	// info 等待延迟着色 Promise 完成，避免 act 外的状态更新
	await act(async () => {});
	return rendered;
}

/** 把原始文本行转为结果行 */
function makeLines(values: readonly string[]): ActivityResultLine[] {
	return values.map((text) => ({ text }));
}

describe('AgentGrepResultCard', () => {
	beforeEach(() => {
		jest.mocked(colorizeSearchMatchLines).mockClear();
	});

	it('空结果展示明确文案', async () => {
		const { container } = await renderCard([]);

		expect(container.querySelector('.ref-grep-empty')?.textContent).toContain('未找到匹配项');
		expect(container.querySelectorAll('.ref-grep-line')).toHaveLength(0);
	});

	it('单文件不渲染文件头，直接展示匹配与上下文行', async () => {
		const { container } = await renderCard(makeLines(['*1|alpha', ' 2|context']));

		expect(container.querySelector('.ref-grep-file-head')).toBeNull();
		expect(container.querySelectorAll('.ref-grep-group')).toHaveLength(1);
		expect(container.querySelectorAll('.ref-grep-line')).toHaveLength(2);
		expect(container.textContent).toContain('alpha');
		expect(container.textContent).toContain('context');
	});

	it('超过 2 个文件时只展示前 2 个并提示还有匹配', async () => {
		const { container } = await renderCard(
			makeLines([
				'# src/',
				'## a.ts (1 match)',
				'*1|a',
				'## b.ts (1 match)',
				'*2|b',
				'## c.ts (1 match)',
				'*3|c',
			]),
		);

		expect(container.querySelectorAll('.ref-grep-group')).toHaveLength(2);
		expect(container.querySelectorAll('.ref-grep-file-head')).toHaveLength(2);
		expect(container.querySelector('.ref-grep-more--files')?.textContent).toContain('1 条匹配');
	});

	it('单文件超过 12 行时折叠并提示剩余匹配数', async () => {
		const { container } = await renderCard(
			makeLines(
				Array.from({ length: 15 }, (_, index) => `*${index + 1}|line-${index + 1}`),
			),
		);

		expect(container.querySelectorAll('.ref-grep-line')).toHaveLength(12);
		expect(container.querySelector('.ref-grep-more')?.textContent).toContain('3 条匹配');
	});

	it('视口外不启动 Monaco 着色，进入视口后才执行', async () => {
		const originalObserver = globalThis.IntersectionObserver;
		let callback: IntersectionObserverCallback | undefined;
		let observer: IntersectionObserver | undefined;
		class FakeIntersectionObserver {
			root = null;
			rootMargin = '';
			thresholds = [];

			constructor(next: IntersectionObserverCallback) {
				callback = next;
				observer = this as unknown as IntersectionObserver;
			}

			observe(): void {}

			unobserve(): void {}

			disconnect(): void {}

			takeRecords(): IntersectionObserverEntry[] {
				return [];
			}
		}
		Object.defineProperty(globalThis, 'IntersectionObserver', {
			configurable: true,
			value: FakeIntersectionObserver,
		});
		try {
			const { container } = await renderCard(makeLines(['*1|alpha']));
			expect(colorizeSearchMatchLines).not.toHaveBeenCalled();
			const target = container.querySelector('.ref-grep-card');
			expect(target).not.toBeNull();
			await act(async () => {
				callback?.(
					[{ isIntersecting: true, target: target as Element } as IntersectionObserverEntry],
					observer as IntersectionObserver,
				);
			});
			await waitFor(() => {
				expect(colorizeSearchMatchLines).toHaveBeenCalledTimes(1);
			});
		} finally {
			if (originalObserver === undefined) {
				delete (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver;
			} else {
				Object.defineProperty(globalThis, 'IntersectionObserver', {
					configurable: true,
					value: originalObserver,
				});
			}
		}
	});
});
