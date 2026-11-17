/**
 * artifact:// 协议 handler：会话产物（命令输出溢出）原始文本读取。
 *
 * URL 形态：artifact://<id>（id 为数字，产物编号）
 * 有工作区时会话产物落盘为 `.yuna/shell-output/<id>.<toolType>.log`；
 * 无工作区时会话产物保存在内存，本 handler 直接返回内存文本。
 * 分页由 read 的行选择器承担（offset/limit 语义）。
 */
import * as fs from 'node:fs/promises';
import { LRUCache } from 'lru-cache';

import type {
	InternalResource,
	InternalUrl,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
} from './ideUrlRouterTypes';
import { ARTIFACT_PROMPT_DOC } from './ideUrlPromptDocs';
import {
	artifactDirs,
	MissingArtifactError,
	parseArtifactId,
	resolveArtifactFile,
	scanArtifactIds,
} from './artifactFileResolver';
import {
	inMemoryArtifactStore,
	type InMemoryArtifactEntry,
} from './inMemoryArtifactStore';

export { ARTIFACT_REL_DIR } from './artifactFileResolver';

/** 单次内联解析上限（超限指引用行选择器或文件路径工作流） */
const MAX_INLINE_ARTIFACT_BYTES = 8 * 1024 * 1024;

/**
 * 补全编号缓存（键=目录集；LRU 上限 8 + TTL 短复用窗口，避免每次键入全量重扫）。
 */
const completionIds = new LRUCache<string, Promise<string[]>>({ max: 8, ttl: 2000 });

/**
 * 内存产物归属会话：仅无固定产物目录、非只读聚焦会话时启用。
 * @param context 调用方上下文
 * @returns 会话 id；不启用内存读取时 null
 */
function memorySessionId(context?: ResolveContext): string | null {
	const sessionId = context?.session?.threadId ?? context?.sessionId;
	if (!sessionId) return null;
	if (context?.localProtocolOptions?.artifactsDir) return null;
	if (context?.seanceSourceArtifactsDir) return null;
	return sessionId;
}

/**
 * 读取调用方会话的内存产物（编号为会话内计数，不与外部文件混用）。
 * @param id 产物编号
 * @param context 调用方上下文
 * @returns 内存条目；未命中 null
 */
function callerInMemoryArtifact(
	id: string,
	context?: ResolveContext,
): InMemoryArtifactEntry | null {
	const sessionId = memorySessionId(context);
	if (!sessionId) return null;
	return inMemoryArtifactStore.get(sessionId, id) ?? null;
}

/**
 * 列举调用方会话的内存产物编号（补全用）。
 * @param context 调用方上下文
 * @returns 编号列表；不启用内存读取时为空
 */
function callerMemoryIds(context?: ResolveContext): string[] {
	const sessionId = memorySessionId(context);
	if (!sessionId) return [];
	return inMemoryArtifactStore.listIds(sessionId);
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
	 * 内存产物无承载文件：返回 null 让读取层回落 resolve 并在内存切分。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @returns 文件路径；未命中或内存产物 null
	 */
	async locate(url: InternalUrl, context?: ResolveContext): Promise<string | null> {
		if (callerInMemoryArtifact(parseArtifactId(url), context)) return null;
		try {
			return (await resolveArtifactFile(url, context)).path;
		} catch (error) {
			if (error instanceof MissingArtifactError) return null;
			throw error;
		}
	}

	/**
	 * 解析产物内容：内存产物直接返回驻留文本；文件产物超 8MB 指引用行选择器。
	 * @param url 已解析 URL
	 * @param context 调用方上下文
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		const inMemory = callerInMemoryArtifact(parseArtifactId(url), context);
		if (inMemory) {
			// info 内存文本已驻留且写入侧有上限，无需再走文件大小闸
			return {
				url: url.href,
				content: inMemory.content,
				contentType: 'text/plain',
				// info size 按返回文本的 UTF-8 字节计，与 content 一致（含替换字符时不同于原始缓冲长度）
				size: Buffer.byteLength(inMemory.content, 'utf8'),
			};
		}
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
	 * 产物编号补全候选（目录扫描缓存 + 内存编号合并，升序去重）。
	 * @param _query 未用查询
	 * @param context 调用方上下文
	 * @returns 候选列表
	 */
	async complete(
		_query?: string,
		context?: ResolveContext,
	): Promise<Array<{ value: string }>> {
		const dirs = artifactDirs(context);
		const key = dirs.join('\0');
		let ids = completionIds.get(key);
		if (!ids) {
			ids = scanArtifactIds(dirs);
			completionIds.set(key, ids);
			ids.catch(() => completionIds.delete(key));
		}
		const scanned = await ids;
		const memoryIds = callerMemoryIds(context);
		if (memoryIds.length === 0) {
			return scanned.map((value) => ({ value }));
		}
		const merged = [...new Set([...scanned, ...memoryIds])].sort(
			(a, b) => Number(a) - Number(b),
		);
		return merged.map((value) => ({ value }));
	}
}
