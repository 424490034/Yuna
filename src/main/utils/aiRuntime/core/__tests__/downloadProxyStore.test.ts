/**
 * 本地下载代理设置读取单测：快照键读取、环境回退与子进程环境派生。
 */

const mockStoreGet = jest.fn();

jest.mock('../../ide/chat/ideYunaSettingsStore', () => ({
	getIdeYunaSettingsStore: () => ({ get: mockStoreGet }),
}));

import {
	readDownloadProxySettingsRaw,
	resolveDownloadProxy,
	resolveDownloadProxyEnvOverrides,
} from '../downloadProxyStore';

describe('downloadProxyStore', () => {
	beforeEach(() => {
		mockStoreGet.mockReset();
	});

	it('读取快照顶层 downloadProxySettings 键', () => {
		const settings = { enabled: true, url: 'http://127.0.0.1:7890', noProxy: 'localhost' };
		mockStoreGet.mockReturnValue({ downloadProxySettings: settings });
		expect(readDownloadProxySettingsRaw()).toEqual(settings);
	});

	it('快照缺失时返回 undefined', () => {
		mockStoreGet.mockReturnValue(undefined);
		expect(readDownloadProxySettingsRaw()).toBeUndefined();
	});

	it('设置页开启时优先于环境变量', () => {
		mockStoreGet.mockReturnValue({
			downloadProxySettings: { enabled: true, url: 'socks5://settings:1080', noProxy: '' },
		});
		expect(resolveDownloadProxy({ HTTPS_PROXY: 'http://env:8080' })).toEqual({
			enabled: true,
			url: 'socks5://settings:1080',
			noProxyRules: [],
		});
	});

	it('设置未开启时回退环境变量链', () => {
		mockStoreGet.mockReturnValue({
			downloadProxySettings: { enabled: false, url: '', noProxy: 'localhost' },
		});
		expect(resolveDownloadProxy({ ALL_PROXY: 'http://all:1080' })).toEqual({
			enabled: true,
			url: 'http://all:1080',
			noProxyRules: ['localhost'],
		});
	});

	it('派生子进程环境包含大小写代理变量', () => {
		mockStoreGet.mockReturnValue({
			downloadProxySettings: {
				enabled: true,
				url: 'http://127.0.0.1:7890',
				noProxy: 'localhost',
			},
		});
		expect(resolveDownloadProxyEnvOverrides()).toMatchObject({
			HTTPS_PROXY: 'http://127.0.0.1:7890',
			https_proxy: 'http://127.0.0.1:7890',
			NO_PROXY: 'localhost',
			no_proxy: 'localhost',
		});
	});
});
