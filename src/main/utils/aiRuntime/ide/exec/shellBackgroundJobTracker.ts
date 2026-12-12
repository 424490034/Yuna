/**
 * shell 后台作业追踪器：把 `&`/`nohup` 等遗留在进程组内的后台进程登记为受跟踪作业。
 *
 * 设计要点：
 * - 宿主 shell 以 detached 方式启动，本身即进程组/会话首领；后台子进程默认继承该组，
 *   因此可用进程组探测存活、按组终止，并对组内全部成员做「wait」轮询；
 * - 作业以「仅观察（observe-only）」方式登记到既有后台任务管理器：计入 proc:// 列举、
 *   可被 kill，但不自动投递结果、不阻塞后续轮齐活判定；
 * - `setsid` 会脱离原进程组，纯主进程无法按组追踪，由调用方按意图判定跳过；
 * - Windows 无作业对象，进程组探测不可用，直接不登记。
 * 依赖全部注入（存活探测/终止/轮询间隔），核心逻辑可直接单测。
 */
import type { IdeAsyncJobManagerCore, IdeJobPipeStreams } from '../chat/asyncJobManagerCore';

/** 进程组追踪依赖（全部可注入，便于单测与平台差异替换） */
export interface ShellBackgroundGroupDeps {
	/** 运行平台（win32 不启用进程组追踪） */
	platform: NodeJS.Platform;
	/** 探测进程组是否仍有存活成员（POSIX signal 0 语义） */
	isGroupAlive: (pgid: number) => boolean;
	/** 终止整条进程组（SIGKILL） */
	killGroup: (pgid: number) => void;
	/** 存活轮询间隔毫秒（缺省 1000） */
	pollMs?: number;
}

/** 登记后台作业的输入 */
export interface RegisterShellBackgroundJobInput {
	/** 后台任务管理器 */
	manager: IdeAsyncJobManagerCore;
	/** 归属线程 */
	threadId: string;
	/** 展示标签（命令摘要） */
	label: string;
	/** 任务意图（用户可读目的，可选） */
	intent?: string;
	/** 进程组号（POSIX detached shell 的 pid 即组号） */
	pgid: number;
	/** 已保留的管道输出记录器（可选；shell 退出前的输出） */
	streams?: IdeJobPipeStreams;
	/** 追踪依赖 */
	deps: ShellBackgroundGroupDeps;
}

/**
 * 构造默认进程组追踪依赖。
 *
 * @param platform 运行平台（缺省取当前进程平台）
 * @returns 追踪依赖
 */
export function createShellBackgroundGroupDeps(
	platform: NodeJS.Platform = process.platform,
): ShellBackgroundGroupDeps {
	return {
		platform,
		// signal 0 只做存活探测：组内仍有成员则成功，整组消失抛 ESRCH
		isGroupAlive: (pgid) => {
			try {
				process.kill(-pgid, 0);
				return true;
			} catch {
				return false;
			}
		},
		// 负号表示进程组：整组终止，含后台子进程
		killGroup: (pgid) => {
			try {
				process.kill(-pgid, 'SIGKILL');
			} catch {
				// info 组已不存在：无副作用
			}
		},
		pollMs: 1_000,
	};
}

/**
 * 构造进程组存活轮询工作体：组内仍有成员时持续运行，整组消失后结算。
 *
 * @param pgid 进程组号
 * @param deps 追踪依赖
 * @returns 运行工作体
 */
function buildGroupRun(
	pgid: number,
	deps: ShellBackgroundGroupDeps,
): (signal: AbortSignal) => Promise<string> {
	const pollMs = deps.pollMs ?? 1_000;
	return (signal) =>
		new Promise<string>((resolve) => {
			// 结算幂等标记
			let settled = false;
			// 轮询计时器句柄
			let timer: ReturnType<typeof setInterval> | null = null;
			// 结算收口：清理计时器与中止监听
			const finish = (text: string): void => {
				if (settled) {
					return;
				}
				settled = true;
				if (timer !== null) {
					clearInterval(timer);
				}
				signal.removeEventListener('abort', onAbort);
				resolve(text);
			};
			// 取消：先按组终止再结算（管理器按 cancelled 状态收口）
			const onAbort = (): void => {
				deps.killGroup(pgid);
				finish('background job cancelled');
			};
			if (signal.aborted) {
				onAbort();
				return;
			}
			signal.addEventListener('abort', onAbort, { once: true });
			timer = setInterval(() => {
				if (!deps.isGroupAlive(pgid)) {
					finish('background process group exited');
				}
			}, pollMs);
			// info 计时器不阻止进程退出
			(timer as { unref?: () => void }).unref?.();
		});
}

/**
 * 登记一个仅观察的后台作业（进程组追踪）。
 *
 * 在登记前先做一次存活探测：进程组已消失则不登记（避免注册即完成的空作业）。
 *
 * @param input 登记输入
 * @returns 新作业 id；不满足条件（Windows/非法组号/组已消失）时返回 null
 */
export function registerObserveOnlyBackgroundJob(
	input: RegisterShellBackgroundJobInput,
): string | null {
	const { manager, deps, pgid } = input;
	// info Windows 无进程组语义，纯主进程不可追踪
	if (deps.platform === 'win32') {
		return null;
	}
	// info 非法组号直接拒绝
	if (!Number.isInteger(pgid) || pgid <= 0) {
		return null;
	}
	// info 组已消失（如 setsid 已脱离、进程瞬时退出）：不登记空作业
	if (!deps.isGroupAlive(pgid)) {
		return null;
	}
	const job = manager.register({
		threadId: input.threadId,
		label: input.label,
		...(input.intent ? { intent: input.intent } : {}),
		...(input.streams ? { streams: input.streams } : {}),
		// info 仅观察：不自动投递结果、不阻塞后续轮齐活判定
		observeOnly: true,
		run: buildGroupRun(pgid, deps),
	});
	return job ? job.id : null;
}
