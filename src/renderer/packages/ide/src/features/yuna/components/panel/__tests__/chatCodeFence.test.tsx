/**
 * 围栏代码块头部：语言标签、一键复制与防重复点击。
 */
import { fireEvent, render, waitFor } from '@testing-library/react';
import { ChatCodeFence } from '../ChatCodeFence';
import { I18nProvider } from '../../../i18n';

// info 每个用例重置剪贴板桩，便于分别断言成功与失败分支
const writeTextMock = jest.fn();

beforeEach(() => {
	writeTextMock.mockReset();
	Object.defineProperty(navigator, 'clipboard', {
		configurable: true,
		value: { writeText: writeTextMock },
	});
});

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

describe('ChatCodeFence', () => {
	it('显示归一后的语言标签', () => {
		const { container } = renderFence('language-ts', 'const a = 1;');
		expect(container.querySelector('.ref-md-code-lang')?.textContent).toBe('typescript');
	});

	it('无语言时回退通用代码标签', () => {
		const { container } = renderFence('', 'plain text');
		expect(container.querySelector('.ref-md-code-lang')?.textContent).toBe('代码');
	});

	it('复制成功显示已复制并禁用按钮', async () => {
		writeTextMock.mockResolvedValue(undefined);
		const { container } = renderFence('language-js', 'console.log(1);');
		const button = container.querySelector('.ref-md-code-copy') as HTMLButtonElement;

		fireEvent.click(button);

		await waitFor(() => expect(button.textContent).toBe('已复制'));
		expect(writeTextMock).toHaveBeenCalledWith('console.log(1);');
		expect(button.disabled).toBe(true);
	});

	it('复制失败显示失败提示', async () => {
		writeTextMock.mockRejectedValue(new Error('denied'));
		const { container } = renderFence('language-js', 'console.log(2);');
		const button = container.querySelector('.ref-md-code-copy') as HTMLButtonElement;

		fireEvent.click(button);

		await waitFor(() => expect(button.textContent).toBe('复制失败'));
		expect(button.disabled).toBe(true);
	});

	it('复制完成后重复点击不会再次写入剪贴板', async () => {
		writeTextMock.mockResolvedValue(undefined);
		const { container } = renderFence('language-js', 'console.log(3);');
		const button = container.querySelector('.ref-md-code-copy') as HTMLButtonElement;

		fireEvent.click(button);
		await waitFor(() => expect(button.textContent).toBe('已复制'));
		fireEvent.click(button);

		expect(writeTextMock).toHaveBeenCalledTimes(1);
	});
});
