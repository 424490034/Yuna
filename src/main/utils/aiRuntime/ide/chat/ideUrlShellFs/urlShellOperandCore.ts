/**
 * 操作数位置解析核心：普通词 / 重定向 / cd 目标的 URL → 宿主路径分派。
 *
 * 各位置共用同一条路由与门禁链：读操作数经读档位门禁后定位或物化，
 * 写操作数先过写档位门禁（含审批注入缝）再定位，reply 档只登记临时
 * 回复槽文件、投递在 finalize 期发生。
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import type { IdeUrlRouter } from '../ideUrlRouterCore';
import type { UrlToolSession, UrlToolTier } from '../ideUrlRouterTypes';
import type { UrlShellPathResolver } from './urlShellPathResolverCore';
import { expandUrlGlobOperand, firstUrlGlobIndex } from './urlShellGlobCore';
import { parseUrlShellPath, type UrlShellPath } from './urlShellPathCore';
import { assertUrlShellWriteAllowed, assertUrlShellWriteTierAllowed } from './urlShellRouteCore';
import { materializeUrlFile, materializeUrlTree } from './urlShellMaterializeCore';
import { UrlFsError, type PreparedReplySink, type UrlShellApprovalFn } from './types';

/** 操作数解析上下文（会话装配一次，各位置共享） */
export interface UrlShellOperandContext {
	/** 路径解析引擎 */
	resolver: UrlShellPathResolver;
	/** 路由器（写门禁与物化消费） */
	router: IdeUrlRouter;
	/** 命令获批档位 */
	tier: UrlToolTier;
	/** 会话绑定（写决策消费） */
	session?: UrlToolSession;
	/** 审批注入缝（缺省 fail-closed） */
	requestApproval?: UrlShellApprovalFn;
	/** 用户回复回调是否注入（决定 out:// 写可达） */
	replyEnabled: boolean;
}

/**
 * 普通读操作数解析：glob 展开或单路径定位。
 * @param ctx 操作数解析上下文
 * @param url 层级 URL
 * @param quoted 原文是否带引号（带引号不展开 glob）
 * @param tempDirFn 惰性取临时根目录
 * @returns 改写目标路径列表（零命中抛 ENOENT）
 */
export async function resolveUrlOperands(
	ctx: UrlShellOperandContext,
	url: string,
	quoted: boolean,
	tempDirFn: () => Promise<string>,
): Promise<string[]> {
	const route = ctx.resolver.route(url);
	const urlPath = parseUrlShellPath(url, route.spec);
	if (!quoted && firstUrlGlobIndex(urlPath.segments) !== -1) {
		const matches = await expandUrlGlobOf(ctx, urlPath, tempDirFn);
		if (matches.length === 0) throw new UrlFsError('ENOENT', `No matches for URL glob: ${url}`);
		return matches;
	}
	return [await ctx.resolver.resolveReadPath(route, url, tempDirFn)];
}

/**
 * 重定向读目标（`<`）解析：单路径，不做 glob（POSIX 语义）。
 * @param ctx 操作数解析上下文
 * @param url 层级 URL
 * @param tempDirFn 惰性取临时根目录
 * @returns 宿主路径
 */
export async function resolveUrlInputTarget(
	ctx: UrlShellOperandContext,
	url: string,
	tempDirFn: () => Promise<string>,
): Promise<string> {
	const route = ctx.resolver.route(url);
	return ctx.resolver.resolveReadPath(route, url, tempDirFn);
}

/**
 * cd 目录目标解析：目录形态；glob 目标必须唯一命中。
 * @param ctx 操作数解析上下文
 * @param url 层级 URL
 * @param quoted 原文是否带引号
 * @param tempDirFn 惰性取临时根目录
 * @returns 宿主目录路径
 */
export async function resolveUrlCdTarget(
	ctx: UrlShellOperandContext,
	url: string,
	quoted: boolean,
	tempDirFn: () => Promise<string>,
): Promise<string> {
	const route = ctx.resolver.route(url);
	const urlPath = parseUrlShellPath(url, route.spec);
	if (!quoted && firstUrlGlobIndex(urlPath.segments) !== -1) {
		const matches = await expandUrlGlobOf(ctx, urlPath, tempDirFn);
		if (matches.length !== 1) {
			throw new UrlFsError('EINVAL', `cd target must match exactly one path: ${url}`);
		}
		return matches[0];
	}
	return ctx.resolver.resolveDirectoryPath(route, url, tempDirFn);
}

/**
 * 重定向写目标解析：reply 档建临时回复槽，其余经写门禁后定位宿主路径。
 * @param ctx 操作数解析上下文
 * @param url 层级 URL
 * @param sinks 回复槽登记清单（reply 档追加）
 * @param tempDirFn 惰性取临时根目录
 * @returns 写目标宿主路径
 */
export async function resolveUrlWriteTarget(
	ctx: UrlShellOperandContext,
	url: string,
	sinks: PreparedReplySink[],
	tempDirFn: () => Promise<string>,
): Promise<string> {
	const route = ctx.resolver.route(url);
	const { spec, scheme } = route;
	// info reply 档（out://）：改写期建槽文件，finalize 期投递
	if (spec.write?.scope === 'reply') {
		if (!ctx.replyEnabled) {
			throw new UrlFsError('EROFS', `${scheme}:// replies reach the user only from a foreground command: ${url}`);
		}
		await assertUrlShellWriteTierAllowed({
			router: ctx.router,
			url,
			route,
			tier: ctx.tier,
			session: ctx.session,
			requestApproval: ctx.requestApproval,
		});
		// info 每次打开都是全新空缓冲（`>` 截断与 `>>` 追加均落到新槽）
		const dir = await tempDirFn();
		const tempPath = path.join(dir, `reply-${sinks.length + 1}-${Date.now().toString(36)}.txt`);
		await fs.writeFile(tempPath, '', 'utf8');
		sinks.push({ url, tempPath, maxBytes: spec.write?.maxBytes ?? Number.POSITIVE_INFINITY });
		return tempPath;
	}
	await assertUrlShellWriteAllowed({
		router: ctx.router,
		url,
		route,
		tier: ctx.tier,
		session: ctx.session,
		requestApproval: ctx.requestApproval,
	});
	// info sandbox 类别：写前确保会话 scratch 根存在
	if (spec.write?.scope === 'sandbox') await ctx.resolver.ensureSandboxRoot(scheme);
	const located = await ctx.resolver.locate(url, { create: true });
	if (located === null) throw new UrlFsError('ENOENT', `Cannot locate write target: ${url}`);
	return located;
}

/**
 * glob 操作数经解析引擎展开（file-backed 宿主遍历 / 虚拟叶子枚举）。
 * @param ctx 操作数解析上下文
 * @param urlPath URL 词法切分
 * @param tempDirFn 惰性取临时根目录
 * @returns 展开后的宿主路径列表
 */
async function expandUrlGlobOf(
	ctx: UrlShellOperandContext,
	urlPath: UrlShellPath,
	tempDirFn: () => Promise<string>,
): Promise<string[]> {
	const handler = ctx.router.getHandler(urlPath.scheme);
	return expandUrlGlobOperand(
		{
			hostBacked: handler?.spec.backing === 'file' && handler.locate !== undefined,
			locatePrefix: (target) => ctx.resolver.locate(target, { directory: true, create: false }),
			enumerateLeaves: () => ctx.resolver.enumerateLeaves(urlPath.scheme),
			materializeFile: (target, content) =>
				materializeUrlFileWith(tempDirFn(), target, content),
			materializeTree: async (target) =>
				materializeUrlTree({
					router: ctx.router,
					context: ctx.resolver.context,
					url: target,
					tempDir: await tempDirFn(),
				}),
		},
		urlPath.root,
		urlPath.segments,
	);
}

/**
 * 物化文件内容为宿主路径（临时目录延迟解析后再写入）。
 * @param tempDirPromise 临时根目录
 * @param url 资源 URL
 * @param content 资源内容
 * @returns 物化路径
 */
async function materializeUrlFileWith(
	tempDirPromise: Promise<string>,
	url: string,
	content: string,
): Promise<string> {
	return materializeUrlFile(await tempDirPromise, url, content);
}
