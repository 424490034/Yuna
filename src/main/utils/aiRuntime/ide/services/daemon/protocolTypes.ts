/**
 * protocolTypes — 守护进程协议的线上类型定义。
 *
 * 协议为行分隔 JSON：应用侧发送请求信封，守护进程回响应信封，
 * 守护进程可主动推送完成事件。类型集中于此文件，校验逻辑在 protocolCore。
 */

/** 服务运行状态（七态） */
export type DaemonState =
	| 'starting'
	| 'running'
	| 'ready'
	| 'restarting'
	| 'stopping'
	| 'exited'
	| 'failed';

/** 崩溃重启策略 */
export type DaemonRestartPolicy = 'no' | 'on-failure' | 'always';

/** 生命周期模式 */
export type DaemonLifecycleMode = 'session' | 'persist' | 'detached';

/** 就绪握手条件 */
export type DaemonReadySpec = {
	/** 日志正则（命中即视为就绪条件之一满足） */
	log?: string;
	/** 端口号（连通即视为就绪条件之一满足） */
	port?: number;
	/** 探测主机（缺省回环） */
	host?: string;
	/** 就绪等待上限（毫秒） */
	timeoutMs: number;
};

/** 启动规格（不可变部分） */
export type DaemonSpec = {
	/** 服务名（作用域内唯一） */
	name: string;
	/** 可执行程序路径 */
	application: string;
	/** 参数列表 */
	args: string[];
	/** 附加环境变量 */
	env: Record<string, string>;
	/** 工作目录 */
	cwd: string;
	/** 是否分配 PTY */
	pty: boolean;
	/** 就绪握手条件 */
	ready?: DaemonReadySpec;
	/** 崩溃重启策略 */
	restart: DaemonRestartPolicy;
	/** 是否阻止守护进程空闲退出 */
	persist: boolean;
	/** 是否脱离守护进程独立运行 */
	detached: boolean;
};

/** 运行快照（可变部分） */
export type DaemonSnapshot = {
	/** 服务名 */
	name: string;
	/** 实例标识（每代不同） */
	id: string;
	/** 当前状态 */
	state: DaemonState;
	/** 进程标识 */
	pid?: number;
	/** 记录创建时刻 */
	createdAt: number;
	/** 本代启动时刻 */
	startedAt: number;
	/** 就绪时刻 */
	readyAt?: number;
	/** 退出时刻 */
	exitedAt?: number;
	/** 退出码 */
	exitCode?: number;
	/** 退出原因说明 */
	exitReason?: string;
	/** 重启次数 */
	restartCount: number;
	/** 已产出日志字节数（游标水位线） */
	outputBytes: number;
	/** 来源归属（完成通知回流用） */
	owner?: string;
	/** 就绪命中的日志片段 */
	readyMatch?: string;
	/** 尚未满足的就绪条件 */
	readyPending?: ('log' | 'port')[];
	/** 是否阻止守护进程空闲退出 */
	persist: boolean;
	/** 是否脱离守护进程独立运行 */
	detached: boolean;
};

/** 可发送的信号 */
export type DaemonSignal = 'SIGINT' | 'SIGTERM' | 'SIGHUP' | 'SIGQUIT' | 'SIGKILL';

/** 请求操作（协议操作面） */
export type DaemonOperation =
	| { op: 'ping' }
	| { op: 'start'; spec: DaemonSpec; owner?: string; replace?: boolean; awaitReady?: boolean }
	| { op: 'list' }
	| {
			op: 'logs';
			name: string;
			lines: number;
			head: boolean;
			grep?: string;
			follow: boolean;
			cursor?: number;
			timeoutMs: number;
	  }
	| { op: 'wait'; name: string; for: 'ready' | 'exit'; pattern?: string; timeoutMs: number }
	| { op: 'send'; name: string; data?: string; signal?: DaemonSignal }
	| { op: 'stop'; name: string; timeoutMs: number; id?: string }
	| { op: 'restart'; name: string }
	| { op: 'mode'; name: string; mode: DaemonLifecycleMode }
	| { op: 'describe'; name: string }
	| { op: 'cancel'; requestId: string }
	| { op: 'shutdown' };

/** 线上请求信封 */
export type DaemonWireRequest = {
	/** 请求标识（响应按此关联） */
	id: string;
	/** 作用域凭据（逐条校验） */
	token: string;
	/** 操作载荷 */
	operation: DaemonOperation;
	/**
	 * 完成事件回执（客户端已消费并落库的完成事件标识）。
	 * 守护进程据此把待投递项从持久化队列移除——未回执的项在守护进程重启后重放。
	 */
	completionAcks?: string[];
};

/** 线上响应信封 */
export type DaemonWireResponse =
	| { id: string; ok: true; result: unknown }
	| { id: string; ok: false; error: string };

/** 守护进程主动推送的完成事件 */
export type DaemonCompletionNotification = {
	/** 事件类型 */
	event: 'daemon-completed';
	/** 完成事件标识（回执按此关联） */
	completionId: string;
	/** 来源归属 */
	owner: string;
	/** 结束时的快照 */
	daemon: DaemonSnapshot;
};
