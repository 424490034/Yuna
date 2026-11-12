/**
 * themeContrast.test — 主题配色对比度守卫。
 *
 * 背景：yuna 有四组内置主题组合（普通/mac-codex × 暗色/亮色），样式里大量使用
 * var(--void-*) token。若某个控件把中性高对比文字换成品味色文字，在亮色主题下
 * 会出现「看得见但读不清」的对比度塌陷（例如扩展配置编辑器的增删按钮）。
 *
 * 判定口径：按真实层叠（选择器匹配 + 特异性）求出控件的最终文字色与背景色，
 * 按 WCAG 2.x 计算对比度，要求正文级文字 ≥ 4.5:1。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** yuna 样式目录 */
const STYLE_DIR = 'src/renderer/packages/ide/src/features/yuna/styles';

/** 读取样式表文本 */
function readStyle(file: string): string {
	return readFileSync(join(STYLE_DIR, file), 'utf8');
}

/** 样式表集合（顺序即层叠顺序） */
const SHEETS: { file: string; css: string }[] = [
	{ file: 'index.css', css: readStyle('index.css') },
	{ file: 'theme-dark.css', css: readStyle('theme-dark.css') },
	{ file: 'theme-light.css', css: readStyle('theme-light.css') },
	{ file: 'tokens.css', css: readStyle('tokens.css') },
];

/** 颜色分量 */
interface Rgba {
	/** 红 */
	r: number;
	/** 绿 */
	g: number;
	/** 蓝 */
	b: number;
	/** 透明度 */
	a: number;
}

/** 主题上下文 */
interface ThemeCtx {
	/** 主题名 */
	label: string;
	/** 根节点属性 */
	rootAttrs: Record<string, string>;
	/** 元素类名 */
	classes: string[];
	/** 是否处于 hover 态 */
	hover: boolean;
}

/** 规则块 */
interface Rule {
	/** 所属样式表 */
	file: string;
	/** 选择器列表 */
	selectors: string[];
	/** 声明 */
	decls: Map<string, string>;
	/** 特异性 */
	spec: number;
	/** 源顺序 */
	order: number;
}

/** 去掉 CSS 注释，避免注释被并入选择器 */
function stripComments(css: string): string {
	return css.replace(/\/\*[\s\S]*?\*\//g, ' ');
}

/** 计算选择器特异性（类/属性/伪类各计 1，:not 取其参数） */
function specificity(selector: string): number {
	const attrs = (selector.match(/\[[^\]]+\]/g) ?? []).length;
	const nots = (selector.match(/:not\([^)]*\)/g) ?? []).reduce((n, x) => n + (x.match(/\[[^\]]+\]/g) ?? []).length, 0);
	const pseudos = (selector.match(/:(?!not\()[a-z-]+/gi) ?? []).length;
	return attrs + nots + pseudos;
}

/** 解析样式表为规则块（只保留命中过滤条件的块，避免全量解析大样式表） */
function parseRules(file: string, css: string, startOrder: number, keep: (selectors: string[]) => boolean): Rule[] {
	const rules: Rule[] = [];
	const re = /([^{}]+)\{([^{}]*)\}/g;
	let m;
	let order = startOrder;
	while ((m = re.exec(stripComments(css))) !== null) {
		const selectors = m[1]
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean);
		if (selectors.length === 0 || !keep(selectors)) continue;
		const decls = new Map<string, string>();
		for (const decl of m[2].split(';')) {
			const idx = decl.indexOf(':');
			if (idx < 0) continue;
			decls.set(decl.slice(0, idx).trim(), decl.slice(idx + 1).trim());
		}
		if (decls.size === 0) continue;
		let spec = 0;
		for (const s of selectors) spec = Math.max(spec, specificity(s));
		rules.push({ selectors, decls, spec, file, order: order++ });
	}
	return rules;
}

/** 匹配元素自身的复合选择器（类名 + 可选 :hover） */
function matchSelf(sel: string, ctx: ThemeCtx): boolean {
	let s = sel;
	if (s.endsWith(':hover')) {
		if (!ctx.hover) return false;
		s = s.slice(0, -':hover'.length);
	}
	const cls = /^\.([A-Za-z0-9_-]+)$/.exec(s);
	if (!cls) return false;
	return ctx.classes.includes(cls[1]);
}

/** 匹配根选择器（:root[attr=val] / :root:not([attr]) 组合） */
function matchRoot(sel: string, ctx: ThemeCtx): boolean {
	if (!sel.startsWith(':root')) return false;
	const notConds = [...sel.matchAll(/:not\(\[([^\]=]+)(?:=['"]?([^'"\]]+)['"]?)?\]\)/g)];
	const rest = sel.replace(/:not\([^)]*\)/g, '');
	// info 普通属性条件：必须命中
	for (const m of rest.matchAll(/\[([^\]=]+)(?:=['"]?([^'"\]]+)['"]?)?\]/g)) {
		const attr = m[1];
		const val = m[2];
		if (val === undefined) {
			if (ctx.rootAttrs[attr] !== undefined) return false;
		} else if (ctx.rootAttrs[attr] !== val) {
			return false;
		}
	}
	// info :not 否定条件：必须不命中
	for (const m of notConds) {
		const attr = m[1];
		const val = m[2];
		if (val === undefined) {
			if (ctx.rootAttrs[attr] !== undefined) return false;
		} else if (ctx.rootAttrs[attr] === val) {
			return false;
		}
	}
	return true;
}

/** 选择器是否命中当前上下文 */
function selectorMatches(selector: string, ctx: ThemeCtx): boolean {
	const parts = selector.split(/\s+/).filter(Boolean);
	if (parts.length === 0) return false;
	// info 末段可能是根选择器（如 :root[data-color-scheme='light']），此时按根属性匹配
	const last = parts[parts.length - 1];
	if (!matchRoot(last, ctx) && !matchSelf(last, ctx)) return false;
	// info 祖先链：只支持根选择器（:root[attr=val]）作为祖先
	for (let i = parts.length - 2; i >= 0; i--) {
		if (!matchRoot(parts[i], ctx)) return false;
	}
	return true;
}

/** 受测控件的类名（决定要解析哪些规则块） */
const TARGET_CLASSES = [
	'ref-extcfg-array-add',
	'ref-extcfg-array-remove',
	'ref-scm-badge--u',
	'ref-scm-badge--m',
	'ref-scm-badge--a',
	'ref-scm-badge--d',
	'ref-scm-graph-ref--head',
	'ref-scmv-row-badge--m',
	'ref-scmv-row-badge--a',
	'ref-scmv-row-badge--d',
	'ref-scmv-row-badge--u',
	'ref-scmv-row-badge--r',
	'ref-scmv-row-badge--misc',
	'ref-scm-gv-ref',
	'ref-service-list',
	'ref-service-list-error',
	'ref-service-list-meta',
	'ref-service-list-btn',
	'ref-service-list-empty',
	'ref-service-list-status',
];

/** 根主题规则（token 来源）：选择器以 :root 开头 */
const ROOT_RULES: Rule[] = (() => {
	const out: Rule[] = [];
	let order = 0;
	for (const sheet of SHEETS) {
		const rules = parseRules(sheet.file, sheet.css, order, (sels) => sels.some((s) => s.startsWith(':root')));
		order += rules.length;
		out.push(...rules);
	}
	return out;
})();

/** 控件规则：选择器命中受测类名 */
const CTRL_RULES: Rule[] = (() => {
	const out: Rule[] = [];
	let order = 0;
	for (const sheet of SHEETS) {
		const rules = parseRules(
			sheet.file,
			sheet.css,
			order,
			(sels) => sels.some((s) => TARGET_CLASSES.some((c) => s.includes(c))),
		);
		order += rules.length;
		out.push(...rules);
	}
	return out;
})();

/** 在给定规则集里求出某属性的最终声明值 */
function pickDecl(rules: Rule[], prop: string, ctx: ThemeCtx): string | null {
	let best: Rule | null = null;
	for (const rule of rules) {
		if (!rule.decls.has(prop)) continue;
		const hit = rule.selectors.some((s) => selectorMatches(s, ctx));
		if (!hit) continue;
		if (!best || rule.spec > best.spec || (rule.spec === best.spec && rule.order > best.order)) best = rule;
	}
	return best ? (best.decls.get(prop) as string) : null;
}

/** 求出控件某属性在当前上下文下的最终声明值 */
function resolveDecl(prop: string, ctx: ThemeCtx): string | null {
	return pickDecl(CTRL_RULES, prop, ctx);
}

/** 求出主题 token 的最终声明值 */
function resolveTokenDecl(name: string, ctx: ThemeCtx): string | null {
	return pickDecl(ROOT_RULES, name, ctx);
}

/** 解析颜色字面量 */
function parseLiteral(value: string): Rgba | null {
	const hex = /^#([0-9a-f]{3,8})$/i.exec(value.trim());
	if (hex) {
		const h = hex[1];
		const exp = h.length <= 4 ? h.split('').map((c) => c + c).join('') : h;
		return {
			r: parseInt(exp.slice(0, 2), 16),
			g: parseInt(exp.slice(2, 4), 16),
			b: parseInt(exp.slice(4, 6), 16),
			a: exp.length >= 8 ? parseInt(exp.slice(6, 8), 16) / 255 : 1,
		};
	}
	const rgb = /^rgba?\(([^)]+)\)$/i.exec(value.trim());
	if (rgb) {
		const p = rgb[1].split(/[,\s/]+/).filter(Boolean).map(Number);
		if (p.length < 3 || p.some(Number.isNaN)) return null;
		return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
	}
	if (value.trim().toLowerCase() === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
	return null;
}

/** 展开 var() 引用为字面量（递归，支持带回退值的 var(--name, fallback)） */
function expandVars(value: string, ctx: ThemeCtx, depth = 0): string {
	if (depth > 8) return value;
	const m = /var\(\s*(--[a-z0-9-]+)\s*(?:,\s*([^()]*?)\s*)?\)/i.exec(value);
	if (!m) return value;
	const tokenValue = resolveTokenDecl(m[1], { ...ctx, classes: [], hover: false });
	const replacement = tokenValue ?? (m[2] ?? '');
	return expandVars(value.replace(m[0], replacement), ctx, depth + 1);
}

/** 求值颜色表达式（支持 var() 与 color-mix(in srgb, ...)） */
function resolveColor(value: string, ctx: ThemeCtx, depth = 0): Rgba | null {
	if (depth > 8) return null;
	const expanded = expandVars(value, ctx);
	const literal = parseLiteral(expanded);
	if (literal) return literal;
	const mix = /color-mix\(\s*in srgb\s*,\s*(.+?)\s+([\d.]+)%\s*,\s*(.+?)\s*\)$/.exec(expanded);
	if (!mix) return null;
	const p = Number(mix[2]) / 100;
	const a = resolveColor(mix[1], ctx, depth + 1);
	const b = resolveColor(mix[3], ctx, depth + 1);
	if (!a || !b) return null;
	const alpha = p * a.a + (1 - p) * b.a;
	if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 };
	return {
		r: (a.r * a.a * p + b.r * b.a * (1 - p)) / alpha,
		g: (a.g * a.a * p + b.g * b.a * (1 - p)) / alpha,
		b: (a.b * a.a * p + b.b * b.a * (1 - p)) / alpha,
		a: alpha,
	};
}

/** 相对亮度 */
function relLum(c: Rgba): number {
	const f = (v: number) => {
		const s = v / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}

/** WCAG 对比度 */
function contrast(fg: Rgba, bg: Rgba): number {
	const l1 = relLum(fg);
	const l2 = relLum(bg);
	const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
	return (hi + 0.05) / (lo + 0.05);
}

/** 把半透明前景合成到底色上 */
function composite(fg: Rgba, bg: Rgba): Rgba {
	if (fg.a >= 1) return fg;
	return {
		r: fg.r * fg.a + bg.r * (1 - fg.a),
		g: fg.g * fg.a + bg.g * (1 - fg.a),
		b: fg.b * fg.a + bg.b * (1 - fg.a),
		a: 1,
	};
}

/** 四组内置主题组合 */
const THEMES: ThemeCtx[] = [
	{ label: '普通暗色', rootAttrs: { 'data-color-scheme': 'dark' }, classes: [], hover: false },
	{ label: '普通亮色', rootAttrs: { 'data-color-scheme': 'light' }, classes: [], hover: false },
	{ label: 'mac-codex 暗色', rootAttrs: { 'data-color-scheme': 'dark', 'data-ui-style': 'mac-codex' }, classes: [], hover: false },
	{ label: 'mac-codex 亮色', rootAttrs: { 'data-color-scheme': 'light', 'data-ui-style': 'mac-codex' }, classes: [], hover: false },
];

/** 求某控件在主题下的最终文字色与背景色 */
function pickColors(theme: ThemeCtx, className: string, hover: boolean) {
	const ctx: ThemeCtx = { ...theme, classes: [className], hover };
	const colorDecl = resolveDecl('color', ctx);
	const bgDecl = resolveDecl('background', ctx) ?? resolveDecl('background-color', ctx);
	const color = colorDecl ? resolveColor(colorDecl, ctx) : null;
	const background = bgDecl ? resolveColor(bgDecl, ctx) : null;
	return { colorDecl, bgDecl, color, background };
}

/**
 * 常驻服务面板控件的对比度用例。
 *
 * chain 描述背景承载链（由内到外）：控件自身 → 条目 → 面板 → 画布。
 */
const SERVICE_LIST_CASES = [
	{ className: 'ref-service-list-error', name: '错误提示', chain: ['ref-service-list'] },
	{ className: 'ref-service-list-empty', name: '空态文案', chain: ['ref-service-list'] },
	{ className: 'ref-service-list-status', name: '状态播报', chain: ['ref-service-list'] },
	{ className: 'ref-service-list-meta', name: '元信息', chain: ['ref-service-list-item', 'ref-service-list'] },
	{ className: 'ref-service-list-btn', name: '动作按钮', chain: ['ref-service-list-item', 'ref-service-list'] },
];

/** 求控件在主题下的有效背景（承载链逐层合成到画布底色） */
function resolveEffectiveBackground(theme: ThemeCtx, className: string, chain: string[]): Rgba {
	const canvas =
		resolveColor(resolveTokenDecl('--void-bg-0', theme) ?? '', theme) ?? { r: 0, g: 0, b: 0, a: 1 };
	let bg = canvas;
	for (const ancestor of [...chain].reverse()) {
		const ctx: ThemeCtx = { ...theme, classes: [ancestor], hover: false };
		const decl = resolveDecl('background', ctx) ?? resolveDecl('background-color', ctx);
		const color = decl ? resolveColor(decl, ctx) : null;
		if (color) {
			bg = composite(color, bg);
		}
	}
	const ownCtx: ThemeCtx = { ...theme, classes: [className], hover: false };
	const ownDecl = resolveDecl('background', ownCtx) ?? resolveDecl('background-color', ownCtx);
	const own = ownDecl ? resolveColor(ownDecl, ownCtx) : null;
	return own ? composite(own, bg) : bg;
}

describe('主题配色对比度守卫', () => {
	const buttonCases = [
		{ className: 'ref-extcfg-array-add', name: '加号按钮' },
		{ className: 'ref-extcfg-array-remove', name: '删除按钮' },
	];

	it('扩展配置编辑器增删按钮在四组主题下均达 WCAG AA（≥4.5:1）', () => {
		const problems: string[] = [];
		for (const theme of THEMES) {
			for (const item of buttonCases) {
				for (const hover of [false, true]) {
					const { color, background } = pickColors(theme, item.className, hover);
					if (!color || !background) {
						problems.push(`${theme.label} ${item.name} ${hover ? 'hover' : '常态'}: 无法解析颜色`);
						continue;
					}
					// info 背景若带透明度，先合成到面板底色再算对比度
					const panel = resolveColor(resolveTokenDecl('--void-bg-2', theme) ?? '', theme);
					const bg = background.a < 1 ? composite(background, panel ?? { r: 0, g: 0, b: 0, a: 1 }) : background;
					const ratio = contrast(color, bg);
					if (ratio < 4.5) {
						problems.push(
							`${theme.label} ${item.name} ${hover ? 'hover' : '常态'}: 对比度 ${ratio.toFixed(2)} < 4.5（文字 ${JSON.stringify(color)} / 底 ${JSON.stringify(bg)}）`,
						);
					}
				}
			}
		}
		expect(problems).toEqual([]);
	});

	it('暗色主题下增删按钮保留色彩语义（加号=强调色，删除=危险色）', () => {
		for (const theme of THEMES.filter((t) => t.rootAttrs['data-color-scheme'] === 'dark')) {
			const add = pickColors(theme, 'ref-extcfg-array-add', false);
			const remove = pickColors(theme, 'ref-extcfg-array-remove', false);
			expect(add.colorDecl).toBe('var(--void-ring)');
			expect(remove.colorDecl).toBe('var(--void-status-danger)');
		}
	});

	it('SCM 状态徽章与 refs 徽标不硬编码颜色（统一走 var(--void-*) token）', () => {
		const offenders: string[] = [];
		for (const rule of CTRL_RULES) {
			if (!rule.selectors.some((s) => /ref-scm-(badge|graph-ref--head)|ref-scmv-row-badge|ref-scm-gv-ref/.test(s))) continue;
			for (const [prop, value] of rule.decls) {
				if (prop !== 'color' && prop !== 'background' && prop !== 'background-color' && prop !== 'border-color') continue;
				const stripped = value.replace(/var\([^)]*\)/g, '');
				if (/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(stripped)) {
					offenders.push(`${rule.file}: ${rule.selectors.join(', ')} { ${prop}: ${value} }`);
				}
			}
		}
		expect(offenders).toEqual([]);
	});

	it('常驻服务面板控件在四组主题下均达 WCAG AA（≥4.5:1）', () => {
		const problems: string[] = [];
		for (const theme of THEMES) {
			for (const item of SERVICE_LIST_CASES) {
				const ctx: ThemeCtx = { ...theme, classes: [item.className], hover: false };
				const colorDecl = resolveDecl('color', ctx);
				const color = colorDecl ? resolveColor(colorDecl, ctx) : null;
				const background = resolveEffectiveBackground(theme, item.className, item.chain);
				if (!color) {
					problems.push(`${theme.label} ${item.name}: 无法解析文字颜色`);
					continue;
				}
				const ratio = contrast(color, background);
				if (ratio < 4.5) {
					problems.push(
						`${theme.label} ${item.name}: 对比度 ${ratio.toFixed(2)} < 4.5（文字 ${JSON.stringify(color)} / 底 ${JSON.stringify(background)}）`,
					);
				}
			}
		}
		expect(problems).toEqual([]);
	});
});
