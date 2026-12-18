/**
 * skill:// 协议 handler：技能名 → SKILL.md 或技能目录内相对路径。
 *
 * URL 形态：
 * - skill://<name>：读 SKILL.md
 * - skill://<name>/<path>：读技能基目录内相对路径
 * - skill://<ns>/<name>[/<path>]：命名空间化技能（host+首段拼名）
 * - 未知名兜底：MCP 广播资源（5 秒总预算）
 *
 * 技能清单来自调用方上下文（ResolveContext.skills，装配侧注入）；
 * 无上下文时回退进程级注册（装配侧 syncProcessSkills 维护）。
 * 陈旧检测 + 重发现链路见 ideSkillRediscovery（宿主持有清单 = 每轮快照）。
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import {
	buildDirectoryResource,
	contentTypeForPath,
	ensureCreatableWithinRoot,
	containedRealPath,
	UrlContainmentError,
	validateRelativePath,
} from './ideUrlFsResourceCore';
import {
	findStaleSkillStandIn,
	getSkillRediscoveryCapabilities,
	getSkillRediscoveryHook,
	isMissingFile,
	isSkillSuperseded,
	rediscoverSkills,
	rediscoverSkillsForUnknownName,
	type SkillRediscoveryHost,
} from './ideSkillRediscovery';
import { getMcpResourceProvider, McpResourceNotFoundError, type McpResourceReader } from './ideMcpUrlCore';
import type {
	InternalResource,
	InternalUrl,
	LocateOptions,
	ProtocolHandler,
	ResolveContext,
	SchemeHost,
	SchemeSpec,
	UrlSkillMeta,
} from './ideUrlRouterTypes';
import { SKILL_PROMPT_DOC } from './ideUrlPromptDocs';

/** 未知名错误（唯一可被 MCP 兜底填补的 miss） */
class UnknownSkillError extends Error {}

/**
 * 未知名 skill:// 等待 MCP 广播的最长毫秒（含延迟启动）：
 * 足够健康握手完成，又不至于让挂死 server 占住对拼写错误技能名的一次读。
 */
const UNKNOWN_SKILL_MCP_WAIT_MS = 5_000;

/** 进程级技能注册（装配侧经 setProcessSkills 注入；上下文缺省时兜底） */
let processSkills: readonly UrlSkillMeta[] = [];

/**
 * 注入进程级技能清单（装配侧每轮装配时调用）。
 * @param skills 技能元数据列表
 */
export function setProcessSkills(skills: readonly UrlSkillMeta[]): void {
	processSkills = skills;
}

/**
 * 读取进程级技能清单。
 * @returns 技能元数据列表
 */
export function getProcessSkills(): readonly UrlSkillMeta[] {
	return processSkills;
}

/**
 * 注入 MCP 资源读取器（解除对 McpClientRuntime 的静态依赖；测试注入 mock）。
 */
let mcpReader: McpResourceReader | undefined;

/**
 * skill:// SKILL.md 读取使用统计钩子（装配侧注入；fire-and-forget）。
 * 命中技能自主读取正文（read skill://<name>）时回调，写入 uses_count 统计。
 */
let skillReadUsageHook: ((skill: UrlSkillMeta) => void) | undefined;

/**
 * 注入 SKILL.md 读取使用统计钩子。
 * @param hook 回调实现（缺省 undefined 关闭打点）
 */
export function setSkillReadUsageHook(hook: ((skill: UrlSkillMeta) => void) | undefined): void {
	skillReadUsageHook = hook;
}

/**
 * 触发 SKILL.md 读取使用统计（钩子缺失或回调异常静默，统计不阻塞读取主流程）。
 * @param skill 命中的技能元数据
 */
function notifySkillReadUsage(skill: UrlSkillMeta): void {
	try {
		skillReadUsageHook?.(skill);
	} catch {
		/* 统计失败静默（不阻塞读取） */
	}
}

/**
 * 设置 MCP 资源读取器。
 * @param reader 读取器实现
 */
export function setSkillMcpReader(reader: McpResourceReader | undefined): void {
	mcpReader = reader;
}

/** 判断错误是否为 ENOENT（目标缺失） */
function isEnoent(error: unknown): boolean {
	return (error as NodeJS.ErrnoException)?.code === 'ENOENT';
}

/** skill:// URL 的目标路径与持有它的技能 */
interface SkillTarget {
	skill: UrlSkillMeta;
	path: string;
}

/** skill:// URL 命名的技能与 URL 内路径 */
interface UrlSkill {
	skill: UrlSkillMeta;
	urlPath: string;
}

/**
 * 在技能清单中查找 URL 命名的技能。
 * 命名空间化技能（<plugin>/<name>）横跨 host 与首段路径：技能名不含 /，
 * 精确匹配无歧义且优先于「与命名空间同名的裸技能」路径解读。
 * @param url 已解析 URL
 * @param skills 技能清单
 * @returns 命中技能与 URL 内路径；未知名抛 UnknownSkillError（可被 MCP 兜底）
 */
function findUrlSkill(url: InternalUrl, skills: readonly UrlSkillMeta[]): UrlSkill {
	const skillName = url.rawHost || url.hostname;
	if (!skillName) {
		throw new Error('skill:// URL requires a skill name: skill://<name>');
	}

	let urlPath = url.rawPathname ?? url.pathname;
	let skill: UrlSkillMeta | undefined;
	if (urlPath.length > 1) {
		const slash = urlPath.indexOf('/', 1);
		const namespaced = `${skillName}/${decodeURIComponent(slash === -1 ? urlPath.slice(1) : urlPath.slice(1, slash))}`;
		skill = skills.find((candidate) => candidate.name === namespaced);
		if (skill) urlPath = slash === -1 ? '' : urlPath.slice(slash);
	}
	skill ??= skills.find((candidate) => candidate.name === skillName);
	if (!skill) {
		const available = skills.map((candidate) => candidate.name);
		const availableStr = available.length > 0 ? available.join(', ') : 'none';
		throw new UnknownSkillError(`Unknown skill: ${skillName}\nAvailable: ${availableStr}`);
	}
	return { skill, urlPath };
}

/**
 * findUrlSkill 的可缺省形态：未知名返回 undefined，其余错误原样上抛。
 * @param url 已解析 URL
 * @param skills 技能清单
 * @returns 命中技能与 URL 内路径；未知名 undefined
 */
function findKnownUrlSkill(url: InternalUrl, skills: readonly UrlSkillMeta[]): UrlSkill | undefined {
	try {
		return findUrlSkill(url, skills);
	} catch (error) {
		if (error instanceof UnknownSkillError) return undefined;
		throw error;
	}
}

/**
 * 在上下文清单、宿主持有清单与未知名重发现结果中查找 URL 命名的技能：
 * 持有清单命中更精确的命名空间技能时优先（新发现的 <ns>/<name> 优先于裸名）；
 * 清单都没有该名时触发重发现（技能在会话启动后新建/安装的场景），
 * 重发现仍无该名才抛 Unknown skill（可继续走 MCP 兜底）。
 * @param url 已解析 URL
 * @param skills 上下文清单
 * @param host 重发现宿主
 * @returns 命中技能与 URL 内路径
 */
async function findUrlSkillAnew(
	url: InternalUrl,
	skills: readonly UrlSkillMeta[],
	host: SkillRediscoveryHost,
): Promise<UrlSkill> {
	const captured = findKnownUrlSkill(url, skills);
	const current = host.skills !== skills ? findKnownUrlSkill(url, host.skills) : undefined;
	if (current && (!captured || current.urlPath.length < captured.urlPath.length)) return current;
	if (captured) return captured;
	return findUrlSkill(url, await rediscoverSkillsForUnknownName(host));
}

/**
 * 解析 skill:// URL 在技能内指向的磁盘路径（遍历与包裹校验后）。
 * 裸 URL 指向指令文件（directory 时基目录）；带路径在基目录内相对解析。
 * 包裹校验：插件技能（containRoot）恒校验——目标必须规范落在插件包根内；
 * 本地技能根仅在 contain 时校验（containSkillPaths 选项：搜索/写目标
 * 需要本地路径时防 symlink 逃出技能根）。
 * @param url 已解析 URL
 * @param named 技能与 URL 内路径
 * @param directory 裸 URL 是否定位目录形态
 * @param create 写目标校验开关（locate create 路径传 true；读路径 false）
 * @param contain 本地技能根是否也做包裹校验
 * @returns 技能目标（词法或真实路径）
 */
async function skillTargetPath(
	url: InternalUrl,
	{ skill, urlPath }: UrlSkill,
	directory: boolean,
	create = false,
	contain = false,
): Promise<SkillTarget> {
	const baseDir = skill.baseDir;
	const filePath = skill.filePath;
	if (!baseDir || !filePath) {
		throw new Error(`skill has no disk location: ${url.href}`);
	}
	let resolvedPath: string;
	if (!urlPath || urlPath === '/') {
		resolvedPath = path.resolve(directory ? baseDir : filePath);
	} else {
		let relativePath: string;
		try {
			relativePath = decodeURIComponent(urlPath.slice(1));
		} catch {
			throw new Error(`Invalid URL encoding in skill:// path: ${url.href}`);
		}
		validateRelativePath(relativePath, 'skill');
		resolvedPath = path.resolve(baseDir, relativePath);
		const resolvedBaseDir = path.resolve(baseDir);
		if (!resolvedPath.startsWith(resolvedBaseDir + path.sep) && resolvedPath !== resolvedBaseDir) {
			throw new UrlContainmentError(`skill:// path escapes skill base dir (Path traversal is not allowed): ${url.href}`);
		}
	}

	if (!skill.containRoot && !contain) return { skill, path: resolvedPath };
	// info 包裹根先 realpath（共享校验要求真实根；失败即拒绝，fail-closed，不回退词法根）
	const containRoot = await fs.realpath(skill.containRoot ?? baseDir);
	// info 本地技能根自身可为 symlink：把词法子路径重基到真实根上再走共享校验
	const containmentPath = skill.containRoot
		? resolvedPath
		: path.resolve(containRoot, path.relative(path.resolve(baseDir), resolvedPath));
	const escape = `skill:// path resolves outside the ${skill.containRoot ? 'plugin' : 'skill'} root: ${url.href}`;
	// info 包裹逃逸必须上抛（读路径同样拒绝），仅「目标不存在」走 create/词法回退
	const contained = await containedRealPath(containmentPath, containRoot, 'skill', url.href);
	if (contained !== undefined) return { skill, path: contained };
	if (create) {
		try {
			await ensureCreatableWithinRoot(containmentPath, containRoot, 'skill', url.href);
		} catch (error) {
			// info 插件/技能根视角的逃逸改写为统一措辞（与读路径一致）
			throw error instanceof UrlContainmentError ? new UrlContainmentError(escape) : error;
		}
	}
	return { skill, path: resolvedPath };
}

/**
 * 统计路径状态；不存在返回 null（不抛）。
 * @param filePath 目标路径
 * @returns 状态；ENOENT null
 */
async function statIfExists(filePath: string): Promise<Awaited<ReturnType<typeof fs.stat>> | null> {
	try {
		return await fs.stat(filePath);
	} catch (error) {
		if (isEnoent(error)) return null;
		throw error;
	}
}

/**
 * 构建重发现宿主：宿主持有清单 = 进程快照（每轮 syncProcessSkills 刷新，
 * 即宿主真源；快照为空时退回调用方清单作固定清单）；
 * 重同步回调经 setSkillRediscoveryHook 注入（装配侧接线），缺省固定清单语义；
 * 重指回写 / 缓存清理 / 全量发现兜底经 setSkillRediscoveryCapabilities 注入。
 * @param skills 本次解析使用的技能清单
 * @returns 重发现宿主
 */
function contextRediscoveryHost(skills: readonly UrlSkillMeta[]): SkillRediscoveryHost {
	const snapshot = getProcessSkills();
	return {
		skills: snapshot.length > 0 ? snapshot : skills,
		refreshSkills: getSkillRediscoveryHook(),
		...getSkillRediscoveryCapabilities(),
	};
}

/** 已定位的 skill:// 目标；stats 为 null 表示目标不存在或内联技能 */
interface LocatedSkillTarget {
	path: string;
	stats: Awaited<ReturnType<typeof fs.stat>> | null;
	/** 持有目标的技能元数据（SKILL.md 读取打点依据） */
	skill: UrlSkillMeta;
	/** 内联技能正文（无磁盘目录的 content-only 技能直接返回该内容） */
	inlineContent?: string;
}

/** 是否为无磁盘目录的内联正文技能 */
function isInlineSkill(skill: UrlSkillMeta): boolean {
	return !skill.filePath && !skill.baseDir && typeof skill.inlineContent === 'string';
}

/**
 * 目标是否必须重新解析：目标缺失且其技能自身文件也缺失，
 * 或可重同步宿主的新鲜清单已把该技能改址（isSkillSuperseded）。
 * @param target 已定位目标
 * @param stats 目标状态
 * @param host 重发现宿主
 * @returns 陈旧 true
 */
async function isStaleTarget(
	target: SkillTarget,
	stats: Awaited<ReturnType<typeof fs.stat>> | null,
	host: SkillRediscoveryHost,
): Promise<boolean> {
	// info 技能本体缺失（仅 ENOENT 判缺；EACCES/EIO 不下结论）即陈旧
	if (!stats && target.skill.filePath && (await isMissingFile(target.skill.filePath))) return true;
	return isSkillSuperseded(target.skill, host);
}

/**
 * skillTargetPath 的定位链：技能清单陈旧（文件缺失 / 注册表改址）时，
 * 先从宿主持有清单找替身（上下文清单为旧拷贝的场景：复制的工具会话、
 * 重发现前开始的读取），仍陈旧再经重发现一轮找替身；
 * 重发现也无替身时抛普通 Unknown skill（非 UnknownSkillError——
 * 升级丢弃的技能不得被 MCP 兜底或二次查表用碰撞技能冒名）。
 * @param url 已解析 URL
 * @param context 调用方上下文
 * @param directory 裸 URL 是否定位目录形态
 * @param create 写目标校验开关
 * @param contain 本地技能根包裹校验开关
 * @returns 定位目标与状态
 */
async function locateSkillTarget(
	url: InternalUrl,
	context: ResolveContext | undefined,
	directory: boolean,
	create = false,
	contain = false,
): Promise<LocatedSkillTarget> {
	const skills = context?.skills ?? getProcessSkills();
	const host = contextRediscoveryHost(skills);
	const named = await findUrlSkillAnew(url, skills, host);
	// info 内联正文技能无磁盘目录：裸 skill://<name> 直接读取正文，子路径不可用
	if (isInlineSkill(named.skill)) {
		if (named.urlPath && named.urlPath !== '/') {
			throw new Error(`skill:// resource is unavailable for inline skill: ${url.href}`);
		}
		return {
			path: '',
			stats: null,
			skill: named.skill,
			inlineContent: named.skill.inlineContent,
		};
	}
	let target = await skillTargetPath(url, named, directory, create, contain);
	let stats = await statIfExists(target.path);
	if (await isStaleTarget(target, stats, host)) {
		const held = host.skills !== skills ? findStaleSkillStandIn(named.skill, host.skills) : undefined;
		if (held) {
			const heldTarget = await skillTargetPath(url, { skill: held, urlPath: named.urlPath }, directory, create, contain);
			const heldStats = await statIfExists(heldTarget.path);
			if (!(await isStaleTarget(heldTarget, heldStats, host)))
				return { path: heldTarget.path, stats: heldStats, skill: held };
		}
		const rediscovered = findStaleSkillStandIn(named.skill, await rediscoverSkills(host));
		if (!rediscovered) throw new Error(`Unknown skill: ${named.skill.name}`);
		target = await skillTargetPath(url, { skill: rediscovered, urlPath: named.urlPath }, directory, create, contain);
		stats = await statIfExists(target.path);
	}
	return { path: target.path, stats, skill: target.skill };
}

/**
 * 读取已定位目标；目标不存在抛 File not found（悬空 symlink 的读取诊断）。
 * @param url 已解析 URL
 * @param target 已定位目标
 * @returns 资源
 */
async function readSkillTarget(url: InternalUrl, target: LocatedSkillTarget): Promise<InternalResource> {
	if (target.inlineContent !== undefined) {
		notifySkillReadUsage(target.skill);
		return {
			url: url.href,
			content: target.inlineContent,
			contentType: contentTypeForPath('SKILL.md'),
			size: Buffer.byteLength(target.inlineContent, 'utf-8'),
			notes: [],
		};
	}
	const { path: targetPath, stats } = target;
	if (!stats) throw new Error(`File not found: ${targetPath}`);

	if (stats.isDirectory()) {
		return buildDirectoryResource(url.href, targetPath);
	}
	if (!stats.isFile()) {
		throw new Error(`skill:// URL must resolve to a file or directory: ${url.href}`);
	}

	const content = await fs.readFile(targetPath, 'utf8');
	// info 自主读取正文打点：成功返回 SKILL.md 内容（locate+read 全通）时记一次使用；
	// info 带路径资源（ref.md 等）不计数（正文使用统计口径）
	if (
		target.skill.filePath &&
		path.resolve(targetPath) === path.resolve(target.skill.filePath)
	) {
		notifySkillReadUsage(target.skill);
	}
	return {
		url: url.href,
		content,
		contentType: contentTypeForPath(targetPath),
		size: Buffer.byteLength(content, 'utf-8'),
		sourcePath: targetPath,
		notes: [],
	};
}

/**
 * skill:// 协议 handler。
 */
export class IdeSkillUrlHandler implements ProtocolHandler {
	readonly scheme = 'skill';
	readonly spec: SchemeSpec = {
		backing: 'file',
		selectors: 'lines',
		immutable: true,
		unbounded: true,
		linkable: true,
	};

	/** 文档面：仅在技能可经工具读取时广告（无可用技能时不广告） */
	promptDoc(host: SchemeHost): string | undefined {
		return host.skillUriAccess ? SKILL_PROMPT_DOC : undefined;
	}

	/**
	 * 解析技能资源。未知名回退 MCP 资源（5 秒总预算）：类型化
	 * McpResourceNotFoundError 表示 server 确认未广播该 URI（保持原 Unknown skill
	 * 诊断，本地技能恒优先）；其余为 MCP 传输/server 故障，连同 Unknown skill
	 * 判定一并外露真实故障原因，模型据此区分「名字拼错」与「server 不可用」。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		let target: LocatedSkillTarget;
		try {
			target = await locateSkillTarget(url, context, false, false, false);
		} catch (error) {
			if (!(error instanceof UnknownSkillError)) throw error;
			// info 已加载技能恒优先；否则取 MCP server 在同一 URI 上广播的资源
			if (!mcpReader) throw error;
			const deadline = Date.now() + UNKNOWN_SKILL_MCP_WAIT_MS;
			let resource: InternalResource | undefined;
			try {
				resource = await mcpReader(url, {
					exact: true,
					waitMs: Math.max(0, deadline - Date.now()),
					signal: context?.signal,
				});
			} catch (readError) {
				// info 中止：随调用方信号原样抛出
				if (context?.signal?.aborted) throw readError;
				// info 类型化未命中 = server 确认未广播该 URI：维持原 Unknown skill 诊断
				if (readError instanceof McpResourceNotFoundError) throw error;
				// info 传输/server 故障：附在 Unknown skill 判定之后外露（不再吞成 Unknown skill）
				const reason = readError instanceof Error ? readError.message : String(readError);
				throw new Error(
					`${error instanceof Error ? error.message : String(error)}\nMCP fallback failed (transport/server failure, not a name miss): ${reason}`,
				);
			}
			if (!resource) throw error;
			// info 正文尺寸由 server 决定：维持 read 常规结果上限（unbounded 关闭）
			return { ...resource, unbounded: false };
		}

		try {
			return await readSkillTarget(url, target);
		} catch (error) {
			if (!isEnoent(error)) throw error;
			// info 定位后读取前目标被移除（插件升级发布新版本并删除旧目录的竞态）：
			// info 重定位一次——此时旧技能已判陈旧，链路会经替身/重发现找到新路径
			return readSkillTarget(url, await locateSkillTarget(url, context, false, false, false));
		}
	}

	/**
	 * 定位技能文件/目录；options.directory 把裸 skill://<name> 映射到技能基目录，
	 * options.create 返回可创建路径（绝不创建任何东西）。
	 * 条目缺失（或悬空 symlink）返回 null；containSkillPaths 开启时本地技能根
	 * 也做包裹校验（搜索/写目标防 symlink 逃出技能根）。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @param options 定位选项
	 * @returns 本地路径；未命中 null
	 */
	async locate(url: InternalUrl, context?: ResolveContext, options?: LocateOptions): Promise<string | null> {
		let target: LocatedSkillTarget;
		try {
			target = await locateSkillTarget(
				url,
				context,
				options?.directory === true,
				options?.create === true,
				context?.containSkillPaths === true,
			);
		} catch (error) {
			// info 未知名但 MCP 可用：交由 resolve 的 MCP 兜底结算（locate 未知即 null）
			if (error instanceof UnknownSkillError && !options?.localOnly && getMcpResourceProvider()) return null;
			throw error;
		}
		// info 内联技能无磁盘路径：locate 恒无本地落点
		if (target.inlineContent !== undefined) return null;
		return options?.create || target.stats ? target.path : null;
	}

	/**
	 * 技能名补全候选（键入触发：快速本地，返回全量由调用方过滤）。
	 * @param _query 未用查询
	 * @param context 调用方上下文
	 * @returns 候选列表
	 */
	async complete(_query?: string, context?: ResolveContext): Promise<Array<{ value: string; description?: string }>> {
		return (context?.skills ?? getProcessSkills()).map((skill) => ({
			value: skill.name,
			...(skill.description ? { description: skill.description } : {}),
		}));
	}
}
