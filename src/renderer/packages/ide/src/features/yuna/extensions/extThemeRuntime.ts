/**
 * extThemeRuntime — 扩展宿主的编辑器主题服务适配（P4-1 配套）。
 *
 * 官方 TextMate 引擎在主题变更时读取主题对象的 `tokenColors` / `tokenColorMap` / `tokenFontMap`，
 * 并把 `tokenColorMap` 写回 `TokenizationRegistry`；而应用自研主题走 monaco 的 standalone 主题通道
 * （`IStandaloneThemeData` + `monaco.editor.defineTheme`），其主题对象的 `tokenColorMap` 恒为空数组，
 * 会让引擎把空颜色表写回，击穿 minimap 的颜色追踪器（读 `colorMap[DefaultBackground]` 得到 undefined）。
 *
 * 适配方式：以 standalone 主题服务为基类，仅重写 `getColorTheme()`，在返回的主题视图上补齐引擎所需字段；
 * 主题对象其余能力（`getColor` / `defines` / `type` / `label` 等）经原型链原样透传，应用主题体系零改动。
 *
 * 官方实现中 `IThemeService` / `IStandaloneThemeService` / `IWorkbenchThemeService` 三个标识同口径
 * （均为 `themeService`），故本服务可同时满足编辑器侧与引擎侧的消费。
 */
import { StandaloneThemeService } from '@codingame/monaco-vscode-api/vscode/vs/editor/standalone/browser/standaloneThemeService';
import type { IEditorOverrideServices } from '@codingame/monaco-vscode-api/vscode/vs/editor/standalone/browser/standaloneServices';
import type {
	IStandaloneTheme,
	IStandaloneThemeData,
} from '@codingame/monaco-vscode-api/vscode/vs/editor/standalone/common/standaloneTheme';
import { SyncDescriptor } from '@codingame/monaco-vscode-api/vscode/vs/platform/instantiation/common/descriptors';
import { IThemeService } from '@codingame/monaco-vscode-api/vscode/vs/platform/theme/common/themeService.service';
import {
	buildTextmateColorMap,
	buildTextmateRootRule,
	buildTextmateTokenColors,
	ensureEngineFallbackColors,
} from './extTextmateThemeData';
import type { TextmateTokenColorRule } from './extTextmateThemeData';

/** TextMate 引擎读取、而 standalone 主题缺失的字段 */
interface TextmateThemeView {
	/** 引擎作用域着色规则 */
	tokenColors: TextmateTokenColorRule[];
	/** 引擎 token 前景色表 */
	tokenColorMap: string[];
	/** 引擎 token 字体表（应用主题不派生字体，恒为空表） */
	tokenFontMap: string[];
}

/** standalone 主题实现的内部形态（官方未导出 StandaloneTheme 类，按实现字段声明） */
interface StandaloneThemeInternal extends IStandaloneTheme {
	/** 注册该主题时传入的原始主题数据 */
	themeData?: IStandaloneThemeData;
}

/** 补齐引擎字段后的主题视图 */
type ExtColorTheme = IStandaloneTheme & TextmateThemeView;

/** 主题视图缓存：同一主题实例只构造一次，保持引用稳定（引擎按内容比较，避免无谓刷新） */
const themeViewCache = new WeakMap<IStandaloneTheme, ExtColorTheme>();

/**
 * 在 standalone 主题之上构造引擎可用的主题视图。
 * 视图以原主题为原型，故 `getColor` / `defines` / `type` / `label` 等既有能力原样透传。
 */
export function buildTextmateThemeView(theme: IStandaloneTheme): ExtColorTheme {
	const cached = themeViewCache.get(theme);
	if (cached) {
		return cached;
	}
	const internal = theme as StandaloneThemeInternal;
	const themeData = internal.themeData;
	const tokenColors = buildTextmateTokenColors(themeData?.rules);
	// info 根规则（空作用域）：未命中任何作用域的 token 取编辑器前景/背景色。
	// info 缺它时引擎会按内置字面量 #000000 / #ffffff 查表，既可能抛错也会让默认色与主题不符。
	const rootRule = buildTextmateRootRule(
		themeData?.colors?.['editor.foreground'],
		themeData?.colors?.['editor.background']
	);
	if (rootRule) {
		tokenColors.unshift(rootRule);
	}
	// info 颜色表取自主题自身的 token 颜色映射（含 inherit 继承的内置规则色），保证引擎按色值查表必命中；
	// info 再补齐引擎内置默认色：既补缺失，也保证其索引非 0（引擎 ColorMap 以 `if (id)` 判命中，
	// info 索引 0 会被当作未命中而抛错，而 0 号位是保留位、恰被补成占位色）
	const tokenColorMap = ensureEngineFallbackColors(
		buildTextmateColorMap(internal.tokenTheme.getColorMap().map((color) => (color ? color.rgba : undefined)))
	);
	const view = Object.create(theme) as ExtColorTheme;
	Object.defineProperties(view, {
		tokenColors: { value: tokenColors, enumerable: true },
		tokenColorMap: { value: tokenColorMap, enumerable: true },
		tokenFontMap: { value: [], enumerable: true },
	});
	themeViewCache.set(theme, view);
	return view;
}

/**
 * 扩展宿主使用的主题服务：standalone 主题服务 + 引擎主题视图适配。
 * 编辑器侧 `defineTheme` / `setTheme` 沿用基类实现，故应用自研主题（含外观派生主题）行为不变。
 */
class ExtThemeService extends StandaloneThemeService {
	/** 返回补齐引擎字段的主题视图（基类实现返回的主题缺 tokenColors / tokenColorMap / tokenFontMap） */
	getColorTheme(): ExtColorTheme {
		return buildTextmateThemeView(super.getColorTheme());
	}
}

/** 主题服务 override：注册到 `themeService` 标识，与其余 override 一并交给宿主 `initialize()` 挂载 */
export function getExtThemeServiceOverride(): IEditorOverrideServices {
	return {
		[IThemeService.toString()]: new SyncDescriptor(ExtThemeService, [], false),
	};
}
