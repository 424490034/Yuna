/**
 * artifact:// 协议 handler：会话产物（命令输出溢出落盘）原始文本读取。
 *
 * URL 形态：artifact://<id>（id 为数字，产物编号）
 * 产物目录 = `<工作区根>/.yuna/shell-output`（与 commandOutputSpill 落盘同源）；
 * 文件名 `<id>.<toolType>.log`。分页由 read 的行选择器承担（offset/limit 语义）。
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { LRUCache } from 'lru-cache';

import type {
	InternalResource,
	InternalUrl,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
} from './ideUrlRouterTypes';
import { ARTIFACT_PROMPT_DOC } from './ideUrlPromptDocs';
import { artifactsDirsFromRegistry } from '../registry/registryHelpersCore';

/** 单次内联解析上限（超限指引用行选择器或文件路径工作流） */
const MAX_INLINE_ARTIFACT_BYTES = 8 * 1024 * 1024;

/** 产物目录相对路径（与 commandOutputSpill 的 SHELL_SPILL_REL_DIR 一致） */
export const ARTIFACT_REL_DIR = '.yuna/shell-output';

/**
 * 补全编号缓存（键=目录集；LRU 上限 8 + TTL 短复用窗口，避免每次键入全量重扫）。
 */
const completionIds = new LRUCache<string, Promise<string[]>>({ max: 8, ttl: 2000 });

/** 并发扫描各目录的产物编号（仅目录缺失按空处理，其余错误上抛），升序去重 */
async function scanArtifactIds(dirs: string[]): Promise<string[]> {
	const listings = await Promise.all(
		dirs.map(async (dir) => {
			try {
				return await fs.readdir(dir);
			} catch (error) {
				// info 仅 ENOENT 视为目录缺失；权限/IO/类型错误等真实故障必须上抛
				if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return [];
				throw error;
			}
		}),
	);
	const ids = new Set<string>();
	for (const files of listings) {
		for (const file of files) {
			const parsed = /^(\d+)\./.exec(file);
			if (parsed) ids.add(parsed[1]);
		}
	}
	return [...ids].sort((a, b) => Number(a) - Number(b));
}

/** id 无任何产物文件支撑（locate 映射 null，resolve 暴露诊断） */
class MissingArtifactError extends Error {}

/**
 * 解析产物 id（数字校验）。
 * @param url 已解析 URL
 * @returns 数字 id 串
 */
function parseArtifactId(url: InternalUrl): string {
	const id = url.rawHost || url.hostname;
	if (!id) {
		throw new Error('artifact:// URL requires a numeric ID: artifact://0');
	}
	if (!/^\d+$/.test(id)) {
		throw new Error(`artifact:// ID must be numeric, got: ${id}`);
	}
	return id;
}

/**
 * 产物目录（工作区根缺失时报错——产物是会话级落盘）。
 * 优先调用方显式 artifactsDir（pinned 语义：多根/多会话宿主按发起会话固定目录），
 * 否则按工作区根 `.yuna/shell-output`。
 * seance 会话（seanceSourceArtifactsDir 注入）时仅扫「自身 + 被咨询源」两个目录，
 * 不做注册表全量兜底——seance 只读自身与源的产物，其编号在源之后递增互不遮蔽。
 * @param context 调用方上下文
 * @returns 目录绝对路径
 */
function artifactDirs(context?: ResolveContext): string[] {
	const dirs: string[] = [];
	// info pinned 目录：调用方指定 artifactsDir 时优先（与 local:// 根映射同源）
	const pinned = context?.localProtocolOptions?.artifactsDir;
	const cwd = context?.cwd;
	// info seance 源产物目录（ResolveContext.seanceSourceArtifactsDir 接入排序）：
	// info 自身目录（pinned 优先，缺省退 cwd 落盘目录）在前，被咨询源随后；注册表兜底不参与
	const seanceDir = context?.seanceSourceArtifactsDir;
	if (seanceDir) {
		if (pinned) dirs.push(path.resolve(pinned, 'shell-output'));
		else if (cwd) dirs.push(path.join(path.resolve(cwd), ARTIFACT_REL_DIR));
		dirs.push(path.join(path.resolve(seanceDir), 'shell-output'));
		return dirs;
	}
	if (pinned) dirs.push(path.resolve(pinned, 'shell-output'));
	if (cwd) dirs.push(path.join(path.resolve(cwd), ARTIFACT_REL_DIR));
	// info 跨会话兜底（双源）：无条件追加注册表工件目录（每目录 + shell-output）；
	// info 调用方未给 pinned/cwd 时仍能按登记表定位产物，兜底不因缺会话上下文而失效
	for (const dir of artifactsDirsFromRegistry(pinned ? { preferredDir: path.resolve(pinned) } : undefined)) {
		const candidate = path.join(dir, 'shell-output');
		if (!dirs.includes(candidate)) dirs.push(candidate);
	}
	return dirs;
}

/** 产物文件解析结果 */
interface ResolvedArtifactFile {
	/** 编号 */
	id: string;
	/** 文件绝对路径 */
	path: string;
	/** 文件字节大小 */
	size: number;
}

/**
 * 把 artifact:// URL 解析为承载文件（不读取内容）。
 * 编号按目录内 `<id>.` 前缀匹配；缺失时列出可用编号。
 * @param url 已解析 URL
 * @param context 调用方上下文
 * @returns 承载文件信息
 * @throws MissingArtifactError 目录缺失或编号未命中
 */
async function resolveArtifactFile(url: InternalUrl, context?: ResolveContext): Promise<ResolvedArtifactFile> {
	const id = parseArtifactId(url);
	const dirs = artifactDirs(context);
	if (dirs.length === 0) {
		throw new MissingArtifactError('No session - artifacts unavailable');
	}
	const availableIds = new Set<string>();
	let sawAnyDir = false;
	// info 双源候选目录顺序尝试：调用方目录优先，命中即返回
	for (const dir of dirs) {
		let files: string[];
		try {
			files = await fs.readdir(dir);
		} catch (error) {
			if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
				continue;
			}
			throw error;
		}
		sawAnyDir = true;
		// info 编号前缀匹配（文件名 `<id>.<toolType>.log`）
		const match = files.find((file) => file.startsWith(`${id}.`));
		if (match) {
			const fullPath = path.join(dir, match);
			const stat = await fs.stat(fullPath);
			if (stat.isDirectory()) {
				throw new Error(`Artifact ${id} resolved to a directory, not a file`);
			}
			return { id, path: fullPath, size: stat.size };
		}
		for (const file of files) {
			const parsed = /^(\d+)\./.exec(file);
			if (parsed) availableIds.add(parsed[1]);
		}
	}
	if (!sawAnyDir) {
		throw new MissingArtifactError('No artifacts directory found');
	}
	const sorted = [...availableIds].sort((a, b) => Number(a) - Number(b));
	const availableStr = sorted.length > 0 ? sorted.join(', ') : 'none';
	throw new MissingArtifactError(`Artifact ${id} not found. Available: ${availableStr}`);
}

/**
 * artifact:// 协议 handler。
 */
export class IdeArtifactUrlHandler implements ProtocolHandler {
	readonly scheme = 'artifact';
	readonly spec: SchemeSpec = {
		backing: 'file',
		selectors: 'lines',
		immutable: true,
		artifactStore: true,
		linkable: true,
	};

	/** 文档面：恒广告（命令输出溢出产物面恒存在） */
	promptDoc(): string | undefined {
		return ARTIFACT_PROMPT_DOC;
	}

	/**
	 * 定位承载文件（未知编号返回 null；畸形 URL 抛错）。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @returns 文件路径；未命中 null
	 */
	async locate(url: InternalUrl, context?: ResolveContext): Promise<string | null> {
		try {
			return (await resolveArtifactFile(url, context)).path;
		} catch (error) {
			if (error instanceof MissingArtifactError) return null;
			throw error;
		}
	}

	/**
	 * 解析产物内容（超 8MB 指引用行选择器/文件路径工作流）。
	 * 架构差异说明：本仓库 commandOutputSpill 恒落盘自洽——无工作区时写入器
	 * 直接返回 null 不产生产物，不存在仅存在于内存的产物，故无内存读取分支。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		const artifact = await resolveArtifactFile(url, context);
		// info 大小闸：路径消费方（搜索/shell）走 locate 不读字节，仅内容物化受限
		if (artifact.size > MAX_INLINE_ARTIFACT_BYTES) {
			throw new Error(
				`Artifact ${artifact.id} is ${artifact.size} bytes; full internal resolution is blocked. Use read selectors such as artifact://${artifact.id}:1-3000 or artifact://${artifact.id}:raw:1-3000, and use the artifact file path for search/copy workflows: ${artifact.path}`,
			);
		}
		const content = await fs.readFile(artifact.path, 'utf8');
		return {
			url: url.href,
			content,
			contentType: 'text/plain',
			size: artifact.size,
			sourcePath: artifact.path,
		};
	}

	/**
	 * 产物编号补全候选（目录集键缓存；命中复用，未命中并发扫描合并升序）。
	 * @param _query 未用查询
	 * @param context 调用方上下文
	 * @returns 候选列表
	 */
	async complete(_query?: string, context?: ResolveContext): Promise<Array<{ value: string }>> {
		const dirs = artifactDirs(context);
		const key = dirs.join('\0');
		let ids = completionIds.get(key);
		if (!ids) {
			ids = scanArtifactIds(dirs);
			completionIds.set(key, ids);
			ids.catch(() => completionIds.delete(key));
		}
		return (await ids).map((value) => ({ value }));
	}
}
