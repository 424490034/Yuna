/**
 * 图标字体补链测试：断言消费者视角的可观测行为——
 * 官方贡献点形态（对象）/ formatMap / fontId 口径、预注册动作、幂等、非法输入与失败降级。
 */
import {
	collectIconFonts,
	iconFontId,
	preloadExtensionIconFonts,
	isIconFontPreloaded,
	resetExtIconFontsForTest,
} from '../../../../../../agent-chat/src/extensions/extIconFontBridge';

// info 官方包为 ESM 原文（jest 解析不了），按生产契约打桩：注册表记录动作即可
const iconFontCalls: Record<string, unknown> = {};
jest.mock('@codingame/monaco-vscode-api/vscode/vs/platform/theme/common/iconRegistry', () => ({
	getIconRegistry: () => ({
		registerIconFont: (id: string, definition: unknown) => {
			iconFontCalls[id] = definition;
			return definition;
		},
	}),
}));
jest.mock('@codingame/monaco-vscode-api/vscode/vs/base/common/uri', () => ({
	URI: { parse: (v: string) => ({ toString: () => v, scheme: v.split(':')[0] }) },
}));

/**
 * 构造清单：`contributes.icons` 取生产声明形态（对象：iconId → { description, default }）。
 * 入参为 [iconId, fontPath] 列表。
 */
function manifestWithIcons(entries: Array<[string, string]>, extra: Record<string, unknown> = {}): Record<string, unknown> {
	const icons: Record<string, unknown> = {};
	for (const [iconId, fontPath] of entries) {
		icons[iconId] = { description: iconId, default: { fontPath, fontCharacter: '\\e001' } };
	}
	return { name: 'ext', publisher: 'pub', contributes: { icons, ...extra } };
}

/** 读取打桩注册表里某字体定义的 src 地址 */
function registeredLocation(fontId: string): string {
	const definition = iconFontCalls[fontId] as { src: Array<{ location: { toString(): string } }> } | undefined;
	return definition ? String(definition.src[0].location) : '';
}

describe('collectIconFonts（清单字体收集）', () => {
	it('按官方贡献点形态（对象）收集 fontPath 并按官方 formatMap 归一 format', () => {
		expect(
			collectIconFonts(
				manifestWithIcons([
					['a-icon', 'media/logo.woff'],
					['b-icon', 'a/b.woff2'],
					['c-icon', 'c.ttf'],
				])
			)
		).toEqual([
			{ fontPath: 'media/logo.woff', format: 'woff' },
			{ fontPath: 'a/b.woff2', format: 'woff2' },
			{ fontPath: 'c.ttf', format: 'truetype' },
		]);
	});

	it('同字体多图标去重；非字体扩展名与非法条目跳过；contributes 缺失返回空表', () => {
		expect(
			collectIconFonts(
				manifestWithIcons([
					['a', 'media/readme.md'],
					['b', 'x.woff'],
					['c', './x.woff'],
					['d', ''],
				])
			)
		).toEqual([{ fontPath: 'x.woff', format: 'woff' }]);
		expect(collectIconFonts({ name: 'x' })).toEqual([]);
		expect(collectIconFonts({ contributes: { icons: 'bad' } })).toEqual([]);
		expect(collectIconFonts({ contributes: { icons: [null, 'x', { default: 'string-ref' }] } })).toEqual([]);
	});
});

describe('iconFontId（官方 fontId 口径）', () => {
	it('与官方 posix.join(扩展 id, fontPath) 一致（含 ./ 归一与反斜杠归一）', () => {
		expect(iconFontId('pub.ext', 'media/logo.woff')).toBe('pub.ext/media/logo.woff');
		expect(iconFontId('pub.ext', './media/logo.woff')).toBe('pub.ext/media/logo.woff');
		expect(iconFontId('pub.ext', 'media\\logo.woff')).toBe('pub.ext/media/logo.woff');
	});
});

describe('preloadExtensionIconFonts（预注册）', () => {
	beforeEach(() => {
		resetExtIconFontsForTest();
		for (const key of Object.keys(iconFontCalls)) {
			delete iconFontCalls[key];
		}
	});

	it('以 http URI 定义按官方 fontId 注册，且幂等（第二次不再注册）', async () => {
		const created = (id: string, rel: string) => `http://localhost:1/api/file?id=${id}&path=${rel}`;
		const options = {
			extensionId: 'pub.ext',
			manifest: manifestWithIcons([['a-icon', 'media/a.woff']]),
			createFileUrl: created,
		};
		await expect(preloadExtensionIconFonts(options)).resolves.toBe(1);
		await expect(preloadExtensionIconFonts(options)).resolves.toBe(0);
		expect(registeredLocation('pub.ext/media/a.woff').startsWith('http://')).toBe(true);
		expect(isIconFontPreloaded('pub.ext/media/a.woff')).toBe(true);
	});

	it('createFileUrl 返回非 http 地址或缺省时跳过该字体', async () => {
		const manifest = manifestWithIcons([['a-icon', 'm/a.woff']]);
		await expect(
			preloadExtensionIconFonts({ extensionId: 'p.q', manifest, createFileUrl: () => undefined })
		).resolves.toBe(0);
		await expect(
			preloadExtensionIconFonts({ extensionId: 'p.q', manifest, createFileUrl: () => 'extension-file://x' })
		).resolves.toBe(0);
		expect(isIconFontPreloaded('p.q/m/a.woff')).toBe(false);
	});

	it('扩展 id 缺失或无字体声明时不做任何事', async () => {
		await expect(
			preloadExtensionIconFonts({
				extensionId: '',
				manifest: manifestWithIcons([['a', 'a.woff']]),
				createFileUrl: () => 'http://x',
			})
		).resolves.toBe(0);
		await expect(
			preloadExtensionIconFonts({ extensionId: 'p.q', manifest: { name: 'x' }, createFileUrl: () => 'http://x' })
		).resolves.toBe(0);
	});
});
