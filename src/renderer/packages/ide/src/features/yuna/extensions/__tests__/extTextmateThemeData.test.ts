import {
	TEXTMATE_ENGINE_FALLBACK_COLORS,
	buildTextmateColorMap,
	buildTextmateRootRule,
	buildTextmateTokenColors,
	ensureEngineFallbackColors,
	normalizeTokenColor,
	resolveTextmateScopes,
	rgbaToHex,
} from '../../../../../../agent-chat/src/extensions/extTextmateThemeData';
import type { RgbaLike, StandaloneTokenRule } from '../../../../../../agent-chat/src/extensions/extTextmateThemeData';
import { buildVoidThemeData } from '../../../../../../agent-chat/src/utils/editorThemeData';

/** 解析 6 位 hex 为 RGBA 分量（测试侧构造主题颜色映射用） */
function rgbaOf(hex: string | undefined): RgbaLike | undefined {
	if (!hex) {
		return undefined;
	}
	const body = hex.startsWith('#') ? hex.slice(1) : hex;
	if (!/^[0-9a-fA-F]{6}$/.test(body)) {
		return undefined;
	}
	const value = parseInt(body, 16);
	return { r: (value >> 16) & 0xff, g: (value >> 8) & 0xff, b: value & 0xff };
}

/**
 * 构造与生产同形的**稀疏**颜色序列：`undefined` 位置保持未赋值（空槽），而非显式写入 undefined。
 * 生产侧 `tokenTheme.getColorMap()` 的 0 号位即为此形态，是「空洞被展开成 undefined」缺陷的触发条件。
 */
function sparseColorSequence(hexes: Array<string | undefined>): Array<RgbaLike | undefined> {
	const sparse: Array<RgbaLike | undefined> = [];
	hexes.forEach((hex, index) => {
		if (hex !== undefined) {
			sparse[index] = rgbaOf(hex);
		}
	});
	return sparse;
}

describe('TextMate 主题数据翻译', () => {
	it('颜色归一化为 #RRGGBB 大写，非法输入返回 undefined', () => {
		expect(normalizeTokenColor('5f707c')).toBe('#5F707C');
		expect(normalizeTokenColor('#ff9d59')).toBe('#FF9D59');
		expect(normalizeTokenColor('#37d6d433')).toBe('#37D6D433');
		expect(normalizeTokenColor('  #ABCDEF  ')).toBe('#ABCDEF');
		expect(normalizeTokenColor(undefined)).toBeUndefined();
		expect(normalizeTokenColor('')).toBeUndefined();
		expect(normalizeTokenColor('rgb(1,2,3)')).toBeUndefined();
		expect(normalizeTokenColor('#12345')).toBeUndefined();
	});

	it('RGBA 分量转 #RRGGBB 大写并对越界分量做夹取', () => {
		expect(rgbaToHex({ r: 0x5f, g: 0x70, b: 0x7c })).toBe('#5F707C');
		expect(rgbaToHex({ r: 0, g: 0, b: 0 })).toBe('#000000');
		expect(rgbaToHex({ r: -20, g: 300, b: 1 })).toBe('#00FF01');
	});

	it('未登记映射的 token 回退为 token 名自身作用域', () => {
		expect(resolveTextmateScopes('custom.token')).toEqual(['custom.token']);
	});

	it('出厂 void 主题的规则全部可翻译为带前景色的引擎规则', () => {
		const source = buildVoidThemeData('dark');
		const translated = buildTextmateTokenColors(source.rules);

		expect(translated.length).toBeGreaterThanOrEqual(source.rules.length);
		for (const rule of translated) {
			expect(rule.scope).toMatch(/^[a-zA-Z][\w.-]*$/);
			expect(rule.settings.foreground).toMatch(/^#[0-9A-F]{6}$/);
		}
		// 语法字形（如注释斜体）需原样透传到引擎规则
		const commentRule = translated.find((rule) => rule.scope === 'comment');
		expect(commentRule?.settings.fontStyle).toBe('italic');
	});

	it('引擎规则覆盖常见语法族：注释/关键字/字符串/数字/类型/函数', () => {
		const scopes = new Set(buildTextmateTokenColors(buildVoidThemeData('light').rules).map((r) => r.scope));

		for (const scope of ['comment', 'keyword', 'string', 'constant.numeric', 'entity.name.type', 'entity.name.function']) {
			expect(scopes.has(scope)).toBe(true);
		}
	});

	it('无有效着色的规则被丢弃，不产出空规则', () => {
		const rules: StandaloneTokenRule[] = [
			{ token: 'keyword' },
			{ token: 'comment', foreground: 'not-a-color' },
			{ token: 'string', foreground: '1d8f5f' },
		];

		const translated = buildTextmateTokenColors(rules);

		expect(translated).toHaveLength(1);
		expect(translated[0].scope).toBe('string');
		expect(translated[0].settings.foreground).toBe('#1D8F5F');
	});

	it('颜色表保留位补占位色，其余为 #RRGGBB 大写', () => {
		const map = buildTextmateColorMap([undefined, { r: 0x37, g: 0xd6, b: 0xd4 }, undefined]);

		expect(map[0]).toBe('#000000');
		expect(map[1]).toBe('#37D6D4');
		expect(map[2]).toBe('#000000');
		expect(buildTextmateColorMap(undefined)).toEqual([]);
	});

	it('稀疏空槽（生产形态：0 号位从未赋值）被实体化为占位色，不残留空洞', () => {
		const sparse = sparseColorSequence([undefined, '37d6d4', 'ffb05b']);
		expect(0 in sparse).toBe(false);

		const map = buildTextmateColorMap(sparse);

		expect(0 in map).toBe(true);
		expect(map).toEqual(['#000000', '#37D6D4', '#FFB05B']);
	});

	it('生产调用链（稀疏 token 颜色表 → 引擎颜色表）不抛错且无空洞', () => {
		// 与生产同形：tokenTheme.getColorMap() 的 0 号位为空槽（从未赋值），
		// 其后的 `.map(color => color.rgba)` 会跳过空槽并把空洞保留到结果里
		const sources: Array<{ rgba: RgbaLike } | undefined> = [];
		sources[1] = { rgba: rgbaOf('37d6d4') as RgbaLike };
		expect(0 in sources).toBe(false);

		const mapped = sources.map((entry) => (entry ? entry.rgba : undefined));
		expect(0 in mapped).toBe(false);

		// 中间产物必须是稠密数组（空洞被实体化为占位色）
		expect(buildTextmateColorMap(mapped)).toEqual(['#000000', '#37D6D4']);

		const engineMap = ensureEngineFallbackColors(buildTextmateColorMap(mapped));

		// 旧实现此处抛 TypeError: Cannot read properties of undefined (reading 'toUpperCase')
		expect(() => engineMap.map((color) => color.toUpperCase())).not.toThrow();
		expect(engineMap.every((color) => /^#[0-9A-F]{6}$/.test(color))).toBe(true);
	});

	it('补齐引擎内置默认色：缺失补一份，仅落在 0 号保留位时在表尾再补一份', () => {
		// info 颜色表非空且默认色在非 0 位时，不产生冗余重复
		expect(ensureEngineFallbackColors(['#10161B', '#FFFFFF'])).toEqual(['#10161B', '#FFFFFF', '#000000']);
		// info `#000000` 只出现在 0 号位 → 表尾再补一份（引擎把索引 0 当未命中）
		expect(ensureEngineFallbackColors(['#000000'])).toEqual(['#000000', '#000000', '#FFFFFF']);
		// info `#ffffff` 首现于 0 号位 → 其大写形态在表尾补一份；`#000000` 在 1 号位无需补
		expect(ensureEngineFallbackColors(['#ffffff', '#000000'])).toEqual(['#ffffff', '#000000', '#FFFFFF']);
		expect(ensureEngineFallbackColors([])).toEqual(['#000000', '#FFFFFF']);
	});

	it('默认色在颜色表中的索引必非 0（引擎 ColorMap 以 if (id) 判命中，索引 0 视为未命中）', () => {
		// 与生产同形：0 号位是保留位，被 buildTextmateColorMap 补成占位色
		const engineMap = ensureEngineFallbackColors(
			buildTextmateColorMap([undefined, { r: 0x10, g: 0x16, b: 0x1b }])
		);
		// info 复刻引擎 LookupMap 的建表语义：以「最后一次出现」的下标为准
		const lookup = new Map<string, number>();
		engineMap.forEach((color, index) => lookup.set(color.toUpperCase(), index));

		for (const fallback of TEXTMATE_ENGINE_FALLBACK_COLORS) {
			const id = lookup.get(fallback);
			expect(id).toBeDefined();
			// info 索引 0 会被引擎当作未命中并抛 Missing color in color map
			expect(id).not.toBe(0);
		}
	});

	it('补齐内置默认色时容忍稀疏空槽，不产出非字符串', () => {
		// 空槽（0 号位未赋值）+ 非法项（非字符串）都要退化为占位色
		const sparse: string[] = [];
		sparse[1] = '#37D6D4';
		sparse[2] = undefined as unknown as string;

		const padded = ensureEngineFallbackColors(sparse);

		expect(padded).toEqual(['#000000', '#37D6D4', '#000000', '#000000', '#FFFFFF']);
		expect(padded.every((color) => typeof color === 'string')).toBe(true);
	});

	it('根规则取编辑器前景/背景，二者皆非法时不产出', () => {
		expect(buildTextmateRootRule('d2dbe0', '#10161b')).toEqual({
			scope: '',
			settings: { foreground: '#D2DBE0', background: '#10161B' },
		});
		expect(buildTextmateRootRule('d2dbe0', undefined)).toEqual({
			scope: '',
			settings: { foreground: '#D2DBE0' },
		});
		expect(buildTextmateRootRule('not-a-color', undefined)).toBeNull();
		expect(buildTextmateRootRule(undefined, undefined)).toBeNull();
	});

	it('引擎规则（含根规则）用色全部命中颜色表（冻结颜色表查不到即抛错）', () => {
		for (const scheme of ['light', 'dark'] as const) {
			const source = buildVoidThemeData(scheme);
			const rootRule = buildTextmateRootRule(
				source.colors['editor.foreground'],
				source.colors['editor.background']
			);
			const translated = rootRule
				? [rootRule, ...buildTextmateTokenColors(source.rules)]
				: buildTextmateTokenColors(source.rules);
			// 生产侧颜色表来自 standalone 主题的 token 主题（含 inherit 内置规则色与根规则色）
			const palette = [
				...source.rules.map((rule) => rgbaOf(rule.foreground)),
				rgbaOf(source.colors['editor.foreground']),
				rgbaOf(source.colors['editor.background']),
			];
			const colorMap = new Set(
				ensureEngineFallbackColors(buildTextmateColorMap(palette)).map((color) => color.toUpperCase())
			);

			for (const rule of translated) {
				if (rule.settings.foreground) {
					expect(colorMap.has(rule.settings.foreground)).toBe(true);
				}
				if (rule.settings.background) {
					expect(colorMap.has(rule.settings.background)).toBe(true);
				}
			}
		}
	});
});
