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
	/** 配置声明（原样保留，供设置面板消费） */
	configuration: Record<string, unknown> | null;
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
	/** 入口相对路径（未声明为 null） */
	main: string | null;
	/** 激活事件（含按 languages 兜底的 onLanguage） */
	activationEvents: string[];
	/** 白名单贡献点 */
	contributes: ExtManifestContributes;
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
}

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
		return { languages: [], commands: [], configuration: null, grammars: [], snippets: [] };
	}
	const configuration = value.configuration;
	return {
		languages: parseLanguages(value.languages),
		commands: parseCommands(value.commands),
		configuration: isRecord(configuration) ? configuration : null,
		grammars: parseGrammars(value.grammars, extensionDir),
		snippets: parseSnippets(value.snippets, extensionDir),
	};
}

/** 解析激活事件（过滤非字符串与空串；缺失但声明了 languages 时按 onLanguage 兜底） */
function parseActivationEvents(raw: Record<string, unknown>, languages: ExtContribLanguage[]): string[] {
	const declared = readStringArray(raw, 'activationEvents');
	if (declared.length > 0) {
		return declared;
	}
	// info VS Code 语义：声明了 languages 但未写 activationEvents 时，默认按 onLanguage:<id> 激活
	return languages.map((language) => `onLanguage:${language.id}`);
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
	const contributes = parseContributes(raw.contributes, extensionDir);
	return {
		id: `${publisher}.${name}`,
		publisher,
		name,
		version,
		displayName: readNonEmptyString(raw, 'displayName'),
		description: readNonEmptyString(raw, 'description'),
		main,
		activationEvents: parseActivationEvents(raw, contributes.languages),
		contributes,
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

/** 建立激活事件索引（onLanguage / onCommand / `*` 三类） */
export function indexActivationEvents(manifests: ExtManifest[]): ExtActivationIndex {
	const index: ExtActivationIndex = { startup: [], byLanguage: {}, byCommand: {} };
	for (const manifest of manifests) {
		for (const event of manifest.activationEvents) {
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
