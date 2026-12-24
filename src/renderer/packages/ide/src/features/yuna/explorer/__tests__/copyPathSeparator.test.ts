/**
 * copyPathSeparator 单测 — 复制路径分隔符换算：
 * 强制分隔符、auto 跟随平台、混合斜杠归一。
 */

import { applyCopyPathSeparator, resolveCopyPathSeparator } from '../../../../../../agent-chat/src/explorer/copyPathSeparator';

describe('resolveCopyPathSeparator（生效分隔符）', () => {
	it('强制正斜杠原样返回', () => {
		expect(resolveCopyPathSeparator('/')).toBe('/');
	});

	it('强制反斜杠原样返回', () => {
		expect(resolveCopyPathSeparator('\\')).toBe('\\');
	});
});

describe('applyCopyPathSeparator（路径换算）', () => {
	it('强制正斜杠：反斜杠路径统一为正斜杠', () => {
		expect(applyCopyPathSeparator('src\\a\\b.ts', '/')).toBe('src/a/b.ts');
	});

	it('强制反斜杠：正斜杠路径统一为反斜杠', () => {
		expect(applyCopyPathSeparator('src/a/b.ts', '\\')).toBe('src\\a\\b.ts');
	});

	it('混合斜杠按目标分隔符收敛', () => {
		expect(applyCopyPathSeparator('D:/repo\\src/a.ts', '\\')).toBe('D:\\repo\\src\\a.ts');
	});

	it('UNC 路径切换反斜杠时保留前导双斜杠', () => {
		expect(applyCopyPathSeparator('//server/share/dir/a.ts', '\\')).toBe('\\\\server\\share\\dir\\a.ts');
		expect(applyCopyPathSeparator('\\\\server\\share/dir\\a.ts', '\\')).toBe('\\\\server\\share\\dir\\a.ts');
	});

	it('UNC 路径切换正斜杠时统一为正斜杠', () => {
		expect(applyCopyPathSeparator('\\\\server\\share\\a.ts', '/')).toBe('/server/share/a.ts');
	});

	it('auto 跟随宿主平台（Windows UA 输出反斜杠）', () => {
		const original = navigator.userAgent;
		Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Windows NT 10.0)', configurable: true });
		try {
			expect(applyCopyPathSeparator('src/a.ts', 'auto')).toBe('src\\a.ts');
		} finally {
			Object.defineProperty(navigator, 'userAgent', { value: original, configurable: true });
		}
	});

	it('auto 跟随宿主平台（非 Windows UA 输出正斜杠）', () => {
		const original = navigator.userAgent;
		Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Macintosh)', configurable: true });
		try {
			expect(applyCopyPathSeparator('src\\a.ts', 'auto')).toBe('src/a.ts');
		} finally {
			Object.defineProperty(navigator, 'userAgent', { value: original, configurable: true });
		}
	});
});
