/**
 * providerPlanCapCore — provider 计划并发上限纯核心
 *
 * 订阅型 provider 的套餐对同一凭证的并发请求有硬上限（例如一次仅允许一个
 * 在途请求）。本模块按 provider id 解析计划上限、支持设置项只降不升，
 * 并提供凭证作用域的 FIFO 并发租约；与投机执行的 maxInFlight（工具预读）
 * 语义完全解耦，互不复用。无 IO，便于单测。
 */

import { canonicalProviderType } from './providerPresetRegistry';

/** 计划并发上限登记行 */
interface ProviderPlanCapRow {
  /** 规范 provider id（与预设归一后同形） */
  providerId: string;
  /** 该计划允许的在途请求上限 */
  maxInFlight: number;
}

/**
 * 计划并发上限表：订阅型 provider 按套餐硬性上限登记；
 * 未登记的 provider 表示无计划级并发约束。
 */
const PROVIDER_PLAN_CAP_ROWS: readonly ProviderPlanCapRow[] = [
  { providerId: 'coralbricks-subscription', maxInFlight: 1 },
];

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
  const row = PROVIDER_PLAN_CAP_ROWS.find((candidate) => candidate.providerId === canonical);
  if (!row) {
    return undefined;
  }
  return normalizePlanLimit(row.maxInFlight);
}

/** 归一并发上限（非法/非正返回 undefined） */
function normalizePlanLimit(value: number | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 1) {
    return undefined;
  }
  return Math.floor(value);
}

/**
 * 解析生效的计划并发上限：设置项只能降低、不可抬高
 *
 * @param base 计划登记上限（缺省表示无计划约束）
 * @param setting 设置项覆盖值
 * @returns 生效上限；两者均无有效值时 undefined（表示不限并发）
 */
export function resolveEffectivePlanMaxInFlight(
  base: number | undefined,
  setting: number | undefined,
): number | undefined {
  const registered = normalizePlanLimit(base);
  const override = normalizePlanLimit(setting);
  if (registered === undefined) {
    return override;
  }
  if (override === undefined) {
    return registered;
  }
  return Math.min(registered, override);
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
  const limit = normalizePlanLimit(maxInFlight) ?? 0;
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
