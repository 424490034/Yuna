import { MAX_TAB_CONTENT_RETRY, shouldRetryTabContent } from '../tabContentRetry';

/** 组面板内容读取失败的有界重试策略 */
describe('shouldRetryTabContent', () => {
	/** 未达上限继续重试 */
	it('未达上限继续重试', () => {
		expect(shouldRetryTabContent(0)).toBe(true);
		expect(shouldRetryTabContent(MAX_TAB_CONTENT_RETRY - 1)).toBe(true);
	});

	/** 达到上限停止 */
	it('达到上限停止', () => {
		expect(shouldRetryTabContent(MAX_TAB_CONTENT_RETRY)).toBe(false);
		expect(shouldRetryTabContent(MAX_TAB_CONTENT_RETRY + 1)).toBe(false);
	});
});
