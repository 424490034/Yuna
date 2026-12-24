/** 官方 uiSession pending interaction 域注册与按优先级投影（ctx.uiSession.pendingInteractions）。 */
import { notifySubscribers, type ObservableSnapshot } from '../../../../../../agent-chat/src/extensions/dshRuntime/dshClientStoreBridge';

/** 单个待交互值的最小公共身份。 */
export interface DshSessionPendingInteraction {
  /** 请求身份（替换请求必须换新 key）。 */
  readonly key: string;
  /** 领域展示判别。 */
  readonly kind: string;
  /** 所属会话 id。 */
  readonly sessionId: string;
}

/** 域内跨领域优先级（数值大者胜）。 */
type DshPendingPrecedence = (interaction: DshSessionPendingInteraction) => number;

/** 域被释放时委托给请求所有者的结算回调。 */
type DshPendingDelegate = () => Promise<void> | void;

/** 发布一个待交互值；返回幂等撤回函数。 */
type DshPendingPublisher = (
  interaction: DshSessionPendingInteraction,
  delegate?: DshPendingDelegate,
) => () => void;

/** 一次域注册；dispose 后域内待交互值全部移除并结算委托。 */
export interface DshPendingInteractionDomain {
  /** 发布器（官方 Publisher 同形）。 */
  readonly publish: DshPendingPublisher;
  /** 撤销本域。 */
  dispose(): void;
}

interface DshPendingEntry {
  readonly interaction: DshSessionPendingInteraction;
  readonly delegate: DshPendingDelegate | undefined;
}

interface DshPendingDomain {
  readonly precedence: DshPendingPrecedence;
  readonly values: Map<string, DshPendingEntry>;
}

/** 当前注册中的领域（按注册顺序参与优先级比较）。 */
const domains: DshPendingDomain[] = [];
/** IDE 自身挂起的待交互（优先级低于任何插件域；键为 sessionId + key）。 */
const idePending = new Map<string, DshSessionPendingInteraction>();

/**
 * IDE 上报自身挂起的待交互（如用户输入请求）；与插件域合并，插件域优先级更高。
 *
 * @param items 当前挂起的待交互清单
 */
export function syncIdePendingInteractions(items: readonly DshSessionPendingInteraction[]): void {
  /** 下一份 IDE 待交互表 */
  const next = new Map<string, DshSessionPendingInteraction>();
  for (const item of items) {
    if (!item || typeof item.key !== 'string' || typeof item.sessionId !== 'string') continue;
    next.set(`${item.sessionId}\u0000${item.key}`, item);
  }
  if (samePending(idePending, next)) return;
  idePending.clear();
  for (const [key, value] of next) idePending.set(key, value);
  publish();
}
/** 当前有效待交互投影（sessionId → 最高优先级交互）。 */
let snapshot: ReadonlyMap<string, DshSessionPendingInteraction> = new Map();
/** 变更监听器。 */
const listeners = new Set<() => void>();

/** 比较两份待交互投影是否引用一致。 */
function samePending(
  left: ReadonlyMap<string, DshSessionPendingInteraction>,
  right: ReadonlyMap<string, DshSessionPendingInteraction>,
): boolean {
  if (left.size !== right.size) return false;
  for (const [sessionId, value] of left) {
    if (right.get(sessionId) !== value) return false;
  }
  return true;
}

/** 重新计算并广播投影（无变化不通知）。 */
function publish(): void {
  const next = new Map<string, { readonly interaction: DshSessionPendingInteraction; readonly precedence: number }>();
  for (const item of idePending.values()) {
    next.set(item.sessionId, { interaction: item, precedence: Number.NEGATIVE_INFINITY });
  }
  for (const domain of domains) {
    for (const entry of domain.values.values()) {
      const precedence = domain.precedence(entry.interaction);
      const previous = next.get(entry.interaction.sessionId);
      if (previous === undefined || precedence >= previous.precedence) {
        next.set(entry.interaction.sessionId, { interaction: entry.interaction, precedence });
      }
    }
  }
  const projected = new Map<string, DshSessionPendingInteraction>();
  for (const [sessionId, value] of next) {
    projected.set(sessionId, value.interaction);
  }
  if (samePending(snapshot, projected)) return;
  snapshot = projected;
  notifySubscribers(listeners, '[ui-session] pending interactions');
}

/** 校验一个待交互值的最小身份字段。 */
function assertPendingInteraction(interaction: DshSessionPendingInteraction): void {
  if (
    !interaction
    || typeof interaction !== 'object'
    || typeof interaction.key !== 'string'
    || interaction.key.length === 0
    || typeof interaction.kind !== 'string'
    || interaction.kind.length === 0
    || typeof interaction.sessionId !== 'string'
    || interaction.sessionId.length === 0
  ) {
    throw new TypeError('ui-session: pending interaction requires key, kind and sessionId');
  }
}

/** 待交互投影源与服务注册面。 */
export const dshUiSessionPendingInteractions: ObservableSnapshot<ReadonlyMap<string, DshSessionPendingInteraction>> & {
  /** 注册一个领域；返回发布器与域撤销函数。 */
  register(precedence: DshPendingPrecedence): DshPendingInteractionDomain;
  /** 测试用：清空全部领域并广播。 */
  resetForTest(): void;
} = {
  getSnapshot: () => snapshot,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  register(precedence: DshPendingPrecedence): DshPendingInteractionDomain {
    if (typeof precedence !== 'function') {
      throw new TypeError('ui-session: registerPendingInteraction requires a precedence function');
    }
    const domain: DshPendingDomain = { precedence, values: new Map() };
    domains.push(domain);
    publish();
    let disposed = false;
    return {
      publish(interaction: DshSessionPendingInteraction, delegate?: DshPendingDelegate): () => void {
        assertPendingInteraction(interaction);
        if (disposed) {
          throw new Error('ui-session: pending interaction domain has been disposed');
        }
        if (domain.values.has(interaction.key)) {
          throw new Error(`ui-session: duplicate pending interaction key '${interaction.key}'`);
        }
        domain.values.set(interaction.key, { interaction, delegate });
        publish();
        let active = true;
        return () => {
          if (!active) return;
          active = false;
          if (!domain.values.delete(interaction.key)) return;
          publish();
        };
      },
      dispose(): void {
        if (disposed) return;
        disposed = true;
        const delegates = [...domain.values.values()]
          .map(entry => entry.delegate)
          .filter((delegate): delegate is DshPendingDelegate => typeof delegate === 'function');
        domain.values.clear();
        const index = domains.indexOf(domain);
        if (index >= 0) domains.splice(index, 1);
        publish();
        for (const delegate of delegates) {
          try {
            void Promise.resolve(delegate()).catch(() => undefined);
          } catch {
            // info 委托结算失败不阻断域释放
          }
        }
      },
    };
  },
  resetForTest(): void {
    domains.length = 0;
    idePending.clear();
    publish();
  },
};
