/**
 * 渲染资源物化核心：把 handler 渲染的虚拟文件/目录树落到改写临时目录。
 *
 * 真实 shell 只认宿主路径：虚拟 scheme 的文件内容按 URL 摘要命名物化为只读
 * 临时文件，目录容器按 readDirectory/enumerate 展开为临时子树，命令结束后
 * 随临时目录整体清理。
 */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import type { IdeUrlRouter } from '../ideUrlRouterCore';
import type { ProtocolHandler, ResolveContext } from '../ideUrlRouterTypes';
import { parseInternalUrl } from '../ideUrlParseCore';
import { joinUrlShellPath, urlShellSchemeOf } from './urlShellPathCore';
import { toUrlShellFsError } from './urlShellRouteCore';
import { UrlFsError } from './types';

/** 目录树物化上限：条目文件数 */
const MAX_MATERIALIZE_FILES = 500;

/** 目录树物化上限：递归深度 */
const MAX_MATERIALIZE_DEPTH = 8;

/** 物化文件的根目录模式（只读执行：内容对 shell 只供读取） */
const MATERIALIZED_FILE_MODE = 0o444;

/** 物化文件的根目录模式（可进入） */
const MATERIALIZED_DIR_MODE = 0o555;

/** 物化预算计数（文件数与深度共用） */
interface MaterializeBudget {
	/** 已写入文件数 */
	files: number;
}

/**
 * 由 URL 派生稳定、跨平台安全的物化文件名（摘要前缀 + 净化基名）。
 * @param url 资源 URL
 * @returns 临时文件名
 */
function materializedName(url: string): string {
	const digest = crypto.createHash('sha256').update(url).digest('hex').slice(0, 12);
	const base = url.split('/').pop() ?? 'resource';
	// info 去掉 URL 特殊字符与路径分隔符，保留可读基名
	const safe = base.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 48) || 'resource';
	return `${digest}-${safe}`;
}

/**
 * 把资源内容物化为临时文件（只读权限）。
 * @param tempDir 本次改写的临时根目录
 * @param url 资源 URL（文件名派生源）
 * @param content 资源文本内容
 * @returns 物化后的宿主路径
 */
export async function materializeUrlFile(tempDir: string, url: string, content: string): Promise<string> {
	const file = path.join(tempDir, materializedName(url));
	await fs.writeFile(file, content, { encoding: 'utf8', mode: MATERIALIZED_FILE_MODE });
	return file;
}

/**
 * 在临时子树内写入文件（沿途建目录；预算耗尽即停止写入）。
 * @param absolute 物化绝对路径
 * @param content 文件内容
 * @param budget 预算计数
 * @returns 是否实际写入（预算耗尽 false）
 */
async function writeMaterializedFile(
	absolute: string,
	content: string,
	budget: MaterializeBudget,
): Promise<boolean> {
	if (budget.files >= MAX_MATERIALIZE_FILES) return false;
	await fs.mkdir(path.dirname(absolute), { recursive: true, mode: MATERIALIZED_DIR_MODE });
	await fs.writeFile(absolute, content, { encoding: 'utf8', mode: MATERIALIZED_FILE_MODE });
	budget.files += 1;
	return true;
}

/** 目录树物化入参 */
export interface MaterializeUrlTreeInput {
	/** 路由器 */
	router: IdeUrlRouter;
	/** 解析上下文 */
	context: ResolveContext;
	/** 目录容器 URL */
	url: string;
	/** 本次改写的临时根目录 */
	tempDir: string;
}

/**
 * 把目录容器物化为临时子树，返回临时目录路径。
 *
 * enumerate 优先（叶子自带内容，按根相对路径落盘）；无 enumerate 时走
 * readDirectory 逐层展开（文件子项经 resolve 取内容，失败子项跳过）。
 * 两者皆无时报 ENOTSUP（只能经读工具列举）。
 * @param input 物化入参
 * @returns 物化后的临时目录路径
 * @throws UrlFsError 无列举能力抛 ENOTSUP；解析失败按 errno 上抛
 */
export async function materializeUrlTree(input: MaterializeUrlTreeInput): Promise<string> {
	const { router, context, url, tempDir } = input;
	const scheme = urlShellSchemeOf(url);
	const handler = router.getHandler(scheme);
	const dirName = `tree-${materializedName(url)}`;
	const dirAbs = path.join(tempDir, dirName);
	await fs.mkdir(dirAbs, { recursive: true, mode: MATERIALIZED_DIR_MODE });
	const budget: MaterializeBudget = { files: 0 };

	// info enumerate 优先：叶子 URL + 内容直接按相对路径落盘
	if (handler?.enumerate) {
		const leaves = await handler.enumerate(parseInternalUrl(url), context).catch(() => null);
		const prefix = url.endsWith('://') ? url : `${url}/`;
		if (leaves) {
			for (const leaf of leaves) {
				if (!leaf.url.startsWith(prefix)) continue;
				const relative = leaf.url.slice(prefix.length);
				if (!relative) continue;
				const written = await writeMaterializedFile(
					path.join(dirAbs, ...relative.split('/')),
					leaf.content,
					budget,
				);
				if (!written) break;
			}
			await fs.chmod(dirAbs, MATERIALIZED_DIR_MODE).catch(() => undefined);
			return dirAbs;
		}
	}

	// info readDirectory 逐层展开：文件子项 resolve 取内容，目录递归
	const entries = await readDirectoryEntries(handler, url, context);
	if (!entries) {
		throw new UrlFsError('ENOTSUP', `${url} lists only through the read tool`);
	}
	await expandDirectory({ router, context, url, dirAbs, depth: 1, budget });
	return dirAbs;
}

/**
 * 读取 handler 的结构化目录条目（无 readDirectory 钩子时 null）。
 * @param handler scheme handler
 * @param url 目录容器 URL
 * @param context 解析上下文
 * @returns 条目列表；无钩子或读取失败 null
 */
async function readDirectoryEntries(
	handler: ProtocolHandler | undefined,
	url: string,
	context: ResolveContext,
): Promise<Array<{ name: string }> | null> {
	if (!handler?.readDirectory) return null;
	try {
		return await handler.readDirectory(parseInternalUrl(url), context);
	} catch {
		return null;
	}
}

/** 目录递归展开入参 */
interface ExpandDirectoryInput {
	/** 路由器 */
	router: IdeUrlRouter;
	/** 解析上下文 */
	context: ResolveContext;
	/** 当前展开的 URL */
	url: string;
	/** 当前落盘目录 */
	dirAbs: string;
	/** 当前深度（1 起） */
	depth: number;
	/** 预算计数 */
	budget: MaterializeBudget;
}

/**
 * 递归展开一个目录容器到临时子树。
 * @param input 展开入参（深度/预算耗尽即停止）
 */
async function expandDirectory(input: ExpandDirectoryInput): Promise<void> {
	const { router, context, url, dirAbs, depth, budget } = input;
	if (depth > MAX_MATERIALIZE_DEPTH || budget.files >= MAX_MATERIALIZE_FILES) return;
	const scheme = urlShellSchemeOf(url);
	const handler = router.getHandler(scheme);
	const entries = await readDirectoryEntries(handler, url, context);
	if (!entries) return;
	for (const entry of entries) {
		if (budget.files >= MAX_MATERIALIZE_FILES) return;
		const childUrl = joinUrlShellPath(url, entry.name);
		const childAbs = path.join(dirAbs, entry.name);
		// info 子项仍是目录：受限递归
		if (entry.name === '..' || entry.name === '.') continue;
		const childHandler = router.getHandler(scheme);
		const childIsDir = await probeChildIsDirectory(childHandler, childUrl, context);
		if (childIsDir) {
			await fs.mkdir(childAbs, { recursive: true, mode: MATERIALIZED_DIR_MODE });
			await expandDirectory({ router, context, url: childUrl, dirAbs: childAbs, depth: depth + 1, budget });
			continue;
		}
		// info 文件子项：resolve 取内容；单个子项失败跳过不阻断整树
		try {
			const resource = await router.resolve(childUrl, context);
			if (resource.isDirectory) continue;
			const written = await writeMaterializedFile(childAbs, resource.content, budget);
			if (!written) return;
		} catch {
			// info 不可解析子项跳过（目录整体仍可用）
		}
	}
}

/** 子项目录探测入参（借用 handler 判定形态） */
interface ProbeChildInput {
	/** scheme handler */
	handler: ProtocolHandler | undefined;
	/** 子项 URL */
	url: string;
	/** 解析上下文 */
	context: ResolveContext;
}

/**
 * 探测子项是否目录：readDirectory 可读即目录，否则按 resolve 形态判定。
 * @param input 探测入参
 * @returns 判定为目录时 true（探测失败按文件处理）
 */
async function probeChildIsDirectory(
	handler: ProtocolHandler | undefined,
	url: string,
	context: ResolveContext,
): Promise<boolean> {
	const probe: ProbeChildInput = { handler, url, context };
	if (await readDirectoryEntries(probe.handler, probe.url, probe.context)) return true;
	try {
		const resource = await handler?.resolve(parseInternalUrl(url), context);
		return resource?.isDirectory === true;
	} catch {
		return false;
	}
}

/**
 * 解析资源内容（统一把 handler 错误分类为协议错误）。
 * @param router 路由器
 * @param url 资源 URL
 * @param context 解析上下文
 * @returns 解析出的资源；解析失败按 errno 上抛
 */
export async function resolveUrlResource(router: IdeUrlRouter, url: string, context: ResolveContext) {
	try {
		return await router.resolve(url, context);
	} catch (error) {
		throw toUrlShellFsError(error, context.signal);
	}
}
