/**
 * dshSessionPanelActivityHub — 会话面板活动中枢（`sessionPanelActivities` 服务）。
 *
 * 契约：
 *   - 插件登记活动源（id/title/order/observe(sessionId)）
 *   - 宿主面板通过 hold(sessionId) 持有某会话的活动观察，按引用计数共享一份观察
 *   - 观察对缺少 time 的条目补稳定兜底时间戳，列表等价时不为订阅者制造无意义刷新
 */
import type { ObservableSnapshot } from './dshClientStoreBridge';

/** 活动条目状态 */
export type DshSessionPanelActivityItemStatus =
  | 'running'
  | 'attention'
  | 'waiting'
  | 'done'
  | 'failed'
  | 'canceled'
  | 'inactive';

/** 活动条目动作（展开内联内容或跳转别处） */
export type DshSessionPanelActivityItemAction =
  | { readonly kind: 'expand' }
  | { readonly kind: 'goto'; readonly onClick: () => void };

/** 悬停卡片底部用量度量 */
export interface DshSessionPanelActivityItemUsage {
  /** 非负 token 数 */
  readonly tokens?: number | undefined;
  /** 已结束条目的总耗时（毫秒） */
  readonly durationMs?: number | undefined;
}

/** 条目悬停卡片模板覆盖 */
export interface DshSessionPanelActivityItemDetails {
  /** 悬停卡片标题（null 表示省略标题） */
  readonly title?: string | null | undefined;
  /** 自定义状态文案 */
  readonly statusText?: string | undefined;
  /** 次级描述行 */
  readonly description?: readonly string[] | undefined;
  /** 用量度量 */
  readonly usage?: DshSessionPanelActivityItemUsage | undefined;
}

/** 单条会话活动项 */
export interface DshSessionPanelActivityItem {
  /** 活动内唯一 id */
  readonly id: string;
  /** 生命周期状态 */
  readonly status: DshSessionPanelActivityItemStatus;
  /** 主行文本 */
  readonly text: string;
  /** 可选 16px 图标 URL（原生 PNG data URL） */
  readonly icon?: string | undefined;
  /** 时间戳（数字为时间，字符串为字面标签，null 省略） */
  readonly time?: number | string | null | undefined;
  /** 点击行为 */
  readonly action?: DshSessionPanelActivityItemAction | undefined;
  /** 右键菜单目标 */
  readonly contextMenu?: unknown;
  /** 停止回调（宿主负责两次确认语义） */
  readonly onStop?: (() => Promise<boolean> | Promise<void> | boolean | void) | undefined;
  /** 悬停卡片覆盖数据 */
  readonly details?: DshSessionPanelActivityItemDetails | undefined;
  /** 折叠预算权重（缺省 1） */
  readonly weight?: number | undefined;
}

/** 一个会话活动源 */
export interface DshSessionPanelActivity {
  /** 唯一 id */
  readonly id: string;
  /** 活动标题 */
  readonly title: () => string;
  /** 排序权重（升序） */
  readonly order?: number | undefined;
  /** 不显示计数 */
  readonly uncounted?: boolean | undefined;
  /** 是否出现在头部 island */
  readonly showOnIsland?: boolean | undefined;
  /** 观察某会话的活动项快照源 */
  readonly observe: (sessionId: string) => ObservableSnapshot<readonly DshSessionPanelActivityItem[]>;
}

/** 会话 → 活动 id → 活动条目列表的快照映射 */
export type DshSessionPanelActivityItemsBySession = ReadonlyMap<
  string,
  ReadonlyMap<string, readonly DshSessionPanelActivityItem[]>
>;

/** 动作等价判断 */
function sameAction(
  left: DshSessionPanelActivityItemAction | undefined,
  right: DshSessionPanelActivityItemAction | undefined,
): boolean {
  if (left === right) {
    return true;
  }
  if (!left || !right || left.kind !== right.kind) {
    return false;
  }
  if (left.kind === 'goto' && right.kind === 'goto') {
    return left.onClick === right.onClick;
  }
  return true;
}

/** 用量等价判断 */
function sameUsage(
  left: DshSessionPanelActivityItemUsage | undefined,
  right: DshSessionPanelActivityItemUsage | undefined,
): boolean {
  if (left === right) {
    return true;
  }
  if (!left || !right) {
    return false;
  }
  return left.tokens === right.tokens && left.durationMs === right.durationMs;
}

/** 详情等价判断 */
function sameDetails(
  left: DshSessionPanelActivityItemDetails | undefined,
  right: DshSessionPanelActivityItemDetails | undefined,
): boolean {
  if (left === right) {
    return true;
  }
  if (!left || !right) {
    return false;
  }
  if (left.title !== right.title || left.statusText !== right.statusText) {
    return false;
  }
  const leftDescription = left.description;
  const rightDescription = right.description;
  if (leftDescription !== rightDescription) {
    if (!leftDescription || !rightDescription || leftDescription.length !== rightDescription.length) {
      return false;
    }
    if (!leftDescription.every((line, index) => line === rightDescription[index])) {
      return false;
    }
  }
  return sameUsage(left.usage, right.usage);
}

/** 条目等价判断（避免无变化刷新） */
function sameItem(left: DshSessionPanelActivityItem, right: DshSessionPanelActivityItem): boolean {
  if (left === right) {
    return true;
  }
  return (
    left.id === right.id
    && left.status === right.status
    && left.text === right.text
    && left.icon === right.icon
    && left.time === right.time
    && left.weight === right.weight
    && left.onStop === right.onStop
    && sameAction(left.action, right.action)
    && left.contextMenu === right.contextMenu
    && sameDetails(left.details, right.details)
  );
}

/** 列表等价判断 */
function sameItems(
  left: readonly DshSessionPanelActivityItem[],
  right: readonly DshSessionPanelActivityItem[],
): boolean {
  if (left.length !== right.length) {
    return false;
  }
  for (let index = 0; index < left.length; index += 1) {
    if (!sameItem(left[index]!, right[index]!)) {
      return false;
    }
  }
  return true;
}

/** 单个活动对单个会话的观察实例 */
class ActivityObservation {
  /** 最近一次读取并补齐兜底时间戳的条目列表 */
  items: readonly DshSessionPanelActivityItem[];
  /** 解除活动快照订阅 */
  readonly release: () => void;
  /** 每个条目 id 上次观察到的状态与兜底时间戳 */
  private readonly tracked = new Map<string, { status: DshSessionPanelActivityItemStatus; at: number }>();

  /** 启动观察并订阅快照变化 */
  constructor(
    readonly activity: DshSessionPanelActivity,
    sessionId: string,
    changed: () => void,
  ) {
    const snapshot = activity.observe(sessionId);
    /** 初始读取前忽略同步失效，初始读取后统一比较 */
    let initializing = true;
    this.release = snapshot.subscribe(() => {
      if (initializing) {
        return;
      }
      const next = this.withFallbackTimestamps(snapshot.getSnapshot());
      if (sameItems(this.items, next)) {
        return;
      }
      this.items = next;
      changed();
    });
    this.items = this.withFallbackTimestamps(snapshot.getSnapshot());
    initializing = false;
  }

  /** 为缺少 time 的条目补稳定数字时间戳；保留显式 null 与字符串 */
  private withFallbackTimestamps(
    raw: readonly DshSessionPanelActivityItem[],
  ): readonly DshSessionPanelActivityItem[] {
    /** 当前条目 id 集合（用于回收已消失条目的追踪） */
    const seen = new Set<string>();
    /** 是否存在需要补时间戳的条目 */
    let needsCopy = false;
    for (const item of raw) {
      seen.add(item.id);
      if (item.time === undefined) {
        needsCopy = true;
      }
    }
    for (const id of this.tracked.keys()) {
      if (!seen.has(id)) {
        this.tracked.delete(id);
      }
    }
    if (!needsCopy) {
      for (const item of raw) {
        if (typeof item.time === 'number') {
          this.tracked.set(item.id, { status: item.status, at: item.time });
        } else {
          this.tracked.delete(item.id);
        }
      }
      return raw;
    }
    /** 兜底时间戳基准 */
    const now = Date.now();
    return raw.map((item) => {
      if (item.time !== undefined) {
        if (typeof item.time === 'number') {
          this.tracked.set(item.id, { status: item.status, at: item.time });
        } else {
          this.tracked.delete(item.id);
        }
        return item;
      }
      const previous = this.tracked.get(item.id);
      const at = previous && previous.status === item.status ? previous.at : now;
      this.tracked.set(item.id, { status: item.status, at });
      return { ...item, time: at };
    });
  }
}

/** 一个被面板持有的会话观察集 */
interface HeldSession {
  /** 会话 id */
  readonly sessionId: string;
  /** 引用计数 */
  refs: number;
  /** 活动 id → 观察实例 */
  readonly observations: Map<string, ActivityObservation>;
  /** 该会话按活动 id 的条目列表缓存 */
  itemsCache: ReadonlyMap<string, readonly DshSessionPanelActivityItem[]> | undefined;
}

/** 会话面板活动中枢 */
export class DshSessionPanelActivityHub {
  /** 已登记活动（登记顺序，身份稳定） */
  readonly registeredActivities: ObservableSnapshot<readonly DshSessionPanelActivity[]>;
  /** 被持有会话的活动条目快照 */
  readonly items: ObservableSnapshot<DshSessionPanelActivityItemsBySession>;
  /** 登记表变化监听 */
  private readonly registryListeners = new Set<() => void>();
  /** 条目数据变化监听 */
  private readonly itemListeners = new Set<() => void>();
  /** 活动表（id → 活动，登记顺序） */
  private readonly activities = new Map<string, DshSessionPanelActivity>();
  /** 持有会话表（sessionId → 持有状态） */
  private readonly held = new Map<string, HeldSession>();
  /** 已登记活动缓存 */
  private activitiesCache: readonly DshSessionPanelActivity[] = [];
  /** 活动缓存失效标记 */
  private activitiesDirty = false;
  /** 条目快照缓存 */
  private itemsCache: DshSessionPanelActivityItemsBySession = new Map();
  /** 条目缓存失效标记 */
  private itemsDirty = false;

  /** 构造中枢并建立两个稳定快照源 */
  constructor() {
    this.registeredActivities = {
      getSnapshot: () => this.readActivities(),
      subscribe: (listener) => {
        this.registryListeners.add(listener);
        return () => {
          this.registryListeners.delete(listener);
        };
      },
    };
    this.items = {
      getSnapshot: () => this.readItems(),
      subscribe: (listener) => {
        this.itemListeners.add(listener);
        return () => {
          this.itemListeners.delete(listener);
        };
      },
    };
  }

  /** 登记活动；重复 id 抛错（调用方持有返回的注销函数） */
  register(activity: DshSessionPanelActivity): () => void {
    const id = typeof activity?.id === 'string' ? activity.id.trim() : '';
    if (!id || typeof activity.observe !== 'function') {
      throw new Error('session-panel-activity-invalid');
    }
    if (this.activities.has(id)) {
      throw new Error(`sessionPanelActivities: activity "${id}" is already registered`);
    }
    this.activities.set(id, activity);
    for (const held of this.held.values()) {
      this.observe(held, activity);
      held.itemsCache = undefined;
    }
    this.registryChanged();
    /** 是否已释放 */
    let disposed = false;
    return () => {
      if (disposed || this.activities.get(id) !== activity) {
        return;
      }
      disposed = true;
      this.activities.delete(id);
      for (const held of this.held.values()) {
        held.observations.get(id)?.release();
        held.observations.delete(id);
        held.itemsCache = undefined;
      }
      this.registryChanged();
    };
  }

  /** 持有一个会话的活动观察（引用计数；返回幂等释放器） */
  hold(sessionId: string): () => void {
    /** 会话键 */
    const key = String(sessionId);
    /** 现有持有记录 */
    let held = this.held.get(key);
    /** 是否首次持有 */
    const isNew = held === undefined;
    if (held === undefined) {
      held = { sessionId: key, refs: 0, observations: new Map(), itemsCache: undefined };
      this.held.set(key, held);
      for (const activity of this.activities.values()) {
        this.observe(held, activity);
      }
    }
    held.refs += 1;
    if (isNew) {
      this.dataChanged();
    }
    /** 是否已释放 */
    let released = false;
    return () => {
      if (released || held === undefined) {
        return;
      }
      released = true;
      held.refs -= 1;
      if (held.refs > 0) {
        return;
      }
      for (const observation of held.observations.values()) {
        observation.release();
      }
      held.observations.clear();
      this.held.delete(key);
      this.dataChanged();
    };
  }

  /** 全部登记项（order 升序，宿主面板渲染输入） */
  entries(): readonly DshSessionPanelActivity[] {
    return [...this.activities.values()].sort((a, b) => (a.order ?? 200) - (b.order ?? 200));
  }

  /** 订阅登记变化与条目变化（宿主面板简单刷新面） */
  subscribe(listener: () => void): () => void {
    this.registryListeners.add(listener);
    this.itemListeners.add(listener);
    return () => {
      this.registryListeners.delete(listener);
      this.itemListeners.delete(listener);
    };
  }

  /** 释放全部观察、登记与监听（测试/卸载用） */
  dispose(): void {
    for (const held of this.held.values()) {
      for (const observation of held.observations.values()) {
        observation.release();
      }
      held.observations.clear();
    }
    this.held.clear();
    this.activities.clear();
    this.registryListeners.clear();
    this.itemListeners.clear();
    this.activitiesCache = [];
    this.itemsCache = new Map();
    this.activitiesDirty = false;
    this.itemsDirty = false;
  }

  /** 为持有会话启动一个活动观察 */
  private observe(held: HeldSession, activity: DshSessionPanelActivity): void {
    held.observations.set(
      activity.id,
      new ActivityObservation(activity, held.sessionId, () => {
        held.itemsCache = undefined;
        this.dataChanged();
      }),
    );
  }

  /** 登记变化后清理缓存并通知两路监听 */
  private registryChanged(): void {
    this.activitiesDirty = true;
    this.itemsDirty = true;
    for (const listener of [...this.registryListeners]) {
      listener();
    }
    for (const listener of [...this.itemListeners]) {
      listener();
    }
  }

  /** 条目变化后清理缓存并通知条目监听 */
  private dataChanged(): void {
    this.itemsDirty = true;
    for (const listener of [...this.itemListeners]) {
      listener();
    }
  }

  /** 读取已登记活动快照（引用稳定缓存） */
  private readActivities(): readonly DshSessionPanelActivity[] {
    if (!this.activitiesDirty) {
      return this.activitiesCache;
    }
    this.activitiesDirty = false;
    this.activitiesCache = [...this.activities.values()];
    return this.activitiesCache;
  }

  /** 读取已持有会话的条目快照（引用稳定缓存） */
  private readItems(): DshSessionPanelActivityItemsBySession {
    if (!this.itemsDirty) {
      return this.itemsCache;
    }
    this.itemsDirty = false;
    /** 新条目快照 */
    const next = new Map<string, ReadonlyMap<string, readonly DshSessionPanelActivityItem[]>>();
    for (const held of this.held.values()) {
      /** 该会话按活动 id 的列表 */
      let byActivity = held.itemsCache;
      if (byActivity === undefined) {
        /** 重建中的活动条目表 */
        const built = new Map<string, readonly DshSessionPanelActivityItem[]>();
        for (const [id, observation] of held.observations) {
          built.set(id, observation.items);
        }
        byActivity = built;
        held.itemsCache = byActivity;
      }
      next.set(held.sessionId, byActivity);
    }
    this.itemsCache = next;
    return this.itemsCache;
  }
}

/** 进程级活动中枢单例 */
export const sessionPanelActivityHub = new DshSessionPanelActivityHub();
