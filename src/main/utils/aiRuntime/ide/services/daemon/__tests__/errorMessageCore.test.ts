/**
 * errorMessageCore — 守护进程侧共享错误文案提取的口径。
 */

import { errorMessage } from '../errorMessageCore';

describe('errorMessage 共享口径', () => {
	it('Error 取 message，非 Error 转字符串', () => {
		expect(errorMessage(new Error('boom'))).toBe('boom');
		expect(errorMessage(new TypeError('bad type'))).toBe('bad type');
		expect(errorMessage('plain text')).toBe('plain text');
		expect(errorMessage(42)).toBe('42');
		expect(errorMessage(undefined)).toBe('undefined');
	});
});
