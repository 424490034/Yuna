// info IDE 调试（DAP）API hooks：会话/栈/作用域/变量/适配器查询 + 执行 action + 断点管理
// info 全部走 nodeServer POST；执行类审批卡由既有 tool_approval_request 事件弹出，本层只负责请求

import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import type { IdeDapSessionSnapshot } from '../types/ipcTypes';

/** 统一失败面 */
interface DapFailure {
	ok: boolean;
	error?: string;
	message?: string;
}

/** 会话查询入参 */
export interface DapSessionQueryBody {
	/** 聊天线程 id（缺省取活跃会话） */
	threadId?: string;
	/** DAP 会话 id（交叉校验用） */
	sessionId?: string;
}

/** 会话列表响应 */
export interface DapSessionListResponse extends DapFailure {
	sessions?: IdeDapSessionSnapshot[];
	active?: IdeDapSessionSnapshot | null;
}

/** DAP 栈帧 */
export interface DapStackFrame {
	id: number;
	name: string;
	source?: { path?: string; name?: string };
	line?: number;
	column?: number;
}

/** 栈查询响应 */
export interface DapStackResponse extends DapFailure {
	stackFrames?: DapStackFrame[];
}

/** DAP 作用域 */
export interface DapScope {
	name: string;
	variablesReference: number;
}

/** 作用域查询响应 */
export interface DapScopesResponse extends DapFailure {
	scopes?: DapScope[];
}

/** DAP 变量 */
export interface DapVariable {
	name: string;
	value: string;
	type?: string;
	/** 子变量引用（0 表示无子级） */
	variablesReference: number;
}

/** 变量树节点 */
export interface DapVariableNode extends DapVariable {
	/** 已展开子节点 */
	children?: DapVariableNode[];
}

/** 变量树 */
export interface DapVariableTree {
	scopes: DapScope[];
	nodes: DapVariableNode[];
}

/** 变量查询响应（平铺列表或变量树二选一） */
export interface DapVariablesResponse extends DapFailure {
	variables?: DapVariable[];
	tree?: DapVariableTree;
}

/** 适配器条目 */
export interface DapAdapterItem {
	id: string;
	command: string;
	commandPath: string | null;
	available: boolean;
	languages: readonly string[];
	installHint: string;
}

/** 适配器清单响应 */
export interface DapAdaptersResponse extends DapFailure {
	adapters?: DapAdapterItem[];
	availableIds?: string[];
}

/** 执行 action 入参 */
export interface DapActionBody {
	/** 聊天线程 id */
	threadId?: string;
	/** DAP 会话 id */
	sessionId?: string;
	/** 调试 action 名 */
	action: string;
	/** action 参数 */
	params?: Record<string, unknown>;
	/** 窗口标识（主进程窗口路由用） */
	yunaWinId?: string;
}

/** 执行 action 结果 */
export interface DapActionResult {
	text: string;
	details?: Record<string, unknown>;
}

/** 执行 action 响应 */
export interface DapActionResponse extends DapFailure {
	result?: DapActionResult;
}

/** 断点条目 */
export interface DapBreakpointItem {
	/** 文件绝对路径 */
	file: string;
	line: number;
	condition?: string;
	hitCondition?: string;
	verified?: boolean;
	message?: string;
}

/** 断点管理入参 */
export interface DapBreakpointsBody {
	op: 'set' | 'remove' | 'list';
	threadId?: string;
	file: string;
	line?: number;
	condition?: string;
	hitCondition?: string;
	yunaWinId?: string;
}

/** 断点管理响应 */
export interface DapBreakpointsResponse extends DapFailure {
	pending?: boolean;
	breakpoints?: DapBreakpointItem[];
}

/**
 * 解析主进程固定 DAP 路由：并行实现补齐 NodeIPCServerUrl 成员前按契约路径兜底，补齐后自动等价。
 * @param member 枚举成员名
 * @param fallback 契约路径
 */
function resolveDapRoute(member: 'IdeDapAction' | 'IdeDapBreakpoints', fallback: string): NodeIPCServerUrl {
	const table = NodeIPCServerUrl as unknown as Record<string, NodeIPCServerUrl | undefined>;
	return table[member] ?? (fallback as NodeIPCServerUrl);
}

/** 执行 action 路由 */
const DAP_ACTION_URL = resolveDapRoute('IdeDapAction', '/ide/dap/action');
/** 断点管理路由 */
const DAP_BREAKPOINTS_URL = resolveDapRoute('IdeDapBreakpoints', '/ide/dap/breakpoints');

/** 读取当前窗口标识（主进程创建窗口时写入 URL query） */
export function readDapYunaWinId(): string {
	if (typeof window === 'undefined') return '';
	return new URLSearchParams(window.location.search).get('yunaWinId') ?? '';
}

/** 组装执行 action 请求体（自动补窗口标识） */
export function buildDapActionBody(input: Omit<DapActionBody, 'yunaWinId'>): DapActionBody {
	return { ...input, yunaWinId: readDapYunaWinId() };
}

/** 组装断点管理请求体（自动补窗口标识） */
export function buildDapBreakpointsBody(input: Omit<DapBreakpointsBody, 'yunaWinId'>): DapBreakpointsBody {
	return { ...input, yunaWinId: readDapYunaWinId() };
}

/** 会话列表查询（手动触发） */
export const useDapSessionList = () =>
	useRequest<DapSessionListResponse, DapSessionQueryBody>(
		{ url: NodeIPCServerUrl.IdeDapSessionList, method: 'post' },
		{ manual: true },
	);

/** 栈查询（手动触发） */
export const useDapStack = () =>
	useRequest<DapStackResponse, DapSessionQueryBody & { dapThreadId?: number; startFrame?: number; levels?: number }>(
		{ url: NodeIPCServerUrl.IdeDapStack, method: 'post' },
		{ manual: true },
	);

/** 作用域查询（手动触发） */
export const useDapScopes = () =>
	useRequest<DapScopesResponse, DapSessionQueryBody & { frameId?: number }>(
		{ url: NodeIPCServerUrl.IdeDapScopes, method: 'post' },
		{ manual: true },
	);

/** 变量查询（手动触发） */
export const useDapVariables = () =>
	useRequest<
		DapVariablesResponse,
		DapSessionQueryBody & { frameId?: number; variablesReference?: number; maxDepth?: number }
	>({ url: NodeIPCServerUrl.IdeDapVariables, method: 'post' }, { manual: true });

/** 适配器清单查询（手动触发） */
export const useDapAdapters = () =>
	useRequest<DapAdaptersResponse, Record<string, never>>(
		{ url: NodeIPCServerUrl.IdeDapAdapters, method: 'post' },
		{ manual: true },
	);

/** 执行调试 action（手动触发） */
export const useDapAction = () =>
	useRequest<DapActionResponse, DapActionBody>({ url: DAP_ACTION_URL, method: 'post' }, { manual: true });

/** 断点管理（手动触发） */
export const useDapBreakpoints = () =>
	useRequest<DapBreakpointsResponse, DapBreakpointsBody>(
		{ url: DAP_BREAKPOINTS_URL, method: 'post' },
		{ manual: true },
	);
