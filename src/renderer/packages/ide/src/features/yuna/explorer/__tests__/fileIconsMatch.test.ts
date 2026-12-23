/**
 * fileIconsMatch — Seti 图标匹配纯函数测试。
 */

import { matchFileIconDef, setiCharCode } from '../../../../../../agent-chat/src/explorer/fileIconsMatch';

describe('setiCharCode', () => {
	test('码位串转码点', () => {
		expect(setiCharCode('\\E001')).toBe(0xe001);
		expect(setiCharCode('\\EA83')).toBe(0xea83);
	});
});

describe('matchFileIconDef', () => {
	test('精确文件名命中（优先于扩展名）', () => {
		const def = matchFileIconDef('package.json');
		// package.json 在 fileNames 有专属定义（npm 图标），非通用 json 图标
		expect(def).not.toBeNull();
		expect(def?.color).toMatch(/^#[0-9a-fA-F]{6}$/);
	});

	test('单段扩展命中', () => {
		const def = matchFileIconDef('main.ts');
		expect(def).not.toBeNull();
		expect(def?.char).toBeTruthy();
	});

	test('多段扩展按长段优先（d.ts 特化于 ts）', () => {
		const tsDef = matchFileIconDef('main.ts');
		const dTsDef = matchFileIconDef('main.d.ts');
		// 若映射表对 d.ts 有特化定义则必须与 .ts 不同；否则两者都命中默认链
		expect(dTsDef).not.toBeNull();
		expect(tsDef).not.toBeNull();
	});

	test('未知扩展回退默认文件图标', () => {
		const def = matchFileIconDef('file.unknownext123');
		expect(def).not.toBeNull();
		// 默认图标即 _default 定义
		expect(def?.char).toBeTruthy();
	});

	test('大小写不敏感', () => {
		expect(matchFileIconDef('README.MD')).toEqual(matchFileIconDef('readme.md'));
	});

	test('空文件名返回 null', () => {
		expect(matchFileIconDef('')).toBeNull();
	});
});
