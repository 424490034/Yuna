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
 * 无上下文时回退进程级注册（装配侧 setActiveSkills 维护）。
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
import { getMcpResourceProvider, type McpResourceReader } from './ideMcpUrlCore';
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

/**
 * 进程级技能注册（装配侧经 setProcessSkills 注入；上下文缺省时兜底）。
 */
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
 * 设置 MCP 资源读取器。
 * @param reader 读取器实现
 */
export function setSkillMcpReader(reader: McpResourceReader | undefined): void {
	mcpReader = reader;
}

/**
 * 解析 skill:// URL 指向的磁盘路径（遍历与插件包裹校验后）。
 * 裸 URL 指向指令文件；directory 时指向基目录。
 * 插件技能（containRoot 存在）：目标必须规范落在插件包根内（symlink 不得逃出包）。
 * @param url 已解析 URL
 * @param skills 技能清单
 * @param directory 裸 URL 是否定位目录形态
 * @param create 写目标校验开关（locate create 路径传 true；读路径 false）
 * @returns 磁盘绝对路径
 */
async function skillTargetPath(
	url: InternalUrl,
	skills: readonly UrlSkillMeta[],
	directory: boolean,
	create = false,
): Promise<string> {
	const skillName = url.rawHost || url.hostname;
	if (!skillName) {
		throw new Error('skill:// URL requires a skill name: skill://<name>');
	}

	let urlPath = url.rawPathname ?? url.pathname;
	let skill: UrlSkillMeta | undefined;
	if (urlPath.length > 1) {
		// info 命名空间化技能（<plugin>/<name>）横跨 host 与首段路径：
		// 技能名不含 /，精确匹配无歧义且优先于「与命名空间同名的裸技能」路径解读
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

	// info 裸 URL → SKILL.md（directory 时基目录）；带路径 → 基目录内相对解析
	let resolvedPath: string;
	if (!urlPath || urlPath === '/') {
		resolvedPath = path.resolve(directory ? skill.baseDir : skill.filePath);
	} else {
		let relativePath: string;
		try {
			relativePath = decodeURIComponent(urlPath.slice(1));
		} catch {
			throw new Error(`Invalid URL encoding in skill:// path: ${url.href}`);
		}
		validateRelativePath(relativePath, 'skill');
		resolvedPath = path.resolve(skill.baseDir, relativePath);
		const resolvedBaseDir = path.resolve(skill.baseDir);
		if (!resolvedPath.startsWith(resolvedBaseDir + path.sep) && resolvedPath !== resolvedBaseDir) {
			throw new UrlContainmentError(`skill:// path escapes skill base dir: ${url.href}`);
		}
	}

	// info 插件技能包裹校验：目标必须规范落在插件包根内（含 base 目录与 SKILL.md 本身；
	// 插件内 symlink 可指向同包文件，但逃出包即拒绝）
	if (skill.containRoot) {
		const containRoot = skill.containRoot;
		const realRoot = await fs.realpath(containRoot).catch(() => path.resolve(containRoot));
		const contained = await containedRealPath(resolvedPath, realRoot, 'skill', url.href).catch(() => undefined);
		// info 存在（或包内可达）按真实路径返回；不存在时：读路径返回词法路径
		// info 让上层 stat 产出 File not found（悬空 symlink 的读取诊断）；
		// info 写路径（create）走可创建校验（fail-closed：悬空 symlink 穿透写拒绝）
		if (contained !== undefined) return contained;
		if (!create) return resolvedPath;
		await ensureCreatableWithinRoot(resolvedPath, realRoot, 'skill', url.href);
	}
	return resolvedPath;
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
	 * 解析技能资源。未知名回退 MCP 资源（5 秒总预算）；MCP 未配置或未命中
	 * 时保持原 UnknownSkill 诊断（技能确实未知，不因兜底失败改变结论）。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		const skills = context?.skills ?? processSkills;
		let targetPath: string;
		try {
			targetPath = await skillTargetPath(url, skills, false, false);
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
				if (context?.signal?.aborted) throw readError;
				throw error;
			}
			if (!resource) throw error;
			// info 正文尺寸由 server 决定：维持 read 常规结果上限（unbounded 关闭）
			return { ...resource, unbounded: false };
		}

		let stats: Awaited<ReturnType<typeof fs.stat>>;
		try {
			stats = await fs.stat(targetPath);
		} catch (error) {
			if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
				throw new Error(`File not found: ${targetPath}`);
			}
			throw error;
		}

		// info 目录 → 目录列表资源（immutable 防编辑锚点）
		if (stats.isDirectory()) {
			return buildDirectoryResource(url.href, targetPath);
		}
		if (!stats.isFile()) {
			throw new Error(`skill:// URL must resolve to a file or directory: ${url.href}`);
		}

		const content = await fs.readFile(targetPath, 'utf8');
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
	 * 定位技能文件/目录；options.directory 把裸 skill://<name> 映射到技能基目录。
	 * 条目缺失（或悬空 symlink）返回 null。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @param options 定位选项
	 * @returns 本地路径；未命中 null
	 */
	async locate(url: InternalUrl, context?: ResolveContext, options?: LocateOptions): Promise<string | null> {
		const skills = context?.skills ?? processSkills;
		let targetPath: string;
		try {
			targetPath = await skillTargetPath(url, skills, options?.directory === true, options?.create === true);
		} catch (error) {
			// info 未知名但 MCP 可用：交由 resolve 的 MCP 兜底结算（locate 未知即 null）
			if (error instanceof UnknownSkillError && !options?.localOnly && getMcpResourceProvider()) return null;
			throw error;
		}
		if (options?.create) {
			// info 写目标校验已在 skillTargetPath 内完成（containRoot 包含 / 悬空 symlink 拒绝）
			return targetPath;
		}
		try {
			await fs.stat(targetPath);
			return targetPath;
		} catch (error) {
			if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
			throw error;
		}
	}

	/**
	 * 技能名补全候选（键入触发：快速本地，返回全量由调用方过滤）。
	 * @param _query 未用查询
	 * @param context 调用方上下文
	 * @returns 候选列表
	 */
	async complete(_query?: string, context?: ResolveContext): Promise<Array<{ value: string; description?: string }>> {
		return (context?.skills ?? processSkills).map((skill) => ({
			value: skill.name,
			...(skill.description ? { description: skill.description } : {}),
		}));
	}
}
