/**
 * webFetch 正文提取接线：HTML 走离线提取，二进制/PDF 保持原始响应路径
 * @jest-environment node
 */
jest.mock('../../utils/fetchGuard', () => {
	// 安全抓取拦截错误替身
	class SsrFBlockedError extends Error {}
	return {
		SsrFBlockedError,
		fetchWithSsrFGuard: jest.fn(),
	};
});

jest.mock('../../../websearch/jsRenderHost', () => ({
	renderHtmlWithBrowser: jest.fn(),
}));

jest.mock('../webExtractWorkerClient', () => ({
	extractHtmlOffMain: jest.fn(),
}));

import { fetchWithSsrFGuard } from '../../utils/fetchGuard';
import { extractHtmlOffMain } from '../webExtractWorkerClient';
import { webFetchTool } from '../tool';

/** 安全抓取入口替身 */
const fetchMock = fetchWithSsrFGuard as jest.MockedFunction<typeof fetchWithSsrFGuard>;

/** 正文提取入口替身 */
const extractMock = extractHtmlOffMain as jest.MockedFunction<typeof extractHtmlOffMain>;

describe('webFetch 正文提取接线', () => {
	beforeEach(() => {
		fetchMock.mockReset();
		extractMock.mockReset();
	});

	it('HTML 响应走离线提取并保留选择器语义', async () => {
		const response = new Response('<html><body><p>page</p></body></html>', {
			status: 200,
			headers: { 'content-type': 'text/html; charset=utf-8' },
		});
		fetchMock.mockResolvedValue({
			response,
			finalUrl: 'https://example.test/article',
			release: async () => undefined,
		});
		extractMock.mockResolvedValue({
			usedWorker: true,
			result: {
				ok: true,
				method: 'readability',
				text: 'WIRED CONTENT',
				title: 'WT',
				attempts: [{ method: 'readability', ok: true, reason: 'ok', chars: 13 }],
				selectedLines: 0,
			},
		});

		const result = (await webFetchTool.execute?.({
			url: 'https://example.test/article:tail-5',
			extractMode: 'text',
		})) as Record<string, unknown>;

		expect(extractMock).toHaveBeenCalledTimes(1);
		const request = extractMock.mock.calls[0][0];
		expect(request.url).toBe('https://example.test/article');
		expect(request.selector).toMatchObject({ kind: 'tail', count: 5 });
		expect(request.streamText).toContain('page');
		expect(result.extractor).toBe('readability');
		expect(String(result.text)).toContain('WIRED CONTENT');
	});

	it('PDF 响应保持原始文本路径且不触发离线提取', async () => {
		const pdfBytes = new TextEncoder().encode('%PDF-1.7 binary payload');
		const response = new Response(pdfBytes, {
			status: 200,
			headers: { 'content-type': 'application/pdf' },
		});
		fetchMock.mockResolvedValue({
			response,
			finalUrl: 'https://example.test/doc.pdf',
			release: async () => undefined,
		});

		const result = (await webFetchTool.execute?.({
			url: 'https://example.test/doc.pdf',
			extractMode: 'text',
		})) as Record<string, unknown>;

		expect(extractMock).not.toHaveBeenCalled();
		expect(result.extractor).toBe('raw');
		expect(result.contentType).toBe('application/pdf');
		expect(String(result.text)).toContain('%PDF-1.7');
	});
});
