/**
 * useTreeStateRestore 纯逻辑单测 — 展开键解析（根键可含冒号）与路径深度计算。
 */

import { relDepthOf, resolveExpandedKey } from '../../../../../../agent-chat/src/explorer/useTreeStateRestore';

describe('resolveExpandedKey', () => {
	it('常量根键：按根键切分相对路径', () => {
		expect(resolveExpandedKey('main:src/app', ['main'])).toEqual({
			key: 'main:src/app',
			rootKey: 'main',
			rel: 'src/app',
		});
	});

	it('根目录键：相对路径为空串', () => {
		expect(resolveExpandedKey('main:', ['main'])).toEqual({ key: 'main:', rootKey: 'main', rel: '' });
	});

	it('路径形态根键含冒号：按最长前缀匹配，不被第一个冒号截断', () => {
		expect(resolveExpandedKey('d:/ref:lib/app', ['d:/ref'])).toEqual({
			key: 'd:/ref:lib/app',
			rootKey: 'd:/ref',
			rel: 'lib/app',
		});
	});

	it('多根并存时取最长匹配根键', () => {
		expect(resolveExpandedKey('d:/ref/demo:src', ['d:/ref', 'd:/ref/demo'])).toEqual({
			key: 'd:/ref/demo:src',
			rootKey: 'd:/ref/demo',
			rel: 'src',
		});
	});

	it('无匹配根键返回 null（文件嵌套折叠标记键等跳过）', () => {
		expect(resolveExpandedKey('\u0001nest-collapsed\u0001main:src', ['main'])).toBeNull();
		expect(resolveExpandedKey('other:src', ['main'])).toBeNull();
	});
});

describe('relDepthOf', () => {
	it('按路径段计算深度', () => {
		expect(relDepthOf('')).toBe(0);
		expect(relDepthOf('a')).toBe(1);
		expect(relDepthOf('a/b/c')).toBe(3);
	});
});
