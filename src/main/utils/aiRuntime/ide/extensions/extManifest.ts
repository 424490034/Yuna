/**
 * extManifest — 扩展清单解析与 contributes 白名单消费。
 *
 * 安装期已校验身份（`readExtensionManifestIdentity`）；本模块面向「宿主注册与激活」场景，
 * 输出结构化清单：身份 + 入口 + 激活事件 + 白名单贡献点。
 *
 * 安全约束（沿用 design 第九节）：
 * - contributes 只消费白名单字段，未知字段一律丢弃（压缩注入面）；
 * - `main` 与语法/片段资源路径必须落在扩展目录内（`resolveInRoot` 沙箱）；
 * - 单个非法条目被丢弃，不阻断整份清单（真实扩展常携带大量未支持贡献点）。
 */
import { resolveInRoot } from '../../../nodeServer/server/ideAsync/workspacePath';
import {
	readExtensionRuntimeDeclaration,
	type ExtRuntimeDeclaration,
} from './extRuntimeApprovalCore';

/** 语言贡献点（白名单字段） */
export interface ExtContribLanguage {
	/** 语言 id */
	id: string;
	/** 关联扩展名 */
	extensions: string[];
	/** 别名 */
	aliases: string[];
}

/** 命令贡献点（白名单字段） */
export interface ExtContribCommand {
	/** 命令 id */
	command: string;
	/** 展示标题 */
	title: string;
}

/** 语法贡献点（白名单字段，路径已过沙箱校验） */
export interface ExtContribGrammar {
	/** 关联语言 id */
	language: string;
	/** TextMate scope 名 */
	scopeName: string;
	/** 语法文件相对路径 */
	path: string;
}

/** 代码片段贡献点（白名单字段，路径已过沙箱校验） */
export interface ExtContribSnippet {
	/** 关联语言 id */
	language: string;
	/** 片段文件相对路径 */
	path: string;
}

/** 白名单内的贡献点集合 */
export interface ExtManifestContributes {
	/** 语言声明 */
	languages: ExtContribLanguage[];
	/** 命令声明 */
	commands: ExtContribCommand[];
	/** 配置声明分节（VS Code 允许单对象或对象数组；统一归一为数组供设置面板消费） */
	configuration: Record<string, unknown>[];
	/** 语法声明 */
	grammars: ExtContribGrammar[];
	/** 片段声明 */
	snippets: ExtContribSnippet[];
}

/** 解析后的扩展清单 */
export interface ExtManifest {
	/** 扩展 id（publisher.name） */
	id: string;
	/** 发布者 */
	publisher: string;
	/** 扩展名 */
	name: string;
	/** 版本号 */
	version: string;
	/** 展示名（未声明为 null） */
	displayName: string | null;
	/** 描述（未声明为 null） */
	description: string | null;
	/** 扩展 logo 相对路径（未声明或越界为 null；沙箱校验通过） */
	icon: string | null;
	/** 入口相对路径（未声明为 null） */
	main: string | null;
	/** 激活事件（显式声明 + 各贡献点隐含生成，已去重保序） */
	activationEvents: string[];
	/** 白名单贡献点 */
	contributes: ExtManifestContributes;
	/** 扩展运行时能力声明（未声明时缺省） */
	runtime?: ExtRuntimeDeclaration;
	/** 原始清单（供宿主 registerExtension 使用，不做裁剪） */
	raw: Record<string, unknown>;
}

/** 激活事件索引 */
export interface ExtActivationIndex {
	/** 声明 `*` 的扩展 id（仅总开关开启时激活） */
	startup: string[];
	/** languageId → 扩展 id 列表 */
	byLanguage: Record<string, string[]>;
	/** commandId → 扩展 id 列表 */
	byCommand: Record<string, string[]>;
	/** 完整激活事件 → 扩展 id 列表（承载全部事件类型：onView / onNotebook / onTaskType 等） */
	byEvent: Record<string, string[]>;
}

/** 隐式激活事件生成器：贡献点 → 事件前缀（含条目字段与结构） */
interface ImplicitActivationGenerator {
	/** contributes 下的键名 */
	point: string;
	/** 条目内用于拼接事件 id 的字段 */
	field: string;
	/** 事件前缀（含冒号） */
	prefix: string;
	/** 贡献点结构：条目数组，或「按容器分组的对象」（如 views） */
	shape: 'array' | 'grouped';
}

/**
 * 隐式激活事件生成器表。
 *
 * 除显式 `activationEvents` 外，贡献点本身也隐含激活语义：声明了命令的扩展，
 * 在被执行该命令前需要先激活。此处按扩展清单规范中各贡献点隐含的激活事件逐项声明，
 * 覆盖 views / customEditors / notebooks / taskDefinitions / terminal / authentication 等。
 */
const IMPLICIT_ACTIVATION_GENERATORS: readonly ImplicitActivationGenerator[] = [
	{ point: 'commands', field: 'command', prefix: 'onCommand:', shape: 'array' },
	{ point: 'languages', field: 'id', prefix: 'onLanguage:', shape: 'array' },
	{ point: 'views', field: 'id', prefix: 'onView:', shape: 'grouped' },
	{ point: 'customEditors', field: 'viewType', prefix: 'onCustomEditor:', shape: 'array' },
	{ point: 'notebooks', field: 'type', prefix: 'onNotebookSerializer:', shape: 'array' },
	{ point: 'notebookRenderer', field: 'id', prefix: 'onRenderer:', shape: 'array' },
	{ point: 'taskDefinitions', field: 'type', prefix: 'onTaskType:', shape: 'array' },
	{ point: 'terminal', field: 'id', prefix: 'onTerminalProfile:', shape: 'array' },
	{ point: 'terminalQuickFixes', field: 'id', prefix: 'onTerminalQuickFixRequest:', shape: 'array' },
	{ point: 'walkthroughs', field: 'id', prefix: 'onWalkthrough:', shape: 'array' },
	{ point: 'authentication', field: 'id', prefix: 'onAuthenticationRequest:', shape: 'array' },
	{ point: 'chatParticipants', field: 'id', prefix: 'onChatParticipant:', shape: 'array' },
	{ point: 'chatSessions', field: 'type', prefix: 'onChatSession:', shape: 'array' },
	{ point: 'chatContext', field: 'id', prefix: 'onChatContextProvider:', shape: 'array' },
	{ point: 'chatOutputRenderers', field: 'viewType', prefix: 'onChatOutputRenderer:', shape: 'array' },
	{ point: 'languageModelChatProviders', field: 'vendor', prefix: 'onLanguageModelChatProvider:', shape: 'array' },
	{ point: 'languageModelTools', field: 'name', prefix: 'onLanguageModelTool:', shape: 'array' },
	{ point: 'debugVisualizers', field: 'id', prefix: 'onDebugVisualizer:', shape: 'array' },
	{ point: 'linkPresentationProviders', field: 'id', prefix: 'onLinkPresentation:', shape: 'array' },
];

/** 判定是否为普通对象（排除 null 与数组） */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取非空字符串字段（缺失或类型不符返回 null） */
function readNonEmptyString(source: Record<string, unknown>, key: string): string | null {
	const value = source[key];
	return typeof value === 'string' && value.length > 0 ? value : null;
}

/** 读取字符串数组字段（缺失或类型不符回落空数组，并过滤非字符串与空串） */
function readStringArray(source: Record<string, unknown>, key: string): string[] {
	const value = source[key];
	if (!Array.isArray(value)) {
		return [];
	}
	return value.filter((item): item is string => typeof item === 'string' && item.length > 0);
}

/** 解析 languages 声明（缺 id 或非对象条目丢弃） */
function parseLanguages(value: unknown): ExtContribLanguage[] {
	if (!Array.isArray(value)) {
		return [];
	}
	const result: ExtContribLanguage[] = [];
	for (const item of value) {
		if (!isRecord(item)) {
			continue;
		}
		const id = readNonEmptyString(item, 'id');
		if (!id) {
			continue;
		}
		result.push({ id, extensions: readStringArray(item, 'extensions'), aliases: readStringArray(item, 'aliases') });
	}
	return result;
}

/** 解析 commands 声明（缺 command 或非对象条目丢弃） */
function parseCommands(value: unknown): ExtContribCommand[] {
	if (!Array.isArray(value)) {
		return [];
	}
	const result: ExtContribCommand[] = [];
	for (const item of value) {
		if (!isRecord(item)) {
			continue;
		}
		const command = readNonEmptyString(item, 'command');
		if (!command) {
			continue;
		}
		result.push({ command, title: readNonEmptyString(item, 'title') ?? command });
	}
	return result;
}

/** 解析 grammars 声明（language/scopeName/path 缺一不可，路径越界丢弃） */
function parseGrammars(value: unknown, extensionDir: string): ExtContribGrammar[] {
	if (!Array.isArray(value)) {
		return [];
	}
	const result: ExtContribGrammar[] = [];
	for (const item of value) {
		if (!isRecord(item)) {
			continue;
		}
		const language = readNonEmptyString(item, 'language');
		const scopeName = readNonEmptyString(item, 'scopeName');
		const grammarPath = readNonEmptyString(item, 'path');
		if (!language || !scopeName || !grammarPath || !resolveInRoot(extensionDir, grammarPath)) {
			continue;
		}
		result.push({ language, scopeName, path: grammarPath });
	}
	return result;
}

/** 解析 snippets 声明（language/path 缺一不可，路径越界丢弃） */
function parseSnippets(value: unknown, extensionDir: string): ExtContribSnippet[] {
	if (!Array.isArray(value)) {
		return [];
	}
	const result: ExtContribSnippet[] = [];
	for (const item of value) {
		if (!isRecord(item)) {
			continue;
		}
		const language = readNonEmptyString(item, 'language');
		const snippetPath = readNonEmptyString(item, 'path');
		if (!language || !snippetPath || !resolveInRoot(extensionDir, snippetPath)) {
			continue;
		}
		result.push({ language, path: snippetPath });
	}
	return result;
}

/** 解析 contributes（只保留白名单字段） */
function parseContributes(value: unknown, extensionDir: string): ExtManifestContributes {
	if (!isRecord(value)) {
		return { languages: [], commands: [], configuration: [], grammars: [], snippets: [] };
	}
	const configuration = value.configuration;
	return {
		languages: parseLanguages(value.languages),
		commands: parseCommands(value.commands),
		configuration: isRecord(configuration)
			? [configuration]
			: Array.isArray(configuration)
				? configuration.filter(isRecord)
				: [],
		grammars: parseGrammars(value.grammars, extensionDir),
		snippets: parseSnippets(value.snippets, extensionDir),
	};
}

/** 从条目数组中收集事件（条目缺字段或非对象时跳过） */
function collectArrayEvents(value: unknown, field: string, prefix: string): string[] {
	if (!Array.isArray(value)) {
		return [];
	}
	const events: string[] = [];
	for (const item of value) {
		if (!isRecord(item)) {
			continue;
		}
		const id = readNonEmptyString(item, field);
		if (id) {
			events.push(`${prefix}${id}`);
		}
	}
	return events;
}

/** 从「按容器分组的对象」中收集事件（如 views：容器名 → 视图条目数组） */
function collectGroupedEvents(value: unknown, field: string, prefix: string): string[] {
	if (!isRecord(value)) {
		return [];
	}
	const events: string[] = [];
	for (const group of Object.values(value)) {
		events.push(...collectArrayEvents(group, field, prefix));
	}
	return events;
}

/**
 * 解析激活事件。
 *
 * 先取显式 `activationEvents`（裸 `onUri` 规范化为 `onUri:<扩展 id>`），
 * 再无条件下追加各贡献点隐含生成的激活事件（不因已显式声明而省略），
 * 结果去重并保持首次出现顺序。
 *
 * 未声明任何入口点（`main` / `browser` 均无）的扩展不生成隐含事件——没有代码可被激活。
 */
function parseActivationEvents(raw: Record<string, unknown>, id: string, contributesRaw: unknown): string[] {
	const events: string[] = [];
	/** 去重追加（保持首次出现顺序） */
	const push = (event: string): void => {
		if (!events.includes(event)) {
			events.push(event);
		}
	};
	for (const event of readStringArray(raw, 'activationEvents')) {
		// info 裸 onUri 指向「本扩展」，按扩展 id 规范化为具体事件
		push(event === 'onUri' ? `onUri:${id}` : event);
	}
	const hasEntryPoint = readNonEmptyString(raw, 'main') !== null || readNonEmptyString(raw, 'browser') !== null;
	if (!hasEntryPoint || !isRecord(contributesRaw)) {
		return events;
	}
	for (const generator of IMPLICIT_ACTIVATION_GENERATORS) {
		const value = contributesRaw[generator.point];
		const generated =
			generator.shape === 'grouped'
				? collectGroupedEvents(value, generator.field, generator.prefix)
				: collectArrayEvents(value, generator.field, generator.prefix);
		for (const event of generated) {
			push(event);
		}
	}
	return events;
}

/** 解析扩展清单；结构非法或入口越界时抛错 */
export function parseExtensionManifest(raw: unknown, extensionDir: string): ExtManifest {
	if (!isRecord(raw)) {
		throw new Error('扩展清单格式非法：根节点不是对象');
	}
	const publisher = readNonEmptyString(raw, 'publisher');
	const name = readNonEmptyString(raw, 'name');
	const version = readNonEmptyString(raw, 'version');
	if (!publisher || !name || !version) {
		throw new Error('扩展清单格式非法：缺少 publisher/name/version');
	}
	const main = readNonEmptyString(raw, 'main');
	if (main && !resolveInRoot(extensionDir, main)) {
		throw new Error(`扩展入口越界：${main}`);
	}
	// info icon 是包内相对路径，供设置面板展示 logo；越界（如 ../）视为未声明，不抛错
	const rawIcon = readNonEmptyString(raw, 'icon');
	const icon = rawIcon && resolveInRoot(extensionDir, rawIcon) ? rawIcon : null;
	const id = `${publisher}.${name}`;
	const contributes = parseContributes(raw.contributes, extensionDir);
	// info 仅在声明运行时能力时输出字段，保持既有清单形状不变
	const runtime = readExtensionRuntimeDeclaration(raw);
	return {
		id,
		publisher,
		name,
		version,
		displayName: readNonEmptyString(raw, 'displayName'),
		description: readNonEmptyString(raw, 'description'),
		icon,
		main,
		activationEvents: parseActivationEvents(raw, id, raw.contributes),
		contributes,
		...(runtime.capabilities.length > 0 ? { runtime } : {}),
		raw,
	};
}

/** 向索引表追加扩展 id（去重，保持声明顺序） */
function pushUnique(target: Record<string, string[]>, key: string, id: string): void {
	const list = target[key] ?? (target[key] = []);
	if (!list.includes(id)) {
		list.push(id);
	}
}

/** 建立激活事件索引（通用 byEvent + onLanguage / onCommand / `*` 便捷桶） */
export function indexActivationEvents(manifests: ExtManifest[]): ExtActivationIndex {
	const index: ExtActivationIndex = { startup: [], byLanguage: {}, byCommand: {}, byEvent: {} };
	for (const manifest of manifests) {
		for (const event of manifest.activationEvents) {
			// info 通用桶承载全部事件类型，便于按任意事件查询（视图展开 / notebook 打开等）
			pushUnique(index.byEvent, event, manifest.id);
			if (event === '*') {
				if (!index.startup.includes(manifest.id)) {
					index.startup.push(manifest.id);
				}
			} else if (event.startsWith('onLanguage:')) {
				pushUnique(index.byLanguage, event.slice('onLanguage:'.length), manifest.id);
			} else if (event.startsWith('onCommand:')) {
				pushUnique(index.byCommand, event.slice('onCommand:'.length), manifest.id);
			}
		}
	}
	return index;
}

/** 查询某语言对应的待激活扩展 id 列表 */
export function extensionsForLanguage(index: ExtActivationIndex, languageId: string): string[] {
	return index.byLanguage[languageId] ?? [];
}

/** 查询某命令对应的待激活扩展 id 列表 */
export function extensionsForCommand(index: ExtActivationIndex, commandId: string): string[] {
	return index.byCommand[commandId] ?? [];
}
