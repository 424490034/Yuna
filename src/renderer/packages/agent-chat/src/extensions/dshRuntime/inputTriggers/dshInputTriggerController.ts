/** 每个 IDE 会话独立的 DSH input-trigger controller。 */
import { createSnapshotStore, type SnapshotStore } from '../dshClientStoreBridge';
import { detectDshTrigger } from './dshInputTriggerDetect';
import { executeDshTriggerOutcome, isDshTriggerEditApplied, type DshInputTriggerExecutor } from './dshInputTriggerExecution';
import { TRIGGER_MENU_CLOSED, reduceTriggerMenu, seedTriggerGroups, type TriggerMenuEvent, type TriggerMenuState } from './dshInputTriggerMenu';
import type {
  ArbitrateKey, ArbitrateOutcome, ClientSessionContext, CommandClaim, InputTriggerCrumb, InputTriggerSource,
  PickAction, PickOutcome, ReferenceInsert, SubmitEnvelope, TriggerChar, TriggerGuard, TriggerHit,
} from './dshInputTriggerTypes';

/** 用户刚刚关闭的 token 身份；同一查询恢复焦点时不得自动重开。 */
interface DismissedHit {
  readonly trigger: string; readonly query: string; readonly quoted: boolean; readonly start: number; readonly end: number;
}
/** controller 向根服务读取 source 的只读视图。 */
export interface DshTriggerSourceRoster {
  sources(trigger: string): readonly InputTriggerSource[];
  all(): readonly InputTriggerSource[];
}
/** 构造 controller 所需的会话身份、source 视图与 IDE 编辑适配器。 */
export interface DshInputTriggerControllerDeps {
  readonly sessionId: string;
  readonly roster: DshTriggerSourceRoster;
  readonly getExecutor: () => DshInputTriggerExecutor | undefined;
}
/** 判断检测结果是否为用户明确关闭的同一个 token。 */
function isDismissed(hit: DismissedHit | null, next: TriggerHit): boolean {
  return hit !== null && hit.trigger === next.trigger && hit.query === next.query && hit.quoted === next.quoted
    && hit.start === next.span.start && hit.end === next.span.end;
}

/** 比较聚合 lexicon 的实际内容，避免通知噪声制造新快照。 */
function sameTriggerLexicon(
  previous: ReadonlyMap<TriggerChar, readonly string[]>,
  next: ReadonlyMap<TriggerChar, readonly string[]>,
): boolean {
  if (previous.size !== next.size) return false;
  for (const [trigger, names] of next) {
    const current = previous.get(trigger);
    if (current === undefined || current.length !== names.length) return false;
    for (let index = 0; index < names.length; index += 1) {
      if (current[index] !== names[index]) return false;
    }
  }
  return true;
}

/** 官方 input-trigger 状态机在 IDE 中的宿主实现。 */
export class DshInputTriggerController {
  /** 当前 menu 的不可变快照。 */
  readonly menu: SnapshotStore<TriggerMenuState> = createSnapshotStore<TriggerMenuState>(TRIGGER_MENU_CLOSED);
  /** 程序化 launcher 打开的 source；普通触发菜单为 null。 */
  readonly launcher: SnapshotStore<string | null> = createSnapshotStore<string | null>(null);
  /** 打开菜单各 source 发布的面包屑。 */
  readonly headers: SnapshotStore<ReadonlyMap<string, readonly InputTriggerCrumb[]>> = createSnapshotStore(new Map());
  /** 各触发字符下可用于普通文本装饰的引用名称。 */
  readonly lexicon: SnapshotStore<ReadonlyMap<TriggerChar, readonly string[]>> = createSnapshotStore(new Map());

  /** 最近一次命中；用于 Space 仲裁，并在菜单关闭后保留 span。 */
  private hit: TriggerHit | null = null;
  /** 已关闭 token；查询、token 或位置变化时清除。 */
  private dismissed: DismissedHit | null = null;
  /** 当前菜单是否由 drill 进入。 */
  private drilled = false;
  /** 当前候选请求的取消器。 */
  private fetch: AbortController | null = null;
  /** 会话作用域销毁后的保护位。 */
  private disposed = false;
  /** 每个 source 的 lexicon 失效退订函数。 */
  private readonly lexiconOffs = new Map<InputTriggerSource, () => void>();

  /** 建立会话 controller，并按官方契约在 scope 出生时预热。 */
  constructor(private readonly deps: DshInputTriggerControllerDeps) {
    const session = this.project();
    for (const source of deps.roster.all()) {
      try { source.warm?.(session); }
      catch (error) { console.error(`[ui-input-trigger] source "${source.name}" warm failed:`, error); }
      this.watchLexicon(source, session);
    }
    this.refreshLexicon();
  }

  /** 同步 Composer 草稿与光标，驱动检测、菜单和异步候选请求。 */
  track(draft: string, caret: number, guard: TriggerGuard, draftRev: number): void {
    if (this.disposed) return;
    const launched = this.launcher.getSnapshot() !== null;
    this.clearLauncher();
    const raw = detectDshTrigger(draft, caret, guard);
    if (raw === null) {
      if (launched) return;
      this.hit = null;
      if (guard.tier !== 'frozen') this.dismissed = null;
      this.stopFetch();
      this.reduce({ type: 'close' });
      return;
    }
    const hit: TriggerHit = { ...raw, span: { ...raw.span, draftRev } };
    if (launched) this.dismissed = null;
    if (this.dismissed !== null) {
      if (!isDismissed(this.dismissed, hit)) this.dismissed = null;
      else { this.hit = hit; return; }
    }
    const prev = this.menu.getSnapshot();
    const same = !launched && prev.open && prev.hit !== null && prev.hit.trigger === hit.trigger
      && prev.hit.query === hit.query && prev.hit.quoted === hit.quoted
      && prev.hit.span.start === hit.span.start && prev.hit.span.end === hit.span.end;
    this.hit = hit;
    if (same) return;
    const roster = this.deps.roster.sources(hit.trigger);
    if (roster.length === 0) { this.stopFetch(); this.reduce({ type: 'close' }); return; }
    if (launched || !prev.open || prev.hit === null || prev.hit.trigger !== hit.trigger) {
      this.menu.set(seedTriggerGroups(this.menu.getSnapshot(), roster));
    }
    this.reduce({ type: 'hit', hit });
    this.refreshHeaders(hit, roster);
    this.fetchCandidates(hit, roster);
  }

  /** 切换只显示一个 source 的程序化 launcher。 */
  toggleSource(source: string, hit: TriggerHit): void {
    if (this.disposed) return;
    if (this.launcher.getSnapshot() === source && this.menu.getSnapshot().open) { this.dismiss(); return; }
    const match = this.deps.roster.sources(hit.trigger).find(item => item.name === source);
    if (match === undefined) { this.dismiss(); return; }
    this.stopFetch();
    this.hit = hit;
    this.launcher.set(source);
    this.menu.set(seedTriggerGroups(this.menu.getSnapshot(), [match]));
    this.reduce({ type: 'hit', hit });
    this.refreshHeaders(hit, [match]);
    this.fetchCandidates(hit, [match]);
  }

  /** 选择一个 ready 候选；action=drill 保持菜单并记录下钻状态。 */
  pick(source: string, index: number, action: PickAction = 'pick'): void {
    const state = this.menu.getSnapshot();
    const hit = this.hit;
    if (this.disposed || !state.open || hit === null) return;
    const group = state.groups.find(item => item.source === source);
    const candidate = group?.status === 'ready' ? group.items[index] : undefined;
    const owner = this.deps.roster.sources(hit.trigger).find(item => item.name === source);
    if (candidate === undefined || owner === undefined) return;
    this.settle(owner, candidate, hit, action);
  }

  /** 选择菜单头部的非当前面包屑并从该节点下钻。 */
  pickCrumb(source: string, index: number): void {
    const hit = this.hit;
    const crumb = this.headers.getSnapshot().get(source)?.[index];
    if (this.disposed || hit === null || !this.menu.getSnapshot().open || crumb === undefined || crumb.current === true) return;
    const owner = this.deps.roster.sources(hit.trigger).find(item => item.name === source);
    if (owner !== undefined) this.settle(owner, { name: crumb.label, value: crumb.value }, hit, 'drill');
  }

  /** 将共享高亮移动到指针所在候选。 */
  hover(source: string, index: number): void {
    if (!this.disposed) this.reduce({ type: 'hover', source, index });
  }

  /** 仲裁打开菜单时的键盘事件；pending 组不允许选中旧候选。 */
  arbitrate(key: ArbitrateKey, composing: boolean): ArbitrateOutcome {
    if (composing || this.disposed) return 'pass';
    const state = this.menu.getSnapshot();
    if (!state.open) return 'pass';
    switch (key) {
      case 'up': this.reduce({ type: 'move', dir: -1 }); return 'consumed';
      case 'down': this.reduce({ type: 'move', dir: 1 }); return 'consumed';
      case 'escape':
      case 'tabBack': this.dismiss(); return 'consumed';
      case 'enter': {
        if (state.highlight === null) return 'pass';
        const group = state.groups.find(item => item.source === state.highlight?.source);
        if (group?.status !== 'ready') return 'consumed';
        this.pick(state.highlight.source, state.highlight.index);
        return 'pick-highlighted';
      }
      case 'tab': {
        if (state.highlight === null) return 'pass';
        const group = state.groups.find(item => item.source === state.highlight?.source);
        if (group?.status !== 'ready') return 'consumed';
        const candidate = group.items[state.highlight.index];
        if (candidate === undefined) return 'pass';
        if (candidate.drill === true) { this.pick(state.highlight.source, state.highlight.index, 'drill'); return 'consumed'; }
        this.pick(state.highlight.source, state.highlight.index);
        return 'pick-highlighted';
      }
    }
  }

  /** 应用 Enter 裁决返回的同步编辑结果；回执仅代表 Composer 是否已修改。 */
  applyOutcome(outcome: PickOutcome, span: TriggerHit['span']): boolean {
    if (outcome === undefined || outcome === 'handled') return false;
    return this.execute(outcome, span);
  }

  /** 在 leading token 后按空格时按注册顺序询问 source，并执行胜出的编辑动作。 */
  onSpace(): boolean {
    const hit = this.hit;
    if (this.disposed || hit === null || hit.position !== 'leading') return false;
    const session = this.project();
    const token = hit.trigger + hit.query;
    for (const source of this.deps.roster.sources(hit.trigger)) {
      if (source.matchSpace === undefined) continue;
      const outcome = source.matchSpace(session, token);
      if (outcome === undefined) continue;
      if (outcome === 'handled') return true;
      return this.execute(outcome, hit.span);
    }
    return false;
  }

  /** 按 source 身份把引用 occurrence 序列化成模型文本；缺失 codec 时阻断提交。 */
  serializeReference(source: string, ref: string, signal: AbortSignal): Promise<string> {
    const owner = this.deps.roster.all().find(item => item.name === source);
    if (owner?.codec === undefined) return Promise.reject(new Error(`slash: no serializer for reference source "${source}"`));
    return owner.codec.serialize(ref, signal);
  }

  /** 将 chip 或可编辑 token 路由到拥有它的 source 预览，成功后关闭菜单。 */
  openReference(source: string | undefined, reference: Pick<ReferenceInsert, 'ref' | 'appearance'>): boolean {
    if (this.disposed) return false;
    const session = this.project();
    for (const owner of this.deps.roster.all()) {
      const matches = source === undefined
        ? reference.ref.startsWith(owner.trigger) && owner.lexicon?.(session)?.includes(reference.ref.slice(1)) === true
        : owner.name === source;
      if (matches && owner.openReference?.(session, reference) === true) { this.dismiss(); return true; }
    }
    return false;
  }

  /** Enter 前按注册顺序等待 source 的命令裁决，首个非 undefined 结果获胜。 */
  async adjudicate(line: string, signal: AbortSignal, envelope: SubmitEnvelope): Promise<PickOutcome> {
    const session = this.project();
    for (const source of this.deps.roster.all()) {
      this.throwIfAborted(signal, 'slash adjudication aborted');
      if (source.matchEnter === undefined || !line.startsWith(source.trigger)) continue;
      const outcome = await source.matchEnter(session, line, signal, envelope);
      if (outcome !== undefined) return outcome;
    }
    return undefined;
  }

  /** 恢复持久命令 chip 时询问 source 是否认领 token，不执行任何命令动作。 */
  async resolveClaim(token: string, signal: AbortSignal): Promise<CommandClaim | undefined> {
    const session = this.project();
    for (const source of this.deps.roster.all()) {
      this.throwIfAborted(signal, 'command restore aborted');
      if (source.matchClaim === undefined || !token.startsWith(source.trigger)) continue;
      const claim = await source.matchClaim(session, token, signal);
      if (claim !== undefined) return claim;
    }
    return undefined;
  }

  /** 后注册 source 加入存活会话的预热与 lexicon 观察。 */
  sourceAdded(source: InputTriggerSource): void {
    if (this.disposed) return;
    const session = this.project();
    try { source.warm?.(session); }
    catch (error) { console.error(`[ui-input-trigger] source "${source.name}" warm failed:`, error); }
    this.watchLexicon(source, session);
    this.refreshLexicon();

    // A plugin can be installed while its composer is already showing a menu.
    // Add the new source immediately instead of waiting for another keystroke,
    // while keeping the normal generation and abort rules for in-flight rows.
    const state = this.menu.getSnapshot();
    const hit = this.hit;
    if (!state.open || hit === null || hit.trigger !== source.trigger) return;
    const launched = this.launcher.getSnapshot();
    const roster = this.deps.roster.sources(hit.trigger)
      .filter(item => launched === null || item.name === launched);
    if (roster.length === 0 || roster.some(item => item.name === source.name) === false) return;
    this.stopFetch();
    this.menu.set(seedTriggerGroups(state, roster));
    this.reduce({ type: 'hit', hit });
    this.refreshHeaders(hit, roster);
    this.fetchCandidates(hit, roster);
  }

  /** source 卸载时移除菜单组和 lexicon 观察，并重新聚合计词典。 */
  sourceRemoved(source: InputTriggerSource): void {
    if (this.disposed) return;
    const state = this.menu.getSnapshot();
    if (state.open && state.hit?.trigger === source.trigger) {
      this.reduce({ type: 'source-failed', generation: state.generation, source: source.name });
    }
    this.lexiconOffs.get(source)?.();
    this.lexiconOffs.delete(source);
    this.refreshLexicon();
  }

  /** 外部关闭菜单并记住 token，避免焦点恢复后立刻重开。 */
  dismiss(): void {
    if (this.disposed) return;
    this.rememberDismissed();
    this.stopFetch();
    this.reduce({ type: 'close' });
  }

  /** 语言或目录变化后重新请求当前菜单，期间保留旧候选直到新代结算。 */
  refreshOpenMenu(): void {
    if (this.disposed || !this.menu.getSnapshot().open || this.hit === null) return;
    const launched = this.launcher.getSnapshot();
    const roster = this.deps.roster.sources(this.hit.trigger).filter(source => launched === null || source.name === launched);
    if (roster.length > 0) this.fetchCandidates(this.hit, roster);
  }

  /** 会话销毁：中止候选请求、关闭菜单并退订所有 lexicon 监听。 */
  dispose(): void {
    this.disposed = true;
    this.stopFetch();
    this.reduce({ type: 'close' });
    this.hit = null;
    for (const off of this.lexiconOffs.values()) off();
    this.lexiconOffs.clear();
  }

  /** 生成传给插件的稳定会话投影。 */
  private project(): ClientSessionContext { return { sessionId: this.deps.sessionId }; }

  /** 执行编辑结果，只在 Composer 真正应用时阻止后续输入处理。 */
  private execute(outcome: PickOutcome, span: TriggerHit['span']): boolean {
    const result = executeDshTriggerOutcome(this.deps.getExecutor(), outcome, span);
    if (result.kind === 'failed') console.error('[ui-input-trigger] composer edit failed:', result.error);
    if (result.kind === 'rejected' && result.reason.length > 0) console.warn(`[ui-input-trigger] composer edit rejected: ${result.reason}`);
    return isDshTriggerEditApplied(result);
  }

  /** 将 source pick 结果交给 IDE 编辑适配器；drill 编辑失败时撤回下钻标记。 */
  private settle(source: InputTriggerSource, candidate: Parameters<InputTriggerSource['onPick']>[0]['candidate'], hit: TriggerHit, action: PickAction): void {
    const outcome = source.onPick({ candidate, session: this.project(), position: hit.position, via: 'menu', action, span: hit.span });
    this.stopFetch();
    if (action === 'pick') this.rememberDismissed();
    this.reduce({ type: 'close' });
    this.drilled = action === 'drill';
    if (!this.execute(outcome, hit.span)) this.drilled = false;
  }

  /** 重新轮询所有 header source，并仅在发布值变化时更新快照。 */
  private refreshHeaders(hit: TriggerHit, roster: readonly InputTriggerSource[]): void {
    const session = this.project();
    const crumbs = new Map<string, readonly InputTriggerCrumb[]>();
    for (const source of roster) {
      if (source.header === undefined) continue;
      try {
        const published = source.header(session, { query: hit.query, quoted: hit.quoted, drilled: this.drilled });
        if (published !== undefined && published.length > 0) crumbs.set(source.name, published);
      } catch (error) { console.error(`[ui-input-trigger] source "${source.name}" header failed:`, error); }
    }
    this.setHeaders(crumbs);
  }

  /** 对当前 hit 的一组 source 发起候选请求；新请求会取消旧请求。 */
  private fetchCandidates(hit: TriggerHit, roster: readonly InputTriggerSource[]): void {
    this.stopFetch();
    const controller = new AbortController();
    this.fetch = controller;
    const generation = this.menu.getSnapshot().generation;
    const session = this.project();
    for (const source of roster) {
      void source.candidates(session, { query: hit.query, quoted: hit.quoted, position: hit.position, drilled: this.drilled, signal: controller.signal }).then(
        (items) => { if (!controller.signal.aborted) this.reduce({ type: 'source-settled', generation, source: source.name, items }); },
        (error: unknown) => { if (!controller.signal.aborted) { console.error(`[ui-input-trigger] source "${source.name}" candidates failed:`, error); this.reduce({ type: 'source-failed', generation, source: source.name }); } },
      );
    }
  }

  /** 取消仍在途的候选或 source 预热请求。 */
  private stopFetch(): void { this.fetch?.abort(); this.fetch = null; }

  /** 聚合并发布所有 lexicon source 的当前词典。 */
  private refreshLexicon(): void {
    const session = this.project();
    const rolls = new Map<TriggerChar, readonly string[]>();
    for (const source of this.deps.roster.all()) {
      if (source.lexicon === undefined) continue;
      try {
        const names = source.lexicon(session);
        if (names === undefined) continue;
        const previous = rolls.get(source.trigger);
        rolls.set(source.trigger, previous === undefined ? names : [...previous, ...names]);
      } catch (error) { console.error(`[ui-input-trigger] source "${source.name}" lexicon failed:`, error); }
    }
    if (!sameTriggerLexicon(this.lexicon.getSnapshot(), rolls)) this.lexicon.set(rolls);
  }

  /** 订阅 source lexicon 失效；命中同一 trigger 时重取当前菜单。 */
  private watchLexicon(source: InputTriggerSource, session: ClientSessionContext): void {
    if (this.disposed || source.lexicon === undefined || source.subscribeLexicon === undefined) return;
    try {
      const off = source.subscribeLexicon(session, () => {
        if (this.disposed) return;
        this.refreshLexicon();
        const hit = this.hit;
        if (hit === null || hit.trigger !== source.trigger || !this.menu.getSnapshot().open) return;
        void Promise.resolve().then(() => {
          if (!this.disposed && this.hit === hit && this.menu.getSnapshot().open) {
            this.fetchCandidates(hit, this.deps.roster.sources(hit.trigger));
          }
        });
      });
      this.lexiconOffs.set(source, off);
    } catch (error) {
      console.error(`[ui-input-trigger] source "${source.name}" lexicon subscription failed:`, error);
    }
  }

  /** 空到空时保持同一 header 快照，避免无意义重渲染。 */
  private setHeaders(next: ReadonlyMap<string, readonly InputTriggerCrumb[]>): void {
    if (this.headers.getSnapshot().size === 0 && next.size === 0) return;
    this.headers.set(next);
  }

  /** 记录当前 hit 为 dismissed；无 hit 时清空。 */
  private rememberDismissed(): void {
    const hit = this.hit;
    this.dismissed = hit === null ? null : { trigger: hit.trigger, query: hit.query, quoted: hit.quoted, start: hit.span.start, end: hit.span.end };
  }

  /** 清除程序化 launcher 状态。 */
  private clearLauncher(): void { if (this.launcher.getSnapshot() !== null) this.launcher.set(null); }

  /** 发出 AbortSignal 的标准 Error，保留插件的自定义 reason。 */
  private throwIfAborted(signal: AbortSignal, fallback: string): void {
    if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : new Error(fallback);
  }

  /** 归约菜单；关闭后一并清空 launcher、drill 与 header。 */
  private reduce(event: TriggerMenuEvent): void {
    const current = this.menu.getSnapshot();
    const next = reduceTriggerMenu(current, event);
    if (next !== current) this.menu.set(next);
    if (!next.open) { this.clearLauncher(); this.drilled = false; if (this.headers.getSnapshot().size > 0) this.headers.set(new Map()); }
  }
}
