/**
 * parentWatchdog — 父进程存活看门狗
 * 语义：被主进程拉起的子进程（utilityProcess / fork）在父进程崩溃或被杀时，
 * 若父进程来不及回收，子进程会挂成孤儿（PPID 被 reparent 到 init）并长期占用资源。
 * 本模块在被拉起的子进程内周期探测父进程存活，父死即自退（默认硬退，跳过最终器）。
 * 判定面做成可注入纯函数，便于单测；默认探测走 process.ppid + kill(pid, 0)。
 */

/** 轮询间隔（毫秒） */
export const PARENT_WATCHDOG_POLL_MS = 250;

/** 父进程存活探测面（可注入，便于单测） */
export interface ParentLivenessProbe {
  /** 当前进程的父进程 id（被 reparent 后发生变化） */
  currentPpid(): number;
  /** 父进程是否仍存活 */
  isParentAlive(parentPid: number): boolean;
}

/** 是否应自我终止：被 reparent（ppid 变化）或父进程已不存活 */
export function shouldSelfTerminate(
  initialPpid: number,
  parentPid: number,
  probe: ParentLivenessProbe,
): boolean {
  if (probe.currentPpid() !== initialPpid) {
    return true;
  }
  return !probe.isParentAlive(parentPid);
}

/** 看门狗句柄 */
export interface ParentWatchdogHandle {
  /** 停止轮询（进程正常收尾时调用；不再触发自退） */
  stop(): void;
}

/** 启动选项（全部可注入，默认值即生产行为） */
export interface ParentWatchdogOptions {
  /** 父进程 id（缺省取当前 process.ppid） */
  parentPid?: number;
  /** 存活探测面（缺省走 process.ppid + process.kill(pid, 0)） */
  probe?: ParentLivenessProbe;
  /** 父死回调（缺省硬退：process.exit(1)） */
  onDead?: () => void;
  /** 轮询间隔（毫秒，缺省 250） */
  intervalMs?: number;
  /** 定时器实现（测试注入假定时器） */
  setIntervalFn?: (handler: () => void, timeout: number) => ReturnType<typeof setInterval>;
  clearIntervalFn?: (handle: ReturnType<typeof setInterval>) => void;
}

/**
 * 默认存活探测：ppid 为主判据，kill(pid, 0) 为兜底。
 * EPERM 视为存活（进程存在但无信号权限）；ESRCH 视为已退出。
 */
export function createProcessLivenessProbe(): ParentLivenessProbe {
  return {
    currentPpid: () => process.ppid,
    isParentAlive(parentPid: number): boolean {
      try {
        process.kill(parentPid, 0);
        return true;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException | null)?.code;
        return code === 'EPERM';
      }
    },
  };
}

/**
 * 启动父进程看门狗：周期探测，父进程消失即调用 onDead。
 * 立即探测一次（父进程在启动前已死也能立刻收敛，不等首个周期）。
 * 定时器默认 unref（看门狗自身不阻止进程正常退出）。
 */
export function startParentWatchdog(options: ParentWatchdogOptions = {}): ParentWatchdogHandle {
  const probe = options.probe ?? createProcessLivenessProbe();
  const parentPid = options.parentPid ?? probe.currentPpid();
  const initialPpid = probe.currentPpid();
  const intervalMs = options.intervalMs ?? PARENT_WATCHDOG_POLL_MS;
  const onDead = options.onDead ?? (() => process.exit(1));
  const setIntervalFn = options.setIntervalFn ?? ((handler, timeout) => setInterval(handler, timeout));
  const clearIntervalFn =
    options.clearIntervalFn ??
    ((handle: ReturnType<typeof setInterval>) => clearInterval(handle));

  let stopped = false;
  const tick = (): void => {
    if (stopped) {
      return;
    }
    if (shouldSelfTerminate(initialPpid, parentPid, probe)) {
      stopped = true;
      clearIntervalFn(timer);
      onDead();
    }
  };

  // info 先建句柄再首探：首探命中时 clearInterval 已有可用句柄
  const timer = setIntervalFn(tick, intervalMs);
  timer.unref?.();
  tick();

  return {
    stop(): void {
      if (stopped) {
        return;
      }
      stopped = true;
      clearIntervalFn(timer);
    },
  };
}
