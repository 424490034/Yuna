/**
 * URL → 宿主路径解析引擎：路由、locate 回落、sandbox 建根与资源物化。
 *
 * 命令改写的各类操作数（普通词/重定向/cd/glob）最终都经本引擎收敛为
 * 宿主路径：file-backed scheme 定位真实文件系统条目，虚拟资源物化到改写
 * 临时目录，渲染目录容器经 readDirectory/enumerate 展开子树。
 */
import * as fs from 'node:fs/promises';

import type { IdeUrlRouter } from '../ideUrlRouterCore';
import type { LocateOptions, ResolveContext, UrlToolTier } from '../ideUrlRouterTypes';
import { isUrlShellPath } from './urlShellPathCore';
import {
	assertUrlShellReadAllowed,
	routeUrlShellPath,
	toUrlShellFsError,
	type UrlShellRoute,
} from './urlShellRouteCore';
import { materializeUrlFile, materializeUrlTree, resolveUrlResource } from './urlShellMaterializeCore';
import { UrlFsError } from './types';

/** URL 字面量 symlink 跟跳上限（循环保护，超限报 ELOOP） */
const MAX_SYMLINK_HOPS = 40;

/** 解析引擎构造选项 */
export interface UrlShellPathResolverOptions {
	/** 路由器（进程单例或注入实例） */
	router: IdeUrlRouter;
	/** 调用会话解析上下文 */
	context: ResolveContext;
	/** 命令获批档位（读门禁比较用） */
	tier: UrlToolTier;
}

/**
 * URL → 宿主路径解析引擎（每会话一个实例）。
 */
export class UrlShellPathResolver {
	/** 路由器 */
	readonly #router: IdeUrlRouter;
	/** 调用会话解析上下文 */
	readonly #context: ResolveContext;
	/** 命令获批档位 */
	readonly #tier: UrlToolTier;
	/** 已建根的 sandbox scheme（每会话一次） */
	readonly #sandboxRoots = new Set<string>();
	/** 叶子枚举缓存：scheme → 枚举结果（会话内共享一次枚举） */
	readonly #leafEnumerations = new Map<string, Promise<Array<{ url: string; content: string }> | null>>();

	/**
	 * @param options 解析引擎构造选项
	 */
	constructor(options: UrlShellPathResolverOptions) {
		this.#router = options.router;
		this.#context = options.context;
		this.#tier = options.tier;
	}

	/**
	 * 解析上下文（投递与物化消费）。
	 * @returns 会话解析上下文
	 */
	get context(): ResolveContext {
		return this.#context;
	}

	/**
	 * 路由器（门禁与投递消费）。
	 * @returns 路由器实例
	 */
	get router(): IdeUrlRouter {
		return this.#router;
	}

	/**
	 * URL 路由 + 读档位门禁（所有操作数解析的第一跳）。
	 * @param input 层级 URL
	 * @returns 路由结果
	 */
	route(input: string): UrlShellRoute {
		const normalized = this.#router.normalize(input);
		const match = /^([a-z][a-z0-9+.-]*):\/\//i.exec(normalized);
		if (!match) throw new UrlFsError('EINVAL', `Not a URL path: ${input}`);
		const route = routeUrlShellPath(this.#router, normalized, match[1].toLowerCase());
		assertUrlShellReadAllowed(route, this.#tier);
		return route;
	}

	/**
	 * 该词是否为命令改写应接管的内部 URL。
	 * 需同时满足：scheme:// 形态、路由器可解析、scheme 未声明 shellRewrite:false。
	 * 不可路由的 https/file 及传输类 ssh 原样交给真实命令，避免误报 ENOENT。
	 * @param input 词的去引号值
	 * @returns 可改写 true
	 */
	isShellRewritableUrl(input: string): boolean {
		if (!isUrlShellPath(input)) return false;
		if (!this.#router.canResolve(input)) return false;
		const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(input)?.[1]?.toLowerCase();
		if (!scheme) return false;
		return this.#router.spec(scheme)?.shellRewrite !== false;
	}

	/**
	 * 定位 URL 的宿主路径（含 URL 字面量 symlink 跟跳）。
	 * 非 create 时的 ENOENT 归一为 null（调用方回落资源渲染）。
	 * @param url 层级 URL
	 * @param options locate 选项
	 * @param hops 已跟跳数（内部递归用）
	 * @returns 宿主路径；未命中 null
	 */
	async locate(url: string, options: LocateOptions, hops = 0): Promise<string | null> {
		if (hops > MAX_SYMLINK_HOPS) throw new UrlFsError('ELOOP', `Too many levels of symbolic links: ${url}`);
		let located: string | null;
		try {
			located = await this.#router.locate(url, this.#context, options);
		} catch (error) {
			const fsError = toUrlShellFsError(error, this.#context.signal);
			// info 非创建定位的缺失按未命中处理（读路径回落资源渲染）
			if (fsError.code === 'ENOENT' && options.create !== true) return null;
			throw fsError;
		}
		if (located === null) return null;
		try {
			const stats = await fs.lstat(located);
			// info 链接字面量是 URL：宿主眼中悬空，经本文件系统继续解析
			if (stats.isSymbolicLink()) {
				const target = await fs.readlink(located);
				if (isUrlShellPath(target)) return this.locate(target, options, hops + 1);
			}
		} catch {
			// info 目标不存在（创建前）或读取失败：按已定位路径返回
		}
		return located;
	}

	/**
	 * sandbox 根自动建根（写前调用；每 scheme 每会话只建一次）。
	 * @param scheme 小写 scheme
	 */
	async ensureSandboxRoot(scheme: string): Promise<void> {
		if (this.#sandboxRoots.has(scheme)) return;
		const root = await this.#router.locate(`${scheme}://`, this.#context, { create: true, directory: true });
		if (root !== null) await fs.mkdir(root, { recursive: true });
		this.#sandboxRoots.add(scheme);
	}

	/**
	 * 读操作数解析：file-backed locate 回落，未命中物化渲染资源。
	 * @param route 路由结果
	 * @param url 层级 URL
	 * @param tempDirFn 惰性取临时根目录
	 * @returns 宿主路径
	 */
	async resolveReadPath(route: UrlShellRoute, url: string, tempDirFn: () => Promise<string>): Promise<string> {
		// info reply 档 write-only：读拒绝
		if (route.spec.write?.scope === 'reply') {
			throw new UrlFsError('EACCES', `${route.scheme}:// is write-only: ${url}`);
		}
		if (route.spec.backing === 'file' && route.handler?.locate) {
			const located = await this.locate(url, { create: false });
			if (located !== null) return located;
		}
		return this.materializeResource(url, tempDirFn);
	}

	/**
	 * 目录形态解析（stat 校验；非目录报 ENOTDIR、缺失报 ENOENT）。
	 * @param route 路由结果
	 * @param url 层级 URL
	 * @param tempDirFn 惰性取临时根目录
	 * @returns 宿主目录路径
	 */
	async resolveDirectoryPath(
		route: UrlShellRoute,
		url: string,
		tempDirFn: () => Promise<string>,
	): Promise<string> {
		const candidate = await this.resolveReadPath(route, url, tempDirFn);
		let stats;
		try {
			stats = await fs.stat(candidate);
		} catch {
			throw new UrlFsError('ENOENT', `Working directory does not exist: ${url}`);
		}
		if (!stats.isDirectory()) throw new UrlFsError('ENOTDIR', `Not a directory: ${url}`);
		return candidate;
	}

	/**
	 * 虚拟资源物化：目录容器落临时子树（sourcePath 宿主目录直通），
	 * 文件内容落临时只读文件。
	 * @param url 层级 URL
	 * @param tempDirFn 惰性取临时根目录
	 * @returns 宿主路径
	 */
	async materializeResource(url: string, tempDirFn: () => Promise<string>): Promise<string> {
		const resource = await resolveUrlResource(this.#router, url, this.#context);
		if (resource.isDirectory) {
			if (resource.sourcePath) return resource.sourcePath;
			return materializeUrlTree({ router: this.#router, context: this.#context, url, tempDir: await tempDirFn() });
		}
		return materializeUrlFile(await tempDirFn(), url, resource.content);
	}

	/**
	 * 取 scheme 的叶子枚举结果（会话内缓存一次枚举）。
	 * @param scheme 小写 scheme
	 * @returns 叶子列表；不可枚举 null
	 */
	enumerateLeaves(scheme: string): Promise<Array<{ url: string; content: string }> | null> {
		let pending = this.#leafEnumerations.get(scheme);
		if (!pending) {
			pending = this.#router.enumerate(`${scheme}://`, this.#context).catch(() => null);
			this.#leafEnumerations.set(scheme, pending);
		}
		return pending;
	}
}
