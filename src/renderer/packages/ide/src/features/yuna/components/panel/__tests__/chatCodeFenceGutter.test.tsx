/**
 * 围栏代码块行号：折行后按逻辑行实测高度匹配。
 */
import { fireEvent, render } from '@testing-library/react';
import { ChatCodeFence } from '../../../../../../../agent-chat/src/components/panel/ChatCodeFence';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';

/** 逻辑行文本到视觉行矩形的映射 */
type LineRectsByText = Record<string, Array<{ top: number; height: number }>>;

/** 以可控 Range 模拟浏览器折行测量结果 */
function stubRangeRects(rectsByText: LineRectsByText): void {
	jest.spyOn(document, 'createRange').mockImplementation(() => {
		// 记录当前测量范围的起止文本位置
		let startNode: Text | null = null;
		let startOffset = 0;
		let endNode: Text | null = null;
		let endOffset = 0;
		const range = {
			setStart(node: Node, offset: number) {
				startNode = node instanceof Text ? node : null;
				startOffset = offset;
			},
			setEnd(node: Node, offset: number) {
				endNode = node instanceof Text ? node : null;
				endOffset = offset;
			},
			getClientRects() {
				const text =
					startNode && endNode && startNode === endNode
						? startNode.data.slice(startOffset, endOffset)
						: '';
				return (rectsByText[text] ?? []) as unknown as DOMRectList;
			},
		};
		return range as unknown as Range;
	});
}

/** 固定代码元素行高，便于断言逻辑行测量高度 */
function stubCodeLineHeight(lineHeight: number): void {
	const realGetComputedStyle = window.getComputedStyle.bind(window);
	jest.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudoElement) => {
		if (element instanceof HTMLElement && element.tagName === 'CODE') {
			return { lineHeight: `${lineHeight}px` } as CSSStyleDeclaration;
		}
		return realGetComputedStyle(element, pseudoElement);
	});
}

/** 渲染带 pre 的代码块头部 */
function renderFence(lang: string, code: string) {
	return render(
		<I18nProvider>
			<ChatCodeFence lang={lang} code={code}>
				<pre>
					<code>{code}</code>
				</pre>
			</ChatCodeFence>
		</I18nProvider>,
	);
}

/** 渲染带 Shiki 风格行内片段的代码块 */
function renderShikiFence(lang: string, code: string, html: string) {
	return render(
		<I18nProvider>
			<ChatCodeFence lang={lang} code={code}>
				<pre>
					<code dangerouslySetInnerHTML={{ __html: html }} />
				</pre>
			</ChatCodeFence>
		</I18nProvider>,
	);
}

afterEach(() => {
	jest.restoreAllMocks();
});

describe('ChatCodeFence 折行行号匹配', () => {
	it('单行代码测量后行号高度等于行高', () => {
		stubRangeRects({ a: [{ top: 0, height: 18 }] });
		stubCodeLineHeight(18);
		const { container } = renderFence('language-js', 'a');
		fireEvent.click(container.querySelector('[aria-label="行号"]') as HTMLButtonElement);

		const cells = container.querySelectorAll('.ref-md-code-line-no');
		expect(cells).toHaveLength(1);
		expect(cells[0].textContent).toBe('1');
		expect((cells[0] as HTMLElement).style.getPropertyValue('--ref-md-code-line-height')).toBe(
			'18px',
		);
	});

	it('多行代码按逻辑行逐行测量高度', () => {
		stubRangeRects({
			a: [{ top: 0, height: 18 }],
			b: [{ top: 18, height: 18 }],
		});
		stubCodeLineHeight(18);
		const { container } = renderFence('language-js', 'a\nb');
		fireEvent.click(container.querySelector('[aria-label="行号"]') as HTMLButtonElement);

		const cells = Array.from(container.querySelectorAll('.ref-md-code-line-no')) as HTMLElement[];
		expect(cells.map((cell) => cell.textContent)).toEqual(['1', '2']);
		expect(cells[0].style.getPropertyValue('--ref-md-code-line-height')).toBe('18px');
		expect(cells[1].style.getPropertyValue('--ref-md-code-line-height')).toBe('18px');
	});

	it('折行片段共享同一行号，仅首行显示序号', () => {
		stubRangeRects({
			long: [
				{ top: 0, height: 18 },
				{ top: 18, height: 18 },
			],
			b: [{ top: 36, height: 18 }],
		});
		stubCodeLineHeight(18);
		const { container } = renderFence('language-js', 'long\nb');
		fireEvent.click(container.querySelector('[aria-label="行号"]') as HTMLButtonElement);

		const cells = Array.from(container.querySelectorAll('.ref-md-code-line-no')) as HTMLElement[];
		expect(cells.map((cell) => cell.textContent)).toEqual(['1', '2']);
		expect(cells[0].style.getPropertyValue('--ref-md-code-line-height')).toBe('36px');
		expect(cells[1].style.getPropertyValue('--ref-md-code-line-height')).toBe('18px');
	});

	it('关闭自动换行后清除实测高度，恢复单行横向滚动', () => {
		stubRangeRects({
			long: [
				{ top: 0, height: 18 },
				{ top: 18, height: 18 },
			],
		});
		stubCodeLineHeight(18);
		const { container } = renderFence('language-js', 'long');
		fireEvent.click(container.querySelector('[aria-label="行号"]') as HTMLButtonElement);
		const cell = container.querySelector('.ref-md-code-line-no') as HTMLElement;
		expect(cell.style.getPropertyValue('--ref-md-code-line-height')).toBe('36px');

		fireEvent.click(container.querySelector('[aria-label="自动换行"]') as HTMLButtonElement);
		expect(cell.style.getPropertyValue('--ref-md-code-line-height')).toBe('');
	});

	it('行号关闭时不渲染行号列', () => {
		const { container } = renderFence('language-js', 'a\nb');
		expect(container.querySelector('.ref-md-code-gutter')).toBeNull();
	});

	it('Shiki 行内片段路径仍按逻辑行渲染行号', () => {
		stubRangeRects({});
		stubCodeLineHeight(18);
		const { container } = renderShikiFence(
			'language-js',
			'const a',
			'<span class="line"><span>const</span> a</span>',
		);
		fireEvent.click(container.querySelector('[aria-label="行号"]') as HTMLButtonElement);

		const cells = container.querySelectorAll('.ref-md-code-line-no');
		expect(cells).toHaveLength(1);
		expect(cells[0].textContent).toBe('1');
		expect((cells[0] as HTMLElement).style.getPropertyValue('--ref-md-code-line-height')).toBe(
			'18px',
		);
	});
});
