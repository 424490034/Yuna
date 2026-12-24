/**
 * AgentWriteCard 渲染测试：行数/行号、可执行徽标、图元识别与 26 行折叠、空/二进制/错误态。
 */
import type { ComponentProps } from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { AgentWriteCard } from '../../../../../../../agent-chat/src/components/panel/AgentWriteCard';

jest.mock('../../../../../../../agent-chat/src/components/panel/AgentResultCard', () => ({
	AgentResultCard: ({
		lines,
	}: {
		lines: Array<{ text: string; lineNo?: number; matchText?: string }>;
	}) => (
		<div data-testid="read-source">
			{lines.map((line, index) => (
				<span key={`mock-${index}`} className="mock-read-line">
					{line.lineNo}:{line.matchText}
				</span>
			))}
		</div>
	),
}));

/** 渲染写卡，默认普通 TS 文件，可覆盖任意属性 */
function renderCard(props: Partial<ComponentProps<typeof AgentWriteCard>> = {}) {
	return render(
		<I18nProvider>
			<AgentWriteCard path="src/a.ts" content="const a = 1;" {...props} />
		</I18nProvider>,
	);
}

describe('AgentWriteCard', () => {
	/** 显示行数并按行号渲染源码 */
	it('显示行数并渲染带行号的源码', async () => {
		const { container } = renderCard({
			path: 'src/a.ts',
			content: 'const a = 1;\nconst b = 2;\nconsole.log(a + b);',
		});
		expect(container.querySelector('.ref-write-meta')?.textContent).toBe('3 行');
		await waitFor(() => expect(container.querySelectorAll('.mock-read-line')).toHaveLength(3));
		const rows = Array.from(container.querySelectorAll('.mock-read-line')).map(
			(node) => node.textContent,
		);
		expect(rows).toEqual([
			'1:const a = 1;',
			'2:const b = 2;',
			'3:console.log(a + b);',
		]);
	});

	/** 单行文案 */
	it('单行内容显示 1 行', async () => {
		const { container } = renderCard({ path: 'a.txt', content: 'only one line' });
		expect(container.querySelector('.ref-write-meta')?.textContent).toBe('1 行');
		await waitFor(() => expect(container.querySelector('[data-testid="read-source"]')).not.toBeNull());
	});

	/** 可执行徽标只在结果真实声明时显示 */
	it('仅在结果声明可执行时显示可执行徽标', async () => {
		const withExec = renderCard({
			path: 'bin/run.sh',
			content: '#!/bin/sh\necho hi',
			result: 'Successfully wrote 20 bytes\n[Notice: Made executable via chmod +x]',
		});
		expect(withExec.container.querySelector('.ref-write-badge--exec')?.textContent).toBe(
			'可执行',
		);
		await waitFor(() =>
			expect(withExec.container.querySelector('[data-testid="read-source"]')).not.toBeNull(),
		);
		withExec.unmount();

		const withoutExec = renderCard({
			path: 'bin/run.sh',
			content: '#!/bin/sh\necho hi',
			result: 'Successfully wrote 20 bytes',
		});
		expect(withoutExec.container.querySelector('.ref-write-badge--exec')).toBeNull();
		await waitFor(() =>
			expect(withoutExec.container.querySelector('[data-testid="read-source"]')).not.toBeNull(),
		);
	});

	/** 图元围栏默认折叠 26 行，展开后显示全部且重复点击被节流 */
	it('图元围栏识别并默认折叠 26 行', async () => {
		const content = Array.from({ length: 40 }, (_, index) => `line ${index + 1}`).join('\n');
		const { container } = renderCard({ path: 'assets/diagram.svg', content, result: 'ok' });
		expect(container.querySelector('.ref-write-figure-lang')?.textContent).toBe('svg');
		expect(container.querySelectorAll('.ref-write-figure-line')).toHaveLength(26);
		await waitFor(() => expect(container.querySelector('[data-testid="read-source"]')).not.toBeNull());

		const toggle = container.querySelector<HTMLButtonElement>('.ref-write-figure-toggle');
		expect(toggle?.textContent).toContain('14');
		fireEvent.click(toggle!);
		fireEvent.click(toggle!);
		expect(container.querySelectorAll('.ref-write-figure-line')).toHaveLength(40);
		expect(toggle?.getAttribute('aria-expanded')).toBe('true');
	});

	/** 普通代码保持行号且不渲染图元围栏 */
	it('普通代码保持行号且无图元围栏', async () => {
		const { container } = renderCard({
			path: 'src/a.ts',
			content: 'const a = 1;\nconst b = 2;',
		});
		expect(container.querySelector('.ref-write-figure')).toBeNull();
		await waitFor(() => expect(container.querySelectorAll('.mock-read-line')).toHaveLength(2));
	});

	/** 空内容有清晰文案 */
	it('空内容显示空态文案', () => {
		const { container } = renderCard({ path: 'a.txt', content: '' });
		expect(container.querySelector('.ref-write-note')?.textContent).toBe('没有写入内容');
		expect(container.querySelector('[data-testid="read-source"]')).toBeNull();
	});

	/** 二进制内容有清晰文案 */
	it('二进制内容显示专用文案', () => {
		const { container } = renderCard({ path: 'a.bin', content: 'a\u0000b' });
		expect(container.querySelector('.ref-write-note')?.textContent).toContain('二进制');
	});

	/** 失败态显示真实错误文本 */
	it('失败态显示错误文案', () => {
		const { container } = renderCard({
			path: 'a.txt',
			content: 'x',
			success: false,
			result: 'Permission denied',
		});
		expect(container.querySelector('.ref-write-note--error')?.textContent).toBe(
			'Permission denied',
		);
	});
});
