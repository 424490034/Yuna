/**
 * extTextmateThemeData — 应用自研主题翻译为 TextMate 引擎可消费的主题数据（纯函数，便于单测）。
 *
 * 官方 TextMate 引擎在主题变更时读取主题对象的 `label` / `tokenColors` / `tokenColorMap` / `tokenFontMap`，
 * 并把 `tokenColorMap` 写回 `TokenizationRegistry`；而应用主题走 monaco 的 standalone 主题通道
 * （`IStandaloneThemeData` + `monaco.editor.defineTheme`），其主题对象的 `tokenColorMap` 恒为空数组，
 * 会让引擎把空颜色表写回，击穿 minimap 的颜色追踪器（读 `colorMap[DefaultBackground]` 得到 undefined）。
 *
 * 本模块把 standalone 主题的 `rules`（Monaco token 名 + 可省略 `#` 的 hex）翻译成引擎要求的形态：
 * - `tokenColors`：VS Code 作用域着色规则（Monaco token 名映射为 TextMate 作用域选择器）
 * - `tokenColorMap`：`#RRGGBB` 大写颜色表（与规则同口径，保证引擎按色值查表必命中）
 */

/** 引擎消费的单条 VS Code 风格 token 着色规则 */
export interface TextmateTokenColorRule {
	/** 作用域选择器 */
	scope: string;
	/** 着色设置 */
	settings: {
		/** 前景色（`#RRGGBB` / `#RRGGBBAA`） */
		foreground?: string;
		/** 背景色（`#RRGGBB` / `#RRGGBBAA`） */
		background?: string;
		/** 字形（`italic` / `bold` / `underline` / `strikethrough` 空格分隔） */
		fontStyle?: string;
	};
}

/** standalone 主题的单条 token 规则（`IStandaloneThemeData.rules` 的元素形态） */
export interface StandaloneTokenRule {
	/** Monaco token 名（如 `keyword.control`） */
	token: string;
	/** 前景色（可省略 `#`） */
	foreground?: string;
	/** 背景色（可省略 `#`） */
	background?: string;
	/** 字形 */
	fontStyle?: string;
}

/** RGBA 分量（与 `Color.rgba` 同构，避免依赖 monaco 运行时类型） */
export interface RgbaLike {
	/** 红 */
	r: number;
	/** 绿 */
	g: number;
	/** 蓝 */
	b: number;
}

/**
 * Monaco token 名 → TextMate 作用域选择器。
 *
 * TextMate 选择器按点分段前缀匹配（选择器 `keyword` 命中作用域 `keyword.control.js`），
 * 故 Monaco 侧的分层 token 名与 TextMate 作用域天然可桥接；
 * 官方语法中作用域名与 Monaco 词法名不一致的（数字、类型、函数、转义等）在此显式映射。
 */
const MONACO_TOKEN_SCOPE_MAP: Readonly<Record<string, readonly string[]>> = {
	comment: ['comment'],
	keyword: ['keyword', 'storage'],
	'keyword.control': ['keyword.control'],
	string: ['string'],
	'string.escape': ['constant.character.escape'],
	number: ['constant.numeric'],
	regexp: ['string.regexp'],
	type: ['entity.name.type', 'support.type', 'entity.name.class', 'support.class'],
	'type.identifier': ['entity.name.type', 'support.type'],
	function: ['entity.name.function', 'support.function'],
	variable: ['variable'],
	'variable.predefined': ['variable.language', 'support.variable'],
	constant: ['constant'],
	operator: ['keyword.operator'],
	tag: ['entity.name.tag'],
	'attribute.name': ['entity.other.attribute-name'],
	'attribute.value': ['string.quoted'],
	annotation: ['storage.type.annotation'],
};

/** 十六进制字符集（归一化校验用） */
const HEX_BODY_PATTERN = /^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;

/**
 * 归一化颜色为 `#RRGGBB` / `#RRGGBBAA` 大写形态（与工作台 `normalizeColor` 同口径）。
 * 无法识别时返回 undefined，由调用方丢弃该字段。
 */
export function normalizeTokenColor(raw: string | undefined): string | undefined {
	if (typeof raw !== 'string') {
		return undefined;
	}
	const trimmed = raw.trim();
	if (!trimmed) {
		return undefined;
	}
	const body = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
	if (!HEX_BODY_PATTERN.test(body)) {
		return undefined;
	}
	return `#${body.toUpperCase()}`;
}

/** RGBA 分量 → `#RRGGBB` 大写 */
export function rgbaToHex(rgba: RgbaLike): string {
	const channel = (value: number): string =>
		Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0');
	return `#${channel(rgba.r)}${channel(rgba.g)}${channel(rgba.b)}`.toUpperCase();
}

/** 查询某个 Monaco token 名对应的 TextMate 作用域选择器（未登记时回退为 token 名自身） */
export function resolveTextmateScopes(token: string): readonly string[] {
	const mapped = MONACO_TOKEN_SCOPE_MAP[token];
	if (mapped && mapped.length > 0) {
		return mapped;
	}
	return [token];
}

/**
 * standalone token 规则 → 引擎 tokenColors。
 * 未登记映射的 token 以自身作为选择器（同名前缀在 TextMate 侧仍可命中）；无有效着色的规则被丢弃。
 */
export function buildTextmateTokenColors(
	rules: readonly StandaloneTokenRule[] | undefined
): TextmateTokenColorRule[] {
	const result: TextmateTokenColorRule[] = [];
	for (const rule of rules ?? []) {
		if (!rule || typeof rule.token !== 'string' || !rule.token) {
			continue;
		}
		const settings: TextmateTokenColorRule['settings'] = {};
		const foreground = normalizeTokenColor(rule.foreground);
		const background = normalizeTokenColor(rule.background);
		if (foreground) {
			settings.foreground = foreground;
		}
		if (background) {
			settings.background = background;
		}
		if (typeof rule.fontStyle === 'string' && rule.fontStyle.trim()) {
			settings.fontStyle = rule.fontStyle.trim();
		}
		if (Object.keys(settings).length === 0) {
			continue;
		}
		for (const scope of resolveTextmateScopes(rule.token)) {
			result.push({ scope, settings: { ...settings } });
		}
	}
	return result;
}

/**
 * 引擎内置默认色。
 *
 * vscode-textmate 的 `ColorMap` 在拿到外部颜色表时进入「冻结」态：查不到即抛
 * `Missing color in color map`。而 `Theme` 解析根规则时会以 `#000000` / `#ffffff`
 * 作为默认前景 / 背景，主题未提供根规则时就会查这两个字面量 → 必须保证颜色表内含它们。
 */
export const TEXTMATE_ENGINE_FALLBACK_COLORS: readonly string[] = ['#000000', '#FFFFFF'];

/**
 * 补齐引擎内置默认色（缺失会因冻结颜色表查不到而抛错，导致语法工厂创建失败）。
 *
 * 按索引遍历而非 `map`：上游颜色表的 0 号位是**稀疏空槽**（从未赋值），
 * `Array.prototype.map` 会跳过空槽并把空洞保留到结果里，一旦展开（`[...]`）空洞即变成 `undefined`，
 * 后续 `color.toUpperCase()` 会直接抛错（实测导致宿主四个主线程客户实例化失败）。空槽在此补占位色。
 *
 * 追加判定不能只看「是否已存在」：引擎 `ColorMap` 构造时按数组下标建映射
 * （`_color2id[color] = index`），而 `getId(color)` 用 `if (id) return id` 判命中 ——
 * **索引 0 会被当作未命中**并抛 `Missing color in color map`。
 * 0 号位恰是保留位（上游为空槽，由 `buildTextmateColorMap` 补占位色），
 * 默认色一旦只出现在该位置就会触发上述缺陷，故「首现于 0 号位」必须与「缺失」同等处理、在表尾再补一份。
 */
export function ensureEngineFallbackColors(colorMap: readonly string[]): string[] {
	const result: string[] = [];
	for (let index = 0; index < colorMap.length; index++) {
		const raw = colorMap[index];
		result.push(typeof raw === 'string' ? raw : '#000000');
	}
	for (const color of TEXTMATE_ENGINE_FALLBACK_COLORS) {
		const firstIndex = result.findIndex((candidate) => candidate.toUpperCase() === color);
		if (firstIndex === -1 || firstIndex === 0) {
			result.push(color);
		}
	}
	return result;
}

/**
 * 构造引擎根规则（空作用域）：把主题的编辑器前景 / 背景作为默认 token 色。
 * 引擎按作用域排序后先消费空作用域规则，故根规则即为未命中任何作用域时的着色来源。
 * 两者都非法时返回 null（由调用方决定是否回落引擎内置默认色）。
 */
export function buildTextmateRootRule(
	editorForeground?: string,
	editorBackground?: string
): TextmateTokenColorRule | null {
	const foreground = normalizeTokenColor(editorForeground);
	const background = normalizeTokenColor(editorBackground);
	if (!foreground && !background) {
		return null;
	}
	const settings: TextmateTokenColorRule['settings'] = {};
	if (foreground) {
		settings.foreground = foreground;
	}
	if (background) {
		settings.background = background;
	}
	return { scope: '', settings };
}

/**
 * 由主题自身的 token 颜色映射构造引擎颜色表。
 *
 * 入参为按颜色 id 索引的颜色序列，其中 0 号位是保留位（上游实现里为**稀疏空槽**）。
 * 必须按索引遍历：`Array.prototype.map` 会跳过空槽并保留空洞，导致「保留位补占位色」失效，
 * 空洞在展开后变成 `undefined` 并击穿引擎颜色表。保留位在此显式补 `#000000`。
 */
export function buildTextmateColorMap(colors: readonly (RgbaLike | undefined)[] | undefined): string[] {
	const source = colors ?? [];
	const result: string[] = [];
	for (let index = 0; index < source.length; index++) {
		const color = source[index];
		result.push(color ? rgbaToHex(color) : '#000000');
	}
	return result;
}
