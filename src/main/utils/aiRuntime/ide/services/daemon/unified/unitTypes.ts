/**
 * unitTypes — 单位身份、策略、进程规格与快照。
 */

/** 可投递的信号 */
export type DaemonSignal = 'SIGINT' | 'SIGTERM' | 'SIGHUP' | 'SIGQUIT' | 'SIGKILL';

/** 单位作用域：全局、项目或会话，仅作为单位的归属标签 */
export type UnitScope =
	| { kind: 'global' }
	| { kind: 'project'; dir: string }
	| { kind: 'session'; id: string };

/** 单位生命周期状态 */
export type DaemonState =
	| 'starting'
	| 'running'
	| 'ready'
	| 'restarting'
	| 'stopping'
	| 'exited'
	| 'failed';

/** 崩溃后重启策略 */
export type DaemonRestartPolicy = 'no' | 'on-failure' | 'always';

/** 就绪条件：声明了几项就必须全部满足 */
export interface DaemonReadySpec {
	/** 输出日志正则 */
	log?: string;
	/** 端口（连通即就绪） */
	port?: number;
	/** 探测主机，缺省回环 */
	host?: string;
	/** 等待上限（毫秒） */
	timeoutMs: number;
}

/** 单位存活与空闲策略 */
export interface UnitPolicy {
	/** 存活依据：租约、常驻、脱离 */
	hold: 'leases' | 'persist' | 'detached';
	/** 最后一个租约与在途工作结束后的宽限（毫秒） */
	idleMs: number;
	/** 空闲时停止前是否先刷盘 */
	onIdle: 'stop' | 'flush-stop';
	/** 同作用域同类单位的存活上限 */
	cap?: number;
	/** 崩溃重启策略 */
	restart: DaemonRestartPolicy;
	/** 换届存活方式（本实现仅保证 detached） */
	survive: 'exec' | 'detached' | 'none';
}

/** 进程单位启动规格 */
export interface ProcSpec {
	/** 可执行程序 */
	application: string;
	/** 参数列表 */
	args: string[];
	/** 完整环境变量（不继承守护进程环境） */
	env: Record<string, string>;
	/** 工作目录 */
	cwd: string;
	/** 是否分配 PTY（本实现明确不支持） */
	pty: boolean;
	/** 就绪条件 */
	ready?: DaemonReadySpec;
	/** 输出通知正则 */
	notify?: string;
}

/** 单位的可序列化快照 */
export interface UnitSnapshot {
	/** 守护进程分配的单位标识 */
	id: string;
	/** `proc`、模块类型或 `external` */
	kind: string;
	/** 归属作用域 */
	scope: UnitScope;
	/** 作用域内身份 */
	key: string;
	/** 展示标签 */
	label: string;
	/** 每次重新拉起都会变化 */
	generation: string;
	/** 生命周期状态 */
	state: DaemonState;
	/** 单位拥有的进程（主进程在前） */
	pids: number[];
	/** 创建时刻 */
	createdAt: number;
	/** 本代启动时刻 */
	startedAt: number;
	/** 就绪时刻 */
	readyAt?: number;
	/** 结束时刻 */
	exitedAt?: number;
	/** 退出码 */
	exitCode?: number;
	/** 退出原因 */
	exitReason?: string;
	/** 重启次数 */
	restartCount: number;
	/** 已产出日志字节数 */
	outputBytes: number;
	/** 完成事件归属 */
	owner?: string;
	/** 就绪命中的日志片段 */
	readyMatch?: string;
	/** 尚未满足的就绪条件 */
	readyPending?: ('log' | 'port')[];
	/** 当前租约数量 */
	leases: number;
	/** 预计空闲停止时刻 */
	idleAt?: number;
	/** 生效策略 */
	policy: UnitPolicy;
	/** 展示用启动命令 */
	command?: string;
	/** 工作目录 */
	cwd?: string;
	/** 是否由守护进程监管 */
	supervised: boolean;
}

/** 按标识或身份三元组引用单位 */
export type UnitRef = string | { kind: string; scope: UnitScope; key: string };

/** 查找或创建请求 */
export interface OpenRequest {
	kind: string;
	scope: UnitScope;
	key: string;
	label?: string;
	/** `proc` 单位的启动规格 */
	proc?: ProcSpec;
	/** 模块启动参数，仅在创建时读取 */
	params?: unknown;
	/** 覆盖类型默认策略 */
	policy?: Partial<UnitPolicy>;
	/** 完成事件归属 */
	owner?: string;
	/** 替换同身份存活单位 */
	replace?: boolean;
	/** false 表示立即返回，随后用 wait 等待 */
	awaitReady?: boolean;
	/** 是否取得连接绑定租约（默认 true） */
	lease?: boolean;
}

/** 查找或创建结果 */
export interface OpenResult {
	unit: UnitSnapshot;
	/** 取得租约时存在 */
	lease?: string;
	/** 本次请求是否创建了单位 */
	created: boolean;
}

/** 日志读取结果 */
export interface DaemonLogs {
	text: string;
	terminalOutput: string;
	cursor: number;
	unit: UnitSnapshot;
}
