/**
 * URL 路径路由与读写门禁核心。
 *
 * 承担命令通道的三类判定：scheme 路由分发（file-backed 走 locate 回落真实
 * 文件系统、资源走 handler 渲染、未注册 scheme 按排除表走资源兜底）、读档位
 * 拒绝、写档位审批（含审批注入缝）；并把普通错误分类为 errno 风格错误码。
 */
import { IdeUrlRouter } from '../ideUrlRouterCore';
import type { ProtocolHandler, SchemeSpec, UrlToolTier } from '../ideUrlRouterTypes';
import { UrlFsError, type UrlShellApprovalFn } from './types';

/** 审批档位排序（read < write < exec），门禁比较用 */
const TIER_RANK: Readonly<Record<UrlToolTier, number>> = {
	read: 0,
	write: 1,
	exec: 2,
};

/** 资源兜底排除表：这三类 scheme 永不进入 URL 处理通道 */
const RESOURCE_FALLBACK_EXCLUDED: ReadonlySet<string> = new Set(['file', 'http', 'https']);

/** errno 风格错误码识别（宿主 fs 错误直通） */
const ERRNO_CODE_RE = /^E[A-Z0-9]+$/;

/** 拒绝类消息特征（handler 以普通 Error 报拒绝） */
const DENIED_MESSAGE_RE = /\b(?:not allowed|escapes|outside)\b/i;

/** 缺失类消息特征 */
const MISSING_MESSAGE_RE = /\b(?:not found|unknown|does not exist|no such|unavailable)\b/i;

/** MCP 资源未命中消息特征（errno 归 ENOENT，不落 EIO 兜底） */
const MCP_MISS_MESSAGE_RE = /\bno mcp server has resource\b/i;

/** 非法类消息特征 */
const INVALID_MESSAGE_RE = /\b(?:requires? an?|invalid|malformed)\b/i;

/** 命令通道的路由结果 */
export interface UrlShellRoute {
	/** 服务该 URL 的 handler（资源兜底解析时为兜底 handler） */
	handler: ProtocolHandler | undefined;
	/** scheme 声明契约 */
	spec: SchemeSpec;
	/** 小写 scheme */
	scheme: string;
}

/**
 * 按 scheme 把 URL 分流到 handler；未注册 scheme 按排除表走资源兜底。
 * file/http/https 排除后无 handler 即报 ENOENT（与资源兜底口径一致）。
 * @param router 路由器
 * @param input 层级 URL 输入
 * @param scheme 小写 scheme
 * @returns 路由结果；无 handler 抛 ENOENT
 */
export function routeUrlShellPath(router: IdeUrlRouter, input: string, scheme: string): UrlShellRoute {
	const handler = router.getHandler(scheme);
	if (handler) return { handler, spec: handler.spec, scheme };
	// info 未注册 scheme 仅在排除表之外且路由器可解析时走资源兜底
	if (!RESOURCE_FALLBACK_EXCLUDED.has(scheme) && router.canResolve(input)) {
		const spec = router.spec('mcp');
		if (spec) return { handler: router.getHandler('mcp'), spec, scheme };
	}
	throw new UrlFsError('ENOENT', `No handler for ${scheme}:// URLs: ${input}`);
}

/**
 * 读档位门禁：scheme 读档位超过命令获批档位即拒绝。
 * @param route 路由结果
 * @param tier 命令获批档位
 * @throws UrlFsError 读档位超限时抛 EACCES
 */
export function assertUrlShellReadAllowed(route: UrlShellRoute, tier: UrlToolTier): void {
	const readTier = route.spec.readTier ?? 'read';
	if (TIER_RANK[readTier] > TIER_RANK[tier]) {
		throw new UrlFsError(
			'EACCES',
			`${route.scheme}:// access needs ${readTier} approval; this command was approved at ${tier}`,
		);
	}
}

/**
 * 只读拒绝原因：虚拟资源、不可变或非文件管道写入一律 EROFS。
 * handler 自有写钩子的 scheme 明确提示「经写工具而非 shell 写入」。
 * @param scheme 小写 scheme
 * @param url 目标 URL
 * @param spec scheme 声明契约
 * @returns 只读拒绝错误
 */
export function urlShellReadOnlyError(scheme: string, url: string, spec: SchemeSpec): UrlFsError {
	return new UrlFsError(
		'EROFS',
		spec.write?.via === 'handler'
			? `${scheme}:// is written through the write tool, not the shell: ${url}`
			: `${scheme}:// is read-only: ${url}`,
	);
}

/** 写门禁入参 */
export interface UrlShellWriteGateInput {
	/** 路由器 */
	router: IdeUrlRouter;
	/** 目标 URL */
	url: string;
	/** 路由结果 */
	route: UrlShellRoute;
	/** 命令获批档位 */
	tier: UrlToolTier;
	/** 会话绑定（写决策消费） */
	session?: Parameters<IdeUrlRouter['writeTier']>[2];
	/** 审批注入缝（缺省 fail-closed） */
	requestApproval?: UrlShellApprovalFn;
}

/**
 * 写档位门禁（不含只读形态检查）：写决策 deny → 档位比较 → 超档走审批缝。
 * reply 档（out://）等 via=handler 目标只做档位判定，形态由调用分支自理。
 * @param input 门禁入参
 * @throws UrlFsError deny 抛 EROFS、超档未获批抛 EACCES
 */
export async function assertUrlShellWriteTierAllowed(input: UrlShellWriteGateInput): Promise<void> {
	const { router, url, route, tier } = input;
	const decision = router.writeTier(url, undefined, input.session);
	// info 写决策显式 deny：门禁即拒，不弹审批
	if (typeof decision !== 'string' && decision.policy === 'deny') {
		throw new UrlFsError('EROFS', decision.reason ?? `${route.scheme}:// is read-only: ${url}`);
	}
	const required = typeof decision === 'string' ? decision : decision.tier;
	if (TIER_RANK[required] <= TIER_RANK[tier]) return;
	// info 超档：经注入缝请求会话审批链（未注入视为未批准）
	const policyKey = (typeof decision === 'string' ? undefined : decision.policyKey) ?? route.scheme;
	const reason = typeof decision === 'string' ? undefined : decision.reason;
	if (input.requestApproval) {
		const approved = await input.requestApproval({ tier: required, reason }, policyKey, url);
		if (approved) return;
	}
	throw new UrlFsError('EACCES', `${route.scheme}:// writes need ${required} approval; this command was approved at ${tier}`);
}

/**
 * 写档位门禁：只读形态检查（无写策略 / 不可变 / 非文件管道）后走档位判定。
 * @param input 门禁入参
 * @throws UrlFsError 只读抛 EROFS、超档未获批抛 EACCES
 */
export async function assertUrlShellWriteAllowed(input: UrlShellWriteGateInput): Promise<void> {
	const spec = input.route.spec;
	// info 无写策略 / 不可变 / 非文件管道：shell 侧一律只读
	if (!spec.write || spec.immutable) throw urlShellReadOnlyError(input.route.scheme, input.url, spec);
	if (spec.write.via !== 'file') throw urlShellReadOnlyError(input.route.scheme, input.url, spec);
	await assertUrlShellWriteTierAllowed(input);
}

/**
 * 把任意异常分类为 errno 风格错误码（协议错误直通，其余按消息特征归类）。
 * @param error 任意异常
 * @param signal 调用方中止信号（中止时优先报 ECANCELED）
 * @returns errno 风格错误码
 */
export function classifyUrlShellError(error: unknown, signal?: AbortSignal): string {
	if (error instanceof UrlFsError) return error.code;
	if (signal?.aborted) return 'ECANCELED';
	const message = error instanceof Error ? error.message : String(error);
	const code = (error as NodeJS.ErrnoException | undefined)?.code;
	// info 宿主文件系统 errno 原样直通
	if (typeof code === 'string' && ERRNO_CODE_RE.test(code)) return code;
	// info handler 以普通 Error 报拒绝/缺失/非法：按消息特征归类
	if (DENIED_MESSAGE_RE.test(message)) return 'EACCES';
	if (MISSING_MESSAGE_RE.test(message) || MCP_MISS_MESSAGE_RE.test(message)) return 'ENOENT';
	if (INVALID_MESSAGE_RE.test(message)) return 'EINVAL';
	return 'EIO';
}

/**
 * 把任意异常包装为 UrlFsError（非协议错误按分类补码）。
 * @param error 任意异常
 * @param signal 调用方中止信号
 * @returns 协议错误原样返回，否则包装为带 errno 码的错误
 */
export function toUrlShellFsError(error: unknown, signal?: AbortSignal): UrlFsError {
	if (error instanceof UrlFsError) return error;
	const message = error instanceof Error ? error.message : String(error);
	return new UrlFsError(classifyUrlShellError(error, signal), message);
}
