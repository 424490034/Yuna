/**
 * shell 进程执行契约：选项、调用形态、结果与进程句柄。
 */
import type { TerminalShellFamily } from '../terminal/terminalCommandRunnerCore';
import type { UrlBacking } from './hostUrlsCore';
import type { ShellBuiltin } from './shellBuiltinCore';
import type { ShellStreamUpdate } from './shellStreamCore';

/** shell 进程执行选项 */
export interface ShellProcessOptions {
	/** 工作目录（优先于规格中的 cwd） */
	cwd?: string;
	/** 完整环境变量（未提供时继承当前进程） */
	env?: Record<string, string | undefined>;
	/** 智能体显式覆盖环境变量（与终端共用非交互默认值） */
	agentEnv?: Record<string, string>;
	/** 截止时间毫秒 */
	timeoutMs?: number;
	/** 外部取消信号 */
	signal?: AbortSignal;
	/** stdout/stderr 各自保留的字符上限 */
	maxOutputChars?: number;
	/** 优雅停止等待毫秒 */
	stopGraceMs?: number;
	/** 进程标识（缺省随机生成） */
	id?: string;
	/** 命令交给宿主 shell 前的 URL 解析入口 */
	urlBacking?: UrlBacking;
	/** 启动前注入的内建命令定义 */
	builtins?: readonly ShellBuiltin[];
	/** 输出行级增量回调（长命令进度；行缓冲 + 节流 + 有界批次） */
	onUpdate?: (update: ShellStreamUpdate) => void;
}

/** 进程结束方式：正常退出或信号终止 */
export type ShellRunExitKind = 'exit' | 'signal';

/** 进程结束观测记录（正常退出码或终止信号） */
export interface ShellRunExited {
	/** 结束方式：正常退出（exit）或信号终止（signal） */
	by: ShellRunExitKind;
	/** 正常退出码；信号终止或不可观测时为 null */
	code: number | null;
	/** 终止信号；正常退出或不可观测时为 null */
	signal: NodeJS.Signals | null;
}

/** 会话工作目录切换记录 */
export interface ShellRunMovedCwd {
	/** 切换前的工作目录（绝对路径） */
	from: string;
	/** 切换后的工作目录（绝对路径） */
	to: string;
}

/** 一条命令的结构化运行轨迹（只记录真实观测到的行为） */
export interface ShellRunTrace {
	/** 进程结束观测：正常退出或信号终止 */
	exited: ShellRunExited;
	/** 失败即停命中：命令显式开启 set -e/errexit 且以非零状态提前结束 */
	errexit?: true;
	/** 命令内真实切换了工作目录（cd/pushd/popd 链，仅记录最终仍生效的净变化） */
	movedCwd?: ShellRunMovedCwd;
}

/** shell 进程执行结果 */
export interface ShellProcessResult {
	/** 实际执行的命令文本（已改写/翻译） */
	command: string;
	/** 标准输出（有界尾部） */
	stdout: string;
	/** 标准错误（有界尾部） */
	stderr: string;
	/** 退出码 */
	exitCode: number | null;
	/** 终止信号 */
	signal: NodeJS.Signals | null;
	/** 是否因截止时间被终止 */
	timedOut: boolean;
	/** 是否由显式取消终止 */
	canceled: boolean;
	/** 是否失败（启动失败或非零退出） */
	failed: boolean;
	/** 启动失败原因 */
	error?: string;
	/** 进程号 */
	pid?: number;
	/** 运行时长毫秒 */
	durationMs: number;
	/** 结构化运行轨迹（退出方式、errexit、目录切换） */
	trace?: ShellRunTrace;
}

/** shell 调用形态 */
export interface ShellProcessInvocation {
	/** shell 可执行文件 */
	application: string;
	/** shell 参数（末尾为命令文本） */
	args: string[];
	/** 实际交给 shell 的命令文本 */
	command: string;
	/** shell 语法族 */
	family: TerminalShellFamily;
}

/** 进程句柄（启动后即可查询/等待/取消） */
export interface ShellProcessHandle {
	/** 进程号 */
	readonly pid: number | undefined;
	/** 是否仍在运行 */
	readonly running: boolean;
	/** 等待命令结束 */
	wait(): Promise<ShellProcessResult>;
	/** 取消命令并等待结束 */
	cancel(): Promise<ShellProcessResult>;
}
