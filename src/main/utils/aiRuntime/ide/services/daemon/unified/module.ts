/**
 * module — 守护进程内的单位模块契约。
 *
 * 模块承载 LSP、MCP、反汇编、blob 等需要跨会话共享的资源；
 * 身份、租约、空闲、上限与持久化一律由守护进程核心管理，
 * 模块不得自行实现 idle 或 find-or-start。
 */

import type { ModuleLogger } from './moduleLogCore';
import type { ProcSpec, UnitPolicy, UnitScope, UnitSnapshot } from './protocol';

/** 请求来源客户端 */
export interface ModuleClient {
	connectionId: string;
	pid: number;
	build: string;
	session?: string;
	project?: string;
}

/** 守护进程侧的隧道 */
export interface ModuleTunnel {
	readonly client: ModuleClient;
	send(data: string | Uint8Array): boolean;
	drained(): Promise<void>;
	start(onData: (chunk: Uint8Array) => void, onClose: () => void): void;
	close(): void;
}

/** 模块可用的核心服务 */
export interface ModuleContext {
	/** `<daemonDir>/modules/<kind>`，首次使用时创建 */
	readonly stateDir: string;
	/** 发布单位快照变化（pid、标签等） */
	changed(unitId: string): void;
	/** 查找本模块同作用域内存活单位 */
	unit(scope: UnitScope, key: string): ModuleUnit | undefined;
	/** 写入本单位的统一日志；核心未绑定时为空 */
	log?: ModuleLogger;
}

/** 模块打开请求 */
export interface ModuleOpen {
	unitId: string;
	scope: UnitScope;
	key: string;
	params: unknown;
	proc?: ProcSpec;
	client: ModuleClient;
}

/** 模块单位的退出结果 */
export interface ModuleExit {
	exitCode?: number;
	reason?: string;
}

/** 模块内的一个活资源（语言服务器、打开的数据库、加载的模型等） */
export interface ModuleUnit {
	label: string;
	pids(): number[];
	/** 隧道与调用可用的时刻 */
	ready: Promise<void>;
	/** 是否有在途工作（忙碌单位不会被空闲停止） */
	busy(): boolean;
	attach(tunnel: ModuleTunnel, channel: string | undefined): void | Promise<void>;
	released?(client: ModuleClient): void;
	flush?(): Promise<void>;
	stop(reason: string): Promise<void>;
	exited: Promise<ModuleExit>;
	/** 换届快照；undefined 表示不能存活，换届前先停止 */
	snapshot?(): unknown;
	/** 绑定单位统一日志（核心在打开或恢复后调用） */
	bindLogger?(logger: ModuleLogger): void;
}

/** 守护进程单位模块 */
export interface DaemonModule {
	/** 单位类型与 `call` 的模块名 */
	readonly kind: string;
	/** 在 welcome.caps 中广播的协议版本 */
	readonly version: number;
	/** 依据启动参数给出默认策略 */
	policy(params: unknown): UnitPolicy;
	init?(context: ModuleContext): Promise<void> | void;
	open(context: ModuleContext, request: ModuleOpen): Promise<ModuleUnit> | ModuleUnit;
	call?(
		context: ModuleContext,
		method: string,
		params: unknown,
		client: ModuleClient,
		unit: { snapshot: UnitSnapshot; unit: ModuleUnit } | undefined,
	): Promise<unknown>;
	/** 换届后依据快照重建单位 */
	restore?(
		context: ModuleContext,
		request: Omit<ModuleOpen, 'client' | 'params'>,
		state: unknown,
	): Promise<ModuleUnit | undefined>;
	disconnected?(client: ModuleClient): void;
	dispose?(): Promise<void>;
}
