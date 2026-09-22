/**
 * openTerminalLink 测试 — 终端链接打开助手
 *
 * 覆盖：http(s) 走内置浏览器 openWindow / 内置打开失败回退 window.open /
 * invoke 异常回退 / 非 http(s) 直接外部窗口 / 无 shell 回退
 */

import { openTerminalLinkInBuiltinBrowser } from '../openTerminalLink';

type ShellLike = { invoke: jest.Mock };

const setShell = (invoke: jest.Mock): void => {
	(window as unknown as { yunaShell?: ShellLike }).yunaShell = { invoke };
};

const clearShell = (): void => {
	delete (window as unknown as { yunaShell?: ShellLike }).yunaShell;
};

describe('openTerminalLinkInBuiltinBrowser', () => {
	const openSpy = jest.fn();

	beforeEach(() => {
		openSpy.mockClear();
		window.open = openSpy as unknown as typeof window.open;
	});

	afterEach(() => {
		clearShell();
	});

	it('http 链接经 browser:openWindow 打开，成功时不回退', async () => {
		const invoke = jest.fn().mockResolvedValue({ ok: true });
		setShell(invoke);
		await openTerminalLinkInBuiltinBrowser('https://example.com/path?a=1');
		expect(invoke).toHaveBeenCalledWith('browser:openWindow', 'https://example.com/path?a=1');
		expect(openSpy).not.toHaveBeenCalled();
	});

	it('browser:openWindow 返回失败时回退 window.open', async () => {
		const invoke = jest.fn().mockResolvedValue({ ok: false, error: 'yuna-window-unavailable' });
		setShell(invoke);
		await openTerminalLinkInBuiltinBrowser('https://example.com/');
		expect(openSpy).toHaveBeenCalledWith('https://example.com/', '_blank', 'noopener,noreferrer');
	});

	it('invoke 异常时回退 window.open', async () => {
		const invoke = jest.fn().mockRejectedValue(new Error('transport-failed'));
		setShell(invoke);
		await openTerminalLinkInBuiltinBrowser('https://example.com/');
		expect(openSpy).toHaveBeenCalledWith('https://example.com/', '_blank', 'noopener,noreferrer');
	});

	it('非 http(s) 链接直接 window.open，不触达 shell', async () => {
		const invoke = jest.fn();
		setShell(invoke);
		await openTerminalLinkInBuiltinBrowser('mailto:dev@example.com');
		expect(invoke).not.toHaveBeenCalled();
		expect(openSpy).toHaveBeenCalledWith('mailto:dev@example.com', '_blank', 'noopener,noreferrer');
	});

	it('无 shell 时回退 window.open', async () => {
		await openTerminalLinkInBuiltinBrowser('https://example.com/');
		expect(openSpy).toHaveBeenCalledWith('https://example.com/', '_blank', 'noopener,noreferrer');
	});
});
