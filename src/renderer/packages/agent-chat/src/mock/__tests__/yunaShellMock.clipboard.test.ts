/**
 * yunaShellMock 剪贴板桥测试：平台桥异常时回退浏览器 Clipboard API。
 */
import { createYunaShellMock } from '../yunaShellMock';

/** 测试用浏览器剪贴板替身 */
const navigatorClipboard = {
	writeText: jest.fn(async (_text: string) => undefined),
	readText: jest.fn(async () => 'navigator-text'),
};

describe('yunaShellMock clipboard fallback', () => {
	beforeEach(() => {
		navigatorClipboard.writeText.mockClear();
		navigatorClipboard.readText.mockClear();
		Object.defineProperty(navigator, 'clipboard', {
			configurable: true,
			value: navigatorClipboard,
		});
	});

	afterEach(() => {
		Reflect.deleteProperty(window, 'electron');
	});

	it('平台桥 writeText/getLatestText 抛错时回退 navigator 并成功', async () => {
		Object.defineProperty(window, 'electron', {
			configurable: true,
			value: {
				clipboard: {
					writeText: () => {
						throw new Error('bridge unavailable');
					},
					getLatestText: () => {
						throw new Error('bridge unavailable');
					},
				},
			},
		});
		const shell = createYunaShellMock();

		await expect(shell.invoke('clipboard:writeText', 'hello')).resolves.toEqual({ ok: true });
		expect(navigatorClipboard.writeText).toHaveBeenCalledWith('hello');
		await expect(shell.invoke('clipboard:readText')).resolves.toBe('navigator-text');
		expect(navigatorClipboard.readText).toHaveBeenCalledTimes(1);
	});

	it('平台桥与 navigator 都失败时返回 ok:false，供菜单报错', async () => {
		Object.defineProperty(window, 'electron', {
			configurable: true,
			value: {
				clipboard: {
					writeText: () => {
						throw new Error('bridge unavailable');
					},
				},
			},
		});
		navigatorClipboard.writeText.mockRejectedValueOnce(new Error('permission denied'));
		const shell = createYunaShellMock();

		await expect(shell.invoke('clipboard:writeText', 'hello')).resolves.toEqual({
			ok: false,
			error: 'permission denied',
		});
	});
});
