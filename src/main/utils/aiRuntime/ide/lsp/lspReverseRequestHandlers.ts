// info LSP 反向请求应答：统一注册服务器发起的请求，保证逐项应答不挂起
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Disposable, MessageConnection } from 'vscode-jsonrpc/node';
import {
	ApplyWorkspaceEditRequest, ConfigurationRequest, RegistrationRequest, ShowDocumentRequest,
	ShowMessageRequest, UnregistrationRequest, WorkDoneProgressCreateRequest, WorkspaceFoldersRequest,
} from 'vscode-languageserver-protocol';
import type { WorkspaceFolder } from 'vscode-languageserver-protocol';
import { applyWorkspaceEditToDisk } from './lspWorkspaceEditApply';
import type { OpenDocumentSnapshot } from './lspWorkspaceEditApply';
import type { LspCapabilityRegistration } from './lspSessionTypes';

/** 动态能力注册条目（宽松读取，仅取 id / method / 选项） */
interface RegistrationEntryLike {
	// info 注册 id
	id?: unknown;
	// info 注册方法
	method?: unknown;
	// info 注册选项
	registerOptions?: unknown;
}

/** 动态能力注册参数 */
interface RegistrationParamsLike {
	// info 注册列表
	registrations?: RegistrationEntryLike[];
	// info 注销列表（协议拼写为 unregisterations）
	unregisterations?: RegistrationEntryLike[];
	// info 注销列表（兼容正确拼写）
	unregistrations?: RegistrationEntryLike[];
}

/** 反向请求注册入参 */
export interface RegisterLspReverseHandlersInput {
	// info 协议连接
	connection: MessageConnection;
	// info 服务器配置（按 section 应答 workspace/configuration）
	settings?: Record<string, unknown>;
	// info 单根工作区 uri
	rootUri: string | null;
	// info 订阅句柄收集数组
	subscriptions: Disposable[];
	// info 动态注册能力表（注册 id → 方法名）
	registrations: Map<string, string>;
	// info 打开缓冲快照查询（用于 applyEdit 版本比对与未保存内容保护）
	getOpenDocument?: (uri: string) => OpenDocumentSnapshot | null;
	// info 动态注册回调（供文件监听等能力消费）
	onRegistration?: (registration: LspCapabilityRegistration) => void;
	// info 动态注销回调
	onUnregistration?: (registration: LspCapabilityRegistration) => void;
}

/** 把注册条目换算为共享形态 */
function toRegistration(entry: RegistrationEntryLike): LspCapabilityRegistration | null {
	if (typeof entry.id !== 'string' || typeof entry.method !== 'string') {
		return null;
	}
	return { id: entry.id, method: entry.method, options: entry.registerOptions };
}

/** 从服务器配置读取 section 对应设置；缺省返回 null（协议要求的空值） */
export function configurationValue(
	settings: Record<string, unknown> | undefined,
	section: string | undefined,
): unknown {
	if (!section) {
		return null;
	}
	const value = settings?.[section];
	return value === undefined ? null : value;
}

/** 由根 uri 生成单根工作区目录；无根返回 null */
export function workspaceFoldersFromRoot(rootUri: string | null | undefined): WorkspaceFolder[] | null {
	if (!rootUri || !rootUri.startsWith('file:')) {
		return null;
	}
	try {
		return [{ uri: rootUri, name: path.basename(fileURLToPath(rootUri)) || 'workspace' }];
	} catch {
		return null;
	}
}

/** 服务器发起的刷新类请求：按协议回空值即可，避免服务器等待 */
const REVERSE_ACK_METHODS: readonly string[] = [
	'workspace/semanticTokens/refresh',
	'workspace/inlayHint/refresh',
	'workspace/codeLens/refresh',
	'workspace/codeAction/refresh',
	'workspace/inlineValue/refresh',
	'workspace/foldingRange/refresh',
	'workspace/diagnostic/refresh',
];

/** 登记服务器动态注册能力 */
function trackRegistrations(
	params: RegistrationParamsLike,
	registrations: Map<string, string>,
	onRegistration?: (registration: LspCapabilityRegistration) => void
): void {
	for (const entry of params.registrations ?? []) {
		const registration = toRegistration(entry);
		if (!registration) {
			continue;
		}
		registrations.set(registration.id, registration.method);
		onRegistration?.(registration);
	}
}

/** 移除服务器注销的能力 */
function untrackRegistrations(
	params: RegistrationParamsLike,
	registrations: Map<string, string>,
	onUnregistration?: (registration: LspCapabilityRegistration) => void
): void {
	const entries = params.unregisterations ?? params.unregistrations ?? [];
	for (const entry of entries) {
		if (typeof entry.id !== 'string') {
			continue;
		}
		registrations.delete(entry.id);
		onUnregistration?.({ id: entry.id, method: String(entry.method ?? ''), options: entry.registerOptions });
	}
}

/**
 * 注册全部反向请求应答。
 * 未应答会导致服务端等待至超时（organize imports / rename 等命令静默不落盘）。
 */
export function registerLspReverseHandlers(input: RegisterLspReverseHandlersInput): void {
	const { connection, settings, rootUri, subscriptions, registrations, getOpenDocument } = input;
	const { onRegistration, onUnregistration } = input;
	// info workspace/configuration：按 section 回服务器真实配置，缺失项回 null
	subscriptions.push(
		connection.onRequest(ConfigurationRequest.type, (params) =>
			params.items.map((item) => configurationValue(settings, item.section))
		)
	);
	// info workspace/applyEdit：服务器发起的编辑按打开缓冲版本落盘并回执应用结果
	subscriptions.push(
		connection.onRequest(ApplyWorkspaceEditRequest.type, (params) =>
			applyWorkspaceEditToDisk(params.edit, { getOpenDocument })
		)
	);
	// info workspace/workspaceFolders：单根工作区回根目录，无根回 null
	subscriptions.push(connection.onRequest(WorkspaceFoldersRequest.type, () => workspaceFoldersFromRoot(rootUri)));
	// info 动态注册/注销能力：登记后立即回执，部分服务器未收到成功回执会阻塞语义请求
	subscriptions.push(
		connection.onRequest(RegistrationRequest.type, (params) => {
			trackRegistrations(params as RegistrationParamsLike, registrations, onRegistration);
		})
	);
	subscriptions.push(
		connection.onRequest(UnregistrationRequest.type, (params) => {
			untrackRegistrations(params as RegistrationParamsLike, registrations, onUnregistration);
		})
	);
	subscriptions.push(connection.onRequest(WorkDoneProgressCreateRequest.type, () => undefined));
	// info 服务器请求展示消息时一律不应答动作，避免弹窗打断编辑
	subscriptions.push(connection.onRequest(ShowMessageRequest.type, () => null));
	// info 无界面环境无文档可打开，按协议回 success=false
	subscriptions.push(connection.onRequest(ShowDocumentRequest.type, () => ({ success: false })));
	// info 刷新类请求统一回空值，避免服务器挂起等待
	for (const method of REVERSE_ACK_METHODS) {
		subscriptions.push(connection.onRequest(method, () => null));
	}
}
