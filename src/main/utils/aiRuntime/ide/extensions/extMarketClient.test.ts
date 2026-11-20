/**
 * @jest-environment node
 */
import {
	assertTrustedDownloadUrl,
	DEFAULT_MARKETPLACE_URL,
	getExtensionDetail,
	normalizeMarketplaceUrl,
	probeMarketplace,
	resolveDownloadUrl,
	searchExtensions,
	splitExtensionId,
} from './extMarketClient';
import type { ExtMarketDeps } from './extMarketClient';

/** 构造只返回固定响应的依赖替身 */
function depsReturning(status: number, data: unknown): ExtMarketDeps {
	return {
		/** 返回预设状态与响应体 */
		getJson: async () => ({ status, data }),
	};
}

/** Open VSX 搜索响应样例（字段取自官方响应形态） */
const SEARCH_FIXTURE = {
	offset: 0,
	totalSize: 1,
	extensions: [
		{
			name: 'vscode-styled-components',
			namespace: 'styled-components',
			version: '1.7.8',
			displayName: 'vscode-styled-components',
			description: 'Syntax highlighting for styled-components',
			downloadCount: 89236,
		},
	],
};

/** Open VSX 详情响应样例 */
const DETAIL_FIXTURE = {
	namespace: 'styled-components',
	name: 'vscode-styled-components',
	version: '1.7.8',
	displayName: 'vscode-styled-components',
	description: 'Syntax highlighting for styled-components',
	downloadCount: 89236,
	license: 'MIT',
	files: {
		download: `${DEFAULT_MARKETPLACE_URL}/api/styled-components/vscode-styled-components/1.7.8/file/styled-components.vscode-styled-components-1.7.8.vsix`,
		readme: `${DEFAULT_MARKETPLACE_URL}/api/styled-components/vscode-styled-components/1.7.8/file/README.md`,
	},
};

describe('normalizeMarketplaceUrl', () => {
	it('未配置时返回默认源', () => {
		expect(normalizeMarketplaceUrl()).toBe(DEFAULT_MARKETPLACE_URL);
		expect(normalizeMarketplaceUrl('')).toBe(DEFAULT_MARKETPLACE_URL);
	});

	it('去掉尾部斜杠', () => {
		expect(normalizeMarketplaceUrl('https://mirror.example.com/open-vsx///')).toBe(
			'https://mirror.example.com/open-vsx'
		);
	});

	it('非 https 地址回落默认源', () => {
		expect(normalizeMarketplaceUrl('http://mirror.example.com')).toBe(DEFAULT_MARKETPLACE_URL);
		expect(normalizeMarketplaceUrl('ftp://mirror.example.com')).toBe(DEFAULT_MARKETPLACE_URL);
	});
});

describe('splitExtensionId', () => {
	it('拆出发布者与扩展名', () => {
		expect(splitExtensionId('styled-components.vscode-styled-components')).toEqual({
			namespace: 'styled-components',
			name: 'vscode-styled-components',
		});
	});

	it('缺少分隔点或分隔点在首尾时抛错', () => {
		expect(() => splitExtensionId('no-dot')).toThrow(/扩展 id 非法/);
		expect(() => splitExtensionId('.name')).toThrow(/扩展 id 非法/);
		expect(() => splitExtensionId('publisher.')).toThrow(/扩展 id 非法/);
	});
});

describe('searchExtensions', () => {
	it('把响应归一化为条目（含 displayName 回退与下载量）', async () => {
		const items = await searchExtensions('styled', { deps: depsReturning(200, SEARCH_FIXTURE) });
		expect(items).toEqual([
			{
				id: 'styled-components.vscode-styled-components',
				name: 'vscode-styled-components',
				publisher: 'styled-components',
				version: '1.7.8',
				displayName: 'vscode-styled-components',
				description: 'Syntax highlighting for styled-components',
				downloadCount: 89236,
			},
		]);
	});

	it('缺少 displayName 时回退为扩展名', async () => {
		const payload = {
			extensions: [{ name: 'x', namespace: 'p', version: '1.0.0' }],
		};
		const items = await searchExtensions('x', { deps: depsReturning(200, payload) });
		expect(items[0].displayName).toBe('x');
		expect(items[0].description).toBe('');
		expect(items[0].downloadCount).toBe(0);
	});

	it('透传市场展示字段（图标/评分/蓝勾/发布时间戳）', async () => {
		const payload = {
			extensions: [
				{
					name: 'x',
					namespace: 'p',
					version: '1.0.0',
					files: { icon: 'https://open-vsx.org/icon.png' },
					averageRating: 4.5,
					verified: true,
					timestamp: '2024-01-02T03:04:05Z',
				},
			],
		};
		const items = await searchExtensions('x', { deps: depsReturning(200, payload) });
		expect(items[0].iconUrl).toBe('https://open-vsx.org/icon.png');
		expect(items[0].rating).toBe(4.5);
		expect(items[0].verified).toBe(true);
		expect(items[0].publishedDate).toBe(Date.parse('2024-01-02T03:04:05Z'));
	});

	it('响应缺少 extensions 数组时抛错', async () => {
		await expect(searchExtensions('x', { deps: depsReturning(200, { totalSize: 0 }) })).rejects.toThrow(
			/缺少 extensions 数组/
		);
		await expect(searchExtensions('x', { deps: depsReturning(200, 'oops') })).rejects.toThrow(
			/缺少 extensions 数组/
		);
	});

	it('条目缺少 name/namespace/version 时抛错', async () => {
		const payload = { extensions: [{ name: 'x', namespace: 'p' }] };
		await expect(searchExtensions('x', { deps: depsReturning(200, payload) })).rejects.toThrow(
			/缺少 name\/namespace\/version/
		);
	});

	it('HTTP 非 2xx 时抛错并带状态码', async () => {
		await expect(searchExtensions('x', { deps: depsReturning(503, {}) })).rejects.toThrow(/HTTP 503/);
	});

	it('请求地址使用配置的市场源与查询词', async () => {
		let requestedUrl = '';
		const deps: ExtMarketDeps = {
			/** 记录请求地址后返回空结果 */
			getJson: async (url) => {
				requestedUrl = url;
				return { status: 200, data: { extensions: [] } };
			},
		};
		await searchExtensions('styled components', { deps, marketplaceUrl: 'https://mirror.example.com/' });
		expect(requestedUrl).toBe('https://mirror.example.com/api/-/search?query=styled%20components&size=20');
	});
});

describe('getExtensionDetail', () => {
	it('归一化详情并校验下载地址', async () => {
		const detail = await getExtensionDetail('styled-components.vscode-styled-components', {
			deps: depsReturning(200, DETAIL_FIXTURE),
		});
		expect(detail.id).toBe('styled-components.vscode-styled-components');
		expect(detail.version).toBe('1.7.8');
		expect(detail.license).toBe('MIT');
		expect(detail.readmeUrl).toBe(DETAIL_FIXTURE.files.readme);
		expect(detail.downloadUrl).toBe(DETAIL_FIXTURE.files.download);
	});

	it('缺少 files.download 时抛错', async () => {
		const payload = { name: 'x', namespace: 'p', version: '1.0.0', files: { readme: 'r' } };
		await expect(
			getExtensionDetail('p.x', { deps: depsReturning(200, payload) })
		).rejects.toThrow(/缺少 files\.download/);
	});

	it('缺少 version 时抛错', async () => {
		await expect(
			getExtensionDetail('p.x', { deps: depsReturning(200, { name: 'x', namespace: 'p' }) })
		).rejects.toThrow(/缺少 version/);
	});

	it('下载地址主机与市场源不一致时抛错', async () => {
		const payload = {
			...DETAIL_FIXTURE,
			files: { download: 'https://evil.example.com/payload.vsix' },
		};
		await expect(getExtensionDetail('p.x', { deps: depsReturning(200, payload) })).rejects.toThrow(
			/主机与市场源不一致/
		);
	});
});

describe('resolveDownloadUrl', () => {
	it('按 Open VSX 约定拼接下载地址', () => {
		expect(resolveDownloadUrl('styled-components.vscode-styled-components', '1.7.8')).toBe(
			`${DEFAULT_MARKETPLACE_URL}/api/styled-components/vscode-styled-components/1.7.8/file/styled-components.vscode-styled-components-1.7.8.vsix`
		);
	});

	it('自定义市场源时使用该源主机', () => {
		const url = resolveDownloadUrl('p.x', '1.0.0', { marketplaceUrl: 'https://mirror.example.com' });
		expect(url.startsWith('https://mirror.example.com/api/p/x/1.0.0/file/')).toBe(true);
	});
});

describe('assertTrustedDownloadUrl', () => {
	it('非 https 地址被拒绝', () => {
		expect(() => assertTrustedDownloadUrl('http://open-vsx.org/a.vsix', DEFAULT_MARKETPLACE_URL)).toThrow(
			/必须是 https/
		);
	});

	it('主机不一致被拒绝', () => {
		expect(() =>
			assertTrustedDownloadUrl('https://evil.example.com/a.vsix', DEFAULT_MARKETPLACE_URL)
		).toThrow(/主机与市场源不一致/);
	});

	it('非法 URL 被拒绝', () => {
		expect(() => assertTrustedDownloadUrl('not-a-url', DEFAULT_MARKETPLACE_URL)).toThrow(/下载地址非法/);
	});

	it('合法地址原样返回', () => {
		const url = `${DEFAULT_MARKETPLACE_URL}/api/p/x/1.0.0/file/p.x-1.0.0.vsix`;
		expect(assertTrustedDownloadUrl(url, DEFAULT_MARKETPLACE_URL)).toBe(url);
	});
});

describe('probeMarketplace', () => {
	it('2xx 时判定可达并回带生效源', async () => {
		const result = await probeMarketplace({ deps: depsReturning(200, { extensions: [] }) });
		expect(result).toEqual({ ok: true, url: DEFAULT_MARKETPLACE_URL });
	});

	it('HTTP 非 2xx 时判定不可达并带状态码', async () => {
		const result = await probeMarketplace({ deps: depsReturning(503, {}) });
		expect(result.ok).toBe(false);
		expect(result.url).toBe(DEFAULT_MARKETPLACE_URL);
		expect(result.error).toMatch(/HTTP 503/);
	});

	it('请求抛错时判定不可达并带错误信息', async () => {
		const deps: ExtMarketDeps = {
			/** 模拟网络异常 */
			getJson: async () => {
				throw new Error('connect ETIMEDOUT');
			},
		};
		const result = await probeMarketplace({ deps });
		expect(result.ok).toBe(false);
		expect(result.error).toMatch(/ETIMEDOUT/);
	});

	it('使用配置的市场源发起探测', async () => {
		let requestedUrl = '';
		const deps: ExtMarketDeps = {
			/** 记录请求地址后返回成功 */
			getJson: async (url) => {
				requestedUrl = url;
				return { status: 200, data: { extensions: [] } };
			},
		};
		const result = await probeMarketplace({ deps, marketplaceUrl: 'https://mirror.example.com/' });
		expect(requestedUrl).toBe('https://mirror.example.com/api/-/search?query=&size=1');
		expect(result.url).toBe('https://mirror.example.com');
	});
});
