/** IDE 内实现 DSH sessions 的保留代际、精确 scope 与引用计数契约。 */
import { createSnapshotStore, type ObservableSnapshot } from '../dshClientStoreBridge';
import { createDshSessionFace, createDshSessionSnapshotDriver, createDefaultDshSessionSnapshot, createEmptyDshSessionEventSource } from './dshSessionFace';
import { createDshSessionListStore, projectDshSessionList, withRetainedBy } from './dshSessionListAdapter';
import { createDshSessionReference } from './dshSessionReference';
import { EMPTY_RETAIN_INFO, createRetainInfo, type DshReferenceToken } from './dshSessionRetention';
import { createDshSessionScope, readDshSessionScopeIdentity } from './dshSessionScope';
import type {
  DshAgentContext, DshIdeSessionCatalog, DshRemoteResult, DshSessionBinding, DshSessionDriver, DshSessionGenerationOwner,
  DshSessionFace, DshSessionReference, DshSessionRetainInfo, DshSessionRetainOptions,
  DshSessionSnapshot,
} from './dshSessionScopeTypes';

/** 一次同 ID 保留代际的完整记录。 */
interface DshSessionGeneration {
  readonly owner: DshSessionGenerationOwner;
  readonly binding: DshSessionBinding;
  readonly disposeFace: () => void;
  readonly disposeScope: () => void;
  readonly disposeEventSource: (() => void) | undefined;
  readonly references: Set<DshReferenceToken>;
  retention: DshSessionRetainInfo;
  live: boolean;
}
/** 稳定 retainInfo 源及其最近一次发布的来源身份。 */
interface DshRetentionObserver {
  readonly source: ObservableSnapshot<DshSessionRetainInfo>;
  readonly store: ReturnType<typeof createSnapshotStore<DshSessionRetainInfo>>;
  published: DshSessionRetainInfo;
}
/** 官方搜索响应上限。 */
const SESSION_SEARCH_RESULT_LIMIT = 20;

/** IDE 宿主为 sessions create/fork/refresh 提供的真实生命周期动作。 */
export interface DshSessionLifecycleHost {
  refresh(): Promise<void>;
  create(input: {
    readonly workspaceId?: string;
    readonly cwd?: string;
    readonly sessionId?: string;
    readonly agentPreset?: string;
  }): Promise<string>;
  fork(input: {
    readonly sessionId: string;
    readonly atSeq?: number;
    readonly allowMigration?: boolean;
  }): Promise<string>;
}

/** retained session 服务，生命周期跟随渲染层模块。 */
export class DshRetainedSessionService {
  /** 官方 sessions.list 快照源。 */
  readonly list = createDshSessionListStore();
  /** 官方固定搜索响应上限。 */
  readonly searchResultLimit = SESSION_SEARCH_RESULT_LIMIT;
  /** 当前存活代际按会话 ID 唯一索引。 */
  private readonly generations = new Map<string, DshSessionGeneration>();
  /** IDE 提供的真实快照与动作驱动。 */
  private readonly drivers = new Map<string, DshSessionDriver>();
  /** 未接入驱动时使用的稳定空状态快照。 */
  private readonly fallbackSnapshots = new Map<string, ObservableSnapshot<DshSessionSnapshot>>();
  /** 每个 ID 在客户端根生命周期内保持身份稳定的引用计数观察源。 */
  private readonly retainObservers = new Map<string, DshRetentionObserver>();
  /** 每个代际退休时通知宿主释放输入控制器等附属资源。 */
  private readonly retirementListeners = new Map<string, Set<(binding: DshSessionBinding) => void>>();
  /** 创建 scope 使用的宿主插件上下文；由真实 ctx.get('sessions') 首次访问绑定。 */
  private rootContext: DshAgentContext | undefined;
  /** React 宿主注册的 IDE 会话动作。 */
  private lifecycleHost: DshSessionLifecycleHost | undefined;
  /** IDE 侧保存的 agentPreset 摘要投影（与 DSH 官方 projectionValues 同语义）。 */
  private readonly agentPresetBySession = new Map<string, string>();

  registerLifecycleHost(host: DshSessionLifecycleHost): () => void {
    this.lifecycleHost = host;
    return (): void => {
      if (this.lifecycleHost === host) this.lifecycleHost = undefined;
    };
  }

  /** 读取当前代际的共享 binding。 */
  binding(sessionId: string): DshSessionBinding | undefined { return this.generations.get(sessionId)?.binding; }
  /** 读取当前代际的精确 Agent scope。 */
  scope(sessionId: string): DshAgentContext | undefined { return this.generations.get(sessionId)?.binding.ctx; }
  /** 读取任意由本服务创建且仍存活的作用域身份。 */
  scopeOf(ctx: DshAgentContext): string | undefined { return readDshSessionScopeIdentity(ctx)?.sessionId; }

  /** 仅当上下文就是当前存活代际的 scope 时解析 session face。 */
  sessionOf(ctx: DshAgentContext): DshSessionFace | undefined {
    const id = this.scopeOf(ctx);
    if (id === undefined) return undefined;
    const generation = this.generations.get(id);
    return generation?.live === true && generation.binding.ctx === ctx ? generation.binding.session : undefined;
  }

  /** 判断收录根上下文是否已就绪，供可选宿主接线跳过未启用的扩展。 */
  isAvailable(): boolean { return this.rootContext !== undefined }

  /** 绑定一个真实 Cordis 上下文；重复绑定同一上下文保持幂等。 */
  bindRootContext(ctx: DshAgentContext): void {
    if (this.rootContext !== undefined && this.rootContext !== ctx) {
      throw new Error('IDE DSH sessions root context cannot change after binding');
    }
    this.rootContext = ctx;
  }

  /** IDE 同步线程目录；保留旧清单引用号并更新官方 list 快照。 */
  syncCatalog(catalog: DshIdeSessionCatalog): void {
    for (const entry of catalog.entries) this.ensureFallbackSnapshot(entry.id);
    const enriched: DshIdeSessionCatalog = {
      ...catalog,
      entries: catalog.entries.map((entry) => {
        const agentPreset = this.agentPresetBySession.get(entry.id);
        return agentPreset === undefined
          ? entry
          : { ...entry, projectionValues: { ...entry.projectionValues, agentPreset } };
      }),
    };
    this.list.set(projectDshSessionList(this.list.getSnapshot(), enriched, id => this.retentionSnapshot(id)));
  }

  /** 接入某个 IDE 会话的真实快照和动作；下一次保留使用最新驱动。 */
  registerDriver(sessionId: string, driver: DshSessionDriver): void {
    const live = this.generations.get(sessionId);
    if (live !== undefined && this.drivers.get(sessionId) !== driver) {
      throw new Error(`IDE DSH session "${sessionId}" driver cannot change while its generation is retained`);
    }
    this.drivers.set(sessionId, driver);
    this.ensureFallbackSnapshot(sessionId);
  }

  /** 订阅指定代际退出；监听器用于释放紧随每次 retained generation 的附属对象。 */
  subscribeRetirement(sessionId: string, listener: (binding: DshSessionBinding) => void): () => void {
    const listeners = this.retirementListeners.get(sessionId) ?? new Set<(binding: DshSessionBinding) => void>();
    listeners.add(listener);
    this.retirementListeners.set(sessionId, listeners);
    return (): void => {
      listeners.delete(listener);
      if (listeners.size === 0) this.retirementListeners.delete(sessionId);
    };
  }

  /** 获取或创建驱动槽；存活代际禁止替换其绑定驱动。 */
  getDriverSlot(sessionId: string, create?: () => DshSessionDriver): DshSessionDriver {
    const existing = this.drivers.get(sessionId);
    if (existing !== undefined) return existing;
    if (this.generations.has(sessionId)) throw new Error(`IDE DSH session "${sessionId}" driver is not registered`);
    const slot = createDshSessionSnapshotDriver(sessionId);
    const driver = create?.() ?? slot.driver;
    this.drivers.set(sessionId, driver);
    return driver;
  }

  /** 创建可随 IDE 快照更新的默认驱动槽，供后续真实接线替换。 */
  createSnapshotDriver(sessionId: string): ReturnType<typeof createDshSessionSnapshotDriver> {
    const slot = createDshSessionSnapshotDriver(sessionId);
    this.registerDriver(sessionId, slot.driver);
    return slot;
  }

  /** 读取稳定引用计数源；无引用时也返回零计数。 */
  retainInfo(sessionId: string): ObservableSnapshot<DshSessionRetainInfo> {
    let observer = this.retainObservers.get(sessionId);
    if (observer === undefined) {
      const info = this.retentionSnapshot(sessionId);
      const store = createSnapshotStore(info);
      const source: ObservableSnapshot<DshSessionRetainInfo> = { getSnapshot: store.getSnapshot, subscribe: store.subscribe };
      observer = { source, store, published: info };
      this.retainObservers.set(sessionId, observer);
    }
    return observer.source;
  }

  /** 保留一个精确代际；同代际的独立消费者增加引用但不换 scope/binding。 */
  retain(sessionId: string, options: DshSessionRetainOptions): DshSessionReference {
    options.signal?.throwIfAborted();
    if (this.rootContext === undefined) throw new Error('IDE DSH sessions requires a bound plugin context');
    const token: DshReferenceToken = {
      source: options.source,
      connection: options.connection !== false,
      facets: Object.keys(options.facets ?? {}).filter(key => options.facets?.[key] === true),
    };
    const generation = this.generations.get(sessionId) ?? this.materialize(sessionId);
    generation.references.add(token);
    generation.retention = createRetainInfo(generation.references);
    this.publishRetention(sessionId);
    return createDshSessionReference({
      sessionId,
      binding: generation.binding,
      signal: options.signal,
      releaseGeneration: (): void => {
        generation.references.delete(token);
        generation.retention = createRetainInfo(generation.references);
        if (generation.references.size === 0) this.retire(sessionId, generation);
        else this.publishRetention(sessionId);
      },
    });
  }

  /** 在回调结算期间保持引用，并保证成功或失败都释放。 */
  async using<T>(sessionId: string, options: DshSessionRetainOptions, operation: (reference: DshSessionReference) => T | Promise<T>): Promise<T> {
    const reference = this.retain(sessionId, options);
    try { await reference.ready; return await operation(reference); }
    finally { reference.release(); }
  }

  /** 刷新 IDE 线程目录并同步官方 sessions.list 快照。 */
  async refresh(): Promise<void> {
    if (this.lifecycleHost !== undefined) await this.lifecycleHost.refresh();
  }
  /** 本地投影与 IDE 线程数据同源，refreshProjections 无需另开远端读取。 */
  async refreshProjections(sessionId: string): Promise<void> {
    void sessionId;
    await this.refresh();
  }
  /** 当前 IDE 没有按子代理地址保留会话的独立生命周期。 */
  subagentAddress(sessionId: string): undefined { void sessionId; return undefined; }
  /** 使用 IDE 全局会话历史搜索实现官方有界搜索结果。 */
  async search(query: string, signal: AbortSignal): Promise<DshRemoteResult<{ items: readonly { readonly sessionId: string; readonly snippet: string }[]; hasMore: boolean }>> {
    if (signal.aborted) {
      return { ok: false, error: { code: 'gateway/cancelled', message: 'session search cancelled' } };
    }
    const shell = typeof window === 'undefined' ? undefined : window.yunaShell;
    if (!shell) {
      return { ok: false, error: { code: 'gateway/internal', message: 'IDE shell is unavailable' } };
    }
    try {
      const response = await shell.invoke('threads:searchHistory', query, SESSION_SEARCH_RESULT_LIMIT + 1, true);
      if (signal.aborted) {
        return { ok: false, error: { code: 'gateway/cancelled', message: 'session search cancelled' } };
      }
      if (!response || typeof response !== 'object' || (response as { ok?: unknown }).ok !== true) {
        const code = response && typeof response === 'object' && typeof (response as { error?: unknown }).error === 'string'
          ? (response as { error: string }).error
          : 'gateway/internal';
        return { ok: false, error: { code, message: code } };
      }
      const rawHits = Array.isArray((response as { hits?: unknown }).hits)
        ? (response as { hits: unknown[] }).hits
        : [];
      const items = rawHits.slice(0, SESSION_SEARCH_RESULT_LIMIT).flatMap((hit) => {
        if (!hit || typeof hit !== 'object') return [];
        const record = hit as { threadId?: unknown; snippet?: unknown };
        return typeof record.threadId === 'string'
          ? [{ sessionId: record.threadId, snippet: typeof record.snippet === 'string' ? record.snippet : '' }]
          : [];
      });
      return { ok: true, value: { items, hasMore: rawHits.length > SESSION_SEARCH_RESULT_LIMIT } };
    } catch (error) {
      return {
        ok: false,
        error: { code: 'gateway/internal', message: error instanceof Error ? error.message : String(error) },
      };
    }
  }
  /** 创建或复用真实 IDE 线程；Reuse 语义由宿主按 sessionId 裁决。 */
  async create(input: {
    readonly workspaceId?: string;
    readonly cwd?: string;
    readonly sessionId?: string;
    readonly agentPreset?: string;
  } = {}): Promise<string> {
    if (this.lifecycleHost === undefined) throw new Error('IDE session creation host is unavailable');
    const sessionId = await this.lifecycleHost.create(input);
    if (input.agentPreset !== undefined) this.agentPresetBySession.set(sessionId, input.agentPreset);
    return sessionId;
  }
  /** 通过 IDE 真实消息分叉能力创建子会话。 */
  async fork(input: {
    readonly sessionId: string;
    readonly atSeq?: number;
    readonly allowMigration?: boolean;
  }): Promise<string> {
    if (this.lifecycleHost === undefined) throw new Error('IDE session fork host is unavailable');
    const childId = await this.lifecycleHost.fork(input);
    const inheritedPreset = this.agentPresetBySession.get(input.sessionId);
    if (inheritedPreset !== undefined) this.agentPresetBySession.set(childId, inheritedPreset);
    return childId;
  }

  /** 为目录或插件首次保留会话准备稳定空快照。 */
  private ensureFallbackSnapshot(sessionId: string): void {
    if (this.fallbackSnapshots.has(sessionId)) return;
    const store = createSnapshotStore(createDefaultDshSessionSnapshot(sessionId));
    this.fallbackSnapshots.set(sessionId, { getSnapshot: store.getSnapshot, subscribe: store.subscribe });
  }

  /** 真正创建并登记一次新代际。 */
  private materialize(sessionId: string): DshSessionGeneration {
    if (this.rootContext === undefined) throw new Error('IDE DSH sessions root context is not bound');
    this.ensureFallbackSnapshot(sessionId);
    const fallback = this.fallbackSnapshots.get(sessionId) as ObservableSnapshot<DshSessionSnapshot>;
    const generationRef: { current: DshSessionGeneration | undefined } = { current: undefined };
    const owner: DshSessionGenerationOwner = {
      sessionId,
      isLive: () => generationRef.current?.live === true && this.generations.get(sessionId) === generationRef.current,
    };
    const driver = this.drivers.get(sessionId);
    const eventSource = driver?.createEventSource?.(owner) ?? driver?.eventSource ?? createEmptyDshSessionEventSource();
    const face = createDshSessionFace(sessionId, driver, fallback, owner, eventSource);
    const scope = createDshSessionScope(this.rootContext, sessionId);
    const binding: DshSessionBinding = {
      sessionId, session: face, eventSource, ctx: scope.ctx,
    };
    generationRef.current = {
      owner, binding, disposeFace: face.dispose, disposeScope: scope.dispose,
      disposeEventSource: eventSource.dispose?.bind(eventSource), references: new Set(),
      retention: EMPTY_RETAIN_INFO, live: true,
    };
    this.generations.set(sessionId, generationRef.current);
    return generationRef.current;
  }

  /** 最后一个引用释放后销毁 scope，使旧作用域与 binding 不可再解析。 */
  private retire(sessionId: string, generation: DshSessionGeneration): void {
    if (!generation.live || this.generations.get(sessionId) !== generation) return;
    generation.live = false;
    this.generations.delete(sessionId);
    generation.disposeFace();
    generation.disposeScope();
    generation.disposeEventSource?.();
    for (const listener of [...(this.retirementListeners.get(sessionId) ?? [])]) {
      try { listener(generation.binding); }
      catch (error) { console.error(`[dsh-session] retirement listener failed for "${sessionId}"`, error); }
    }
    this.publishRetention(sessionId);
  }

  /** 读取某 ID 当前计数，并复用 generation 上稳定发布对象。 */
  private retentionSnapshot(sessionId: string): DshSessionRetainInfo {
    return this.generations.get(sessionId)?.retention ?? EMPTY_RETAIN_INFO;
  }

  /** 同步发布 retainInfo 观察者与目录行的 retainedBy。 */
  private publishRetention(sessionId: string): void {
    const info = this.retentionSnapshot(sessionId);
    const list = this.list.getSnapshot();
    const next = withRetainedBy(list, sessionId, info);
    if (next !== list) this.list.set(next);
    const observer = this.retainObservers.get(sessionId);
    if (observer === undefined || observer.published === info) return;
    observer.published = info;
    observer.store.set(info);
  }
}

/** 渲染层共享的唯一 retained sessions 服务。 */
export const dshRetainedSessionService = new DshRetainedSessionService();

