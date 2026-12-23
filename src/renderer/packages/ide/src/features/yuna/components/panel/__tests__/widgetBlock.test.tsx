/**
 * WidgetBlock 渲染测试：沙箱属性、加载遮罩、高度自适应消息与空内容防御。
 */
import { act, fireEvent, render } from '@testing-library/react';
import { WidgetBlock } from '../../../../../../../agent-chat/src/components/panel/WidgetBlock';
import type { WidgetResizeMessage } from '../../../../../../../agent-chat/src/components/panel/widgetBlockUtils';

/** 临时文件创建桩：默认成功返回固定路径 */
const mockCreateTempFile = jest.fn();
/** 系统打开文件桩 */
const mockOpenDesktopFile = jest.fn();

jest.mock('../../../../../../../agent-chat/src/utils/statusToastStore', () => ({
	showStatusToast: jest.fn(),
}));

jest.mock('../../../../../../../agent-chat/src/apis/dynamicUiPreview', () => ({
	useCreateTempFile: () => [undefined, mockCreateTempFile],
	useOpenDesktopFile: () => [undefined, mockOpenDesktopFile],
}));

/** 构造 message 事件：该 jsdom 环境无 MessageEvent 构造器，用基础 Event 附加 data 字段模拟 */
const buildMessageEvent = (data: WidgetResizeMessage): MessageEvent => {
	const event = new Event('message');
	Object.defineProperty(event, 'data', { value: data });
	return event as unknown as MessageEvent;
};

/** 空内容：不渲染空卡片 */
it('空围栏内容不渲染', () => {
	const { container } = render(<WidgetBlock content="   " />);
	expect(container.querySelector('iframe')).toBeNull();
});

/** 沙箱属性：allow-scripts 且不含 allow-same-origin，srcDoc 携带内容 */
it('iframe 使用脚本白名单沙箱并携带 srcDoc', async () => {
	const { container } = render(
		<WidgetBlock content={'<style>:root{--brand:#000}</style><div data-dynamic-ui-widget>x</div>'} />
	);
	// info 冲刷 jsdom 自动触发的 iframe load 事件（其内部 setState 需在 act 中消化）
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
	const frame = container.querySelector('iframe');
	expect(frame).not.toBeNull();
	// info 沙箱仅允许脚本执行，禁止同口径触达宿主 DOM/存储
	expect(frame?.getAttribute('sandbox')).toBe('allow-scripts');
	expect(frame?.getAttribute('srcdoc')).toContain('data-dynamic-ui-widget');
});

/** 加载完成：onLoad 后隐藏遮罩 */
it('iframe 加载完成后隐藏加载遮罩', async () => {
	const { container } = render(<WidgetBlock content="<div>x</div>" />);
	// info 加载完成前显示遮罩
	expect(container.textContent).toContain('正在加载可视化组件');
	const frame = container.querySelector('iframe');
	expect(frame).not.toBeNull();
	// info 手动触发 load（模拟 iframe 加载完成）
	act(() => {
		fireEvent.load(frame as Element);
	});
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
	expect(container.textContent).not.toContain('正在加载可视化组件');
});

/** 外部查看：写入临时 HTML 后交给系统默认应用打开 */
it('外部查看按钮写临时文件并以系统应用打开', async () => {
	mockCreateTempFile.mockResolvedValueOnce({
		data: { data: { success: true, filePath: 'C:/tmp/dynamic-ui.html' } },
	});
	mockOpenDesktopFile.mockResolvedValueOnce({ data: 'success' });
	const { container } = render(<WidgetBlock content="<div data-dynamic-ui-widget>x</div>" />);
	const button = container.querySelector('.ref-widget-external-btn');
	expect(button).not.toBeNull();
	// info 纯图标按钮使用原生 title 提示（无 Provider 时中文回退）
	expect(button?.getAttribute('title')).toBe('在浏览器中打开');
	await act(async () => {
		fireEvent.click(button as Element);
		await Promise.resolve();
	});
	expect(mockCreateTempFile).toHaveBeenCalledWith(
		expect.objectContaining({
			data: expect.objectContaining({ extension: '.html' }),
		}),
	);
	expect(mockOpenDesktopFile).toHaveBeenCalledWith({
		data: { path: 'C:/tmp/dynamic-ui.html' },
	});
});

/** 汇总当前文档 styled-components 注入的全部样式文本 */
const collectInjectedCss = (): string =>
	Array.from(document.querySelectorAll('style'))
		.map((tag) => tag.textContent ?? '')
		.join('\n');

/** 高度自适应：合法高度上报消息更新 iframe 高度（nonce 从 srcDoc 引导脚本提取） */
it('高度上报消息更新 iframe 高度', async () => {
	const { container } = render(<WidgetBlock content="<div>x</div>" />);
	// info 冲刷 jsdom 自动触发的 iframe load 事件，避免游离 setState 干扰断言
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
	const frame = container.querySelector('iframe');
	const srcDoc = frame?.getAttribute('srcdoc') ?? '';
	// info 组件实例 nonce 内嵌于引导脚本，消息必须携带同一 nonce 才被接受
	const nonce = /var NONCE="([^"]+)"/.exec(srcDoc)?.[1] ?? '';
	expect(nonce).not.toBe('');
	act(() => {
		window.dispatchEvent(
			buildMessageEvent({ source: 'dynamic-ui-widget', nonce, type: 'resize', height: 640 })
		);
	});
	// info 高度上报按 120ms 合帧，首报在窗口结束后应用
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 150));
	});
	// info 高度经 styled-components 注入样式表（非内联 style 属性）
	expect(collectInjectedCss()).toMatch(/height:\s*640px/);
	// info 小于 4px 的尾差先被阈值跳过
	act(() => {
		window.dispatchEvent(
			buildMessageEvent({ source: 'dynamic-ui-widget', nonce, type: 'resize', height: 642 })
		);
	});
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 150));
	});
	expect(collectInjectedCss()).not.toMatch(/height:\s*642px/);
	// info 静默收敛后强制应用最后一次 2px 漂移，避免底部被裁
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 150));
	});
	expect(collectInjectedCss()).toMatch(/height:\s*642px/);
	// info 非法 nonce 消息被拒绝，高度不再变化
	act(() => {
		window.dispatchEvent(
			buildMessageEvent({ source: 'dynamic-ui-widget', nonce: 'wrong', type: 'resize', height: 2000 })
		);
	});
	expect(collectInjectedCss()).not.toMatch(/height:\s*2000px/);
});
