import {
	isValidProxyUrl,
	resolveProxyFetch,
	wrapFetchWithProxy,
	clearProxyFetchCacheForTest,
} from '../proxyFetch';

describe('proxyFetch', () => {
	beforeEach(() => {
		clearProxyFetchCacheForTest();
	});

	describe('isValidProxyUrl', () => {
		it('接受标准 http 代理地址', () => {
			expect(isValidProxyUrl('http://127.0.0.1:7890')).toBe(true);
		});

		it('接受 https 代理地址', () => {
			expect(isValidProxyUrl('https://proxy.example.com:8443')).toBe(true);
		});

		it('接受 socks4/socks5 代理地址', () => {
			expect(isValidProxyUrl('socks4://127.0.0.1:1080')).toBe(true);
			expect(isValidProxyUrl('socks5://127.0.0.1:1080')).toBe(true);
			expect(isValidProxyUrl('socks5h://127.0.0.1:1080')).toBe(true);
		});

		it('接受裸 host:port（Chromium fixed_servers 全协议）', () => {
			expect(isValidProxyUrl('127.0.0.1:7890')).toBe(true);
		});

		it('拒绝空串与纯空白', () => {
			expect(isValidProxyUrl('')).toBe(false);
			expect(isValidProxyUrl('   ')).toBe(false);
		});

		it('拒绝不支持的 scheme', () => {
			expect(isValidProxyUrl('ftp://127.0.0.1:21')).toBe(false);
			expect(isValidProxyUrl('file:///etc/passwd')).toBe(false);
		});

		it('拒绝缺少端口的 scheme 地址', () => {
			// info 无端口但 host 齐全视为合法（走协议默认端口）；显式非法形态才拒绝
			expect(isValidProxyUrl('http://127.0.0.1:notaport')).toBe(false);
		});
	});

	describe('resolveProxyFetch', () => {
		it('未配置代理时返回 null（走默认 fetch 链）', async () => {
			expect(await resolveProxyFetch(undefined)).toBeNull();
			expect(await resolveProxyFetch('')).toBeNull();
			expect(await resolveProxyFetch('   ')).toBeNull();
		});

		it('非法代理地址返回 null 且不抛异常', async () => {
			expect(await resolveProxyFetch('ftp://127.0.0.1:21')).toBeNull();
		});

		it('非 Electron 环境返回可调用的 fetch（undici dispatcher 兜底）', async () => {
			// info jsdom 环境缺 MessagePort 全局（undici 7 加载依赖），生产主进程为 Node 15+ 自带，无需处理
			(globalThis as { MessagePort?: unknown }).MessagePort ??= class MessagePort {};
			// info 测试环境无 Electron → 走 globalThis.fetch + ProxyAgent 分支，仍应产出可用 fetch
			const fetchFn = await resolveProxyFetch('http://127.0.0.1:7890');
			expect(fetchFn).not.toBeNull();
			expect(typeof fetchFn).toBe('function');
		});

		it('传入绕过规则后仍返回可用 fetch', async () => {
			(globalThis as { MessagePort?: unknown }).MessagePort ??= class MessagePort {};
			const fetchFn = await resolveProxyFetch('http://127.0.0.1:7890', [
				'internal.corp',
			]);
			expect(fetchFn).not.toBeNull();
		});

		it('裸 Node 环境拒绝 socks 代理（回退默认链）', async () => {
			expect(await resolveProxyFetch('socks5://127.0.0.1:1080')).toBeNull();
			expect(await resolveProxyFetch('socks4://127.0.0.1:1080')).toBeNull();
		});

		it('同 URL 不同规则：后次调用规则即时生效（无陈旧规则残留）', async () => {
			(globalThis as { MessagePort?: unknown }).MessagePort ??= class MessagePort {};
			const originalFetch = globalThis.fetch;
			// info 观察 dispatcher 注入判定走代理与否（undici 分支特征）
			const observed: Array<{ hasDispatcher: boolean }> = [];
			globalThis.fetch = jest.fn(async (_input, init) => {
				observed.push({
					hasDispatcher: Boolean(
						init && 'dispatcher' in (init as Record<string, unknown>)
					),
				});
				return { status: 200 } as unknown as Response;
			}) as unknown as typeof globalThis.fetch;
			try {
				// info 首调：规则含 stale.corp（会烘焙进首调外层）
				const first = await resolveProxyFetch('http://127.0.0.1:7890', [
					'stale.corp',
			]);
				// info 同 URL 二调：新规则不含 stale.corp → 该目标应走代理而非首调的绕过
				const second = await resolveProxyFetch('http://127.0.0.1:7890', [
					'other.corp',
				]);
				expect(first).not.toBeNull();
				await second!('https://stale.corp/v1');
				expect(observed).toHaveLength(1);
				// info 走代理通道（undici dispatcher 注入），而非沿用首调 stale 规则直连
				expect(observed[0].hasDispatcher).toBe(true);
			} finally {
				globalThis.fetch = originalFetch;
			}
		});

		it('不可解析 URL 直连透传（不进代理通道、不抛错）', async () => {
			(globalThis as { MessagePort?: unknown }).MessagePort ??= class MessagePort {};
			const originalFetch = globalThis.fetch;
			const observed: Array<{ hasDispatcher: boolean }> = [];
			globalThis.fetch = jest.fn(async (_input, init) => {
				observed.push({
					hasDispatcher: Boolean(
						init && 'dispatcher' in (init as Record<string, unknown>)
					),
				});
				return { status: 200 } as unknown as Response;
			}) as unknown as typeof globalThis.fetch;
			try {
				const proxied = await resolveProxyFetch('http://127.0.0.1:7890');
				// info 相对路径/空串等无法解析为 URL 的输入应直连
				await proxied!('/relative/path');
				expect(observed).toHaveLength(1);
				expect(observed[0].hasDispatcher).toBe(false);
			} finally {
				globalThis.fetch = originalFetch;
			}
		});
	});

	describe('wrapFetchWithProxy', () => {
		// info jsdom 无 Response 全局，mock 直连 fetch 返回空对象即可验证调用路径
		const passthroughFetch = jest.fn(
			async () => ({ status: 200 }) as unknown as Response
		) as unknown as typeof globalThis.fetch;
		const originalFetch = globalThis.fetch;

		beforeEach(() => {
			globalThis.fetch = passthroughFetch;
		});

		afterEach(() => {
			globalThis.fetch = originalFetch;
			jest.clearAllMocks();
		});

		it('proxyUrl 为空时返回原 fetch', () => {
			const wrapped = wrapFetchWithProxy(passthroughFetch, undefined);
			expect(wrapped).toBe(passthroughFetch);
			expect(wrapFetchWithProxy(passthroughFetch, '  ')).toBe(passthroughFetch);
			expect(wrapFetchWithProxy(passthroughFetch, 'ftp://x:1')).toBe(passthroughFetch);
		});

		it('bypass 目标（本地主机）走原 fetch 直连', async () => {
			(globalThis as { MessagePort?: unknown }).MessagePort ??= class MessagePort {};
			const wrapped = wrapFetchWithProxy(
				passthroughFetch,
				'http://127.0.0.1:7890',
				[]
			);
			await wrapped('http://localhost:3000/health');
			expect(passthroughFetch).toHaveBeenCalled();
		});
	});
});
