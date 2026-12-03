/**
 * Super-agent HTTP 客户端：按路由契约构造路径与请求，统一错误四分类
 *
 * 不在组件内直接发请求：页面通过 useSuperAgentQuery / useSuperAgentAction 使用。
 */
import { getHarnessHttp } from './harnessHttp';
import type {
	SuperAgentRouteBody,
	SuperAgentRouteKey,
	SuperAgentRouteQuery,
	SuperAgentRouteResponse,
} from '../../../../../../../shared/ide/superagent/api';
import { isSaUserErrorMissing, type SaUserErrorCode } from '../../../../../../../shared/ide/superagent/codes';

/** Super-agent 路由基础前缀（nodeServer /api 下） */
const BASE = '/ai/superagent';

/** 错误分类：网络不可达 / 目标不存在 / 系统问题 / 用户操作问题 */
export type SuperAgentErrorKind = 'unreachable' | 'missing' | 'issues' | 'user';

/** 客户端错误（带分类与可读文案） */
export class SuperAgentError extends Error {
	constructor(
		readonly kind: SuperAgentErrorKind,
		message: string,
		/** 契约错误码（后端按码返回时存在） */
		readonly code?: SaUserErrorCode,
	) {
		super(message);
		this.name = 'SuperAgentError';
	}
}

/** 请求入参 */
export interface RouteCallOptions<K extends SuperAgentRouteKey> {
	/** 路径参数（:key / :id 等） */
	params?: Record<string, string>;
	/** 查询参数 */
	query?: SuperAgentRouteQuery<K>;
	/** 请求体 */
	body?: SuperAgentRouteBody<K>;
	/** 单次请求超时（毫秒）；不传走实例默认（30s）。轮询类调用应传短超时，保证断连在相邻周期内暴露 */
	timeout?: number;
	/** 中止信号（发送中点「停止」时取消在途请求） */
	signal?: AbortSignal;
}

/**
 * 拆分路由键为方法与模板路径。
 * @param route 路由键（如 'GET tickets/:id'）
 * @returns 方法与路径
 */
function splitRoute(route: SuperAgentRouteKey): { method: 'GET' | 'POST' | 'PUT'; path: string } {
	const [method, path] = route.split(' ');
	return { method: method as 'GET' | 'POST' | 'PUT', path };
}

/**
 * 用 params 填充路径模板（缺参数时抛客户端错误）。
 * @param template 路径模板
 * @param params 路径参数
 * @returns 实际路径
 */
function fillPath(template: string, params?: Record<string, string>): string {
	return template.replace(/:(\w+)/g, (_match, name: string) => {
		const value = params?.[name];
		if (!value) {
			throw new SuperAgentError('user', `缺少路径参数：${name}`);
		}
		return encodeURIComponent(value);
	});
}

/** 错误响应体最小形状 */
interface ErrorBodyShape {
	/** 契约错误码 */
	code?: string;
	/** 文案 */
	message?: string;
	/** 备选文案 */
	error?: string;
}

/**
 * 从响应体提取可读文案。
 * @param body 响应体
 * @returns 文案
 */
function readMessage(body: unknown): string | undefined {
	if (!body || typeof body !== 'object') {
		return typeof body === 'string' && body.trim() ? body.trim() : undefined;
	}
	const record = body as ErrorBodyShape;
	const text = record.message ?? record.error;
	return typeof text === 'string' && text.trim() ? text.trim() : undefined;
}

/**
 * 把任意异常归一为分类错误。
 * @param error 原始异常
 * @returns 分类错误
 */
function toSuperAgentError(error: unknown): SuperAgentError {
	const candidate = error as {
		response?: { status?: number; data?: unknown };
		code?: string;
		message?: string;
	};
	// info 无 response 视为服务不可达（后端未启动 / 端口未就绪）
	if (!candidate?.response) {
		return new SuperAgentError('unreachable', '后端服务不可达，请确认已启动后重试');
	}
	const { status, data } = candidate.response;
	const code = typeof (data as ErrorBodyShape | null)?.code === 'string'
		? ((data as ErrorBodyShape).code as SaUserErrorCode)
		: undefined;
	const message = readMessage(data) ?? candidate.message ?? '请求失败';
	if (status === 404) {
		return new SuperAgentError('missing', message, code);
	}
	// info 契约错误码：类别为 missing 归 missing，其余按用户操作问题
	if (code) {
		const kind: SuperAgentErrorKind = isSaUserErrorMissing(code) ? 'missing' : 'user';
		return new SuperAgentError(kind, message, code);
	}
	if (typeof status === 'number' && status >= 500) {
		return new SuperAgentError('issues', message);
	}
	if (typeof status === 'number' && status >= 400) {
		return new SuperAgentError('user', message);
	}
	return new SuperAgentError('issues', message);
}

/**
 * 调用一条 Super-agent 路由（契约类型驱动，返回已解包的数据）。
 * @param route 路由键
 * @param options 路径参数 / 查询 / 请求体
 * @returns 响应数据
 * @throws SuperAgentError 分类错误
 */
export async function callSuperAgent<K extends SuperAgentRouteKey>(
	route: K,
	options: RouteCallOptions<K> = {},
): Promise<SuperAgentRouteResponse<K>> {
	const { method, path } = splitRoute(route);
	// info 契约路径可能不带前导斜杠（如 'executor/pause'），统一补齐避免拼出错误地址
	const normalized = path.startsWith('/') ? path : `/${path}`;
	const url = `${BASE}${fillPath(normalized, options.params)}`;
	try {
		const response = await getHarnessHttp().request<SuperAgentRouteResponse<K>>({
			url,
			method,
			...(options.query ? { params: options.query } : {}),
			...(options.body !== undefined ? { data: options.body } : {}),
			// info 轮询传短超时：断连必须在相邻轮询周期内暴露，否则过期 seq 会吞掉错误
			...(options.timeout !== undefined ? { timeout: options.timeout } : {}),
			// info 中止信号透传（发送中「停止」入口）
			...(options.signal ? { signal: options.signal } : {}),
		});
		return response.data;
	} catch (error) {
		// info 主动中止原样上抛（保留 ERR_CANCELED 标记），调用方按静默收尾处理
		if ((error as { code?: unknown })?.code === 'ERR_CANCELED') {
			throw error;
		}
		throw toSuperAgentError(error);
	}
}

/** 契约类型再导出（页面只用类型，不碰实现） */
export type {
	SuperAgentRouteKey,
	SuperAgentRouteQuery,
	SuperAgentRouteResponse,
} from '../../../../../../../shared/ide/superagent/api';
