/**
 * xd:// 协议 handler：会话绑定虚拟工具设备路由。
 *
 * 读 = 设备清单（xd://）/ 单设备用法文档（xd://<tool>）/ 具名文档主题
 * （xd://<tool>/<topic>）；写 = JSON payload 经 schema 校验后派发到设备工具。
 *
 * 写门 tier 由 deviceWriteTier 按设备+payload 动态决定：任何解析失败
 * fail-closed 到 exec（绝不静默放行）。外层 write 门按设备 tier 审批后
 * 打标 xdevApproved，防止内层工具二次弹审批。
 */
import {
	parseXdTopicUrl,
	parseXdUrl,
	stripXdUrlPrefix,
	XD_URL_PREFIX,
} from './ideToolLoadModeCore';
import {
	dispatchXdevTool,
	renderXdevStateDocsTopic,
	resolveMountedXdevTool,
	resolveXdevTool,
	xdevListing,
	type XdevDispatch,
	type XdevState,
} from './ideXdevCore';
// info 实现判定：派发时刻固化档位/只读声明，判定侧按 toolCallId 读取
import { recordPrewalkXdevDispatch } from './prewalk/prewalkXdevDispatchStore';
import type {
	InternalResource,
	InternalUrl,
	InternalWriteResult,
	ResolveContext,
	SchemeSpec,
	UrlToolContext,
	UrlToolSession,
	UrlToolTier,
	ProtocolHandler,
	WriteContext,
} from './ideUrlRouterTypes';

/** xd:// scheme 声明：device backing、文档行选择器、不可变、转录卡片折叠 */
const XD_SPEC: SchemeSpec = {
	backing: 'device',
	// 文档读取接受尾部行选择器（xd://<tool>/<topic>:1-200）；写入侧由路由层拒绝任何选择器
	selectors: 'lines',
	immutable: true,
	compactTranscript: true,
	write: {
		via: 'handler',
		payload: 'text',
		scope: 'device',
		tier: (url, content, session) => deviceWriteTier(url, content, session),
	},
};

/**
 * 派生设备审批键：能解析到设备时取规范工具名，使别名/漂移拼写与规范拼写共用
 * 同一套审批规则；解析失败时退回请求拼写（执行通道随后诚实报错，审批 fail-closed）。
 * @param state 设备状态
 * @param requestedName 请求中的设备名
 * @returns 审批键（xd://<设备名>）
 */
function xdevApprovalKey(state: XdevState, requestedName: string): string {
	const inst = resolveXdevTool(state, requestedName);
	return `${XD_URL_PREFIX}${inst?.name ?? requestedName}`;
}

/**
 * 设备写审批档位：解析设备并读取其针对 payload 的参数化档位，
 * policyKey 指向规范工具名（外层门按 `xd://<tool>` 粒度匹配规则）。
 * 任何失败 fail-closed 到 exec。
 * @param url 解析后的 xd:// URL
 * @param content 写入内容（JSON args）
 * @param session 调用工具会话
 * @returns 审批决策（tier + policyKey）
 */
function deviceWriteTier(
	url: InternalUrl,
	content: string | undefined,
	session: UrlToolSession | undefined,
): { tier: UrlToolTier; policyKey?: string } {
	// info 会话缺失 fail-closed（设备是会话绑定面）
	if (!session) return { tier: 'exec', policyKey: XD_SPEC_WRITE_KEY };
	const state = readXdevStateFromSession(session);
	// info 状态缺失 fail-closed
	if (!state) return { tier: 'exec', policyKey: XD_SPEC_WRITE_KEY };
	// info 根 URL 无目标设备：按通用设备写档
	const parsed = parseXdUrl(url.rawHref ?? url.href);
	if (!parsed || parsed.name === null) {
		return { tier: 'exec', policyKey: XD_SPEC_WRITE_KEY };
	}
	// info 审批键只认规范工具名：别名拼写不得另开一套审批规则
	const policyKey = xdevApprovalKey(state, parsed.name);
	const inst = resolveXdevTool(state, parsed.name);
	// info help 派发零副作用：read 档
	if (content === undefined || /^\s*(\?|help)?\s*$/i.test(content)) {
		return { tier: 'read', policyKey };
	}
	// info 解析设备并读取参数化档位；未激活设备 fail-closed（执行时会诚实报错）
	if (!inst) return { tier: 'exec', policyKey };
	let tier: UrlToolTier = 'exec';
	try {
		// info args 预解析失败按 exec 处理（执行通道会给出精确错误）
		tier = inst.approvalTier?.(safeParseArgs(content)) ?? 'exec';
	} catch {
		tier = 'exec';
	}
	return { tier, policyKey };
}

/** 通用设备写档 policyKey（无具体设备目标时） */
const XD_SPEC_WRITE_KEY = `${XD_URL_PREFIX}<device>`;

/** 会话上挂载的设备状态存取键（装配侧经 session 注入） */
const XDEV_STATE_SESSION_KEY = 'xdevState';

/**
 * 从工具会话读取设备状态（装配侧经 UrlToolSession.xdevState 注入）。
 * @param session 工具会话
 * @returns 设备状态；未挂载时 undefined
 */
function readXdevStateFromSession(session: UrlToolSession): XdevState | undefined {
	const candidate = session.xdevState;
	return isXdevStateLike(candidate) ? (candidate as unknown as XdevState) : undefined;
}

/**
 * 判定候选对象是否为设备状态形状（防任意对象误注入）。
 * @param value 候选值
 * @returns 形状匹配时 true
 */
function isXdevStateLike(value: unknown): value is Required<NonNullable<UrlToolSession['xdevState']>> {
	if (typeof value !== 'object' || value === null) return false;
	const shaped = value as { tools?: unknown; mountedNames?: unknown; isActive?: unknown };
	return (
		shaped.tools instanceof Map &&
		shaped.mountedNames instanceof Set &&
		typeof shaped.isActive === 'function'
	);
}

/**
 * 安全解析 JSON args（deviceWriteTier 预解析用；失败返回空对象交由执行通道报错）。
 * @param content 写入内容
 * @returns 解析结果；失败时空对象
 */
function safeParseArgs(content: string): Record<string, unknown> {
	try {
		const parsed = JSON.parse(content) as unknown;
		if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
			return parsed as Record<string, unknown>;
		}
	} catch {
		// info 解析失败返回空对象
	}
	return {};
}

/**
 * 从内层设备执行结果读取 useless 标志（结构透传；不依赖 any）。
 * 问题上报/结论类设备可在结果上标记 useless（模型侧不重复尝试）；
 * 本仓库暂无该类设备，通道按结构判定预留并生效。
 * @param result 内层执行结果
 * @returns 是否携带 useless=true
 */
function readUselessFlag(result: { text: string; details?: unknown; isError?: boolean }): boolean {
	const flagged = (result as { useless?: unknown }).useless;
	return flagged === true;
}

/**
 * xd:// 协议 handler。
 * 会话绑定：resolve/write 均要求 ResolveContext/WriteContext.session 提供
 * xdevState（装配侧注入）；缺省时诚实报错而非静默空清单。
 */
export class IdeXdevProtocolHandler implements ProtocolHandler {
	readonly scheme = 'xd';
	readonly spec = XD_SPEC;

	/**
	 * 读路径：xd:// → 设备清单；xd://<tool> → 文档+schema；xd://<tool>/<topic> → 具名主题。
	 * @param url 已解析 URL
	 * @param context 调用方上下文（session.xdevState 必需）
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {		const state = requireXdevState(context?.session);
		const href = url.rawHref ?? url.href;
		// info 具名文档主题（xd://<tool>/<topic>）先行判定（parseXdUrl 会拒绝带 / 的形态）
		const topic = parseXdTopicUrl(href);
		if (topic) {
			return {
				url: href,
				content: renderXdevStateDocsTopic(state, topic.name, topic.topic),
				contentType: 'text/markdown',
				immutable: true,
			};
		}
		// info 设备形态判定
		const target = parseXdUrl(href);
		if (!target) {
			throw new Error(`Invalid xd:// URL: ${href}`);
		}
		// info 根 URL：设备清单（发现主入口）
		if (target.name === null) {
			return {
				url: XD_URL_PREFIX,
				content: xdevListing(state),
				contentType: 'text/plain',
				immutable: true,
			};
		}
		// info 单设备文档（挂载设备优先；顶层激活设备也可读文档）
		const inst = resolveMountedXdevTool(state, target.name) ?? resolveXdevTool(state, target.name);
		if (!inst) {
			throw new Error(
				`No such tool: ${XD_URL_PREFIX}${target.name}. Mounted devices: ${[...state.mountedNames].join(', ')}.`,
			);
		}
		return {
			url: href,
			content: renderXdevStateDocsTopic(state, target.name),
			contentType: 'text/markdown',
			immutable: true,
		};
	}

	/**
	 * 补全：挂载设备名 + 顶层激活工具名（read xd:// 的发现面）。
	 * @param query 斜杠后已键入文本（模糊过滤）
	 * @param context 调用方上下文（session.xdevState 提供设备清单）
	 * @returns 候选（value 为设备名；无状态时为空）
	 */
	async complete(query?: string, context?: ResolveContext): Promise<Array<{ value: string; description?: string }>> {
		const session = context?.session;
		const state = session ? readXdevStateFromSession(session) : undefined;
		if (!state) return [];
		const names = new Set<string>([...state.mountedNames]);
		for (const name of state.tools.keys()) {
			names.add(name);
		}
		const lower = (query ?? '').toLowerCase();
		return [...names]
			.filter((name) => name.toLowerCase().includes(lower))
			.map((name) => ({ value: name, description: 'device' }));
	}

	/**
	 * 写路径：JSON payload 派发到设备工具。
	 * 根 URL 拒绝并列出设备；help 分流返回文档；执行结果包装为模型可见文本。
	 * 写入必须携带工具调用上下文（write 工具传输面；缺 toolCall 拒绝，防绕过写门直发）。
	 * @param url 已解析 URL
	 * @param content 内容
	 * @param context 写上下文（toolCall 必需，承载 xdevApproved 打标与 onUpdate）
	 * @returns 写结果（details.xdev 供渲染层委托）
	 */
	async write(url: InternalUrl, content: string, context?: WriteContext): Promise<InternalWriteResult> {
		const session = requireXdevSession(context?.session);
		const state = requireXdevState(session);
		const target = parseXdUrl(url.rawHref ?? url.href);
		// info 根 URL 不可执行：列出设备引导
		if (!target || target.name === null) {
			throw new Error(
				`write xd:// 需要设备名（xd://<tool>）。可用设备：\n${xdevListing(state)}`,
			);
		}
		const canonicalName = stripXdUrlPrefix(target.name);
		const toolCall = context?.toolCall;
		if (!toolCall) {
			throw new Error(`xd://${canonicalName} 只能由 write 工具写入（缺少工具调用上下文）。`);
		}
		// info 内层审批键按实际目标规范名派生：入参上下文携带的键一律覆盖，防止跨目标复用
		const xdevPolicyKey = resolveXdevTool(state, canonicalName)?.name ?? canonicalName;
		const { result, xdev } = await dispatchXdevTool(state, canonicalName, content, {
			signal: context?.signal,
			onUpdate: (partial) => toolCall.onUpdate?.(partial),
			// info toolCall.id 经上下文透传给内层执行（dispatch 无独立 id 入参，经 context 通道携带）
			context: { ...(toolCall.context ?? {}), toolCallId: toolCall.id, xdevPolicyKey } as Record<string, unknown>,
		});
		// info 实现判定元数据：档位与只读声明在派发时刻固化，供「实现即交接」判定消费
		recordPrewalkXdevDispatch(toolCall.id, {
			...(xdev.tier ? { tier: xdev.tier } : {}),
			...(xdev.readOnlyHint !== undefined ? { readOnlyHint: xdev.readOnlyHint } : {}),
		});
		// info 结果内容：文本块 + 设备透传的图片块（截图类设备经 xd:// 也能直达模型）
		const resultContent: Array<{ type: 'text'; text: string } | { type: 'image'; mimeType?: string; data: string }> = [
			{ type: 'text', text: result.text },
		];
		for (const image of result.images ?? []) {
			resultContent.push({ type: 'image', data: image.data, mimeType: image.mimeType });
		}
		return {
			content: resultContent,
			details: { xdev: { ...xdev, inner: result.details ?? xdev.inner } },
			isError: result.isError,
			// info useless 日志结构透传：内部设备结果携带 useless=true 时同步到写结果（模型侧不重复尝试）
			...(readUselessFlag(result) ? { useless: true } : {}),
		};
	}
}

/**
 * 要求上下文携带工具会话（设备派发必需）。
 * @param session 候选会话
 * @returns 工具会话
 */
function requireXdevSession(session: UrlToolSession | undefined): UrlToolSession {
	if (!session) {
		throw new Error('xd:// 设备是会话绑定资源：本次调用缺少会话上下文。');
	}
	return session;
}

/**
 * 要求会话携带设备状态（装配侧注入）。
 * @param session 工具会话
 * @returns 设备状态
 */
function requireXdevState(session: UrlToolSession | undefined): XdevState {
	const resolved = session ? readXdevStateFromSession(session) : undefined;
	if (!resolved) {
		throw new Error('xd:// 设备状态未挂载：装配侧未向会话注入 xdevState。');
	}
	return resolved;
}

/**
 * 从写门决策中提取设备 policyKey（外层审批规则匹配用）。
 * @param dispatch 设备派发元数据
 * @returns policyKey（xd://<device>）
 */
export function xdevPolicyKeyOf(dispatch: XdevDispatch): string {
	return `${XD_URL_PREFIX}${dispatch.tool}`;
}

/**
 * 判定工具上下文是否已审批打标（内层二次审批短路判定用）。
 * @param context 工具上下文
 * @returns 已打标时 true
 */
export function isXdevApprovedContext(context: UrlToolContext | undefined): boolean {
	return context?.xdevApproved === true;
}

/** 供测试注水的会话状态键导出（装配侧同样使用） */
export const XDEV_STATE_KEY = XDEV_STATE_SESSION_KEY;
