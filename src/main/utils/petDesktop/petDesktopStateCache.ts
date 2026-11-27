/**
 * petDesktopStateCache — 桌宠实例状态缓存与长轮询原语。
 *
 * 渲染层每 500ms 经 pet:state-report 上报实例状态快照（位置/朝向/动画/
 * 睡觉/气泡），主进程在此缓存最新快照；对外 petApi 的 state 长轮询
 * 基于 counter 版本号挂起等待，避免轮询空转。
 */

/** 单实例状态快照（窗口内坐标；与渲染层上报负载一致） */
export interface PetInstanceSnapshot {
  /** 实例唯一 id */
  id: string;
  /** 宠物左上角窗口内 x（px） */
  x: number;
  /** 宠物左上角窗口内 y（px） */
  y: number;
  /** 朝向（left=默认，right=镜像） */
  facing: 'left' | 'right';
  /** 当前播放动画名（空串=未知/未播放） */
  anim: string;
  /** 是否睡觉中 */
  sleeping: boolean;
  /** 当前气泡文案（null=无气泡） */
  bubble: string | null;
}

/** 状态快照（含单调递增版本号） */
export interface PetStateCacheSnapshot {
  /** 版本号（每次 push 单调递增，初始 0） */
  counter: number;
  /** 实例快照列表 */
  instances: PetInstanceSnapshot[];
}

/** 当前版本号 */
let counter = 0;

/** 最新实例快照列表 */
let instances: PetInstanceSnapshot[] = [];

/** 长轮询等待者集合（push 时全部唤醒） */
const waiters = new Set<() => void>();

/** 上报新快照：版本号单调递增并唤醒全部长轮询等待者 */
export function pushPetDesktopInstances(next: PetInstanceSnapshot[]): void {
  counter += 1;
  instances = next;
  for (const finish of waiters) {
    finish();
  }
  waiters.clear();
}

/** 读取当前快照（供首拉基线与非阻塞读取） */
export function getPetDesktopStateSnapshot(): PetStateCacheSnapshot {
  return { counter, instances };
}

/** 长轮询挂起：since 之后有新 push 立即返回新快照；否则挂起至 timeout 返回当前（旧）快照 */
export function waitPetDesktopStateSince(
  since: number,
  timeoutMs: number,
): Promise<PetStateCacheSnapshot> {
  if (counter > since) {
    return Promise.resolve(getPetDesktopStateSnapshot());
  }
  return new Promise((resolve) => {
    /** 完成标记（防 push 唤醒与超时重复 resolve） */
    let done = false;
    /** 完成器：解除等待者注册、清超时定时器并返回当前快照 */
    const finish = (): void => {
      if (done) {
        return;
      }
      done = true;
      waiters.delete(finish);
      clearTimeout(timer);
      resolve(getPetDesktopStateSnapshot());
    };
    /** 超时定时器 */
    const timer = setTimeout(finish, Math.max(0, timeoutMs));
    waiters.add(finish);
  });
}

/** 重置缓存（单测隔离用；挂起中的长轮询立即以当前快照返回） */
export function resetPetDesktopStateCache(): void {
  counter = 0;
  instances = [];
  for (const finish of waiters) {
    finish();
  }
  waiters.clear();
}
