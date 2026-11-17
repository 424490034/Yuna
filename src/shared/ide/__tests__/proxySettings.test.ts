import {
	DEFAULT_GLOBAL_PROXY_SETTINGS,
	isValidProxyUrl,
	normalizeEnvProxyKeySegment,
	normalizeProxyUrl,
	parseNoProxyRules,
	resolveEnvProxy,
	resolveProviderProxy,
	sanitizeGlobalProxySettings,
	sanitizeProviderProxyOverride,
} from '../proxySettings';

describe('proxySettings', () => {
	describe('normalizeProxyUrl', () => {
		it('trim 并去尾部斜杠', () => {
			expect(normalizeProxyUrl('  http://127.0.0.1:7890/  ')).toBe('http://127.0.0.1:7890');
			expect(normalizeProxyUrl('http://127.0.0.1:7890///')).toBe('http://127.0.0.1:7890');
		});
	});

	describe('isValidProxyUrl', () => {
		it('接受 http/https/socks4/socks4a/socks5/socks5h 地址', () => {
			expect(isValidProxyUrl('http://127.0.0.1:7890')).toBe(true);
			expect(isValidProxyUrl('https://proxy.example.com:8443')).toBe(true);
			expect(isValidProxyUrl('socks4://127.0.0.1:1080')).toBe(true);
			expect(isValidProxyUrl('socks4a://127.0.0.1:1080')).toBe(true);
			expect(isValidProxyUrl('socks5://127.0.0.1:1080')).toBe(true);
			expect(isValidProxyUrl('socks5h://127.0.0.1:1080')).toBe(true);
		});

		it('接受裸 host:port', () => {
			expect(isValidProxyUrl('127.0.0.1:7890')).toBe(true);
			expect(isValidProxyUrl('proxy.internal:8080')).toBe(true);
		});

		it('接受带凭证的代理地址', () => {
			expect(isValidProxyUrl('http://user:pass@127.0.0.1:7890')).toBe(true);
			expect(isValidProxyUrl('socks5://user:pass@10.0.0.1:1080')).toBe(true);
		});

		it('拒绝空串与纯空白', () => {
			expect(isValidProxyUrl('')).toBe(false);
			expect(isValidProxyUrl('   ')).toBe(false);
		});

		it('拒绝不支持的 scheme', () => {
			expect(isValidProxyUrl('ftp://127.0.0.1:21')).toBe(false);
			expect(isValidProxyUrl('file:///etc/passwd')).toBe(false);
		});
	});

	describe('parseNoProxyRules', () => {
		it('按逗号与空白切分并过滤空串', () => {
			expect(parseNoProxyRules('a.com, b.com  c.com,,')).toEqual(['a.com', 'b.com', 'c.com']);
		});

		it('非法输入回空数组', () => {
			expect(parseNoProxyRules(undefined)).toEqual([]);
			expect(parseNoProxyRules(null)).toEqual([]);
			expect(parseNoProxyRules('')).toEqual([]);
		});
	});

	describe('sanitizeGlobalProxySettings', () => {
		it('非对象回落默认值', () => {
			expect(sanitizeGlobalProxySettings(undefined)).toEqual(DEFAULT_GLOBAL_PROXY_SETTINGS);
			expect(sanitizeGlobalProxySettings(null)).toEqual(DEFAULT_GLOBAL_PROXY_SETTINGS);
			expect(sanitizeGlobalProxySettings([])).toEqual(DEFAULT_GLOBAL_PROXY_SETTINGS);
			expect(sanitizeGlobalProxySettings('x')).toEqual(DEFAULT_GLOBAL_PROXY_SETTINGS);
		});

		it('enabled 仅显式 true 生效，字段净化 trim', () => {
			const result = sanitizeGlobalProxySettings({
				enabled: true,
				url: '  http://127.0.0.1:7890  ',
				noProxy: ' a.com , b.com ',
			});
			expect(result).toEqual({
				enabled: true,
				url: 'http://127.0.0.1:7890',
				noProxy: 'a.com , b.com',
				useSystemProxy: false,
			});
			expect(sanitizeGlobalProxySettings({ enabled: 'true' }).enabled).toBe(false);
		});

		it('useSystemProxy 仅显式 true 生效', () => {
			expect(sanitizeGlobalProxySettings({ useSystemProxy: true }).useSystemProxy).toBe(true);
			expect(sanitizeGlobalProxySettings({ useSystemProxy: 'true' }).useSystemProxy).toBe(false);
			expect(sanitizeGlobalProxySettings({}).useSystemProxy).toBe(false);
		});
	});

	describe('sanitizeProviderProxyOverride', () => {
		it('非对象与净化后为空回 undefined', () => {
			expect(sanitizeProviderProxyOverride(undefined)).toBeUndefined();
			expect(sanitizeProviderProxyOverride(null)).toBeUndefined();
			expect(sanitizeProviderProxyOverride({})).toBeUndefined();
			expect(sanitizeProviderProxyOverride({ mode: 'bogus' })).toBeUndefined();
		});

		it('保留合法 mode 与 url', () => {
			expect(sanitizeProviderProxyOverride({ mode: 'none' })).toEqual({ mode: 'none' });
			expect(sanitizeProviderProxyOverride({ mode: 'custom', url: ' http://p:1 ' })).toEqual({
				mode: 'custom',
				url: 'http://p:1',
			});
		});
	});

	describe('resolveProviderProxy', () => {
		const globalOn = {
			enabled: true,
			url: 'http://127.0.0.1:7890',
			noProxy: 'internal.corp',
		};

		it('无覆盖时跟随全局（开启且地址合法）', () => {
			const resolved = resolveProviderProxy(globalOn, undefined);
			expect(resolved.enabled).toBe(true);
			expect(resolved.url).toBe('http://127.0.0.1:7890');
			expect(resolved.noProxyRules).toContain('internal.corp');
		});

		it('全局关闭时未启用', () => {
			const resolved = resolveProviderProxy(
				{ enabled: false, url: '', noProxy: '' },
				undefined
			);
			expect(resolved.enabled).toBe(false);
			expect(resolved.url).toBeUndefined();
			expect(resolved.useSystemProxy).toBe(false);
		});

		it('全局关闭但开启跟随系统代理 → 标记使用系统代理', () => {
			const resolved = resolveProviderProxy(
				{ enabled: false, url: '', noProxy: '', useSystemProxy: true },
				undefined
			);
			expect(resolved.enabled).toBe(false);
			expect(resolved.url).toBeUndefined();
			expect(resolved.useSystemProxy).toBe(true);
		});

		it('覆盖直连压过全局跟随系统代理', () => {
			const resolved = resolveProviderProxy(
				{ enabled: false, url: '', noProxy: '', useSystemProxy: true },
				{ mode: 'none' }
			);
			expect(resolved.useSystemProxy).toBe(false);
		});

		it('全局显式代理启用时不再跟随系统代理', () => {
			const resolved = resolveProviderProxy(
				{ ...globalOn, useSystemProxy: true },
				undefined
			);
			expect(resolved.enabled).toBe(true);
			expect(resolved.useSystemProxy).toBe(false);
		});

		it('全局开启但地址非法时视为未启用', () => {
			const resolved = resolveProviderProxy(
				{ enabled: true, url: 'ftp://bad', noProxy: '' },
				undefined
			);
			expect(resolved.enabled).toBe(false);
		});

		it('覆盖 custom 合法地址优先于全局', () => {
			const resolved = resolveProviderProxy(globalOn, {
				mode: 'custom',
				url: 'socks5://10.0.0.2:1080',
			});
			expect(resolved.enabled).toBe(true);
			expect(resolved.url).toBe('socks5://10.0.0.2:1080');
		});

		it('覆盖 custom 地址非法时降级跟随全局', () => {
			const resolved = resolveProviderProxy(globalOn, { mode: 'custom', url: 'nope' });
			expect(resolved.enabled).toBe(true);
			expect(resolved.url).toBe('http://127.0.0.1:7890');
		});

		it('覆盖 none 直连（即使全局开启）', () => {
			const resolved = resolveProviderProxy(globalOn, { mode: 'none' });
			expect(resolved.enabled).toBe(false);
			expect(resolved.url).toBeUndefined();
		});

		it('覆盖 inherit 跟随全局', () => {
			const resolved = resolveProviderProxy(globalOn, { mode: 'inherit' });
			expect(resolved.enabled).toBe(true);
			expect(resolved.url).toBe('http://127.0.0.1:7890');
		});

		it('合并环境变量 NO_PROXY 并去重保序', () => {
			const resolved = resolveProviderProxy(
				{ enabled: true, url: 'http://p:1', noProxy: 'a.com, b.com' },
				undefined,
				{ NO_PROXY: 'b.com, c.com' }
			);
			expect(resolved.noProxyRules).toEqual(['a.com', 'b.com', 'c.com']);
		});

		it('环境变量大小写回退 no_proxy', () => {
			const resolved = resolveProviderProxy(
				{ enabled: false, url: '', noProxy: '' },
				undefined,
				{ no_proxy: 'x.com' }
			);
			expect(resolved.noProxyRules).toEqual(['x.com']);
		});
	});

	describe('normalizeEnvProxyKeySegment', () => {
		it('大写 + 非字母数字转下划线', () => {
			expect(normalizeEnvProxyKeySegment('anthropic')).toBe('ANTHROPIC');
			expect(normalizeEnvProxyKeySegment('openai-compatible')).toBe(
				'OPENAI_COMPATIBLE'
			);
			expect(normalizeEnvProxyKeySegment('github.copilot')).toBe(
				'GITHUB_COPILOT'
			);
		});
	});

	describe('resolveEnvProxy', () => {
		it('提供商专属键优先于全局键', () => {
			const env = {
				YUNA_PROXY_ANTHROPIC: 'http://p-a:1',
				YUNA_PROXY: 'http://p-g:1',
			};
			expect(resolveEnvProxy(env, 'anthropic')).toBe('http://p-a:1');
		});

		it('连字符 providerId 归一化命中专属键', () => {
			const env = { YUNA_PROXY_OPENAI_COMPATIBLE: 'http://p-o:1' };
			expect(resolveEnvProxy(env, 'openai-compatible')).toBe('http://p-o:1');
		});

		it('无专属键回退 YUNA_PROXY', () => {
			const env = { YUNA_PROXY: 'http://p-g:1' };
			expect(resolveEnvProxy(env, 'anthropic')).toBe('http://p-g:1');
			expect(resolveEnvProxy(env)).toBe('http://p-g:1');
		});

		it('再回退 HTTPS_PROXY（大小写皆可）→ ALL_PROXY', () => {
			expect(
				resolveEnvProxy({ HTTPS_PROXY: 'http://p-s:1' }, undefined)
			).toBe('http://p-s:1');
			expect(
				resolveEnvProxy({ https_proxy: 'http://p-s:1' }, undefined)
			).toBe('http://p-s:1');
			expect(resolveEnvProxy({ ALL_PROXY: 'socks5://p-al:1' })).toBe(
				'socks5://p-al:1'
			);
			expect(resolveEnvProxy({ all_proxy: 'socks5://p-al:1' })).toBe(
				'socks5://p-al:1'
			);
		});

		it('链上非法地址跳到下一环', () => {
			const env = {
				YUNA_PROXY: 'not-a-url',
				HTTPS_PROXY: 'http://p-s:1',
			};
			expect(resolveEnvProxy(env, undefined)).toBe('http://p-s:1');
		});

		it('空串视为未设置', () => {
			expect(resolveEnvProxy({ YUNA_PROXY: '   ' })).toBeUndefined();
			expect(resolveEnvProxy({})).toBeUndefined();
			expect(resolveEnvProxy({ YUNA_PROXY: 'ftp://x:21' })).toBeUndefined();
		});

		it('归一化尾部斜杠', () => {
			expect(resolveEnvProxy({ YUNA_PROXY: 'http://p-g:1/' })).toBe(
				'http://p-g:1'
			);
		});
	});
});
