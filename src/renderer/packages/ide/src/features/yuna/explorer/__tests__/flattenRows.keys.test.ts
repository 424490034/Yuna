/**
 * flattenRows 展开键工具单测 — 拼接与解析（根键含冒号按最长前缀匹配）。
 */

import { EXPANDED_KEY_SEPARATOR, buildExpandedKey, parseExpandedKey } from '../../../../../../agent-chat/src/explorer/flattenRows';

describe('buildExpandedKey', () => {
	it('按分隔符拼接根键与相对路径', () => {
		expect(buildExpandedKey('main', 'src/app')).toBe(`main${EXPANDED_KEY_SEPARATOR}src/app`);
		expect(buildExpandedKey('main', '')).toBe('main:');
		expect(buildExpandedKey('d:/ref', 'lib')).toBe('d:/ref:lib');
	});
});

describe('parseExpandedKey', () => {
	it('常量根键：按根键切分相对路径', () => {
		expect(parseExpandedKey('main:src/app', ['main'])).toEqual({ key: 'main:src/app', rootKey: 'main', rel: 'src/app' });
	});

	it('根目录键：相对路径为空串', () => {
		expect(parseExpandedKey('main:', ['main'])).toEqual({ key: 'main:', rootKey: 'main', rel: '' });
	});

	it('路径形态根键含冒号：按最长前缀匹配，不被第一个冒号截断', () => {
		expect(parseExpandedKey('d:/ref:lib/app', ['d:/ref'])).toEqual({
			key: 'd:/ref:lib/app',
			rootKey: 'd:/ref',
			rel: 'lib/app',
		});
	});

	it('多根并存时取最长匹配根键', () => {
		expect(parseExpandedKey('d:/ref/demo:src', ['d:/ref', 'd:/ref/demo'])).toEqual({
			key: 'd:/ref/demo:src',
			rootKey: 'd:/ref/demo',
			rel: 'src',
		});
	});

	it('无匹配根键返回 null（文件嵌套折叠标记键等跳过）', () => {
		expect(parseExpandedKey('\u0001nest-collapsed\u0001main:src', ['main'])).toBeNull();
		expect(parseExpandedKey('other:src', ['main'])).toBeNull();
	});

	it('与 buildExpandedKey 往返一致', () => {
		const key = buildExpandedKey('d:/ref', 'lib/app.ts');
		expect(parseExpandedKey(key, ['d:/ref'])).toEqual({ key, rootKey: 'd:/ref', rel: 'lib/app.ts' });
	});
});
