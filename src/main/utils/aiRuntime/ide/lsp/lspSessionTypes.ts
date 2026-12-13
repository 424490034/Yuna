/**
 * lspSessionTypes — LSP 会话对外能力与构造器类型。
 *
 * 会话实现由连接层提供、由会话管理器编排；此处只放共享契约，避免管理器、
 * 连接层与文件监听转发器之间相互引用形成环。
 */
import type { NotificationType, RequestParam, RequestType } from 'vscode-jsonrpc/node';
import type { FileEvent } from 'vscode-languageserver-protocol';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import type { OpenDocumentSnapshot } from './lspWorkspaceEditApply';

/** 服务器动态注册的能力（client/registerCapability 参数） */
export interface LspCapabilityRegistration {
	/** 注册 id（注销时按此匹配） */
	id: string;
	/** 注册的方法名（如 workspace/didChangeWatchedFiles） */
	method: string;
	/** 注册选项（watcher 列表等，按方法自行解析） */
	options: unknown;
}

/** 动态能力变更回调的解绑函数 */
export type LspRegistrationListener = (registration: LspCapabilityRegistration) => void;

/** 会话上下文（随会话注入的打开缓冲查询与生命周期参数） */
export interface LspSessionContext {
	/** 按 uri 取打开缓冲快照，未打开返回 null */
	getOpenDocument?: (uri: string) => OpenDocumentSnapshot | null;
	/** 语言服务器子进程空闲回收阈值（由守护器按 TTL 下发） */
	serverIdleTimeoutMs?: number;
}

/** 会话对外能力（真实实现包装 JSON-RPC 客户端，测试注入替身） */
export interface LspSessionHandle {
	/** 会话是否仍可用 */
	isRunning(): boolean;
	/** 发送请求并等待响应 */
	request<P, R, E>(type: RequestType<P, R, E>, params: RequestParam<P>, timeoutMs?: number): Promise<R>;
	/** 发送通知（不等待响应） */
	notify<P>(type: NotificationType<P>, params: RequestParam<P>): Promise<void>;
	/** 关闭会话 */
	stop(): Promise<void>;
	/** 保持子进程存活（重置空闲回收计时，不发协议消息） */
	keepAlive?: () => void;
	/** 进程退出时的同步关闭（终止子进程，不等待协议收尾） */
	disposeSync?: () => void;
	/** 服务器是否支持拉取诊断（diagnosticProvider 能力） */
	supportsPullDiagnostics?: () => boolean;
	/** 会话失败原因（未失败返回 null；用于重建时给出明确失败态） */
	failureReason?: () => Error | null;
	/** 订阅服务器动态注册能力；返回解绑函数 */
	onRegistration?: (listener: LspRegistrationListener) => () => void;
	/** 订阅服务器动态注销能力；返回解绑函数 */
	onUnregistration?: (listener: LspRegistrationListener) => () => void;
	/** 向服务器投递外部文件变更（workspace/didChangeWatchedFiles） */
	notifyWatchedFiles?: (changes: FileEvent[]) => Promise<void>;
	/** 等待首个 didOpen 触发的项目加载完成（静默/进度窗口兜底） */
	waitForProjectLoaded?: () => Promise<void>;
	/** 仍在进行的索引进度描述（如 importing Gradle project (45%)）；无进度返回 undefined */
	describeActiveProgress?: () => string | undefined;
}

/** 会话构造器：由调用方桥接真实客户端与握手参数 */
export type LspSessionStarter = (
	serverId: string,
	config: ScopedLspServerConfig,
	workspaceRoot: string,
	context?: LspSessionContext
) => Promise<LspSessionHandle>;
