/**
 * 路径元数据查询核心：stat / 前缀读取 / 工作目录与单路径解析。
 *
 * 查询结果对协议错误统一分类（errno 风格）：宿主条目直通文件系统元数据，
 * 渲染资源以内容字节与只读语义呈现（目录为 0 字节、无宿主时间）。
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import type { UrlShellPathResolver } from './urlShellPathResolverCore';
import { isUrlShellPath } from './urlShellPathCore';
import { toUrlShellFsError, type UrlShellRoute } from './urlShellRouteCore';
import { resolveUrlResource } from './urlShellMaterializeCore';
import { UrlFsError, type UrlShellFileStat } from './types';

/** 查询入参 */
export interface UrlShellQueryContext {
	/** 路径解析引擎 */
	resolver: UrlShellPathResolver;
	/** 调用方中止信号（错误分类用） */
	signal?: AbortSignal;
	/** 惰性取会话共用临时根目录（虚拟资源物化） */
	sharedTempDir: () => Promise<string>;
}

/**
 * 查询条目元数据（URL 或宿主路径；跟随 symlink）。
 * @param ctx 查询入参
 * @param input URL 或宿主路径
 * @returns 条目元数据
 */
export async function statUrlShellPath(ctx: UrlShellQueryContext, input: string): Promise<UrlShellFileStat> {
	// info 宿主路径：文件系统元数据直通
	if (!isUrlShellPath(input)) {
		const stats = await fs.stat(input).catch((error) => {
			throw toUrlShellFsError(error, ctx.signal);
		});
		return {
			type: stats.isDirectory() ? 'directory' : stats.isFile() ? 'file' : 'other',
			size: stats.size,
			mtimeMs: stats.mtimeMs,
		};
	}
	const route = ctx.resolver.route(input);
	// info file-backed：locate 命中走宿主元数据
	if (route.spec.backing === 'file' && route.handler?.locate) {
		const located = await ctx.resolver.locate(input, { create: false });
		if (located !== null) {
			const stats = await fs.stat(located).catch((error) => {
				throw toUrlShellFsError(error, ctx.signal);
			});
			return {
				type: stats.isDirectory() ? 'directory' : stats.isFile() ? 'file' : 'other',
				size: stats.size,
				mtimeMs: stats.mtimeMs,
			};
		}
	}
	// info 虚拟资源：渲染内容即元数据（无宿主时间）
	const resource = await resolveUrlResource(ctx.resolver.router, input, ctx.resolver.context);
	return resource.isDirectory
		? { type: 'directory', size: 0, mtimeMs: 0 }
		: { type: 'file', size: Buffer.byteLength(resource.content, 'utf8'), mtimeMs: 0 };
}

/**
 * 读取文件前若干字节（URL 或宿主路径；目录报 EISDIR）。
 * @param ctx 查询入参
 * @param input URL 或宿主路径
 * @param maxBytes 读取上限（字节）
 * @returns 前缀字节
 */
export async function readUrlShellPrefix(
	ctx: UrlShellQueryContext,
	input: string,
	maxBytes: number,
): Promise<Uint8Array> {
	// info 读取上限入参校验（负数/非整数按协议错误拒绝，防止静默截断歧义）
	if (!Number.isInteger(maxBytes) || maxBytes < 0) {
		throw new UrlFsError('EINVAL', `readPrefix maxBytes must be a non-negative integer: ${maxBytes}`);
	}
	// info URL：经读路径解析（定位或物化）后按宿主文件读取
	const target = isUrlShellPath(input)
		? await ctx.resolver.resolveReadPath(ctx.resolver.route(input), input, ctx.sharedTempDir)
		: input;
	const stats = await fs.stat(target).catch((error) => {
		throw toUrlShellFsError(error, ctx.signal);
	});
	if (stats.isDirectory()) throw new UrlFsError('EISDIR', `Is a directory: ${input}`);
	const buffer = await fs.readFile(target);
	return buffer.subarray(0, maxBytes);
}

/**
 * 解析 URL 工作目录为宿主目录路径（供真实 shell 进入）。
 *
 * 生产门禁三连：读档位校验（route）→ 目录存在与目录形态（resolveDirectoryPath）
 * → containment 校验（file-backed 候选的 realpath 不得逃出 scheme 根 realpath）。
 * @param ctx 查询入参
 * @param input 层级 URL
 * @returns 宿主目录路径
 */
export async function resolveUrlShellCwd(ctx: UrlShellQueryContext, input: string): Promise<string> {
	const route = ctx.resolver.route(input);
	const candidate = await ctx.resolver.resolveDirectoryPath(route, input, ctx.sharedTempDir);
	await assertUrlShellCwdContained(ctx, route, input, candidate);
	return candidate;
}

/**
 * realpath 兜底解析（失败返回 null，竞态删除不阻断调用方）。
 * @param target 目标路径
 * @returns 规范路径；解析失败 null
 */
async function realpathSafe(target: string): Promise<string | null> {
	return fs.realpath(target).catch(() => null);
}

/**
 * cwd containment 校验：file-backed 候选目录的 realpath 不得逃出 scheme 根。
 * 根定位不到（无 locate 或根缺失）时跳过；虚拟/物化候选由本模块构造在
 * 临时根内，天然受控。
 * @param ctx 查询入参
 * @param route 路由结果
 * @param url 层级 URL（错误文案用）
 * @param candidate 已通过目录形态校验的候选路径
 */
async function assertUrlShellCwdContained(
	ctx: UrlShellQueryContext,
	route: UrlShellRoute,
	url: string,
	candidate: string,
): Promise<void> {
	if (route.spec.backing !== 'file' || !route.handler?.locate) return;
	const root = await ctx.resolver
		.locate(`${route.scheme}://`, { directory: true, create: false })
		.catch(() => null);
	if (root === null) return;
	const [realRoot, realCandidate] = await Promise.all([realpathSafe(root), realpathSafe(candidate)]);
	if (realRoot === null || realCandidate === null) return;
	const relative = path.relative(realRoot, realCandidate);
	// info 跨根（含不同盘符的绝对相对结果）即视为逃逸
	if (relative.startsWith('..') || path.isAbsolute(relative)) {
		throw new UrlFsError('EACCES', `Working directory escapes the ${route.scheme}:// root: ${url}`);
	}
}

/**
 * 解析单个读操作数为宿主路径（无 glob；虚拟资源物化到会话临时目录）。
 * @param ctx 查询入参
 * @param input 层级 URL
 * @returns 宿主路径
 */
export async function resolveUrlShellReadPath(ctx: UrlShellQueryContext, input: string): Promise<string> {
	return ctx.resolver.resolveReadPath(ctx.resolver.route(input), input, ctx.sharedTempDir);
}
