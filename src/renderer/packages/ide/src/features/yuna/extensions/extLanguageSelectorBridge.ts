/**
 * extLanguageSelectorBridge — 扩展语言选择器的语言口径归一补链。
 *
 * 背景（运行态实测确认，非推断）：
 * - 本 IDE 的 Monaco 侧语言 id 由 `languageFromExt` 统一裁决（`.tsx` → `typescript`、
 *   `.jsx` → `javascript`、`.sh` → `shell`），扩展却按 VS Code 原始 languageId 声明文档选择器
 *   （styled-components / tailwindcss 等声明 `typescriptreact` / `javascriptreact`）；
 * - 官方语言特性注册表按「模型 languageId 命中选择器 language」匹配
 *   （`LanguageFeatureRegistry.all(model)`），两侧口径不一致时扩展 provider 永不命中：
 *   实测 styled-components 的补全 provider 已在注册表内（selector 为 typescriptreact / javascriptreact），
 *   而 .tsx 模型 languageId 为 `typescript` → 编辑器内输入 `ju` 无 CSS 补全。
 *
 * 修复口径：在任何扩展注册语言特性之前，把官方语言特性注册表原型的 `register` 包一层，
 * 按既有权威映射 `toMonacoLanguageId` 把选择器里的语言「保留原值 + 追加本 IDE 口径别名」，
 * 使两侧口径互通。只影响选择器匹配面，不改动模型 languageId 与既有语言能力（零回归面）。
 */
import { toMonacoLanguageId } from './extTextmateRegistry';

/**
 * 官方语言特性注册表名（取自官方 `LanguageFeaturesService` 构造实现）。
 *
 * 不能依赖枚举服务实例取注册表：运行态实测 `getService(ILanguageFeaturesService)` 返回的实例
 * 是不可枚举成员的代理对象（`Object.keys` 为空），按名取属性才拿得到注册表。
 */
const LANGUAGE_FEATURE_REGISTRY_KEYS = [
	'completionProvider',
	'hoverProvider',
	'definitionProvider',
	'declarationProvider',
	'implementationProvider',
	'typeDefinitionProvider',
	'referenceProvider',
	'renameProvider',
	'newSymbolNamesProvider',
	'codeActionProvider',
	'codeLensProvider',
	'colorProvider',
	'documentSymbolProvider',
	'documentHighlightProvider',
	'multiDocumentHighlightProvider',
	'selectionRangeProvider',
	'foldingRangeProvider',
	'inlayHintsProvider',
	'signatureHelpProvider',
	'linkProvider',
	'inlineCompletionsProvider',
	'inlineValuesProvider',
	'evaluatableExpressionProvider',
	'linkedEditingRangeProvider',
	'documentFormattingEditProvider',
	'documentRangeFormattingEditProvider',
	'onTypeFormattingEditProvider',
	'documentSemanticTokensProvider',
	'documentRangeSemanticTokensProvider',
	'documentDropEditProvider',
	'documentPasteEditProvider',
] as const;

/** 官方注册表原型的可包装形态（注册入口 + 本仓库包装标记） */
interface PatchableRegistryPrototype {
	/** 官方注册入口（选择器 + provider） */
	register: (this: unknown, selector: unknown, provider: unknown) => unknown;
	/** 本仓库包装标记（幂等：原型只包一次，同一原型的全部注册表实例共用） */
	__yunaLanguageSelectorPatched?: boolean;
}

/** 已装配标记（注册表为进程级单例，重复装配会叠加包装层） */
let installed = false;

/** 本次会话语言选择器桥是否装配成功（供运行态验证与调用方判断） */
export function isExtLanguageSelectorBridgeInstalled(): boolean {
	return installed;
}

/**
 * 取某语言在本 IDE Monaco 口径下的别名（无别名时返回空数组）。
 *
 * 复用既有权威映射，避免第二份口径副本；空白值与归一后无变化的语言不产生别名。
 */
function aliasLanguagesOf(language: string): string[] {
	if (!language) {
		return [];
	}
	const normalized = toMonacoLanguageId(language);
	return normalized && normalized !== language ? [normalized] : [];
}

/**
 * 展开语言选择器：保留原语言，追加本 IDE Monaco 口径别名。
 *
 * 覆盖官方 `LanguageSelector` 的三种形态（字符串 / 字符串数组 / 文档过滤器数组）；
 * 不含 language 的过滤器（仅 scheme / pattern）原样保留，未识别语言不加别名。
 */
export function expandLanguageSelector<T>(selector: T): T {
	if (typeof selector === 'string') {
		const aliases = aliasLanguagesOf(selector);
		return (aliases.length > 0 ? [selector, ...aliases] : selector) as unknown as T;
	}
	if (!Array.isArray(selector)) {
		return selector;
	}
	const expanded: unknown[] = [];
	for (const item of selector) {
		if (typeof item === 'string') {
			expanded.push(item, ...aliasLanguagesOf(item));
			continue;
		}
		const language = (item as { language?: unknown } | null)?.language;
		expanded.push(item);
		if (typeof language !== 'string') {
			continue;
		}
		for (const alias of aliasLanguagesOf(language)) {
			expanded.push({ ...(item as object), language: alias });
		}
	}
	return expanded as unknown as T;
}

/** 取任一注册表实例（仅用于拿到官方注册表原型；服务实例成员不可枚举，故按官方注册表名逐项取） */
function pickAnyRegistry(service: Record<string, unknown>): unknown {
	for (const key of LANGUAGE_FEATURE_REGISTRY_KEYS) {
		try {
			const value = service[key];
			if (value && typeof value === 'object') {
				return value;
			}
		} catch {
			// info 个别成员读取异常不影响继续按其它注册表名取实例
		}
	}
	return undefined;
}

/**
 * 装配语言选择器桥：包装官方语言特性注册表原型的注册入口（幂等；失败降级为告警不抛出）。
 *
 * 包装落在注册表原型上而非逐个实例：官方全部注册表（completion / hover / color / …）由同一原型构造，
 * 一次包装即覆盖现有与后续创建的全部注册表，也不受服务实例被代理（成员不可枚举）的影响。
 *
 * 动态导入根包：官方包为 ESM，jest 下由单测边界 mock；导出面缺失（mock 不全）或
 * 注册表未就绪时按「未装配」处理——扩展按原始 languageId 声明的特性不生效，但不影响 IDE 其余能力。
 */
export async function installExtLanguageSelectorBridge(): Promise<boolean> {
	if (installed) {
		return true;
	}
	try {
		const api = await import('@codingame/monaco-vscode-api');
		// info 注册面齐全性检查：mock 环境（单测）只提供部分导出，缺任一即视为不可装配
		if (typeof api.getService !== 'function' || !api.ILanguageFeaturesService) {
			console.warn('[ext-host] 语言选择器桥装配跳过：官方 API 缺少语言特性服务注册面');
			return false;
		}
		const service = (await api.getService(api.ILanguageFeaturesService)) as unknown as Record<string, unknown>;
		const registry = pickAnyRegistry(service);
		const prototype = registry
			? (Object.getPrototypeOf(registry) as PatchableRegistryPrototype | null)
			: null;
		// info 只认真正的类原型：普通对象的原型是 Object.prototype，包装它会污染全局
		if (!prototype || prototype === Object.prototype || typeof prototype.register !== 'function') {
			console.warn('[ext-host] 语言选择器桥未命中官方语言特性注册表');
			return false;
		}
		if (!prototype.__yunaLanguageSelectorPatched) {
			const originalRegister = prototype.register;
			prototype.register = function patchedRegister(
				this: unknown,
				selector: unknown,
				provider: unknown
			): unknown {
				return originalRegister.call(this, expandLanguageSelector(selector), provider);
			};
			prototype.__yunaLanguageSelectorPatched = true;
		}
		installed = true;
		return true;
	} catch (error) {
		// info 服务集合未就绪时降级：扩展按原始 languageId 声明的特性不生效，但不阻断宿主初始化
		console.warn('[ext-host] 语言选择器桥装配失败（扩展按原始 languageId 声明的特性可能不生效）:', error);
		return false;
	}
}

/** 供测试与重载场景复位内部状态（生产不调用） */
export function resetExtLanguageSelectorBridgeForTest(): void {
	installed = false;
}
