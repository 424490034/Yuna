/**
 * Monaco 主题数据定义与外观派生（纯函数，不导入 monaco 运行时，便于单测）。
 * void-dark / void-light 是应用出厂主题；非内置外观预设时按三色种子动态派生主题。
 */
import { appearanceMatchesBuiltinChromeSeed, type AppAppearanceSettings } from './appearanceSettings';
import type { editor as MonacoEditor } from 'monaco-editor';

/** Monaco 主题数据类型别名 */
export type MonacoThemeData = MonacoEditor.IStandaloneThemeData;

/** void-dark 语法 token 规则（与应用青色 accent 体系一致） */
const VOID_DARK_RULES: MonacoThemeData['rules'] = [
	{ token: 'comment', foreground: '5f707c', fontStyle: 'italic' },
	{ token: 'keyword', foreground: '37d6d4' },
	{ token: 'keyword.control', foreground: '37d6d4' },
	{ token: 'string', foreground: '8ee6b4' },
	{ token: 'string.escape', foreground: '59d9b8' },
	{ token: 'number', foreground: 'ffb05b' },
	{ token: 'regexp', foreground: 'ff9d59' },
	{ token: 'type', foreground: '6fd7e8' },
	{ token: 'type.identifier', foreground: '6fd7e8' },
	{ token: 'identifier', foreground: 'd2dbe0' },
	{ token: 'function', foreground: '8aa8ff' },
	{ token: 'variable', foreground: 'd2dbe0' },
	{ token: 'variable.predefined', foreground: 'ff9d59' },
	{ token: 'constant', foreground: 'ffb05b' },
	{ token: 'operator', foreground: '9fd8d7' },
	{ token: 'delimiter', foreground: '8fa3b0' },
	{ token: 'delimiter.bracket', foreground: '8fa3b0' },
	{ token: 'tag', foreground: '37d6d4' },
	{ token: 'attribute.name', foreground: '8aa8ff' },
	{ token: 'attribute.value', foreground: '8ee6b4' },
	{ token: 'annotation', foreground: 'ffb05b' },
];

/** void-dark 界面色（编辑器画布、行号、选区、滚动条、浮层等） */
const VOID_DARK_COLORS: Record<string, string> = {
	'editor.background': '#10161b',
	'editor.foreground': '#d2dbe0',
	// info 状态栏色板：官方色彩注册表对 statusBar.noFolderBackground 的默认值是 #68217A（经典紫），
	// info 不覆盖时扩展状态栏渲染为紫色纯条——用 void 底色与前景派生，保持与应用一致
	'statusBar.background': '#10161b',
	'statusBar.noFolderBackground': '#10161b',
	'statusBar.foreground': '#8fa3b0',
	'statusBar.border': '#26323c',
	'statusBar.debuggingBackground': '#7a4a12',
	'statusBar.debuggingForeground': '#ffe6c0',
	'editorGutter.background': '#10161b',
	'editorLineNumber.foreground': '#5f707c',
	'editorLineNumber.activeForeground': '#d9eef0',
	'editorCursor.foreground': '#37d6d4',
	'editor.selectionBackground': '#24545d66',
	'editor.inactiveSelectionBackground': '#1f465066',
	'editor.selectionHighlightBackground': '#24545d33',
	'editor.wordHighlightBackground': '#24545d22',
	'editor.wordHighlightStrongBackground': '#ff9d5922',
	'editor.lineHighlightBackground': '#162128',
	'editor.lineHighlightBorder': '#00000000',
	'editorIndentGuide.background1': '#26323c',
	'editorIndentGuide.activeBackground1': '#3a4e5a',
	'editorWhitespace.foreground': '#32414c',
	'editorBracketMatch.background': '#37d6d422',
	'editorBracketMatch.border': '#37d6d455',
	'editorOverviewRuler.border': '#00000000',
	'minimap.background': '#10161b',
	'minimap.selectionHighlight': '#37d6d433',
	'minimap.findMatchHighlight': '#ff9d5944',
	'minimap.errorHighlight': '#ff7b8644',
	'minimap.warningHighlight': '#ffb05b44',
	'minimapSlider.background': '#4b5f6d55',
	'minimapSlider.hoverBackground': '#5d748366',
	'minimapSlider.activeBackground': '#6f889977',
	'peekView.border': '#2b8f96',
	'peekViewEditor.background': '#121a20',
	'peekViewResult.background': '#151f26',
	'peekViewTitle.background': '#172129',
	'editorWidget.background': '#162028',
	'editorWidget.border': '#31404b',
	'dropdown.background': '#162028',
	'dropdown.border': '#31404b',
	'input.background': '#131c23',
	'input.foreground': '#d2dbe0',
	'input.border': '#31404b',
	'list.hoverBackground': '#1c2a33',
	'list.activeSelectionBackground': '#1d5960',
	'list.activeSelectionForeground': '#effcfc',
	'list.inactiveSelectionBackground': '#1a3035',
	'scrollbar.shadow': '#00000000',
	'scrollbarSlider.background': '#44556388',
	'scrollbarSlider.hoverBackground': '#5a6c7bcc',
	'scrollbarSlider.activeBackground': '#708493cc',
	'diffEditor.insertedTextBackground': '#59d9b826',
	'diffEditor.removedTextBackground': '#ff7b8624',
	'editorLink.activeForeground': '#5ce0de',
	'editorBracketHighlight.foreground1': '#37d6d4',
	'editorBracketHighlight.foreground2': '#ffb05b',
	'editorBracketHighlight.foreground3': '#59d9b8',
	'editorBracketHighlight.foreground4': '#8aa8ff',
	'editorBracketHighlight.foreground5': '#ff9d59',
	'editorBracketHighlight.foreground6': '#56c8e8',
	// info 粘性滚动悬浮层色板：背景与画布同色，边框用现有分组描边色，hover 行用列表悬停色
	'editorStickyScroll.background': '#10161b',
	'editorStickyScroll.border': '#26323c',
	'editorStickyScrollHover.background': '#1c2a33',
};

/** void-light 语法 token 规则（与应用蓝色 accent 体系一致） */
const VOID_LIGHT_RULES: MonacoThemeData['rules'] = [
	{ token: 'comment', foreground: '8b98ad', fontStyle: 'italic' },
	{ token: 'keyword', foreground: '0e94b0' },
	{ token: 'keyword.control', foreground: '0e94b0' },
	{ token: 'string', foreground: '1d8f5f' },
	{ token: 'string.escape', foreground: '167a50' },
	{ token: 'number', foreground: 'b86b08' },
	{ token: 'regexp', foreground: 'c2410c' },
	{ token: 'type', foreground: '2b6fd9' },
	{ token: 'type.identifier', foreground: '2b6fd9' },
	{ token: 'identifier', foreground: '354055' },
	{ token: 'function', foreground: '3d62c4' },
	{ token: 'variable', foreground: '354055' },
	{ token: 'variable.predefined', foreground: 'c2410c' },
	{ token: 'constant', foreground: 'b86b08' },
	{ token: 'operator', foreground: '52708c' },
	{ token: 'delimiter', foreground: '5f6d86' },
	{ token: 'delimiter.bracket', foreground: '5f6d86' },
	{ token: 'tag', foreground: '0e94b0' },
	{ token: 'attribute.name', foreground: '3d62c4' },
	{ token: 'attribute.value', foreground: '1d8f5f' },
	{ token: 'annotation', foreground: 'b86b08' },
];

/** void-light 界面色（编辑器画布、行号、选区、滚动条、浮层等） */
const VOID_LIGHT_COLORS: Record<string, string> = {
	'editor.background': '#f7fafc',
	'editor.foreground': '#213040',
	'editorGutter.background': '#f7fafc',
	'editorLineNumber.foreground': '#95a2b6',
	'editorLineNumber.activeForeground': '#223141',
	'editorCursor.foreground': '#1ea7b5',
	'editor.selectionBackground': '#b8ebf080',
	'editor.inactiveSelectionBackground': '#c9edf066',
	'editor.selectionHighlightBackground': '#d8f4f633',
	'editor.wordHighlightBackground': '#d8f4f633',
	'editor.wordHighlightStrongBackground': '#ffd6bb44',
	'editor.lineHighlightBackground': '#eef5f8',
	'editor.lineHighlightBorder': '#00000000',
	'editorIndentGuide.background1': '#d6e0e7',
	'editorIndentGuide.activeBackground1': '#b8c8d3',
	'editorWhitespace.foreground': '#d6e0e7',
	'editorBracketMatch.background': '#b8ebf04d',
	'editorBracketMatch.border': '#6dc9d355',
	'editorOverviewRuler.border': '#00000000',
	'minimap.background': '#f7fafc',
	'minimap.selectionHighlight': '#9de1e866',
	'minimap.findMatchHighlight': '#ffc79b66',
	'minimap.errorHighlight': '#f2a3aa66',
	'minimap.warningHighlight': '#ffc27f66',
	'minimapSlider.background': '#aab8c555',
	'minimapSlider.hoverBackground': '#8fa0ae66',
	'minimapSlider.activeBackground': '#75889677',
	'peekView.border': '#49b8c4',
	'peekViewEditor.background': '#f4fafb',
	'peekViewResult.background': '#eef6f8',
	'peekViewTitle.background': '#e8f3f6',
	'editorWidget.background': '#fbfdfe',
	'editorWidget.border': '#cfdbe3',
	'dropdown.background': '#fbfdfe',
	'dropdown.border': '#cfdbe3',
	'input.background': '#ffffff',
	'input.foreground': '#213040',
	'input.border': '#cfdbe3',
	'list.hoverBackground': '#edf5f7',
	'list.activeSelectionBackground': '#d5f4f3',
	'list.activeSelectionForeground': '#163138',
	'list.inactiveSelectionBackground': '#e8f1f4',
	'scrollbar.shadow': '#00000000',
	'scrollbarSlider.background': '#b7c3cf99',
	'scrollbarSlider.hoverBackground': '#9eacbacc',
	'scrollbarSlider.activeBackground': '#8595a5cc',
	'diffEditor.insertedTextBackground': '#59d9b81f',
	'diffEditor.removedTextBackground': '#ff7b8618',
	'editorLink.activeForeground': '#2b7fd4',
	'editorBracketHighlight.foreground1': '#0e94b0',
	'editorBracketHighlight.foreground2': '#b86b08',
	'editorBracketHighlight.foreground3': '#1d8f5f',
	'editorBracketHighlight.foreground4': '#3d62c4',
	'editorBracketHighlight.foreground5': '#c2410c',
	'editorBracketHighlight.foreground6': '#2b6fd9',
	// info 状态栏色板（亮色档）：官方注册表 statusBar.noFolderBackground 默认紫 #68217A，
	// info 不覆盖时亮色主题下状态栏会内联残留紫色——用 void-light 底色与前景派生保持一致
	'statusBar.background': '#f7fafc',
	'statusBar.noFolderBackground': '#f7fafc',
	'statusBar.foreground': '#5a6b7a',
	'statusBar.border': '#dde5ec',
	'statusBar.debuggingBackground': '#e8a848',
	'statusBar.debuggingForeground': '#3a2a05',
	// info 粘性滚动悬浮层色板：背景与画布同色，边框用现有分组描边色，hover 行用列表悬停色
	'editorStickyScroll.background': '#f7fafc',
	'editorStickyScroll.border': '#dde5ec',
	'editorStickyScrollHover.background': '#edf5f7',
};

/** 解析 6 位 hex 颜色为 RGB 分量（非法输入返回 null） */
function parseHexColor(raw: string): { r: number; g: number; b: number } | null {
	const m = /^#?([0-9a-fA-F]{6})$/.exec(raw.trim());
	if (!m) return null;
	const v = parseInt(m[1], 16);
	return { r: (v >> 16) & 0xff, g: (v >> 8) & 0xff, b: v & 0xff };
}

/** 在两个 hex 颜色之间按 ratio 线性插值（ratio=0 取 bg，1 取 fg），返回 6 位 hex */
function mixHexColors(bg: string, fg: string, ratio: number): string {
	const a = parseHexColor(bg);
	const b = parseHexColor(fg);
	if (!a || !b) return bg;
	const ch = (x: number, y: number) => Math.round(x + (y - x) * ratio)
		.toString(16)
		.padStart(2, '0');
	return `#${ch(a.r, b.r)}${ch(a.g, b.g)}${ch(a.b, b.b)}`.toUpperCase();
}

/** 为 6 位 hex 颜色追加两位 alpha（输出 #rrggbbaa） */
function withAlpha(hex: string, alpha: string): string {
	return parseHexColor(hex) ? `${hex.toUpperCase()}${alpha}` : hex;
}

/** djb2 字符串哈希（主题名稳定性：同配置同名，配置变化自动换名） */
function hashString(input: string): string {
	let h = 5381;
	for (let i = 0; i < input.length; i++) {
		h = ((h << 5) + h + input.charCodeAt(i)) | 0;
	}
	return (h >>> 0).toString(16).padStart(8, '0');
}

/** 出厂 void 主题数据（monacoSetup 以此注册，确保派生主题与出厂主题同口径） */
export function buildVoidThemeData(scheme: 'light' | 'dark'): MonacoThemeData {
	return {
		base: scheme === 'light' ? 'vs' : 'vs-dark',
		inherit: true,
		rules: scheme === 'light' ? VOID_LIGHT_RULES : VOID_DARK_RULES,
		colors: scheme === 'light' ? { ...VOID_LIGHT_COLORS } : { ...VOID_DARK_COLORS },
	};
}

/**
 * 按外观设置派生编辑器主题：
 * 背景层（画布/行号/缩进线/行高亮/滚动条等）由预设背景与前景色派生，
 * accent 系（keyword/tag/光标/链接/括号匹配等）取预设强调色，
 * 其余语法 token 沿用当前亮暗下的 void 配色体系。
 */
export function buildAppearanceEditorThemeData(
	appearance: AppAppearanceSettings,
	scheme: 'light' | 'dark'
): MonacoThemeData {
	const base = buildVoidThemeData(scheme);
	const bg = appearance.backgroundColor;
	const fg = appearance.foregroundColor;
	const accent = appearance.accentColor;
	const colors: Record<string, string> = {
		...base.colors,
		'editor.background': bg,
		'editor.foreground': fg,
		'editorGutter.background': bg,
		'editorLineNumber.foreground': mixHexColors(bg, fg, 0.45),
		'editorLineNumber.activeForeground': fg,
		'editorCursor.foreground': accent,
		'editor.selectionBackground': withAlpha(accent, '3d'),
		'editor.inactiveSelectionBackground': withAlpha(accent, '2e'),
		'editor.selectionHighlightBackground': withAlpha(accent, '1f'),
		'editor.wordHighlightBackground': withAlpha(accent, '1c'),
		'editor.wordHighlightStrongBackground': withAlpha(accent, '26'),
		'editor.lineHighlightBackground': mixHexColors(bg, fg, 0.07),
		'editor.lineHighlightBorder': '#00000000',
		'editorIndentGuide.background1': mixHexColors(bg, fg, 0.16),
		'editorIndentGuide.activeBackground1': mixHexColors(bg, fg, 0.34),
		'editorWhitespace.foreground': mixHexColors(bg, fg, 0.14),
		'editorBracketMatch.background': withAlpha(accent, '24'),
		'editorBracketMatch.border': withAlpha(accent, '59'),
		'editorOverviewRuler.border': '#00000000',
		'minimap.background': bg,
		'minimap.selectionHighlight': withAlpha(accent, '4d'),
		'minimapSlider.background': withAlpha(fg, '33'),
		'minimapSlider.hoverBackground': withAlpha(fg, '4d'),
		'minimapSlider.activeBackground': withAlpha(fg, '66'),
		'peekView.border': accent,
		'editorWidget.background': mixHexColors(bg, fg, 0.06),
		'editorWidget.border': mixHexColors(bg, fg, 0.18),
		'dropdown.background': mixHexColors(bg, fg, 0.06),
		'dropdown.border': mixHexColors(bg, fg, 0.18),
		'input.background': mixHexColors(bg, fg, 0.04),
		'input.foreground': fg,
		'input.border': mixHexColors(bg, fg, 0.18),
		'list.hoverBackground': mixHexColors(bg, fg, 0.05),
		'list.activeSelectionBackground': withAlpha(accent, '30'),
		'list.activeSelectionForeground': fg,
		'list.inactiveSelectionBackground': mixHexColors(bg, fg, 0.08),
		'scrollbar.shadow': '#00000000',
		'scrollbarSlider.background': withAlpha(fg, '66'),
		'scrollbarSlider.hoverBackground': withAlpha(fg, '99'),
		'scrollbarSlider.activeBackground': withAlpha(fg, 'b3'),
		'editorLink.activeForeground': accent,
		'editorBracketHighlight.foreground1': accent,
		// info 粘性滚动悬浮层：背景跟随派生画布，边框与 hover 行由背景/前景派生
		'editorStickyScroll.background': bg,
		'editorStickyScroll.border': mixHexColors(bg, fg, 0.16),
		'editorStickyScrollHover.background': mixHexColors(bg, fg, 0.05),
	};
	// accent 系 token：keyword/tag 家族取预设强调色，其余 token 保留 void 基准配色
	const accentHex = accent.replace('#', '').toUpperCase();
	const rules: MonacoThemeData['rules'] = base.rules.map((rule) => {
		if (rule.token === 'keyword' || rule.token === 'keyword.control' || rule.token === 'tag') {
			return { ...rule, foreground: accentHex };
		}
		return rule;
	});
	return { base: base.base, inherit: true, rules, colors };
}

/**
 * 解析当前外观对应的 Monaco 主题名：
 * 内置默认外观直接用出厂 void 主题；其余外观注册派生主题（主题名含配置哈希，配置变化即换名）。
 * 返回 null 表示无法解析（颜色非法），调用方应回退出厂主题。
 */
export function resolveEditorThemeForAppearance(
	appearance: AppAppearanceSettings,
	scheme: 'light' | 'dark'
): { name: string; theme: MonacoThemeData } | null {
	if (appearanceMatchesBuiltinChromeSeed(appearance, scheme)) {
		return { name: scheme === 'light' ? 'void-light' : 'void-dark', theme: buildVoidThemeData(scheme) };
	}
	const bg = appearance.backgroundColor;
	const fg = appearance.foregroundColor;
	const accent = appearance.accentColor;
	if (!parseHexColor(bg) || !parseHexColor(fg) || !parseHexColor(accent)) {
		return null;
	}
	const name = `void-appearance-${hashString(`${scheme}|${bg}|${fg}|${accent}`)}`;
	return { name, theme: buildAppearanceEditorThemeData(appearance, scheme) };
}
