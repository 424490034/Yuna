/**
 * URL 变更核心：rename / link 的跨 scheme 拒绝与同 scheme 宿主落盘。
 *
 * 文件系统等价口径：跨 scheme 的 rename/link 无法在单一宿主文件系统内
 * 原子完成，一律报 EXDEV（先于一切门禁判定）；同 scheme 仅 file-backed
 * 且可定位的条目可变更，目标经写档位门禁（含审批注入缝）后落到宿主
 * rename/link，宿主 errno 原样直通。
 */
import * as fs from 'node:fs/promises';

import type { IdeUrlRouter } from '../ideUrlRouterCore';
import type { UrlToolSession, UrlToolTier } from '../ideUrlRouterTypes';
import type { UrlShellPathResolver } from './urlShellPathResolverCore';
import { urlShellSchemeOf } from './urlShellPathCore';
import { assertUrlShellWriteAllowed, toUrlShellFsError } from './urlShellRouteCore';
import { UrlFsError, type UrlShellApprovalFn } from './types';

/** 变更操作种类（语义与文案共用） */
export type UrlShellMutateKind = 'rename' | 'link';

/** 变更依赖（会话侧装配一次，各操作共享） */
export interface UrlShellMutateContext {
	/** 路径解析引擎（路由/定位/建根） */
	resolver: UrlShellPathResolver;
	/** 路由器（写门禁消费） */
	router: IdeUrlRouter;
	/** 命令获批档位 */
	tier: UrlToolTier;
	/** 会话绑定（写决策消费） */
	session?: UrlToolSession;
	/** 审批注入缝（缺省 fail-closed） */
	requestApproval?: UrlShellApprovalFn;
}

/**
 * 跨 scheme 变更拒绝（文件系统 EXDEV 等价语义）。
 * @param kind 变更操作种类
 * @param from 源 URL
 * @param to 目标 URL
 * @throws UrlFsError scheme 不同抛 EXDEV
 */
export function assertUrlShellSameScheme(kind: UrlShellMutateKind, from: string, to: string): void {
	const fromScheme = urlShellSchemeOf(from);
	const toScheme = urlShellSchemeOf(to);
	if (fromScheme !== toScheme) {
		throw new UrlFsError('EXDEV', `Cannot ${kind} across URL schemes: ${from} -> ${to}`);
	}
}

/**
 * 同 scheme rename：源条目被宿主 rename 移动到目标位置。
 * @param ctx 变更依赖
 * @param from 源 URL
 * @param to 目标 URL
 */
export async function renameUrlShellEntry(ctx: UrlShellMutateContext, from: string, to: string): Promise<void> {
	await mutateUrlShellEntry(ctx, 'rename', from, to);
}

/**
 * 同 scheme link：目标成为源条目的宿主硬链接。
 * @param ctx 变更依赖
 * @param from 源 URL
 * @param to 目标 URL
 */
export async function linkUrlShellEntry(ctx: UrlShellMutateContext, from: string, to: string): Promise<void> {
	await mutateUrlShellEntry(ctx, 'link', from, to);
}

/**
 * 变更执行：跨 scheme EXDEV → 双端 file-backed 校验 → 目标写门禁 → 宿主变更。
 * @param ctx 变更依赖
 * @param kind 变更操作种类
 * @param from 源 URL
 * @param to 目标 URL
 * @throws UrlFsError 跨 scheme 抛 EXDEV、非 file-backed 抛 ENOTSUP、源缺失抛 ENOENT
 */
async function mutateUrlShellEntry(
	ctx: UrlShellMutateContext,
	kind: UrlShellMutateKind,
	from: string,
	to: string,
): Promise<void> {
	// info 跨 scheme 一律 EXDEV（先于一切门禁：跨 scheme 变更无法在单一宿主文件系统内原子完成）
	assertUrlShellSameScheme(kind, from, to);
	const fromRoute = ctx.resolver.route(from);
	const toRoute = ctx.resolver.route(to);
	const fromLocatable = fromRoute.spec.backing === 'file' && fromRoute.handler?.locate !== undefined;
	const toLocatable = toRoute.spec.backing === 'file' && toRoute.handler?.locate !== undefined;
	if (!fromLocatable || !toLocatable) {
		throw new UrlFsError(
			'ENOTSUP',
			`${kind} needs file-backed URLs on both ends: ${from} -> ${to}`,
		);
	}
	// info 目标写档位门禁（超档经审批注入缝；缺省 fail-closed）
	await assertUrlShellWriteAllowed({
		router: ctx.router,
		url: to,
		route: toRoute,
		tier: ctx.tier,
		session: ctx.session,
		requestApproval: ctx.requestApproval,
	});
	// info sandbox 类别：变更前确保会话 scratch 根存在
	if (toRoute.spec.write?.scope === 'sandbox') await ctx.resolver.ensureSandboxRoot(toRoute.scheme);
	const source = await ctx.resolver.locate(from, { create: false });
	if (source === null) throw new UrlFsError('ENOENT', `No such entry: ${from}`);
	const target = await ctx.resolver.locate(to, { create: true });
	if (target === null) throw new UrlFsError('ENOENT', `Cannot locate ${kind} target: ${to}`);
	try {
		if (kind === 'rename') await fs.rename(source, target);
		else await fs.link(source, target);
	} catch (error) {
		// info 宿主 errno（EEXIST/EPERM/EXDEV 等）原样直通
		throw toUrlShellFsError(error, ctx.resolver.context.signal);
	}
}
