/**
 * wireTypes — 控制面请求/响应、事件与客户端契约。
 */

import type {
	DaemonLogs,
	DaemonSignal,
	OpenRequest,
	OpenResult,
	UnitRef,
	UnitScope,
	UnitSnapshot,
} from './unitTypes';

/** 控制模式操作 */
export type DaemonOp =
	| { op: 'ping' }
	| { op: 'list'; scope?: UnitScope; kind?: string }
	| { op: 'describe'; unit: UnitRef }
	| { op: 'watch' }
	| ({ op: 'open' } & OpenRequest)
	| { op: 'release'; lease: string }
	| { op: 'stop'; unit: UnitRef; timeoutMs: number; generation?: string }
	| { op: 'restart'; unit: UnitRef }
	| { op: 'mode'; unit: UnitRef; mode: 'persist' | 'session' | 'detached' }
	| {
			op: 'logs';
			unit: UnitRef;
			lines: number;
			head: boolean;
			grep?: string;
			follow: boolean;
			cursor?: number;
			timeoutMs: number;
	  }
	| { op: 'wait'; unit: UnitRef; for: 'ready' | 'exit'; pattern?: string; timeoutMs: number }
	| { op: 'send'; unit: UnitRef; data?: string; signal?: DaemonSignal }
	| { op: 'cancel'; requestId: string }
	| { op: 'call'; module: string; method: string; params?: unknown; unit?: UnitRef }
	| { op: 'attach'; unit: UnitRef; channel?: string }
	| { op: 'register'; kind: string; scope: UnitScope; key: string; label: string; pid: number }
	| { op: 'unregister'; unit: UnitRef }
	| { op: 'subscribe'; subscriptionId: string; owners: string[]; acks?: string[] }
	| { op: 'upgrade' }
	| { op: 'shutdown' };

/** 各操作的返回载荷 */
export interface DaemonResults {
	ping: { pid: number; build: string };
	list: { units: UnitSnapshot[] };
	describe: { unit: UnitSnapshot; proc?: import('./unitTypes').ProcSpec };
	watch: Record<string, never>;
	open: OpenResult;
	release: Record<string, never>;
	stop: { unit: UnitSnapshot };
	restart: { unit: UnitSnapshot };
	mode: { unit: UnitSnapshot };
	logs: DaemonLogs;
	wait: { unit: UnitSnapshot; matched: boolean; match?: string };
	send: { unit: UnitSnapshot };
	cancel: { cancelled: boolean };
	call: { result: unknown };
	attach: { unit: UnitSnapshot };
	register: { unit: UnitSnapshot };
	unregister: { removed: boolean };
	subscribe: Record<string, never>;
	upgrade: { reexec: boolean };
	shutdown: Record<string, never>;
}

/** 按操作取返回类型 */
export type DaemonResult<O extends DaemonOp['op']> = DaemonResults[O];

/** 控制请求信封 */
export type DaemonRequest = { id: string } & DaemonOp;

/** 控制响应信封 */
export type DaemonResponse =
	| { id: string; ok: true; result: unknown }
	| { id: string; ok: false; error: string };

/** 首行 hello */
export interface DaemonHello {
	v: number;
	token: string;
	client: {
		pid: number;
		/** 客户端构建标识 `VERSION+stamp` */
		build: string;
		/** 重入客户端构建的命令；`upgrade` 时用于换届 */
		exe: string[];
		session?: string;
		project?: string;
	};
}

/** hello 的应答 */
export interface DaemonWelcome {
	v: number;
	daemon: { pid: number; build: string; startedAt: number };
	/** 模块类型 -> 模块协议版本 */
	caps: Record<string, number>;
}

/** 单位状态变化事件 */
export interface DaemonUnitEvent {
	ev: 'unit';
	unit: UnitSnapshot;
	removed?: boolean;
}

/** 归属服务终止事件 */
export interface DaemonCompletionEvent {
	ev: 'completed';
	completionId: string;
	owner: string;
	unit: UnitSnapshot;
}

/** 归属服务输出通知事件 */
export interface DaemonNotifyEvent {
	ev: 'notify';
	owner: string;
	unit: UnitSnapshot;
	pattern: string;
	lines: string[];
	omitted: number;
	stopped: boolean;
	/** 本事件代表的原始命中行总数（限流合并后为真实总数） */
	count?: number;
}

/** 守护进程推送事件 */
export type DaemonEvent = DaemonUnitEvent | DaemonCompletionEvent | DaemonNotifyEvent;

/** 单位隧道（attach 之后） */
export interface DaemonTunnel {
	readonly unit: UnitSnapshot;
	send(data: string | Uint8Array): boolean;
	drained(): Promise<void>;
	start(onData: (chunk: Uint8Array) => void, onClose: (reason: string | null) => void): void;
	close(): void;
	ref(): void;
	unref(): void;
}

/** 客户端接口（P8-05/P8-06/P8-07 共用契约） */
export interface DaemonClient {
	readonly welcome: DaemonWelcome;
	request<O extends DaemonOp>(operation: O, signal?: AbortSignal): Promise<DaemonResult<O['op']>>;
	open(request: OpenRequest, signal?: AbortSignal): Promise<OpenResult>;
	release(lease: string): Promise<void>;
	call<T>(
		module: string,
		method: string,
		params?: unknown,
		options?: { unit?: UnitRef; signal?: AbortSignal },
	): Promise<T>;
	attach(unit: UnitRef, channel?: string, signal?: AbortSignal): Promise<DaemonTunnel>;
	logs(
		unit: UnitRef,
		options?: {
			lines?: number;
			head?: boolean;
			grep?: string;
			follow?: boolean;
			cursor?: number;
			timeoutMs?: number;
		},
		signal?: AbortSignal,
	): Promise<DaemonLogs>;
	onCompletion(owner: string, sink: (event: DaemonCompletionEvent) => void): () => void;
	onNotify(owner: string, sink: (event: DaemonNotifyEvent) => void): () => void;
	onUnit(sink: (event: DaemonUnitEvent) => void): () => void;
	onReconnect(sink: () => void): () => void;
	close(): void;
}
