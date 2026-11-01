/**
 * local:// 协议 handler：会话级 scratch 空间（可写，sandbox 类别）。
 *
 * URL 形态：
 * - local://：根列表（递归文件清单）
 * - local://<path>：读根内文件/目录
 *
 * 写经 locate({create:true}) 交给 write 工具文件管道（spec.write.via=file）；
 * sandbox 类别使 plan 模式与 device-only 会话仍可写。根由稳定会话 id 派生
 * （线程迁移后仍找到同一目录）；Windows 长路径退临时短根防 MAX_PATH。
 * 无 GC 策略：scratch 跨会话留存，由宿主负责清理。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { LRUCache } from 'lru-cache';

import {
	buildDirectoryResource,
	containedRealPath,
	contentTypeForPath,
	ensureCreatableWithinRoot,
	ensureWithinRoot,
	validateRelativePath,
} from './ideUrlFsResourceCore';
import { parseInternalUrl } from './ideUrlParseCore';
import type {
	InternalResource,
	InternalUrl,
	LocateOptions,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
} from './ideUrlRouterTypes';
import { LOCAL_PROMPT_DOC } from './ideUrlPromptDocs';
import { AgentRegistryCore } from '../registry/agentRegistryCore';

/** Windows 根路径字符数阈值（超限退临时短根防 MAX_PATH） */
const WINDOWS_LOCAL_ROOT_MAX_CHARS = 180;

/** 文本嗅探字节数 */
const LOCAL_TEXT_SNIFF_BYTES = 8 * 1024;

/** 内部文本资源物化上限（超限指引走文件管道） */
const LOCAL_TEXT_RESOURCE_MAX_BYTES = 1024 * 1024;

/** 已知二进制/容器扩展名集合（这些扩展名不做文本物化） */
const BINARY_FILE_EXTENSIONS = new Set([
	'.7z', '.avi', '.bmp', '.bz2', '.db', '.doc', '.docx', '.gif', '.gz', '.ico',
	'.jpeg', '.jpg', '.m4v', '.mkv', '.mov', '.mp4', '.pdf', '.png', '.ppt', '.pptx',
	'.rar', '.sqlite', '.tgz', '.webm', '.webp', '.wmv', '.xls', '.xlsx', '.xz', '.zip',
]);

/** 写入指引注脚（文件资源 notes 携带） */
const LOCAL_WRITE_NOTE = 'Use write path local://<file> to persist large intermediate artifacts across turns.';

/**
 * local:// 根映射选项（yuna 版：会话 id + 工件目录 + 测试覆盖根）。
 *
 * 架构适配说明（项 7）：采用值式快照而非回调式（getArtifactsDir/getSessionId
 * 每次求值）——yuna 会话身份在轮次装配期即已确定（threadId + 工件目录随轮次
 * 上下文固定），无「求值时刻变化」场景，值式避免跨层持有会话回调，形状更简单。
 */
export interface IdeLocalProtocolOptions {
	/** 稳定会话 id（短根派生源；线程迁移后仍稳定） */
	sessionId: string;
	/** 工件目录（scratch 根首选父目录） */
	artifactsDir?: string;
	/** 显式根覆盖（测试注入） */
	overrideRoot?: string;
}

/**
 * 会话 id 消毒（文件系统安全子集）。
 * @param raw 原始 id
 * @returns 安全 id
 */
function safeSessionId(raw: string): string {
	const safe = raw.replace(/[^a-zA-Z0-9_.-]/g, '_');
	return safe && safe !== '.' && safe !== '..' ? safe : 'session';
}

/**
 * 临时短根（Windows 长路径或无工件目录时兜底）。
 * 根由稳定会话 id 派生而非工件路径，保证线程迁移后仍找到同一目录。
 * @param options 根选项
 * @returns 短根路径
 */
function shortLocalRoot(options: IdeLocalProtocolOptions): string {
	return path.join(os.tmpdir(), 'yuna-local', safeSessionId(options.sessionId));
}

/** 进程级根映射覆盖（SDK/无会话调用方注入；值式结构含 sessionId） */
let globalOverrideOptions: IdeLocalProtocolOptions | undefined;

/**
 * 安装进程级根映射覆盖（无会话路径场景：TUI 超链接解析、脚本求值等）。
 * 优先级低于调用方上下文注入（多会话宿主会话 pinning 正确性）。
 * @param options 根映射选项；undefined 清除
 */
export function setLocalRootOverride(options: IdeLocalProtocolOptions | undefined): void {
	globalOverrideOptions = options;
}

/** 清除进程级根映射覆盖（测试用） */
export function resetLocalRootOverrideForTests(): void {
	globalOverrideOptions = undefined;
}

/**
 * 解析 local:// 根映射选项（三级回退）：
 * 1. 调用方上下文注入（发起 read/router.resolve 的会话身份，多会话宿主正确性关键）
 * 2. 进程级覆盖（setLocalRootOverride 安装；无调用会话的路径使用）
 * 3. 进程级 agent 注册表首个 main 会话兜底（yuna 会话架构适配：注册表持有
 *    id 与工件目录，可派生完整选项）
 * 全缺时 undefined（调用方按 No session 报错或返回空）。
 * @param context 调用方上下文
 * @returns 根映射选项；无来源 undefined
 */
export function resolveLocalOptions(context?: ResolveContext): IdeLocalProtocolOptions | undefined {
	// info 第一级：上下文注入（调用会话 pinning）
	const fromContext = context?.localProtocolOptions;
	if (fromContext) return fromContext;
	// info 第二级：进程级覆盖（含 sessionId 的完整选项）
	if (globalOverrideOptions) return globalOverrideOptions;
	// info 第三级：注册表 main 会话兜底（仅认 main 类别与已登记工件目录）
	const main = AgentRegistryCore.global()
		.list()
		.find((ref) => ref.kind === 'main' && ref.artifactsDir);
	if (!main?.artifactsDir) return undefined;
	return { sessionId: main.id, artifactsDir: main.artifactsDir };
}

/**
 * 解析会话级 local:// 根；Windows 长路径在写入命中 MAX_PATH 前缩短。
 * 优先级：调用方 overrideRoot > artifactsDir/local > 临时短根。
 * （进程级覆盖的接入在 resolveLocalOptions 层完成，本函数只消费已解析选项。）
 * @param options 根选项
 * @param platform 目标平台（测试注入）
 * @returns 根绝对路径
 */
export function resolveLocalRoot(options: IdeLocalProtocolOptions, platform: NodeJS.Platform = process.platform): string {
	// info 测试显式覆盖根最高优先
	if (options.overrideRoot) return path.resolve(options.overrideRoot);
	if (options.artifactsDir) {
		const candidate = path.resolve(options.artifactsDir, 'local');
		// info Windows 长路径退短根
		if (platform === 'win32' && candidate.length >= WINDOWS_LOCAL_ROOT_MAX_CHARS) {
			return shortLocalRoot(options);
		}
		return candidate;
	}
	return shortLocalRoot(options);
}

/**
 * 会话换根时递归复制全部 local:// 工件到新根（plan 批准-执行/handoff 用）。
 * 根相同或源根缺失时无操作。
 * @param sourceRoot 源根
 * @param destinationRoot 目标根
 */
export async function copyLocalArtifacts(sourceRoot: string, destinationRoot: string): Promise<void> {
	if (sourceRoot === destinationRoot) return;
	let sourceStat: { isDirectory(): boolean };
	try {
		sourceStat = await fs.lstat(sourceRoot);
	} catch (error) {
		if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return;
		throw error;
	}
	if (!sourceStat.isDirectory()) return;
	await fs.mkdir(destinationRoot, { recursive: true });
	await copyLocalArtifactEntries(sourceRoot, destinationRoot);
}

/** 递归复制目录条目 */
async function copyLocalArtifactEntries(sourceDir: string, destinationDir: string): Promise<void> {
	const entries = await fs.readdir(sourceDir, { withFileTypes: true });
	for (const entry of entries) {
		const sourcePath = path.join(sourceDir, entry.name);
		const destinationPath = path.join(destinationDir, entry.name);
		if (entry.isDirectory()) {
			await fs.mkdir(destinationPath, { recursive: true });
			await copyLocalArtifactEntries(sourcePath, destinationPath);
			continue;
		}
		if (entry.isFile()) {
			await fs.mkdir(path.dirname(destinationPath), { recursive: true });
			await fs.copyFile(sourcePath, destinationPath);
		}
	}
}

/**
 * 会话切换（plan 批准-执行 / handoff 换根）时迁移 local:// 工件：
 * 按两侧根选项各自解析根后递归复制。源根缺失或两侧同根为无操作。
 * 本函数是会话服务层换根流程的稳定接线入口（plan 批准流程在其所在层调用）。
 * @param source 源会话根选项
 * @param destination 目标会话根选项
 */
export async function migrateLocalArtifactsForOptions(
	source: IdeLocalProtocolOptions,
	destination: IdeLocalProtocolOptions,
): Promise<void> {
	await copyLocalArtifacts(resolveLocalRoot(source), resolveLocalRoot(destination));
}

/** local:// 根内文件条目（picker/选择器消费形状） */
export interface LocalFileEntry {
	/** 根相对 POSIX 名（如 plans/x-plan.md） */
	name: string;
	/** local://<name> 稳定地址 */
	url: string;
	/** 根内绝对路径 */
	path: string;
	/** 字节大小 */
	size: number;
	/** 修改时间（毫秒） */
	mtimeMs: number;
}

/**
 * 会话根内全部常规文件，最新修改在前（同刻按名）；根缺失返回空。
 * 不走补全缓存——picker 场景需要写入即见的即时视图；遍历跳过 symlink，
 * 每个条目都是根内真实文件。
 * @param options 根选项
 * @returns 文件条目清单
 */
export async function listLocalFiles(options: IdeLocalProtocolOptions): Promise<LocalFileEntry[]> {
	const root = path.resolve(resolveLocalRoot(options));
	let names: string[];
	try {
		names = await listFilesRecursively(root);
	} catch (error) {
		if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return [];
		throw error;
	}
	const entries = await Promise.all(
		names.map(async (name): Promise<LocalFileEntry | null> => {
			const filePath = path.join(root, name);
			try {
				const stat = await fs.stat(filePath);
				return { name, url: `local://${name}`, path: filePath, size: stat.size, mtimeMs: stat.mtimeMs };
			} catch (error) {
				if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
				throw error;
			}
		}),
	);
	return entries
		.filter((entry): entry is LocalFileEntry => entry !== null)
		.sort((a, b) => b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name));
}

/** imageQuestion scheme 判定（读路径注入路由器 spec 查询，避免本模块反向依赖路由器） */
export type ImageQuestionSchemePredicate = (scheme: string) => boolean;

/** 层级 scheme 提取（仅剥 scheme:// 前缀，不做完整 URL 解析） */
const SCHEME_PREFIX_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//;

/**
 * 剥离 `?q=<问题>`（视觉模型问答）：仅对声明 imageQuestion 的 scheme
 * （local://、attachment://）与普通文件路径生效；其余 URL 的 query 字符串
 * 属 URL 自身语义，原样保留。读路径在分流前调用本函数完成消费链接线。
 * @param input 读目标（URL 或文件路径）
 * @param isImageQuestionScheme scheme 是否声明 imageQuestion 能力
 * @returns 剥离结果（path 恒在；question 仅在存在 q 参数时给出）
 */
export function splitImageQuestionTarget(
	input: string,
	isImageQuestionScheme: ImageQuestionSchemePredicate,
): { path: string; question?: string } {
	// info 带 scheme 的 URL：未声明 imageQuestion 的 scheme 原样保留 query
	if (input.includes('://')) {
		const scheme = SCHEME_PREFIX_RE.exec(input)?.[1]?.toLowerCase();
		if (!scheme || !isImageQuestionScheme(scheme)) return { path: input };
	}
	const queryIndex = input.indexOf('?');
	if (queryIndex === -1) return { path: input };
	const question = new URLSearchParams(input.slice(queryIndex + 1)).get('q') ?? undefined;
	return question ? { path: input.slice(0, queryIndex), question } : { path: input };
}

/**
 * 无视觉模型可直读图片时的问法指引文案（读路径在图片字节不可内联时附带，
 * 引导模型改用 ?q= 视觉问答通道）。
 * @param displayPath 面向模型展示的目标地址（URL 或相对路径）
 * @returns 指引文案
 */
export function formatImageQuestionGuidance(displayPath: string): string {
	return `To analyze the image, read \`${displayPath}?q=<question>\` to have the question answered by a vision model.`;
}

/**
 * eval/脚本辅助根映射：scheme → 磁盘根（脚本里 write('local://x.md') 落点
 * 与后续 read local://x.md 解析一致；避免字面 local:/ 目录）。
 * @param options 根选项
 * @returns scheme → 根映射
 */
export function buildEvalUrlRoots(options: IdeLocalProtocolOptions): Record<string, string> {
	return { local: resolveLocalRoot(options) };
}

/** local:// 权威段提取正则（从 rawHref 直取，保真 `a@b`/`a:1` 等 WHATWG 会拆分的名字） */
const LOCAL_AUTHORITY_RE = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/i;

/**
 * 从 URL 提取 local:// 相对路径（host 为首段；遍历与编码校验）。
 * 权威优先从 rawHref 直取（rawHost 已解码，二次解码会损坏含 % 的名字；
 * WHATWG hostname 会丢 user@/:port），随后与 path 合并解码。
 * @param url 已解析 URL
 * @returns 相对路径；根 URL 返回空串
 */
function extractRelativePath(url: InternalUrl): string {
	// info 权威保真：rawHref 原始字节直取
	const host = url.rawHref?.match(LOCAL_AUTHORITY_RE)?.[1] ?? url.rawHost ?? '';
	const pathname = url.rawPathname ?? url.pathname;
	const combined = host
		? pathname && pathname !== '/'
			? `${host}${pathname}`
			: host
		: pathname && pathname !== '/'
			? pathname.slice(1)
			: '';
	if (!combined) return '';
	let decoded: string;
	try {
		decoded = decodeURIComponent(combined.replaceAll('\\', '/'));
	} catch {
		throw new Error(`Invalid URL encoding in local:// path: ${url.href}`);
	}
	validateRelativePath(decoded, 'local');
	return decoded;
}

/**
 * local:// URL 解析为活动会话根下磁盘路径。
 * @param input URL 或原始串
 * @param options 根选项
 * @param platform 目标平台
 * @returns 磁盘路径（根 URL 返回根）
 */
export function resolveLocalUrlToPath(
	input: string | InternalUrl,
	options: IdeLocalProtocolOptions,
	platform: NodeJS.Platform = process.platform,
): string {
	const url = typeof input === 'string' ? parseInternalUrl(input) : input;
	const localRoot = path.resolve(resolveLocalRoot(options, platform));
	const relativePath = extractRelativePath(url);
	if (!relativePath) return localRoot;
	const resolved = path.resolve(localRoot, relativePath);
	ensureWithinRoot(resolved, localRoot, 'local', url.href);
	return resolved;
}

/** 从上下文解析根选项（三级回退全缺时报错——会话绑定资源） */
function requireOptions(context?: ResolveContext): IdeLocalProtocolOptions {
	const options = resolveLocalOptions(context);
	if (!options) {
		throw new Error('No session - local:// unavailable');
	}
	return options;
}

/** 递归列文件（目录并发读取，最终排序固定顺序） */
async function listFilesRecursively(rootPath: string): Promise<string[]> {
	const files: string[] = [];
	const walk = async (relativeDir: string): Promise<void> => {
		const entries = await fs.readdir(path.join(rootPath, relativeDir), { withFileTypes: true });
		const subdirs: Array<Promise<void>> = [];
		for (const entry of entries) {
			const entryPath = path.join(relativeDir, entry.name);
			if (entry.isDirectory()) {
				subdirs.push(walk(entryPath));
			} else if (entry.isFile()) {
				files.push(entryPath.replaceAll(path.sep, '/'));
			}
		}
		await Promise.all(subdirs);
	};
	await walk('');
	return files.sort((a, b) => a.localeCompare(b));
}

/**
 * 构建根列表资源（条目经 listLocalFiles 取同一清单真源，最新修改在前）。
 * @param url 已解析 URL
 * @param options 根选项（listLocalFiles 数据源）
 * @param localRoot 根路径（Root 行展示）
 * @returns 列表资源
 */
async function buildListing(
	url: InternalUrl,
	options: IdeLocalProtocolOptions,
	localRoot: string,
): Promise<InternalResource> {
	const entries = await listLocalFiles(options);
	const listing =
		entries.length === 0 ? '(empty)' : entries.map((entry) => `- [${entry.name}](local://${entry.name})`).join('\n');
	const content =
		`# Local\n\n` +
		`会话级 scratch 空间：大型中间数据、子代理交接与可复用规划工件。\n\n` +
		`Root: ${localRoot}\n\n` +
		`${entries.length} file${entries.length === 1 ? '' : 's'} available:\n\n` +
		`${listing}\n`;
	return {
		url: url.href,
		content,
		contentType: 'text/markdown',
		size: Buffer.byteLength(content, 'utf-8'),
		sourcePath: localRoot,
	};
}

/** 读文件前缀字节（嗅探用） */
async function readFilePrefix(filePath: string, maxBytes: number): Promise<Uint8Array> {
	if (maxBytes <= 0) return new Uint8Array();
	const handle = await fs.open(filePath, 'r');
	try {
		const buffer = Buffer.allocUnsafe(maxBytes);
		const { bytesRead } = await handle.read(buffer, 0, maxBytes, 0);
		return buffer.subarray(0, bytesRead);
	} finally {
		await handle.close();
	}
}

/** UTF-8 文本嗅探（含 NUL 拒绝） */
function isUtf8Text(bytes: Uint8Array): boolean {
	if (bytes.includes(0)) return false;
	try {
		new TextDecoder('utf-8', { fatal: true }).decode(bytes);
		return true;
	} catch {
		return false;
	}
}

/** 字节大小格式化 */
function formatByteSize(size: number): string {
	if (size < 1024) return `${size} B`;
	if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
	return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/** 非文本文件指引资源 */
function buildNonTextLocalResource(url: InternalUrl, filePath: string, size: number, reason: string): InternalResource {
	const content = `[Cannot read binary local:// file '${url.href}' (${formatByteSize(size)}): ${reason}. This resource is not text. Use a metadata/key-frame/video-specific workflow instead.]`;
	return {
		url: url.href,
		content,
		contentType: 'text/plain',
		size: Buffer.byteLength(content, 'utf-8'),
		sourcePath: filePath,
		notes: [LOCAL_WRITE_NOTE],
	};
}

/** 超大文本指引资源 */
function buildLargeLocalTextResource(url: InternalUrl, filePath: string, size: number): InternalResource {
	const content = `[Cannot materialize local:// file '${url.href}' as an internal text resource (${formatByteSize(size)} exceeds ${formatByteSize(LOCAL_TEXT_RESOURCE_MAX_BYTES)}). Use the read tool's filesystem path handling or a line selector so content is streamed with file-size safeguards.]`;
	return {
		url: url.href,
		content,
		contentType: 'text/plain',
		size: Buffer.byteLength(content, 'utf-8'),
		sourcePath: filePath,
		notes: [LOCAL_WRITE_NOTE],
	};
}

/** 文件资源构建（扩展名/UTF-8/大小三道闸） */
async function buildFileResource(url: InternalUrl, filePath: string, size: number): Promise<InternalResource> {
	if (BINARY_FILE_EXTENSIONS.has(path.extname(filePath).toLowerCase())) {
		return buildNonTextLocalResource(url, filePath, size, 'extension is a known binary/container type');
	}
	const sniffBytes = await readFilePrefix(filePath, Math.min(size, LOCAL_TEXT_SNIFF_BYTES));
	if (!isUtf8Text(sniffBytes)) {
		return buildNonTextLocalResource(url, filePath, size, 'content is not valid UTF-8 text');
	}
	if (size > LOCAL_TEXT_RESOURCE_MAX_BYTES) {
		return buildLargeLocalTextResource(url, filePath, size);
	}
	const content = await fs.readFile(filePath, 'utf8');
	return {
		url: url.href,
		content,
		contentType: contentTypeForPath(filePath),
		size: Buffer.byteLength(content, 'utf-8'),
		sourcePath: filePath,
		notes: [LOCAL_WRITE_NOTE],
	};
}

/**
 * 解析 local:// URL 到磁盘目标（根/目录/文件；realpath + 包裹校验防 symlink 逃逸）。
 * @param url 已解析 URL
 * @param options 根选项
 * @returns 解析目标
 */
async function resolveLocalTarget(
	url: InternalUrl,
	options: IdeLocalProtocolOptions,
): Promise<
	| { kind: 'listing'; root: string }
	| { kind: 'directory'; path: string }
	| { kind: 'file'; path: string; size: number }
> {
	const localRoot = path.resolve(resolveLocalRoot(options));
	await fs.mkdir(localRoot, { recursive: true });
	let resolvedRoot: string;
	try {
		resolvedRoot = await fs.realpath(localRoot);
	} catch (error) {
		if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
			throw new Error('Unable to initialize local:// root');
		}
		throw error;
	}
	const relativePath = extractRelativePath(url);
	const targetPath = relativePath ? path.resolve(resolvedRoot, relativePath) : resolvedRoot;
	ensureWithinRoot(targetPath, resolvedRoot, 'local', url.href);
	if (targetPath === resolvedRoot) {
		return { kind: 'listing', root: resolvedRoot };
	}
	const realTargetPath = await containedRealPath(targetPath, resolvedRoot, 'local', url.href);
	if (realTargetPath === undefined) {
		throw new Error(`Local file not found: ${url.href}`);
	}
	const stat = await fs.stat(realTargetPath);
	if (stat.isDirectory()) {
		return { kind: 'directory', path: realTargetPath };
	}
	if (!stat.isFile()) {
		throw new Error(`local:// URL must resolve to a file or directory: ${url.href}`);
	}
	return { kind: 'file', path: realTargetPath, size: stat.size };
}

/**
 * 定位 local:// URL（不创建任何东西）。create 时在「创建必然留在根内」
 * 校验通过后返回词法路径（写落点与 resolveLocalUrlToPath 一致）。
 * @param url 已解析 URL
 * @param options 根选项
 * @param create 是否按写目标定位
 * @returns 路径；未命中 null
 */
async function locateLocalTarget(
	url: InternalUrl,
	options: IdeLocalProtocolOptions,
	create: boolean,
): Promise<string | null> {
	const localRoot = path.resolve(resolveLocalRoot(options));
	const relativePath = extractRelativePath(url);
	const targetPath = relativePath ? path.resolve(localRoot, relativePath) : localRoot;
	ensureWithinRoot(targetPath, localRoot, 'local', url.href);
	let realRoot: string;
	try {
		realRoot = await fs.realpath(localRoot);
	} catch (error) {
		if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error;
		if (!create) return null;
		// info 根缺失：除根自身为悬空 symlink 外无逃逸通道
		await ensureCreatableWithinRoot(targetPath, localRoot, 'local', url.href);
		return targetPath;
	}
	const underRealRoot = relativePath ? path.resolve(realRoot, relativePath) : realRoot;
	if (create) {
		await ensureCreatableWithinRoot(underRealRoot, realRoot, 'local', url.href);
		return targetPath;
	}
	return (await containedRealPath(underRealRoot, realRoot, 'local', url.href)) ?? null;
}

/**
 * 补全列表缓存（键=根；LRU 上限 16 防多会话根挤爆内存，TTL 内复用避免每次键入重走目录树）。
 */
const completionListings = new LRUCache<string, Promise<string[]>>({ max: 16, ttl: 2000 });

/**
 * 带缓存的根内文件列举（补全用；TTL 内复用，失败即清缓存）。
 * @param localRoot 根路径
 * @returns 文件列表
 */
function listCompletionFiles(localRoot: string): Promise<string[]> {
	const cached = completionListings.get(localRoot);
	if (cached) return cached;
	const files = listFilesRecursively(localRoot);
	completionListings.set(localRoot, files);
	files.catch(() => completionListings.delete(localRoot));
	return files;
}

/**
 * local:// 协议 handler。
 */
export class IdeLocalUrlHandler implements ProtocolHandler {
	readonly scheme = 'local';
	/** 会话 scratch：写经文件管道（locate create），审批按 read 档（sandbox 免审意图）；
	 *  imageQuestion 声明由读路径经 splitImageQuestionTarget 剥 `?q=` 消费（视觉问答） */
	readonly spec: SchemeSpec = {
		backing: 'file',
		selectors: 'lines',
		immutable: false,
		pathAuthority: true,
		linkable: true,
		imageQuestion: true,
		singleSlashAlias: true,
		write: { via: 'file', payload: 'text', scope: 'sandbox', tier: () => 'read' },
	};

	/** 文档面：恒广告（会话 scratch 恒可用） */
	promptDoc(): string | undefined {
		return LOCAL_PROMPT_DOC;
	}

	/**
	 * 解析 local:// 资源（根列表/目录列表/文件内容）。
	 * @param url 已解析 URL
	 * @param context 调用方上下文（localProtocolOptions 必需）
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		const options = requireOptions(context);
		const resolved = await resolveLocalTarget(url, options);
		if (resolved.kind === 'listing') {
			return buildListing(url, options, resolved.root);
		}
		if (resolved.kind === 'directory') {
			return buildDirectoryResource(url.href, resolved.path, [LOCAL_WRITE_NOTE]);
		}
		return buildFileResource(url, resolved.path, resolved.size);
	}

	/**
	 * 定位磁盘路径（create 语义见 locateLocalTarget）。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @param options 定位选项
	 * @returns 路径；未命中 null
	 */
	async locate(url: InternalUrl, context?: ResolveContext, options?: LocateOptions): Promise<string | null> {
		return locateLocalTarget(url, requireOptions(context), options?.create === true);
	}

	/**
	 * 同步定位（渲染层 linkable）；不可解析时 undefined。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @returns 路径；不可解析 undefined
	 */
	locateSync(url: InternalUrl, context?: ResolveContext): string | undefined {
		let options: IdeLocalProtocolOptions;
		try {
			options = requireOptions(context);
		} catch {
			return undefined;
		}
		try {
			return resolveLocalUrlToPath(url, options);
		} catch {
			return undefined;
		}
	}

	/**
	 * 根内文件补全候选。
	 * @param _query 未用查询
	 * @param context 调用方上下文
	 * @returns 候选列表
	 */
	async complete(_query?: string, context?: ResolveContext): Promise<Array<{ value: string }>> {
		let options: IdeLocalProtocolOptions;
		try {
			options = requireOptions(context);
		} catch {
			return [];
		}
		const localRoot = path.resolve(resolveLocalRoot(options));
		try {
			const files = await listCompletionFiles(localRoot);
			return files.map((value) => ({ value }));
		} catch (error) {
			if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return [];
			throw error;
		}
	}
}
