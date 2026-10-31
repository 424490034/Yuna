/**
 * vault:// 协议 handler：Obsidian 库读写（Obsidian CLI）。
 *
 * URL 形态（parseVaultUrl 六类分派）：
 * - vault:// — 库列表；vault://<name>/、vault://_/ — 指定库 / 活动库
 * - vault://<name>/<path>[/] — 库内文件读取 / 目录列表
 * - vault://…?op=<file-op> — 文件操作（outline/backlinks/links/tags/properties/tasks/wordcount）
 * - vault://…?op=<vault-op>&… — 库操作（search/daily/tasks/tags/orphans/…）
 * 写 = via file（write 工具对 locate({create}) 路径落盘，workspace 类别）。
 * 门禁：agent.vaultTools 设置开启 + Obsidian CLI 在 PATH（双门，缺一不广告/不可用）。
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';

import {
	containedRealPath,
	contentTypeForPath,
	ensureCreatableWithinRoot,
	ensureWithinRoot,
	validateRelativePath,
} from './ideUrlFsResourceCore';
import { parseInternalUrl } from './ideUrlParseCore';
import { resolvePromptText } from '../prompts/builtinPromptCatalog';
import { lookupSetting } from '../settings/settingsRegistryCore';
import { getIdeYunaSettingsStore } from './ideYunaSettingsStore';
import type {
	InternalResource,
	InternalUrl,
	LocateOptions,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
	UrlCompletion,
} from './ideUrlRouterTypes';

/** CLI 超时（毫秒） */
const DEFAULT_OBSIDIAN_TIMEOUT_MS = 30_000;

/** 库目录/活动库路径/库信息缓存 TTL（毫秒）：过期后下次访问重新查询 CLI */
const VAULT_META_TTL_MS = 60_000;

/** 带过期时间的元数据缓存条目 */
interface TtlEntry<T> {
	/** 缓存值 */
	value: T;
	/** 过期时刻（毫秒时间戳） */
	expiresAt: number;
}

/** CLI 调用结果 */
interface ObsidianSpawnResult {
	/** 标准输出 */
	stdout: string;
	/** 标准错误 */
	stderr: string;
	/** 退出码 */
	exitCode: number;
}

/** vault:// 文档面 fallback（目录缺失时的兜底；正文与 urlscheme/url-vault.md 一致） */
const FALLBACK_VAULT_PROMPT_DOC = [
	'vault:// — Obsidian 库列表；vault://<vault>/<path> 读文件（尾斜杠列目录），vault://_/ 活动库。',
	'文件 op（带路径）：outline/backlinks/links/tags/properties/tasks/wordcount/history/base（base 需 view=）。',
	'库 op：search（需 q=，可选 path=/limit=/case）/daily/daily-path/tag/tasks/tags/orphans/deadends/recents/unresolved/bases/bookmarks/templates/aliases/properties/property（property 需 name= 与 path=）。',
	'write vault://<vault>/<path> 写入笔记（workspace 变更需审批）。需 Obsidian CLI 且设置开启 agent.vaultTools。',
].join('\n');

/** vault:// 文档面解析（内置提示词目录优先，缺条目回退内置文本） */
function resolveVaultPromptDoc(): string {
	try {
		return resolvePromptText('url.vault')?.text ?? FALLBACK_VAULT_PROMPT_DOC;
	} catch {
		return FALLBACK_VAULT_PROMPT_DOC;
	}
}

/** vault:// 文档面（数据源=urlscheme/url-vault.md） */
const VAULT_PROMPT_DOC = resolveVaultPromptDoc();

/** 库引用（host 段：空/_ = 活动库；其余为库名） */
interface VaultReference {
	/** 库名；活动库为 null */
	vault: string | null;
	/** 是否活动库 */
	active: boolean;
	/** CLI 参数是否需 vault=<name> 前缀 */
	forwardVault: boolean;
	/** 展示名 */
	display: string;
}

/** 文件操作集合 */
const FILE_OPS: ReadonlySet<string> = new Set([
	'outline', 'backlinks', 'links', 'tags', 'properties', 'tasks', 'wordcount', 'history', 'base',
]);

/** 库操作集合 */
const VAULT_OPS: ReadonlySet<string> = new Set([
	'search', 'daily', 'daily-path', 'tag', 'tasks', 'tags', 'orphans', 'deadends', 'recents', 'unresolved',
	'bases', 'bookmarks', 'templates', 'aliases', 'properties', 'property',
]);

/** 解析后的 vault:// URL */
export type ParsedVaultUrl =
	| { kind: 'list-vaults'; url: string }
	| { kind: 'vault-info'; url: string; ref: VaultReference }
	| { kind: 'fs-dir'; url: string; ref: VaultReference; relativePath: string }
	| { kind: 'fs-file'; url: string; ref: VaultReference; relativePath: string }
	| { kind: 'file-op'; url: string; ref: VaultReference; relativePath: string; op: string; params: URLSearchParams }
	| { kind: 'vault-op'; url: string; ref: VaultReference; op: string; params: URLSearchParams };

/** 活动库引用（host 为 _） */
function makeVaultReference(host: string): VaultReference {
	if (!host || host === '_') {
		return { vault: null, active: true, forwardVault: false, display: '_' };
	}
	return { vault: host, active: false, forwardVault: true, display: host };
}

/** URL 路径解码 + 安全校验（相对路径，禁遍历） */
function decodeVaultPath(url: InternalUrl): { relativePath: string; hasPath: boolean; isDirectory: boolean } {
	const rawPathname = url.rawPathname ?? url.pathname;
	const hasPath = rawPathname !== undefined && rawPathname !== '' && rawPathname !== '/';
	const isDirectory = rawPathname === '/' || rawPathname.endsWith('/');
	if (!hasPath) return { relativePath: '', hasPath: false, isDirectory };
	let decoded: string;
	try {
		decoded = decodeURIComponent(rawPathname.slice(1).replaceAll('\\', '/'));
	} catch {
		throw new Error(`Invalid URL encoding in vault:// path: ${url.href}`);
	}
	validateRelativePath(decoded, 'vault');
	return { relativePath: decoded.replace(/\/+$/, ''), hasPath: true, isDirectory };
}

/**
 * 解析 vault:// URL 为六类分派形态。
 * @param input 原始串或已解析 URL
 * @returns 分派形态
 */
export function parseVaultUrl(input: string | InternalUrl): ParsedVaultUrl {
	const url = typeof input === 'string' ? parseInternalUrl(input) : input;
	const host = url.rawHost || url.hostname;
	const rawOp = url.searchParams.get('op');
	const { relativePath, hasPath, isDirectory } = decodeVaultPath(url);
	if (!host && !hasPath && !rawOp) return { kind: 'list-vaults', url: url.href };
	const ref = makeVaultReference(host);
	if (rawOp) {
		if (relativePath.length > 0) {
			if (!FILE_OPS.has(rawOp)) throw new Error(`Unsupported vault:// file op: ${rawOp}`);
			return { kind: 'file-op', url: url.href, ref, relativePath, op: rawOp, params: url.searchParams };
		}
		if (!VAULT_OPS.has(rawOp)) throw new Error(`Unsupported vault:// vault op: ${rawOp}`);
		return { kind: 'vault-op', url: url.href, ref, op: rawOp, params: url.searchParams };
	}
	if (!hasPath && rawPathnameOf(url) !== '/') return { kind: 'vault-info', url: url.href, ref };
	if (isDirectory) return { kind: 'fs-dir', url: url.href, ref, relativePath };
	return { kind: 'fs-file', url: url.href, ref, relativePath };
}

/** 原始 pathname（vault-info 判定用） */
function rawPathnameOf(url: InternalUrl): string {
	return url.rawPathname ?? url.pathname;
}

/** 模块级缓存：CLI 二进制 / 库目录 / 活动库路径 / 库信息（元数据带 TTL） */
let cachedObsidianBinary: string | null | undefined;
let binaryOverrideForTests: string | null | undefined;
let cachedVaultDirectory: TtlEntry<Map<string, string>> | undefined;
let cachedActiveVaultPath: TtlEntry<string> | undefined;
const cachedVaultInfo = new Map<string, TtlEntry<string>>();

/**
 * 测试用：重置全部缓存与注入。
 */
export function resetVaultStateForTests(): void {
	cachedObsidianBinary = undefined;
	binaryOverrideForTests = undefined;
	cachedVaultDirectory = undefined;
	cachedActiveVaultPath = undefined;
	cachedVaultInfo.clear();
}

/**
 * 测试用：注入 CLI 二进制路径（null = 不可用；undefined = 恢复探测）。
 * @param value 注入值
 */
export function setObsidianBinaryForTests(value: string | null | undefined): void {
	binaryOverrideForTests = value;
	cachedObsidianBinary = undefined;
}

/**
 * 测试用：注入库目录映射（TTL 起点为当前时刻）。
 * @param entries 库名 → 根路径
 */
export function setVaultDirectoryForTests(entries: ReadonlyMap<string, string> | undefined): void {
	cachedVaultDirectory = entries ? { value: new Map(entries), expiresAt: Date.now() + VAULT_META_TTL_MS } : undefined;
}

/**
 * 测试用：注入活动库根路径（TTL 起点为当前时刻）。
 * @param vaultPath 活动库根
 */
export function setActiveVaultPathForTests(vaultPath: string | undefined): void {
	cachedActiveVaultPath = vaultPath !== undefined ? { value: vaultPath, expiresAt: Date.now() + VAULT_META_TTL_MS } : undefined;
}

/**
 * 探测 Obsidian CLI 二进制（PATH 探测；进程级缓存一次）。
 * @returns 二进制路径；不可用 null
 */
export function resolveObsidianBinary(): string | null {
	if (binaryOverrideForTests !== undefined) return binaryOverrideForTests;
	if (cachedObsidianBinary !== undefined) return cachedObsidianBinary;
	try {
		execFileSync(process.platform === 'win32' ? 'where' : 'which', ['obsidian'], { stdio: 'ignore' });
		cachedObsidianBinary = 'obsidian';
	} catch {
		cachedObsidianBinary = null;
	}
	return cachedObsidianBinary;
}

/** 读取 vault 设置（未注册/非布尔回退默认 false） */
function readVaultEnabledSetting(): boolean {
	const raw = getIdeYunaSettingsStore().get('agent.vaultTools');
	if (typeof raw === 'boolean') return raw;
	return lookupSetting('agent.vaultTools')?.default === true;
}

/**
 * vault:// 是否整体可用（设置开启 + CLI 在 PATH）。
 * @returns 可用时 true
 */
export function hasObsidian(): boolean {
	return readVaultEnabledSetting() && resolveObsidianBinary() !== null;
}

/** CLI 必需校验（不可用抛模型可读错误） */
function requireObsidianBinary(): string {
	const bin = resolveObsidianBinary();
	if (bin) return bin;
	throw new Error(
		'Obsidian CLI binary not found. Checked PATH entry "obsidian". Install Obsidian (https://obsidian.md) or add its CLI binary to PATH.',
	);
}

/** CLI 输出中的 Error: 前缀行判定 */
function cliReportedError(result: ObsidianSpawnResult): string | undefined {
	const stderr = result.stderr.trim();
	if (stderr.startsWith('Error:')) return stderr;
	const stdout = result.stdout.trim();
	if (stdout.startsWith('Error:')) return stdout;
	return undefined;
}

/** CLI 成功断言（非零退出或 Error 输出 → 抛错） */
function assertCliSuccess(opLabel: string, result: ObsidianSpawnResult): void {
	const reported = cliReportedError(result);
	if (result.exitCode === 0 && !reported) return;
	const detail = reported || result.stderr.trim() || result.stdout.trim() || `obsidian exited with code ${result.exitCode}`;
	throw new Error(`vault://${opLabel} failed: ${detail}`);
}

/** 库目录 stdout 解析（name<TAB>path 行） */
function parseVaultDirectory(stdout: string): Map<string, string> {
	const vaults = new Map<string, string>();
	for (const line of stdout.split(/\r?\n/)) {
		const trimmed = line.trimEnd();
		if (!trimmed) continue;
		const tab = trimmed.indexOf('\t');
		if (tab <= 0) continue;
		const name = trimmed.slice(0, tab);
		const vaultPath = trimmed.slice(tab + 1).trim();
		if (!name || !vaultPath) continue;
		vaults.set(name, path.resolve(vaultPath));
	}
	return vaults;
}

/** 活动库路径 stdout 解析（path<TAB>… / path: … 行） */
function parseActiveVaultPath(stdout: string): string {
	for (const line of stdout.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		const tab = trimmed.indexOf('\t');
		if (tab > 0 && trimmed.slice(0, tab).toLowerCase() === 'path') return trimmed.slice(tab + 1).trim();
		const colon = trimmed.indexOf(':');
		if (colon > 0 && trimmed.slice(0, colon).toLowerCase() === 'path') return trimmed.slice(colon + 1).trim();
	}
	const trimmed = stdout.trim();
	return trimmed.includes('\n') ? '' : trimmed;
}

/** vault:// 链接编码（库名 + 相对路径） */
function formatVaultPathForLink(ref: VaultReference, relativePath: string, trailingSlash: boolean): string {
	const encodedVault = ref.active ? '_' : encodeURIComponent(ref.display);
	const encodedPath = relativePath
		.split('/')
		.filter((segment) => segment.length > 0)
		.map(encodeURIComponent)
		.join('/');
	const suffix = trailingSlash ? '/' : '';
	return encodedPath ? `vault://${encodedVault}/${encodedPath}${suffix}` : `vault://${encodedVault}/`;
}

/** CLI 参数组装：文件操作（导出供测试直测参数校验） */
export function buildFileOpArgs(parsed: Extract<ParsedVaultUrl, { kind: 'file-op' }>): { args: string[]; contentType: InternalResource['contentType'] } {
	const pathArg = `path=${parsed.relativePath}`;
	switch (parsed.op) {
		case 'outline':
			return { args: ['outline', pathArg, 'format=md'], contentType: 'text/markdown' };
		case 'backlinks':
			return { args: ['backlinks', pathArg, 'counts', 'format=tsv'], contentType: 'text/plain' };
		case 'links':
			return { args: ['links', pathArg], contentType: 'text/plain' };
		case 'tags':
			return { args: ['tags', pathArg, 'counts', 'format=json'], contentType: 'application/json' };
		case 'properties':
			return { args: ['properties', pathArg, 'format=yaml'], contentType: 'text/markdown' };
		case 'tasks':
			return { args: ['tasks', pathArg, 'verbose', 'format=json'], contentType: 'application/json' };
		case 'wordcount':
			return { args: ['wordcount', pathArg], contentType: 'text/plain' };
		case 'history':
			return { args: ['history', pathArg], contentType: 'text/plain' };
		case 'base': {
			const view = requireParam(parsed.params, 'view', 'base');
			return { args: ['base:query', pathArg, `view=${view}`, 'format=md'], contentType: 'text/markdown' };
		}
		default:
			throw new Error(`Unsupported vault:// file op: ${parsed.op}`);
	}
}

/** 取字符串查询参数（空 → undefined） */
function paramOf(params: URLSearchParams, name: string): string | undefined {
	const value = params.get(name);
	return value !== null && value.length > 0 ? value : undefined;
}

/** 必需查询参数（缺失抛错） */
function requireParam(params: URLSearchParams, name: string, op: string): string {
	const value = paramOf(params, name);
	if (value) return value;
	throw new Error(`vault://${op} requires '${name}' query parameter`);
}

/** CLI 参数组装：库操作（导出供测试直测参数校验） */
export function buildVaultOpArgs(parsed: Extract<ParsedVaultUrl, { kind: 'vault-op' }>): { args: string[]; contentType: InternalResource['contentType'] } {
	const { params, op } = parsed;
	switch (op) {
		case 'search': {
			const query = requireParam(params, 'q', 'search');
			const args = ['search:context', `query=${query}`];
			const pathFilter = paramOf(params, 'path');
			if (pathFilter) args.push(`path=${pathFilter}`);
			const limit = paramOf(params, 'limit');
			if (limit) args.push(`limit=${limit}`);
			// info case 查询参数存在（任意值）即启用大小写敏感
			if (params.has('case')) args.push('case');
			args.push('format=json');
			return { args, contentType: 'application/json' };
		}
		case 'daily':
			return { args: ['daily:read'], contentType: 'text/markdown' };
		case 'daily-path':
			return { args: ['daily:path'], contentType: 'text/plain' };
		case 'tag': {
			const tag = paramOf(params, 'name') ?? requireParam(params, 'tag', 'tag');
			return { args: ['tag', `name=${tag}`, 'verbose'], contentType: 'text/plain' };
		}
		case 'tasks':
			return { args: ['tasks', 'todo', 'verbose', 'format=json'], contentType: 'application/json' };
		case 'tags':
			return { args: ['tags', 'counts', 'format=json'], contentType: 'application/json' };
		case 'orphans':
			return { args: ['orphans'], contentType: 'text/plain' };
		case 'deadends':
			return { args: ['deadends'], contentType: 'text/plain' };
		case 'recents':
			return { args: ['recents'], contentType: 'text/plain' };
		case 'unresolved':
			return { args: ['unresolved', 'counts', 'verbose', 'format=json'], contentType: 'application/json' };
		case 'bases':
			return { args: ['bases'], contentType: 'text/plain' };
		case 'bookmarks':
			return { args: ['bookmarks', 'verbose', 'format=json'], contentType: 'application/json' };
		case 'templates':
			return { args: ['templates'], contentType: 'text/plain' };
		case 'aliases':
			return { args: ['aliases', 'verbose', 'format=json'], contentType: 'application/json' };
		case 'properties':
			return { args: ['properties', 'counts', 'format=yaml'], contentType: 'text/markdown' };
		case 'property': {
			const name = requireParam(params, 'name', 'property');
			const propertyPath = requireParam(params, 'path', 'property');
			return { args: ['property:read', `name=${name}`, `path=${propertyPath}`], contentType: 'text/plain' };
		}
		default:
			throw new Error(`Unsupported vault:// vault op: ${op}`);
	}
}

/** vault:// 协议 handler */
export class IdeVaultUrlHandler implements ProtocolHandler {
	readonly scheme = 'vault';
	readonly spec: SchemeSpec = {
		backing: 'file',
		selectors: 'lines',
		// info 库内笔记可变（写经 locate 文件管道落盘）
		immutable: false,
		write: { via: 'file', payload: 'text', scope: 'workspace', tier: () => 'write' },
	};

	/** 文档面：设置开启 + CLI 可用时广告 */
	promptDoc(): string | undefined {
		return hasObsidian() ? VAULT_PROMPT_DOC : undefined;
	}

	/**
	 * 解析 vault 资源（六类分派）。
	 * @param url 已解析 URL
	 * @param context 调用上下文
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		if (!readVaultEnabledSetting()) {
			throw new Error(
				'vault:// is disabled. Enable it by setting `agent.vaultTools = true` (Settings → Tools).',
			);
		}
		const parsed = parseVaultUrl(url);
		switch (parsed.kind) {
			case 'list-vaults':
				return await this.#listVaults(parsed, context);
			case 'vault-info':
				return await this.#vaultInfo(parsed, context);
			case 'fs-dir':
				return await this.#listDir(parsed, context);
			case 'fs-file':
				return await this.#readFileOrDir(parsed, context);
			case 'file-op':
			case 'vault-op':
				return await this.#runCli(parsed, context);
			default:
				throw new Error(`Unsupported vault:// URL: ${url.href}`);
		}
	}

	/**
	 * locate：fs 目标落盘路径（create 定位写目标；其余形态 null）。
	 * @param url 已解析 URL
	 * @param context 调用上下文
	 * @param options 定位选项（create = 写目标定位）
	 * @returns 本地路径；无本地后备 null
	 */
	async locate(url: InternalUrl, context?: ResolveContext, options?: LocateOptions): Promise<string | null> {
		if (!readVaultEnabledSetting()) {
			throw new Error(
				'vault:// is disabled. Enable it by setting `agent.vaultTools = true` (Settings → Tools).',
			);
		}
		const parsed = parseVaultUrl(url);
		if (parsed.kind !== 'fs-file' && parsed.kind !== 'fs-dir') return null;
		const { root, targetPath } = await this.#resolveFsTarget(parsed, context);
		const realTargetPath = await containedRealPath(targetPath, root, 'vault', parsed.url);
		if (!options?.create) return realTargetPath ?? null;
		// info 写目标必须是文件：目录形态或已存在目录均拒
		if (parsed.kind === 'fs-dir' || (realTargetPath !== undefined && (await fs.stat(realTargetPath)).isDirectory())) {
			throw new Error(`vault:// URL must resolve to a file: ${parsed.url}`);
		}
		if (realTargetPath !== undefined) return realTargetPath;
		await ensureCreatableWithinRoot(targetPath, root, 'vault', parsed.url);
		return targetPath;
	}

	/**
	 * 补全候选：已知库名。
	 * @param _query 未用查询
	 * @param context 调用上下文
	 * @returns 候选列表
	 */
	async complete(_query?: string, context?: ResolveContext): Promise<UrlCompletion[]> {
		if (!hasObsidian()) return [];
		try {
			const vaults = await this.#loadVaultDirectory(context);
			return [
				{ value: '_', label: '_', description: 'Active vault' },
				...[...vaults.keys()].sort().map((name) => ({ value: encodeURIComponent(name), label: name })),
			];
		} catch {
			return [];
		}
	}

	/** CLI 执行（二进制必需 + 超时/中止透传） */
	async #spawn(args: string[], context?: ResolveContext): Promise<ObsidianSpawnResult> {
		const bin = requireObsidianBinary();
		return await new Promise((resolve, reject) => {
			execFile(
				bin,
				args,
				{
					timeout: DEFAULT_OBSIDIAN_TIMEOUT_MS,
					windowsHide: true,
					maxBuffer: 10 * 1024 * 1024,
					...(context?.signal ? { signal: context.signal } : {}),
				},
				(error, stdout, stderr) => {
					if (error) {
						const rawCode: unknown = (error as NodeJS.ErrnoException).code;
						// info 非零退出码按结果返回（stdout/stderr 由成功断言消费）；其余（超时/中止）直接上抛
						if (typeof rawCode !== 'number') {
							reject(new Error(`obsidian command failed: ${error.message}`));
							return;
						}
						resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), exitCode: rawCode });
						return;
					}
					resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), exitCode: 0 });
				},
			);
		});
	}

	/** 库目录加载（TTL 内直读缓存；过期重查 CLI） */
	async #loadVaultDirectory(context?: ResolveContext): Promise<Map<string, string>> {
		if (cachedVaultDirectory && cachedVaultDirectory.expiresAt > Date.now()) return cachedVaultDirectory.value;
		const result = await this.#spawn(['vaults', 'verbose'], context);
		assertCliSuccess('vaults', result);
		const parsed = parseVaultDirectory(result.stdout);
		cachedVaultDirectory = { value: parsed, expiresAt: Date.now() + VAULT_META_TTL_MS };
		return parsed;
	}

	/** 库根解析（活动库走 vault info path；命名库走库目录；均带 TTL） */
	async #resolveVaultRoot(ref: VaultReference, context?: ResolveContext): Promise<string> {
		if (ref.active && cachedActiveVaultPath && cachedActiveVaultPath.expiresAt > Date.now()) {
			return path.resolve(cachedActiveVaultPath.value);
		}
		if (ref.active) {
			const result = await this.#spawn(['vault', 'info', 'path'], context);
			assertCliSuccess('vault info path', result);
			const activePath = parseActiveVaultPath(result.stdout);
			if (!activePath) throw new Error('vault:// active vault path was empty');
			const resolved = path.resolve(activePath);
			cachedActiveVaultPath = { value: resolved, expiresAt: Date.now() + VAULT_META_TTL_MS };
			return resolved;
		}
		if (!ref.vault) throw new Error("vault:// URL requires a vault name or '_' for the active vault");
		const vaults = await this.#loadVaultDirectory(context);
		const root = vaults.get(ref.vault);
		if (!root) {
			const available = [...vaults.keys()].sort().join(', ') || 'none';
			throw new Error(`Unknown Obsidian vault: ${ref.vault}\nAvailable: ${available}`);
		}
		return path.resolve(root);
	}

	/** CLI vault= 前缀参数（命名库转发） */
	#vaultCliArg(ref: VaultReference): string[] {
		return ref.forwardVault && ref.vault ? [`vault=${ref.vault}`] : [];
	}

	/** 库列表（markdown 链接） */
	async #listVaults(parsed: Extract<ParsedVaultUrl, { kind: 'list-vaults' }>, context?: ResolveContext): Promise<InternalResource> {
		const vaults = await this.#loadVaultDirectory(context);
		const names = [...vaults.keys()].sort((a, b) => a.localeCompare(b));
		const listing = names.length === 0 ? '(none)' : names.map((name) => `- [${name}](vault://${encodeURIComponent(name)}/)`).join('\n');
		const content = `# Obsidian Vaults\n\n${names.length} vault${names.length === 1 ? '' : 's'} available:\n\n${listing}\n`;
		return { url: parsed.url, content, contentType: 'text/markdown', size: Buffer.byteLength(content, 'utf-8'), immutable: true };
	}

	/** 库信息（根路径 + CLI info + 条目计数；CLI info 走 TTL 缓存） */
	async #vaultInfo(parsed: Extract<ParsedVaultUrl, { kind: 'vault-info' }>, context?: ResolveContext): Promise<InternalResource> {
		const root = await this.#resolveVaultRoot(parsed.ref, context);
		const cacheKey = parsed.ref.active ? '_' : (parsed.ref.vault ?? '_');
		const cached = cachedVaultInfo.get(cacheKey);
		let cliInfo: string;
		if (cached && cached.expiresAt > Date.now()) {
			cliInfo = cached.value;
		} else {
			const result = await this.#spawn([...this.#vaultCliArg(parsed.ref), 'vault', 'info'], context);
			assertCliSuccess('vault info', result);
			cliInfo = result.stdout.trim();
			cachedVaultInfo.set(cacheKey, { value: cliInfo, expiresAt: Date.now() + VAULT_META_TTL_MS });
		}
		const counts = await countVaultEntries(root);
		const payload = { name: parsed.ref.display, rootPath: root, files: counts.files, folders: counts.folders, info: cliInfo };
		const content = `${JSON.stringify(payload, null, 2)}\n`;
		return {
			url: parsed.url,
			content,
			contentType: 'application/json',
			size: Buffer.byteLength(content, 'utf-8'),
			sourcePath: root,
			immutable: true,
		};
	}

	/** fs 目标解析（库根 + realpath 包裹校验） */
	async #resolveFsTarget(parsed: Extract<ParsedVaultUrl, { kind: 'fs-dir' | 'fs-file' }>, context?: ResolveContext): Promise<{ root: string; targetPath: string }> {
		const root = await this.#resolveVaultRoot(parsed.ref, context);
		const resolvedRoot = await fs.realpath(root);
		const targetPath = parsed.relativePath ? path.resolve(resolvedRoot, parsed.relativePath) : resolvedRoot;
		ensureWithinRoot(targetPath, resolvedRoot, 'vault', parsed.url);
		return { root: resolvedRoot, targetPath };
	}

	/** 目录列表（子条目产 vault:// 链接） */
	async #listDir(parsed: Extract<ParsedVaultUrl, { kind: 'fs-dir' }>, context?: ResolveContext): Promise<InternalResource> {
		const { root, targetPath } = await this.#resolveFsTarget(parsed, context);
		const realTargetPath = await fs.realpath(targetPath);
		ensureWithinRoot(realTargetPath, root, 'vault', parsed.url);
		const stat = await fs.stat(realTargetPath);
		if (!stat.isDirectory()) throw new Error(`vault:// URL must resolve to a directory: ${parsed.url}`);
		const entries = await fs.readdir(realTargetPath, { withFileTypes: true });
		entries.sort((a, b) => a.name.localeCompare(b.name));
		const baseRelative = parsed.relativePath ? `${parsed.relativePath}/` : '';
		const lines = entries.map((entry) => {
			const isDir = entry.isDirectory();
			return `- [${entry.name}${isDir ? '/' : ''}](${formatVaultPathForLink(parsed.ref, `${baseRelative}${entry.name}`, isDir)})`;
		});
		const titlePath = parsed.relativePath ? `/${parsed.relativePath}/` : '/';
		const content = `# Vault ${parsed.ref.display}${titlePath}\n\n${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}:\n\n${lines.length > 0 ? lines.join('\n') : '(empty)'}\n`;
		return {
			url: parsed.url,
			content,
			contentType: 'text/markdown',
			size: Buffer.byteLength(content, 'utf-8'),
			sourcePath: realTargetPath,
			immutable: true,
		};
	}

	/** 文件读取（目录目标回退列表） */
	async #readFileOrDir(parsed: Extract<ParsedVaultUrl, { kind: 'fs-file' }>, context?: ResolveContext): Promise<InternalResource> {
		const { root, targetPath } = await this.#resolveFsTarget(parsed, context);
		const realTargetPath = await containedRealPath(targetPath, root, 'vault', parsed.url);
		if (realTargetPath === undefined) throw new Error(`Vault file not found: ${parsed.url}`);
		const stat = await fs.stat(realTargetPath);
		if (stat.isDirectory()) {
			return await this.#listDir({ ...parsed, kind: 'fs-dir' }, context);
		}
		if (!stat.isFile()) throw new Error(`vault:// URL must resolve to a file or directory: ${parsed.url}`);
		const content = await fs.readFile(realTargetPath, 'utf8');
		return {
			url: parsed.url,
			content,
			contentType: contentTypeForPath(realTargetPath),
			size: Buffer.byteLength(content, 'utf-8'),
			sourcePath: realTargetPath,
		};
	}

	/** op 查询执行（CLI 参数组装 + 成功断言） */
	async #runCli(parsed: Extract<ParsedVaultUrl, { kind: 'file-op' | 'vault-op' }>, context?: ResolveContext): Promise<InternalResource> {
		const invocation = parsed.kind === 'file-op' ? buildFileOpArgs(parsed) : buildVaultOpArgs(parsed);
		const args = [...this.#vaultCliArg(parsed.ref), ...invocation.args];
		const result = await this.#spawn(args, context);
		assertCliSuccess(parsed.op, result);
		return {
			url: parsed.url,
			content: result.stdout,
			contentType: invocation.contentType,
			size: Buffer.byteLength(result.stdout, 'utf-8'),
			immutable: true,
		};
	}
}

/** 库条目计数（递归文件/目录） */
async function countVaultEntries(rootPath: string): Promise<{ files: number; folders: number }> {
	const pending = [rootPath];
	let files = 0;
	let folders = 0;
	while (pending.length > 0) {
		const dir = pending.pop();
		if (!dir) continue;
		let entries: Array<{ name: string; isDirectory(): boolean; isFile(): boolean }>;
		try {
			entries = await fs.readdir(dir, { withFileTypes: true });
		} catch {
			continue;
		}
		for (const entry of entries) {
			const entryPath = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				folders += 1;
				pending.push(entryPath);
			} else if (entry.isFile()) {
				files += 1;
			}
		}
	}
	return { files, folders };
}
