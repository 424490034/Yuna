/**
 * cordisApprovalService — cordis `ctx.approval` 服务（宿主实现）。
 *
 * 职责：
 *   1. 对外暴露 DSH 兼容审批面：setPolicy / request / overrideOf
 *   2. 请求先按会话策略判定，再派发 `approval/request` 瀑布交给插件应答器
 *   3. 插件应答器都不认领时，回落宿主审批门（IDE 审批卡），仍无实现则 fail-closed
 *
 * 约束：
 *   - 结果词表固定四态：allowed-once / rejected / cancelled / unavailable
 *   - 只有 allowed-once 是放行；其余一律拒绝（fail-closed）
 *   - 取消信号优先于任何应答器结论
 *   - 策略覆盖按会话对象保存在进程内（IDE 会话不是事件溯源日志）
 */

/** 审批结论（与 DSH 词表一致） */
export type CordisApprovalOutcome = 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable';

/** 审批策略：ask 走应答器链，never 直接拒绝 */
export type CordisApprovalPolicy = 'ask' | 'never';

/** 审批请求（插件与宿主可见的最小面） */
export interface CordisApprovalRequest {
  /** 请求所属代理（含 session） */
  agent: { session: unknown };
  /** 需要审批的工具名 */
  toolName: string;
  /** 本次工具调用标识 */
  callId?: string;
  /** 申请原因（展示给用户） */
  reason?: string;
  /** 取消信号 */
  signal?: AbortSignal;
}

/** 宿主审批门应答器（未配置时按 unavailable 处理） */
export type CordisApprovalResolver = (
  request: CordisApprovalRequest,
) => Promise<CordisApprovalOutcome> | CordisApprovalOutcome;

/** 合法结果词表 */
const OUTCOMES: readonly CordisApprovalOutcome[] = [
  'allowed-once',
  'rejected',
  'cancelled',
  'unavailable',
];

import { getSharedPluginState } from '../../sharedPluginState';

/** 模块级宿主审批门应答器与会话策略覆盖（跨 chunk 共享单例） */
const approvalState = getSharedPluginState('cordisApprovalService.state', () => ({
  hostResolver: null as CordisApprovalResolver | null,
  policyBySession: new WeakMap<object, CordisApprovalPolicy>(),
}));

/**
 * 配置宿主审批门应答器（IDE 审批卡桥接入口）
 *
 * @param resolver 应答器；null 表示移除（回到不可用）
 */
export function configureCordisApprovalResolver(resolver: CordisApprovalResolver | null): void {
  approvalState.hostResolver = resolver;
}

/** 会话策略覆盖（按会话对象标识，进程内） */
const policyBySession = approvalState.policyBySession;

/**
 * 把应答器返回值归一为合法结论（非法值按不可用处理）
 *
 * @param value 应答器返回值
 * @returns 归一后的结论
 */
function normalizeOutcome(value: unknown): CordisApprovalOutcome {
  return OUTCOMES.includes(value as CordisApprovalOutcome)
    ? (value as CordisApprovalOutcome)
    : 'unavailable';
}

/** approval 服务对象形状 */
export interface CordisApprovalService {
  /** 切换某个会话的审批策略 */
  setPolicy(agent: { session: unknown }, policy: CordisApprovalPolicy): void;
  /** 申请一次审批 */
  request(request: CordisApprovalRequest): Promise<CordisApprovalOutcome>;
  /** 读取会话策略覆盖（无覆盖返回 undefined） */
  overrideOf(session: unknown): CordisApprovalPolicy | undefined;
}

/** cordis 事件派发的最小结构契约 */
export interface CordisEventsContext {
  /** 瀑布式派发（最后一位为最内层 next） */
  waterfall: (name: string, ...args: unknown[]) => unknown;
}

/**
 * 创建 approval 服务实例
 *
 * @param ctx cordis 根 Context（用于派发 approval/request 瀑布）
 * @param defaultPolicy 部署缺省策略（缺省 ask）
 * @returns approval 服务对象
 */
export function createCordisApprovalService(
  ctx: CordisEventsContext,
  defaultPolicy: CordisApprovalPolicy = 'ask',
): CordisApprovalService {
  /**
   * 读取会话策略覆盖
   *
   * @param session 会话对象
   * @returns 覆盖值；无覆盖 undefined
   */
  const overrideOf = (session: unknown): CordisApprovalPolicy | undefined => {
    if (!session || typeof session !== 'object') {
      return undefined;
    }
    return policyBySession.get(session as object);
  };

  /**
   * 读取生效策略（覆盖优先，回落部署缺省）
   *
   * @param session 会话对象
   * @returns 生效策略
   */
  const effectivePolicy = (session: unknown): CordisApprovalPolicy =>
    overrideOf(session) ?? defaultPolicy;

  /**
   * 依次询问插件应答器，未认领时回落宿主审批门
   *
   * @param request 审批请求
   * @returns 结论
   */
  const askAnswerers = async (request: CordisApprovalRequest): Promise<CordisApprovalOutcome> => {
    let fromPlugins: unknown;
    try {
      // info 终端 next 返回 undefined：无插件认领时据此判定回落宿主门
      fromPlugins = await ctx.waterfall('approval/request', request, () => Promise.resolve(undefined));
    } catch {
      // info 插件应答器抛错按未认领处理，避免缺陷插件拒绝整轮
      fromPlugins = undefined;
    }
    if (OUTCOMES.includes(fromPlugins as CordisApprovalOutcome)) {
      return fromPlugins as CordisApprovalOutcome;
    }
    if (!approvalState.hostResolver) {
      return 'unavailable';
    }
    try {
      return normalizeOutcome(await approvalState.hostResolver(request));
    } catch {
      return 'unavailable';
    }
  };

  return {
    setPolicy(agent: { session: unknown }, policy: CordisApprovalPolicy): void {
      if (policy !== 'ask' && policy !== 'never') {
        throw new TypeError('approval policy must be one of "ask" or "never"');
      }
      const session = agent?.session;
      if (!session || typeof session !== 'object') {
        return;
      }
      policyBySession.set(session as object, policy);
    },

    overrideOf,

    async request(request: CordisApprovalRequest): Promise<CordisApprovalOutcome> {
      const signal = request.signal;
      if (signal?.aborted) {
        return 'cancelled';
      }
      const session = request.agent?.session;
      // info never 策略不询问任何人：确定性拒绝（无人值守场景）
      if (effectivePolicy(session) === 'never') {
        return 'rejected';
      }
      const pending = askAnswerers(request);
      if (!signal) {
        return pending;
      }
      // info 取消优先：信号先到即以取消结算，晚到的应答不再影响结果
      return new Promise<CordisApprovalOutcome>((resolve) => {
        let settled = false;
        const finish = (outcome: CordisApprovalOutcome): void => {
          if (settled) return;
          settled = true;
          signal.removeEventListener('abort', onAbort);
          resolve(outcome);
        };
        const onAbort = (): void => finish('cancelled');
        signal.addEventListener('abort', onAbort, { once: true });
        void pending.then(finish, () => finish('unavailable'));
      });
    },
  };
}

/**
 * 清空宿主应答器（运行时关闭时调用）
 */
export function resetCordisApprovalResolver(): void {
  approvalState.hostResolver = null;
}
