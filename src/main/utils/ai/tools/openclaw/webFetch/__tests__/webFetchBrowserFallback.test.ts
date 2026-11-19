/**
 * @jest-environment node
 */
// info G8 webFetch 兜底接线：静态抓取遇墙时改走真实 JS 渲染入口
jest.mock('../../utils/fetchGuard', () => {
	/** 安全抓取拦截错误替身 */
	class SsrFBlockedError extends Error {}
	return {
		SsrFBlockedError,
		fetchWithSsrFGuard: jest.fn(async () => ({
			response: new Response('<html><body>enable javascript</body></html>', {
				status: 403,
				headers: { 'content-type': 'text/html' },
			}),
			finalUrl: 'https://example.test/wall',
			release: async () => undefined,
		})),
	};
});

jest.mock('../../../websearch/jsRenderHost', () => ({
	renderHtmlWithBrowser: jest.fn(async () => ({
		status: 200,
		url: 'https://example.test/wall',
		html: '<html><body><article><p>RENDERED CONTENT</p></article></body></html>',
	})),
}));

import { renderHtmlWithBrowser } from '../../../websearch/jsRenderHost';
import { webFetchTool } from '../tool';

/** 渲染入口替身 */
const renderMock = renderHtmlWithBrowser as jest.MockedFunction<typeof renderHtmlWithBrowser>;

describe('G8 webFetch 浏览器兜底', () => {
	it('静态抓取命中反爬墙后调用 JS 渲染并以渲染正文返回', async () => {
		const result = (await webFetchTool.execute?.({
			url: 'https://example.test/wall-1',
			extractMode: 'text',
		})) as Record<string, unknown>;
		expect(renderMock).toHaveBeenCalledTimes(1);
		expect(result.extractor).toBe('browser');
		expect(String(result.text)).toContain('RENDERED CONTENT');
		expect(result.status).toBe(200);
	});
});
