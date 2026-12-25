/**
 * DSH Conversation View 运行时（IDE retained session 等价实现）。
 *
 * 这里只处理 Session 已记录事件到业务 Context / View snapshot 的装配，
 * 不创建新的 Agent 或原生 DSH 会话。IDE 的对话、子代理和事件窗口仍是唯一
 * 数据来源；官方插件注册的 Definition 与 View builder 在这里消费这些数据。
 */
import type { DshSessionEventEntry } from '../../../../../../../../shared/ide/dshSessionEventTypes';
import { notifySubscribers, type ObservableSnapshot } from '../../../../../../agent-chat/src/extensions/dshRuntime/dshClientStoreBridge';
import type { DshSessionBinding, DshSessionEventSource } from '../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshSessionScopeTypes';

type RecordValue = Record<string, unknown>;

/** 官方 Definition 的最小运行时面。 */
export interface DshConversationNodeDefinition {
  readonly kind: string;
  readonly target?: string;
  readonly match: ((event: DshSessionEventLike) => DshConversationMatchResult | null)
    | Readonly<Record<string, (event: DshSessionEventLike) => DshConversationMatchResult | null>>;
  start(context: RecordValue, match: DshConversationMatch, reader: DshConversationContextReader): unknown;
  update(context: RecordValue, match: DshConversationMatch): unknown;
  publication?(match: DshConversationMatch): 'none' | 'animation-frame' | 'immediate';
  buildLocationData?(context: RecordValue, scope: 'step' | 'turn', previous: unknown): RecordValue | null;
  buildViewNode?(context: RecordValue): DshConversationViewNode | null;
}

/** 可注册的事件匹配结果。 */
export interface DshConversationMatchResult {
  readonly id: string;
  readonly role: 'start' | 'update';
  readonly exclusive?: true;
}

/** 当前已装配事件的可观察形状。 */
export interface DshSessionEventLike {
  readonly type: string;
  readonly seq: number;
  readonly time: number;
  readonly data: unknown;
}

/** Definition 接受的匹配，带 Session 内位置。 */
export type DshConversationMatch = {
  readonly event: DshSessionEventLike;
  readonly role: 'start' | 'update';
  readonly location: unknown;
};

/** 向后查找同 kind 上一个 Context 的只读口。 */
export interface DshConversationContextReader {
  previous(kind: string): RecordValue | undefined;
}

/** Definition 公开的不可变业务节点。 */
export interface DshConversationViewNode {
  readonly key: string;
  readonly kind: string;
  readonly id: string;
  readonly target: string;
  readonly data: unknown;
}

/** 每个会话 target 一个增量 builder；兼容 replace 与 apply 两种发布面。 */
export interface DshConversationViewBuilder {
  readonly empty?: unknown;
  replace(input: RecordValue): unknown;
  apply?(input: RecordValue): unknown;
  groupInput?(): RecordValue;
}

/** View target 注册定义。 */
export interface DshConversationViewDefinition {
  readonly target: string;
  create(): DshConversationViewBuilder;
  isActive?(snapshot: unknown): boolean;
}

/** Target 分组定义的最小运行时面。 */
export interface DshConversationGroupDefinition {
  readonly kind: string;
  readonly target: string;
  create(): unknown;
  update(context: RecordValue, input: RecordValue): unknown;
  buildGroups(context: RecordValue): RecordValue | null;
}

interface EventRoute {
  readonly definition: DshConversationNodeDefinition;
  readonly match: (event: DshSessionEventLike) => DshConversationMatchResult | null;
}

/** 事件 Definition 注册表；面与官方 conversationEvents 保持一致。 */
export class DshConversationEventRegistry {
  private readonly definitions = new Map<string, { source: DshConversationNodeDefinition; definition: DshConversationNodeDefinition }>();
  private readonly listeners = new Set<() => void>();
  private fallback: DshConversationNodeDefinition | undefined;

  entries(): readonly DshConversationNodeDefinition[] {
    return [...this.definitions.values()].map((entry) => entry.definition);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  register(input: DshConversationNodeDefinition): () => void {
    if (!input.kind) throw new Error('conversation Definition kind must not be empty');
    if ((input.target === undefined) !== (input.buildViewNode === undefined)) {
      throw new Error(`conversation Definition "${input.kind}" must declare target and buildViewNode together`);
    }
    if (this.definitions.has(input.kind)) {
      throw new Error(`conversation Definition "${input.kind}" is already registered`);
    }
    const definition = normalizeDefinition(input);
    this.definitions.set(input.kind, { source: input, definition });
    this.refresh();
    return () => {
      if (this.definitions.get(input.kind)?.source !== input) return;
      this.definitions.delete(input.kind);
      this.refresh();
    };
  }

  registerFallback(input: DshConversationNodeDefinition): () => void {
    if (!input.kind || !input.target || !input.buildViewNode) {
      throw new Error('conversation fallback Definition must declare kind, target and buildViewNode');
    }
    if (this.fallback) throw new Error('conversation fallback Definition is already registered');
    const definition = normalizeDefinition(input);
    this.fallback = definition;
    this.refresh();
    return () => {
      if (this.fallback !== definition) return;
      this.fallback = undefined;
      this.refresh();
    };
  }

  fallbackEntry(): DshConversationNodeDefinition | undefined {
    return this.fallback;
  }

  forEvent(type: string): ReadonlySet<EventRoute> {
    const routes = new Set<EventRoute>();
    for (const { source, definition } of this.definitions.values()) {
      if (typeof source.match === 'function') {
        routes.add({ definition, match: event => (source.match as (value: DshSessionEventLike) => DshConversationMatchResult | null).call(definition, event) });
      } else if (Object.prototype.hasOwnProperty.call(source.match, type)) {
        const handler = source.match[type];
        if (typeof handler === 'function') routes.add({ definition, match: event => handler.call(definition, event) });
      }
    }
    return routes;
  }

  private refresh(): void {
    notifySubscribers(this.listeners, '[conversationEvents] registry');
  }
}

/** View target 注册表。 */
export class DshConversationViewRegistry {
  private readonly definitions = new Map<string, { source: DshConversationViewDefinition; definition: DshConversationViewDefinition }>();
  private readonly listeners = new Set<() => void>();

  entries(): readonly DshConversationViewDefinition[] {
    return [...this.definitions.values()].map((entry) => entry.definition);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  register(input: DshConversationViewDefinition): () => void {
    if (!input.target) throw new Error('conversation view target must not be empty');
    if (this.definitions.has(input.target)) {
      throw new Error(`conversation view target "${input.target}" is already registered`);
    }
    this.definitions.set(input.target, { source: input, definition: input });
    notifySubscribers(this.listeners, '[conversationViews] registry');
    return () => {
      if (this.definitions.get(input.target)?.source !== input) return;
      this.definitions.delete(input.target);
      notifySubscribers(this.listeners, '[conversationViews] registry');
    };
  }
}

/** Target 分组注册表。 */
export class DshConversationGroupRegistry {
  private readonly definitions = new Map<string, { source: DshConversationGroupDefinition; definition: DshConversationGroupDefinition }>();
  private readonly listeners = new Set<() => void>();

  constructor(private readonly views: DshConversationViewRegistry) {}

  entries(): readonly DshConversationGroupDefinition[] {
    return [...this.definitions.values()].map((entry) => entry.definition);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  forTarget(target: string): DshConversationGroupDefinition | undefined {
    return this.definitions.get(target)?.definition;
  }

  register(input: DshConversationGroupDefinition): () => void {
    if (!this.views.entries().some((view) => view.target === input.target)) {
      throw new Error(`conversation group target "${input.target}" is not registered`);
    }
    if (this.definitions.has(input.target)) {
      throw new Error(`conversation group target "${input.target}" is already registered`);
    }
    this.definitions.set(input.target, { source: input, definition: input });
    notifySubscribers(this.listeners, '[conversationGroups] registry');
    return () => {
      if (this.definitions.get(input.target)?.source !== input) return;
      this.definitions.delete(input.target);
      notifySubscribers(this.listeners, '[conversationGroups] registry');
    };
  }
}

function normalizeDefinition(input: DshConversationNodeDefinition): DshConversationNodeDefinition {
  if (typeof input.match === 'function') return input;
  const table = input.match;
  return {
    ...input,
    match: event => {
      const handler = table[event.type];
      return typeof handler === 'function' ? handler.call(input, event) : null;
    },
  };
}

function asRecord(value: unknown): RecordValue {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {};
}

function eventOf(entry: DshSessionEventEntry): DshSessionEventLike {
  return entry.event as unknown as DshSessionEventLike;
}

function contextKey(kind: string, id: string): string {
  return `${kind.length}:${kind}${id}`;
}

interface StoredContext {
  readonly key: string;
  readonly kind: string;
  readonly id: string;
  readonly definition: DshConversationNodeDefinition;
  readonly startSeq: number;
  readonly start: DshConversationMatch;
  readonly matches: DshConversationMatch[];
  state: unknown;
  current: Map<string, DshConversationViewNode | null>;
  locationData: { step: unknown; turn: unknown };
}

interface TimelineState {
  readonly snapshot: RecordValue;
  readonly locations: ReadonlyMap<number, unknown>;
}

/** Location 数据格：Definition 在快照装配期写入，View 读取同一不可变值。 */
class MutableConversationLocationDataStore {
  private readonly values = new Map<string, unknown>();
  private readonly sources = new Map<string, ObservableSnapshot<unknown>>();
  private readonly listeners = new Set<() => void>();

  get(key: string): unknown {
    return this.values.get(key);
  }

  source(key: string): ObservableSnapshot<unknown> {
    const cached = this.sources.get(key);
    if (cached) return cached;
    const source: ObservableSnapshot<unknown> = {
      getSnapshot: () => this.values.get(key),
      subscribe: (listener) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
      },
    };
    this.sources.set(key, source);
    return source;
  }

  set(key: string, value: unknown): void {
    if (Object.is(this.values.get(key), value)) return;
    this.values.set(key, value);
    for (const listener of [...this.listeners]) listener();
  }
}

/** 从完整事件窗口构建 turn/step 位置树；装配器采用全量重建，语义稳定且避免 held-out delta。 */
function buildTimeline(entries: readonly DshSessionEventEntry[]): TimelineState {
  const turns = new Map<number, {
    turn: number;
    start?: DshSessionEventLike;
    end?: DshSessionEventLike;
    steps: Map<number, { step: number; start?: DshSessionEventLike; end?: DshSessionEventLike }>;
  }>();
  const rawLocations = new Map<number, { kind: 'session' | 'turn' | 'step'; turnNumber?: number; stepNumber?: number }>();
  let currentTurn: number | undefined;
  let currentStep: number | undefined;

  const ensureTurn = (turn: number) => {
    let item = turns.get(turn);
    if (!item) {
      item = { turn, steps: new Map() };
      turns.set(turn, item);
    }
    return item;
  };
  const ensureStep = (turn: number, step: number) => {
    const owner = ensureTurn(turn);
    let item = owner.steps.get(step);
    if (!item) {
      item = { step };
      owner.steps.set(step, item);
    }
    return item;
  };

  for (const entry of entries) {
    const event = eventOf(entry);
    const data = asRecord(event.data);
    let boundary: { kind: 'turn' | 'step'; turn: number; step?: number } | undefined;
    if (event.type === 'turn/start' && typeof data.turn === 'number') {
      currentTurn = data.turn;
      currentStep = undefined;
      ensureTurn(data.turn).start = event;
      boundary = { kind: 'turn', turn: data.turn };
    } else if (event.type === 'turn/end' && typeof data.turn === 'number') {
      ensureTurn(data.turn).end = event;
      boundary = { kind: 'turn', turn: data.turn };
      if (currentTurn === data.turn) currentTurn = undefined;
    } else if (event.type === 'step/start' && typeof data.turn === 'number' && typeof data.step === 'number') {
      currentTurn = data.turn;
      currentStep = data.step;
      ensureStep(data.turn, data.step).start = event;
      boundary = { kind: 'step', turn: data.turn, step: data.step };
    } else if (event.type === 'step/end' && typeof data.turn === 'number' && typeof data.step === 'number') {
      ensureStep(data.turn, data.step).end = event;
      boundary = { kind: 'step', turn: data.turn, step: data.step };
      if (currentStep === data.step) currentStep = undefined;
    }
    if (boundary?.kind === 'step' && boundary.step !== undefined) {
      rawLocations.set(event.seq, { kind: 'step', turnNumber: boundary.turn, stepNumber: boundary.step });
    } else if (boundary?.kind === 'turn') {
      rawLocations.set(event.seq, { kind: 'turn', turnNumber: boundary.turn });
    } else if (currentStep !== undefined && currentTurn !== undefined) {
      rawLocations.set(event.seq, { kind: 'step', turnNumber: currentTurn, stepNumber: currentStep });
    } else if (currentTurn !== undefined) {
      rawLocations.set(event.seq, { kind: 'turn', turnNumber: currentTurn });
    } else {
      rawLocations.set(event.seq, { kind: 'session' });
    }
  }

  const turnOrder = [...turns.keys()].sort((left, right) => left - right);
  const resolvedTurns = new Map<number, RecordValue>();
  for (const turnNumber of turnOrder) {
    const turn = turns.get(turnNumber)!;
    const steps = [...turn.steps.values()]
      .sort((left, right) => left.step - right.step)
      .map((step) => Object.freeze({
        turn: turnNumber,
        step: step.step,
        start: step.start,
        end: step.end,
        status: step.end ? 'closed' : step.start ? 'open' : 'unknown',
        data: new MutableConversationLocationDataStore(),
      }));
    resolvedTurns.set(turnNumber, Object.freeze({
      turn: turnNumber,
      start: turn.start,
      end: turn.end,
      status: turn.end ? 'closed' : turn.start ? 'open' : 'unknown',
      steps,
      data: new MutableConversationLocationDataStore(),
    }));
  }
  const snapshot = Object.freeze({ turnOrder, turns: resolvedTurns });
  const locations = new Map<number, unknown>();
  for (const [seq, raw] of rawLocations) {
    if (raw.kind === 'session') {
      locations.set(seq, Object.freeze({ kind: 'session' }));
      continue;
    }
    const turn = raw.turnNumber === undefined ? undefined : resolvedTurns.get(raw.turnNumber);
    if (!turn) {
      locations.set(seq, Object.freeze({ kind: 'unresolved' }));
      continue;
    }
    if (raw.kind === 'turn') {
      locations.set(seq, Object.freeze({ kind: 'turn', turn }));
      continue;
    }
    const step = Array.isArray(turn.steps)
      ? turn.steps.find((item) => asRecord(item).step === raw.stepNumber)
      : undefined;
    locations.set(seq, step
      ? Object.freeze({ kind: 'step', turn, step })
      : Object.freeze({ kind: 'turn', turn }));
  }
  return { snapshot, locations };
}

/** 分组结果的可观察存储。 */
class GroupedViewStore {
  entries: readonly unknown[] = [];
  private readonly snapshots = new Map<string, unknown>();
  private readonly listeners = new Set<() => void>();
  private readonly sourceCache = new Map<string, ObservableSnapshot<unknown>>();

  replace(entries: readonly unknown[] | undefined, snapshots: readonly RecordValue[]): void {
    if (entries) this.entries = entries;
    this.snapshots.clear();
    for (const snapshot of snapshots) {
      if (typeof snapshot.key === 'string') this.snapshots.set(snapshot.key, snapshot);
    }
    this.publish();
  }

  apply(
    entries: readonly unknown[] | undefined,
    upserts: readonly RecordValue[],
    removes: readonly unknown[],
  ): void {
    if (entries) this.entries = entries;
    for (const key of removes) if (typeof key === 'string') this.snapshots.delete(key);
    for (const snapshot of upserts) {
      if (typeof snapshot.key === 'string') this.snapshots.set(snapshot.key, snapshot);
    }
    this.publish();
  }

  private publish(): void {
    for (const listener of [...this.listeners]) listener();
  }

  groupSource(key: string): ObservableSnapshot<unknown> {
    const cached = this.sourceCache.get(key);
    if (cached) return cached;
    const source: ObservableSnapshot<unknown> = {
      getSnapshot: () => this.snapshots.get(key),
      subscribe: (listener) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
      },
    };
    this.sourceCache.set(key, source);
    return source;
  }
}

interface AssembledViewResult {
  readonly views: { get(target: string): unknown; grouped(target: string): GroupedViewStore | undefined };
  readonly activeTargets: ReadonlySet<string>;
}

/** 单个 retained session 的 assembler；保留 builder/group state，每次用完整事件窗口重放。 */
class SessionConversationAssembler {
  private readonly builders = new Map<string, { definition: DshConversationViewDefinition; builder: DshConversationViewBuilder }>();
  private readonly groups = new Map<string, { definition: DshConversationGroupDefinition; state: unknown; store: GroupedViewStore }>();

  constructor(
    private readonly eventDefinitions: DshConversationEventRegistry,
    private readonly viewDefinitions: DshConversationViewRegistry,
    private readonly groupDefinitions: DshConversationGroupRegistry,
  ) {}

  assemble(entries: readonly DshSessionEventEntry[]): AssembledViewResult {
    const sorted = [...entries].sort((left, right) => eventOf(left).seq - eventOf(right).seq);
    const timelineState = buildTimeline(sorted);
    const contexts = new Map<string, StoredContext>();
    const contextsByKind = new Map<string, StoredContext[]>();

    for (const entry of sorted) {
      const event = eventOf(entry);
      const location = timelineState.locations.get(event.seq);
      let exclusiveTarget: string | undefined;
      const matchedTargets = new Set<string>();

      const apply = (definition: DshConversationNodeDefinition, result: DshConversationMatchResult | null): void => {
        if (!result || !result.id) return;
        if (definition.target && definition.target === exclusiveTarget) return;
        if (result.exclusive && definition.target) exclusiveTarget = definition.target;
        if (definition.target) matchedTargets.add(definition.target);
        const match: DshConversationMatch = { event, role: result.role, location };
        const key = contextKey(definition.kind, result.id);
        let context = contexts.get(key);
        if (!context) {
          if (result.role !== 'start') return;
          context = {
            key,
            kind: definition.kind,
            id: result.id,
            definition,
            startSeq: event.seq,
            start: match,
            matches: [match],
            state: undefined,
            current: new Map(),
            locationData: { step: null, turn: null },
          };
          contexts.set(key, context);
          const byKind = contextsByKind.get(definition.kind) ?? [];
          byKind.push(context);
          byKind.sort((left, right) => left.startSeq - right.startSeq);
          contextsByKind.set(definition.kind, byKind);
          const reader: DshConversationContextReader = {
            previous: (kind) => {
              const candidates = contextsByKind.get(kind) ?? [];
              for (let index = candidates.length - 1; index >= 0; index -= 1) {
                const candidate = candidates[index];
                if (candidate && candidate.startSeq < event.seq) {
                  return {
                    key: candidate.key,
                    kind: candidate.kind,
                    id: candidate.id,
                    startSeq: candidate.startSeq,
                    state: candidate.state,
                    matches: candidate.matches,
                  };
                }
              }
              return undefined;
            },
          };
          context.state = definition.start.call(definition, contextView(context), match, reader);
          return;
        }
        context.matches.push(match);
        context.matches.sort((left, right) => left.event.seq - right.event.seq);
        context.state = definition.update.call(definition, contextView(context), match);
      };

      for (const route of this.eventDefinitions.forEvent(event.type)) {
        apply(route.definition, route.match(event));
      }
      const fallback = this.eventDefinitions.fallbackEntry();
      if (fallback?.target && !matchedTargets.has(fallback.target)) {
        const fallbackMatch = typeof fallback.match === 'function' ? fallback.match(event) : null;
        apply(fallback, fallbackMatch);
      }
    }

    for (const scope of ['step', 'turn'] as const) {
      for (const context of contexts.values()) {
        if (!context.definition.buildLocationData) continue;
        const match = context.matches.at(-1);
        const location = match ? asRecord(match.location) : {};
        let store: MutableConversationLocationDataStore | undefined;
        if (scope === 'step') {
          const step = asRecord(location.step);
          store = step.data instanceof MutableConversationLocationDataStore ? step.data : undefined;
        } else {
          const turn = asRecord(location.turn);
          store = turn.data instanceof MutableConversationLocationDataStore ? turn.data : undefined;
        }
        if (!store) continue;
        const previous = context.locationData[scope];
        const result = context.definition.buildLocationData.call(
          context.definition,
          contextView(context),
          scope,
          previous,
        );
        context.locationData[scope] = result;
        if (result && typeof result.key === 'string') store.set(result.key, result.value);
      }
    }
    const nodeByTarget = new Map<string, DshConversationViewNode[]>();
    for (const context of contexts.values()) {
      const target = context.definition.target;
      if (!target) continue;
      const node = context.definition.buildViewNode?.call(context.definition, contextView(context)) ?? null;
      context.current.set(target, node);
      if (!node) continue;
      const list = nodeByTarget.get(target) ?? [];
      list.push(node);
      nodeByTarget.set(target, list);
    }

    const snapshots = new Map<string, unknown>();
    const activeTargets = new Set<string>();
    const pendingGroupTargets = new Set<string>();
    const currentTargets = new Set<string>();
    for (const definition of this.viewDefinitions.entries()) {
      currentTargets.add(definition.target);
      let state = this.builders.get(definition.target);
      if (!state || state.definition !== definition) {
        state = { definition, builder: definition.create() };
        this.builders.set(definition.target, state);
      }
      const snapshot = state.builder.replace({
        nodes: [...(nodeByTarget.get(definition.target) ?? [])],
        timeline: timelineState.snapshot,
        changedTurns: (timelineState.snapshot as { turnOrder?: readonly number[] }).turnOrder ?? [],
      });
      snapshots.set(definition.target, snapshot);
      if (definition.isActive?.(snapshot) === true) activeTargets.add(definition.target);
      if (this.groupDefinitions.forTarget(definition.target)) pendingGroupTargets.add(definition.target);
    }
    for (const target of this.builders.keys()) if (!currentTargets.has(target)) this.builders.delete(target);
    for (const target of this.groups.keys()) if (!pendingGroupTargets.has(target)) this.groups.delete(target);

    for (const target of pendingGroupTargets) {
      const definition = this.groupDefinitions.forTarget(target);
      const view = this.builders.get(target);
      if (!definition || !view?.builder.groupInput) continue;
      let state = this.groups.get(target);
      if (!state || state.definition !== definition) {
        state = { definition, state: definition.create(), store: new GroupedViewStore() };
        this.groups.set(target, state);
      }
      const input = view.builder.groupInput();
      state.state = definition.update.call(definition, { state: state.state }, input);
      const change = definition.buildGroups.call(definition, { state: state.state });
      if (!change) continue;
      const groups = asRecord(change.groups);
      const entries = Array.isArray(change.entries)
        ? change.entries
        : input.kind === 'replace' && Array.isArray(input.order)
          ? input.order.map((key) => ({ kind: 'node', key }))
          : undefined;
      if (groups.kind === 'replace' && Array.isArray(groups.snapshots)) {
        state.store.replace(
          entries,
          groups.snapshots.filter((item): item is RecordValue => Boolean(item) && typeof item === 'object'),
        );
      } else if (groups.kind === 'apply') {
        state.store.apply(
          entries,
          Array.isArray(groups.upserts)
            ? groups.upserts.filter((item): item is RecordValue => Boolean(item) && typeof item === 'object')
            : [],
          Array.isArray(groups.removes) ? groups.removes : [],
        );
      }
    }

    return {
      views: {
        get: (target: string) => snapshots.get(target),
        grouped: (target: string) => this.groups.get(target)?.store,
      },
      activeTargets,
    };
  }
}

function contextView(context: StoredContext): RecordValue {
  return {
    key: context.key,
    kind: context.kind,
    id: context.id,
    matches: context.matches,
    start: context.start,
    state: context.state,
    current: context.current,
  };
}

/** 单个 retained binding 的可观察 Conversation 源。 */
class SessionConversationSource implements ObservableSnapshot<ConversationSnapshot> {
  private readonly assembler: SessionConversationAssembler;
  private readonly listeners = new Set<() => void>();
  private readonly disposes: Array<() => void> = [];
  private snapshot: ConversationSnapshot = EMPTY_CONVERSATION_SNAPSHOT;
  /** 已排队等待下一帧的实时片段装配 */
  private rebuildFrame: number | null = null;

  constructor(
    private readonly eventSource: DshSessionEventSource,
    private readonly eventDefinitions: DshConversationEventRegistry,
    private readonly viewDefinitions: DshConversationViewRegistry,
    private readonly groupDefinitions: DshConversationGroupRegistry,
  ) {
    this.assembler = new SessionConversationAssembler(eventDefinitions, viewDefinitions, groupDefinitions);
    this.rebuildNow();
  }

  getSnapshot = (): ConversationSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1) this.attach();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.detach();
    };
  };

  private attach(): void {
    this.rebuildNow();
    this.disposes.push(
      this.eventSource.subscribe(this.onEventWindowChange),
      this.eventDefinitions.subscribe(this.rebuildNow),
      this.viewDefinitions.subscribe(this.rebuildNow),
      this.groupDefinitions.subscribe(this.rebuildNow),
    );
  }

  private detach(): void {
    this.cancelScheduledRebuild();
    for (const dispose of this.disposes.splice(0)) dispose();
  }

  /** 普通事件与注册变化立即装配，实时片段只合并到下一帧。 */
  private readonly onEventWindowChange = (): void => {
    const window = this.eventSource.getSnapshot();
    const transientOnly = window.change.kind === 'append'
      && window.change.entries.length > 0
      && window.change.entries.every((entry) => entry.type === 'transient');
    if (
      transientOnly
      && this.rebuildFrame === null
      && typeof requestAnimationFrame === 'function'
      && typeof cancelAnimationFrame === 'function'
    ) {
      this.rebuildFrame = requestAnimationFrame(() => {
        this.rebuildFrame = null;
        this.rebuildNow();
      });
      return;
    }
    if (!transientOnly) this.cancelScheduledRebuild();
    if (transientOnly && this.rebuildFrame !== null) return;
    this.rebuildNow();
  };

  /** 取消已排队的实时片段装配。 */
  private cancelScheduledRebuild(): void {
    if (this.rebuildFrame !== null) {
      cancelAnimationFrame(this.rebuildFrame);
      this.rebuildFrame = null;
    }
  }

  /** 按最新事件窗口同步装配会话视图并通知观察者。 */
  private readonly rebuildNow = (): void => {
    const window = this.eventSource.getSnapshot();
    const assembled = this.assembler.assemble(window.entries);
    const next = Object.freeze({
      views: assembled.views,
      activeTargets: assembled.activeTargets,
    });
    this.snapshot = next;
    for (const listener of [...this.listeners]) listener();
  };
}

/** Conversation 服务对外的最小快照面。 */
export interface ConversationSnapshot {
  readonly views: { get(target: string): unknown; grouped(target: string): GroupedViewStore | undefined };
  readonly activeTargets: ReadonlySet<string>;
}

/** 与官方空 ConversationSnapshot 同形的稳定值。 */
export const EMPTY_CONVERSATION_SNAPSHOT: ConversationSnapshot = Object.freeze({
  views: Object.freeze({ get: () => undefined, grouped: () => undefined }),
  activeTargets: new Set<string>(),
});

/** 运行时单例：全局 registry + 每个 retained eventSource 的会话快照。 */
export class DshConversationRuntime {
  readonly events = new DshConversationEventRegistry();
  readonly views = new DshConversationViewRegistry();
  readonly groups = new DshConversationGroupRegistry(this.views);
  private readonly sources = new WeakMap<DshSessionEventSource, SessionConversationSource>();

  sourceFor(binding: Pick<DshSessionBinding, 'eventSource'>): ObservableSnapshot<ConversationSnapshot> {
    const cached = this.sources.get(binding.eventSource);
    if (cached) return cached;
    const source = new SessionConversationSource(binding.eventSource, this.events, this.views, this.groups);
    this.sources.set(binding.eventSource, source);
    return source;
  }
}

/** IDE 宿主共享的 Conversation 运行时。 */
export const dshConversationRuntime = new DshConversationRuntime();
