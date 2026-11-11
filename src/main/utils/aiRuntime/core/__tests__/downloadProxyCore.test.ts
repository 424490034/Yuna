/**
 * 本地下载代理核心纯逻辑单测：设置优先级、环境变量回退、绕过规则合并与子进程环境派生。
 */

import {
	buildDownloadProxyEnvOverrides,
	resolveDownloadProxySettings,
	type ResolvedDownloadProxy,
} from '../downloadProxyCore';

describe('downloadProxyCore', () => {
	describe('resolveDownloadProxySettings', () => {
		it('设置关闭且无环境变量代理时返回未启用', () => {
			const resolved = resolveDownloadProxySettings(
				{ enabled: false, url: '', noProxy: '' },
				{},
			);
			expect(resolved.enabled).toBe(false);
			expect(resolved.url).toBeUndefined();
			expect(resolved.noProxyRules).toEqual([]);
		});

		it('设置开启且地址合法时启用并归一化地址', () => {
			const resolved = resolveDownloadProxySettings(
				{ enabled: true, url: 'http://127.0.0.1:7890/', noProxy: 'localhost, *.corp' },
				{},
			);
			expect(resolved).toEqual({
				enabled: true,
				url: 'http://127.0.0.1:7890',
				noProxyRules: ['localhost', '*.corp'],
			});
		});

		it('设置开启但地址非法时回退环境变量链', () => {
			const resolved = resolveDownloadProxySettings(
				{ enabled: true, url: 'ftp://127.0.0.1:21', noProxy: '' },
				{ HTTPS_PROXY: 'http://env-proxy:8080' },
			);
			expect(resolved.enabled).toBe(true);
			expect(resolved.url).toBe('http://env-proxy:8080');
		});

		it('设置关闭时按 YUNA_PROXY → HTTPS_PROXY → ALL_PROXY 回退', () => {
			expect(
				resolveDownloadProxySettings(
					{ enabled: false, url: '', noProxy: '' },
					{
						ALL_PROXY: 'socks5://all-proxy:1080',
						HTTPS_PROXY: 'http://https-proxy:8080',
						YUNA_PROXY: 'http://yuna-proxy:7890',
					},
				).url,
			).toBe('http://yuna-proxy:7890');
			expect(
				resolveDownloadProxySettings(
					{ enabled: false, url: '', noProxy: '' },
					{ ALL_PROXY: 'socks5://all-proxy:1080', HTTPS_PROXY: 'http://https-proxy:8080' },
				).url,
			).toBe('http://https-proxy:8080');
			expect(
				resolveDownloadProxySettings(
					{ enabled: false, url: '', noProxy: '' },
					{ ALL_PROXY: 'socks5://all-proxy:1080' },
				).url,
			).toBe('socks5://all-proxy:1080');
		});

		it('设置页代理优先于环境变量', () => {
			const resolved = resolveDownloadProxySettings(
				{ enabled: true, url: 'socks5://settings-proxy:1080', noProxy: '' },
				{ HTTPS_PROXY: 'http://env-proxy:8080' },
			);
			expect(resolved.url).toBe('socks5://settings-proxy:1080');
		});

		it('绕过规则合并设置页与环境变量并去重保序', () => {
			const resolved = resolveDownloadProxySettings(
				{ enabled: true, url: 'http://proxy:7890', noProxy: 'localhost, *.corp' },
				{ NO_PROXY: '*.corp, .internal' },
			);
			expect(resolved.noProxyRules).toEqual(['localhost', '*.corp', '.internal']);
		});

		it('非对象设置回落默认（关闭）', () => {
			expect(resolveDownloadProxySettings(null, {})).toEqual({
				enabled: false,
				url: undefined,
				noProxyRules: [],
			});
			expect(resolveDownloadProxySettings([], {})).toEqual({
				enabled: false,
				url: undefined,
				noProxyRules: [],
			});
		});
	});

	describe('buildDownloadProxyEnvOverrides', () => {
		it('未启用时返回空对象', () => {
			const resolved: ResolvedDownloadProxy = {
				enabled: false,
				noProxyRules: [],
			};
			expect(buildDownloadProxyEnvOverrides(resolved)).toEqual({});
		});

		it('启用时派生大小写代理变量与 NO_PROXY', () => {
			const env = buildDownloadProxyEnvOverrides({
				enabled: true,
				url: 'http://127.0.0.1:7890',
				noProxyRules: ['localhost', '.internal'],
			});
			expect(env).toEqual({
				HTTP_PROXY: 'http://127.0.0.1:7890',
				HTTPS_PROXY: 'http://127.0.0.1:7890',
				ALL_PROXY: 'http://127.0.0.1:7890',
				http_proxy: 'http://127.0.0.1:7890',
				https_proxy: 'http://127.0.0.1:7890',
				all_proxy: 'http://127.0.0.1:7890',
				NO_PROXY: 'localhost,.internal',
				no_proxy: 'localhost,.internal',
			});
		});

		it('无绕过规则时不写 NO_PROXY', () => {
			const env = buildDownloadProxyEnvOverrides({
				enabled: true,
				url: 'socks5://127.0.0.1:1080',
				noProxyRules: [],
			});
			expect(env.NO_PROXY).toBeUndefined();
			expect(env.no_proxy).toBeUndefined();
			expect(env.HTTPS_PROXY).toBe('socks5://127.0.0.1:1080');
		});
	});
});
