/** sideConversationApi.ts — 侧边对话 RPC 封装（IdeChatRpc POST 通道）。 */

import { axiosInstance } from '../vendor/renderer/packages/ide/src/config/setupAxios';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import type { SideConversationCreateRequest } from '../types/ipcTypes';
import type { ThreadInfo } from '../types/threadTypes';

/** 从窗口地址解析 yunaWinId（与既有 cost 接口相同口径） */
const readYunaWinId = (): string => {
	try {
		return new URLSearchParams(window.location.search).get('yunaWinId') ?? '';
	} catch {
		return '';
	}
};

/** IdeChatRpc 请求信封（action + args + yunaWinId） */
type ChatRpcEnvelope = {
	/** RPC action 名 */
	action: string;
	/** 位置参数数组 */
	args: unknown[];
	/** 调用窗口 id */
	yunaWinId: string;
};

/** 通用 IdeChatRpc POST 调用（timeoutMs 可选覆盖实例默认超时） */
async function invokeChatRpc<T>(action: string, args: unknown[], timeoutMs?: number): Promise<T> {
	const envelope: ChatRpcEnvelope = { action, args, yunaWinId: readYunaWinId() };
	const response = await axiosInstance.post(NodeIPCServerUrl.IdeChatRpc, envelope, timeoutMs ? { timeout: timeoutMs } : undefined);
	return (response.data ?? null) as T;
}

/** 创建侧边对话返回（thread 基本信息 + 上下文摘要是否仍在后台生成） */
export type SideConversationCreateResult = ThreadInfo & {
	/** true=父线程上下文摘要正在后台压缩，面板展示生成状态 */
	contextPending: boolean;
};

/** 创建侧边对话（threads:createSide，主进程快照继承父线程最近 6 轮；压缩摘要后台生成） */
export async function createSideConversation(
	input: SideConversationCreateRequest,
): Promise<SideConversationCreateResult> {
	const result = await invokeChatRpc<{
		ok: boolean;
		error?: string;
		id?: string;
		title?: string;
		contextPending?: boolean;
	}>('threads:createSide', [input]);
	if (!result.ok || !result.id) {
		throw new Error(result.error ?? 'create-side-failed');
	}
	// info 返回的 ThreadInfo 仅含 id/title 级别字段，完整消息由 useThreads 加载
	return {
		id: result.id,
		title: result.title ?? '',
		contextPending: result.contextPending === true,
	} as SideConversationCreateResult;
}

/** 按 parentThreadId 查询侧边对话线程（threads:listSide，冷恢复用） */
export async function listSideConversations(parentThreadId: string): Promise<ThreadInfo[]> {
	const result = await invokeChatRpc<{ ok: boolean; error?: string; threads?: ThreadInfo[] }>(
		'threads:listSide',
		[{ parentThreadId }],
	);
	if (!result.ok) {
		throw new Error(result.error ?? 'list-side-failed');
	}
	return result.threads ?? [];
}

/** 删除侧边对话（threads:delete，复用既有删除通路） */
export async function deleteSideConversation(
	shell: NonNullable<Window['yunaShell']>,
	threadId: string,
): Promise<void> {
	await shell.invoke('threads:delete', threadId);
}

/** 生成侧边对话摘要（chat:sideSummary，用户手动触发；摘要 ≤500 字） */
export async function generateSideSummary(threadId: string): Promise<string> {
	// info 摘要请求独立超时 20s（aux 模型常态 5-8s 返回；dev 网络异常时避免 30s 白等）
	const result = await invokeChatRpc<{ ok: boolean; error?: string; summary?: string }>(
		'chat:sideSummary',
		[{ threadId }],
		20_000,
	);
	if (!result.ok || typeof result.summary !== 'string') {
		throw new Error(result.error ?? 'side-summary-failed');
	}
	return result.summary;
}
