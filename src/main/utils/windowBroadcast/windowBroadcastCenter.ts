// info 主进程窗口广播中心：topic→winId 订阅表 + 进度节流队列
// info 与 Electron 解耦，便于直接单测；yuna 独立窗口与全局窗口按 scope 隔离订阅

/** 广播作用域：yuna = IDE 独立窗口，global = 主窗口与壁纸窗口 */
export type BroadcastScope = 'yuna' | 'global';

/** 广播接收窗口抽象 */
export interface BroadcastTarget {
  /** 窗口唯一 id（yuna 窗口为 yunaWinId，全局窗口为 webContents id） */
  winId: string;
  /** 窗口是否仍可发送 */
  isAlive: () => boolean;
  /** 发送通道载荷（保留可变参数语义） */
  send: (channel: string, args: readonly unknown[]) => void;
}

/** 一次广播请求 */
export interface BroadcastRequest {
  /** IPC 通道 */
  channel: string;
  /** 原样转发的载荷参数 */
  args: readonly unknown[];
  /** 广播作用域 */
  scope: BroadcastScope;
  /** 候选窗口集合 */
  targets: readonly BroadcastTarget[];
  /** 订阅主题；缺省时不做订阅裁剪（保持全量广播的旧语义） */
  topic?: string;
  /** 显式接收窗口 id；优先于订阅表 */
  winIds?: ReadonlySet<string>;
  /** 节流间隔毫秒；<=0 或缺省表示立即发送 */
  throttleMs?: number;
  /** 节流合并键；同键多次更新合并为最后一次 */
  throttleKey?: string;
  /** 终态立即发送，并先冲刷同键积压的增量补丁 */
  immediate?: boolean;
}

/** 定时器抽象（便于单测注入假时钟） */
export interface BroadcastTimerApi {
  /** 注册一次性定时器 */
  setTimeout: (handler: () => void, timeoutMs: number) => ReturnType<typeof setTimeout>;
  /** 取消定时器 */
  clearTimeout: (handle: ReturnType<typeof setTimeout>) => void;
}

/** 单作用域订阅索引 */
interface ScopeSubscriptionIndex {
  /** topic → winId 集合；键存在即表示该主题已进入订阅裁剪模式 */
  byTopic: Map<string, Set<string>>;
  /** winId → topic 集合（窗口关闭时据此一次性清理） */
  byWindow: Map<string, Set<string>>;
}

/** 待冲刷的节流条目 */
interface ThrottleEntry {
  /** 最新积压参数 */
  args: readonly unknown[];
  /** 实际投递器 */
  deliver: (args: readonly unknown[]) => void;
  /** 定时器句柄 */
  timer: ReturnType<typeof setTimeout> | null;
}

/** 默认定时器实现 */
const defaultTimerApi: BroadcastTimerApi = {
  // info 使用全局定时器，jest 假定时器会同步接管
  setTimeout: (handler, timeoutMs) => setTimeout(handler, timeoutMs),
  // info 使用全局清理函数
  clearTimeout: (handle) => clearTimeout(handle),
};

/** 创建单作用域订阅索引 */
const createScopeIndex = (): ScopeSubscriptionIndex => ({
  // info 主题订阅表
  byTopic: new Map<string, Set<string>>(),
  // info 窗口反查表
  byWindow: new Map<string, Set<string>>(),
});

/** 窗口广播中心 */
export class WindowBroadcastCenter {
  // info 按作用域隔离的订阅索引
  private readonly scopes: Map<BroadcastScope, ScopeSubscriptionIndex> = new Map();

  // info 节流积压条目
  private readonly throttleEntries: Map<string, ThrottleEntry> = new Map();

  // info 定时器实现
  private readonly timerApi: BroadcastTimerApi;

  /** 创建广播中心 */
  constructor(timerApi: BroadcastTimerApi = defaultTimerApi) {
    // info 注入定时器（默认全局定时器）
    this.timerApi = timerApi;
  }

  /** 读取或创建作用域索引 */
  private getScopeIndex(scope: BroadcastScope): ScopeSubscriptionIndex {
    // info 已有索引直接复用
    const existing = this.scopes.get(scope);
    if (existing) {
      return existing;
    }
    // info 首次访问时懒创建
    const created = createScopeIndex();
    this.scopes.set(scope, created);
    return created;
  }

  /** 订阅一个窗口主题 */
  subscribe(scope: BroadcastScope, topic: string, winId: string): void {
    // info 作用域索引
    const index = this.getScopeIndex(scope);
    // info 追加主题订阅
    let winIds = index.byTopic.get(topic);
    if (!winIds) {
      winIds = new Set<string>();
      index.byTopic.set(topic, winIds);
    }
    winIds.add(winId);
    // info 追加窗口反查
    let topics = index.byWindow.get(winId);
    if (!topics) {
      topics = new Set<string>();
      index.byWindow.set(winId, topics);
    }
    topics.add(topic);
  }

  /** 取消一个窗口主题订阅 */
  unsubscribe(scope: BroadcastScope, topic: string, winId: string): void {
    // info 作用域索引
    const index = this.scopes.get(scope);
    if (!index) {
      return;
    }
    // info 主题侧移除窗口；主题键保留，维持「已进入订阅裁剪」语义
    const winIds = index.byTopic.get(topic);
    if (winIds) {
      winIds.delete(winId);
    }
    // info 窗口侧移除主题
    const topics = index.byWindow.get(winId);
    if (topics) {
      topics.delete(topic);
      if (topics.size === 0) {
        index.byWindow.delete(winId);
      }
    }
  }

  /** 窗口关闭时清理其全部订阅 */
  removeWindow(scope: BroadcastScope, winId: string): void {
    // info 作用域索引
    const index = this.scopes.get(scope);
    if (!index) {
      return;
    }
    // info 取出该窗口全部主题
    const topics = index.byWindow.get(winId);
    if (topics) {
      for (const topic of topics) {
        index.byTopic.get(topic)?.delete(winId);
      }
      index.byWindow.delete(winId);
    }
  }

  /** 读取主题订阅窗口集合；未订阅返回 null，已订阅但为空返回空集合 */
  getSubscribedWinIds(scope: BroadcastScope, topic: string): ReadonlySet<string> | null {
    // info 作用域索引
    const index = this.scopes.get(scope);
    if (!index) {
      return null;
    }
    // info 主题键不存在表示从未订阅（保持全量语义）
    const winIds = index.byTopic.get(topic);
    return winIds ? new Set(winIds) : null;
  }

  /** 主题是否已进入订阅裁剪模式 */
  isTopicScoped(scope: BroadcastScope, topic: string): boolean {
    // info 作用域索引
    const index = this.scopes.get(scope);
    if (!index) {
      return false;
    }
    return index.byTopic.has(topic);
  }

  /** 执行一次广播 */
  broadcast(request: BroadcastRequest): void {
    // info 计算接收窗口集合：显式 winIds > 订阅表 > 全量
    const recipients = this.resolveRecipientIds(request);
    // info 实际投递器（每次投递都重新过滤存活窗口）
    const deliver = (args: readonly unknown[]): void => {
      this.sendToTargets(request.channel, request.targets, recipients, args);
    };
    // info 节流合并键
    const throttleKey =
      request.throttleKey ?? `${request.scope}:${request.channel}:${request.topic ?? ''}`;
    // info 终态：先冲刷同键积压补丁，再立即发送当前参数，保证顺序与终值
    if (request.immediate) {
      this.flushThrottle(throttleKey);
      deliver(request.args);
      return;
    }
    // info 进度/增量补丁：合并到同键节流窗口，窗口到期发送最后一次
    if (request.throttleMs !== undefined && request.throttleMs > 0) {
      this.scheduleThrottle(throttleKey, request.throttleMs, request.args, deliver);
      return;
    }
    // info 普通广播：立即发送
    deliver(request.args);
  }

  /** 立即冲刷指定键（缺省冲刷全部） */
  flushThrottle(key?: string): void {
    // info 指定键冲刷
    if (key !== undefined) {
      this.flushEntry(key);
      return;
    }
    // info 全量冲刷
    for (const pendingKey of Array.from(this.throttleEntries.keys())) {
      this.flushEntry(pendingKey);
    }
  }

  /** 是否存在待冲刷积压 */
  hasPendingThrottle(key?: string): boolean {
    // info 指定键查询
    if (key !== undefined) {
      return this.throttleEntries.has(key);
    }
    // info 全量查询
    return this.throttleEntries.size > 0;
  }

  /** 清空订阅与积压（测试与进程退出使用） */
  reset(): void {
    // info 取消全部定时器，避免残留回调
    for (const entry of this.throttleEntries.values()) {
      if (entry.timer) {
        this.timerApi.clearTimeout(entry.timer);
      }
    }
    // info 清空积压
    this.throttleEntries.clear();
    // info 清空订阅
    this.scopes.clear();
  }

  /** 计算接收窗口集合；null 表示命中全部候选窗口 */
  private resolveRecipientIds(request: BroadcastRequest): ReadonlySet<string> | null {
    // info 显式目标优先
    if (request.winIds) {
      return new Set(request.winIds);
    }
    // info 订阅主题裁剪
    if (request.topic !== undefined) {
      const subscribed = this.getSubscribedWinIds(request.scope, request.topic);
      if (subscribed) {
        return subscribed;
      }
    }
    // info 未订阅主题保持全量语义
    return null;
  }

  /** 向存活目标发送参数 */
  private sendToTargets(
    channel: string,
    targets: readonly BroadcastTarget[],
    recipients: ReadonlySet<string> | null,
    args: readonly unknown[],
  ): void {
    for (const target of targets) {
      // info 定向过滤
      if (recipients && !recipients.has(target.winId)) {
        continue;
      }
      // info 跳过已销毁窗口
      if (!target.isAlive()) {
        continue;
      }
      try {
        target.send(channel, args);
      } catch {
        // info 单窗口发送失败不影响其余窗口
      }
    }
  }

  /** 加入或更新节流积压 */
  private scheduleThrottle(
    key: string,
    throttleMs: number,
    args: readonly unknown[],
    deliver: (args: readonly unknown[]) => void,
  ): void {
    // info 已有积压：仅替换最新参数与投递器，保留原定时器
    const existing = this.throttleEntries.get(key);
    if (existing) {
      existing.args = args;
      existing.deliver = deliver;
      return;
    }
    // info 首次积压：创建条目并启动尾部定时器
    const entry: ThrottleEntry = { args, deliver, timer: null };
    this.throttleEntries.set(key, entry);
    entry.timer = this.timerApi.setTimeout(() => {
      this.flushEntry(key);
    }, throttleMs);
  }

  /** 发送并移除指定积压 */
  private flushEntry(key: string): void {
    // info 无积压直接返回
    const entry = this.throttleEntries.get(key);
    if (!entry) {
      return;
    }
    // info 先移除，避免投递回调内重入导致重复发送
    this.throttleEntries.delete(key);
    if (entry.timer) {
      this.timerApi.clearTimeout(entry.timer);
      entry.timer = null;
    }
    entry.deliver(entry.args);
  }
}

/** 全局广播中心单例 */
export const windowBroadcastCenter = new WindowBroadcastCenter();
