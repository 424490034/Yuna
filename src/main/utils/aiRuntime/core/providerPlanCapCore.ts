/**
 * providerPlanCapCore — provider 计划并发上限纯核心
 *
 * 订阅型 provider 的套餐对同一凭证的并发请求有硬上限（例如一次仅允许一个
 * 在途请求）。本模块按 provider id 解析计划上限、支持设置项只降不升，
 * 并提供凭证作用域的 FIFO 并发租约；与投机执行的 maxInFlight（工具预读）
 * 语义完全解耦，互不复用。无 IO，便于单测。
 */

import { canonicalProviderType } from './providerPresetRegistry';
import {
  lookupProviderPlanMaxInFlight,
  normalizePlanMaxInFlight,
  resolveEffectivePlanMaxInFlight,
} from '../../../../shared/ide/providerPlanLimit';

export { resolveEffectivePlanMaxInFlight };

/**
 * 解析 provider 的计划并发上限
 *
 * @param providerId provider 标识（可为空/别名）
 * @returns 计划上限；未登记或无计划约束时返回 undefined
 */
export function resolveProviderPlanMaxInFlight(providerId: string | undefined): number | undefined {
  const canonical = canonicalProviderType(providerId);
  if (!canonical) {
    return undefined;
  }
  return lookupProviderPlanMaxInFlight(canonical);
}

/** 计划并发租约（凭证作用域 FIFO 排队） */
export interface ProviderPlanLane {
  /** 申请一次在途槽位，解析为幂等释放函数 */
  acquire(): Promise<() => void>;
  /** 当前在途请求数 */
  readonly inFlight: number;
  /** 当前排队请求数 */
  readonly pending: number;
}

/** 构造幂等释放函数（重复调用只释放一次） */
function createRelease(onRelease: () => void): () => void {
  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    onRelease();
  };
}

/**
 * 创建计划并发租约（FIFO）
 *
 * 上限非法/非正时视为不限并发，申请立即放行；释放后把槽位让给队首等待者，
 * 保证同一凭证的在途请求数不超过上限。租约本身不做网关拒绝兜底，
 * 网关侧拒绝仍作为最后防线。
 *
 * @param maxInFlight 计划并发上限
 * @returns 租约对象
 */
export function createProviderPlanLane(maxInFlight: number | undefined): ProviderPlanLane {
  const limit = normalizePlanMaxInFlight(maxInFlight) ?? 0;
  let inFlight = 0;
  const waiters: Array<() => void> = [];

  /** 让出一个槽位并唤醒队首等待者 */
  const releaseSlot = (): void => {
    inFlight = Math.max(0, inFlight - 1);
    const next = waiters.shift();
    if (next) {
      next();
    }
  };

  /** 进入在途并返回释放函数 */
  const enter = (): (() => void) => {
    inFlight += 1;
    return createRelease(releaseSlot);
  };

  /** 申请槽位 */
  const acquire = (): Promise<() => void> => {
    // info 无计划上限：立即放行，释放为空操作
    if (limit === 0) {
      return Promise.resolve(() => undefined);
    }
    if (inFlight < limit) {
      return Promise.resolve(enter());
    }
    return new Promise<() => void>((resolve) => {
      waiters.push(() => {
        resolve(enter());
      });
    });
  };

  return {
    acquire,
    get inFlight() {
      return inFlight;
    },
    get pending() {
      return waiters.length;
    },
  };
}
