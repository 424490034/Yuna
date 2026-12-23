/** DSH 客户端上下文菜单注册表与共享弹层状态。 */
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  SyntheticEvent,
} from 'react';

import { createSnapshotStore, type ObservableSnapshot, type SnapshotStore } from '../../../../../../agent-chat/src/extensions/dshRuntime/dshClientStoreBridge';
import { resolveConfigByPackage } from './syncedConfig';

/** 插件可扩展的上下文菜单值。 */
export interface DshContextMenuValueMap {
  session: { readonly sessionId: string; readonly displayTitle: string };
  file: { readonly sessionId: string; readonly path: string; readonly line?: number; readonly paneId?: string };
  directory: { readonly sessionId: string; readonly path: string };
  url: { readonly sessionId: string; readonly url: string };
  image: { readonly sessionId?: string; readonly url: string; readonly name?: string; readonly mediaType?: string; readonly path?: string };
  tab: { readonly sessionId: string; readonly paneId: string; readonly tab: Record<string, unknown> };
  [kind: string]: Record<string, unknown>;
}

/** 上下文菜单捕获的目标。 */
export interface DshContextMenuTarget {
  readonly kind: string;
  readonly value: Readonly<Record<string, unknown>>;
}

/** 菜单坐标。 */
export interface DshMenuPoint {
  readonly x: number;
  readonly y: number;
}

/** 菜单动作图标。 */
export interface DshContextMenuIcon {
  readonly key: string;
  readonly src?: string;
}

/** 可由宿主渲染、可直接执行的动作。 */
export interface DshMenuAction {
  readonly id: string;
  readonly label: string;
  readonly commandId?: string;
  readonly disabled?: boolean;
  readonly icon?: DshContextMenuIcon;
  readonly danger?: boolean;
  readonly separatorBefore?: boolean;
  readonly afterContent?: boolean;
  readonly failureLabel?: string;
  readonly children?: readonly DshMenuAction[];
  readonly run?: () => void | Promise<void>;
}

/** 菜单动作的纯展示投影。 */
export type DshMenuActionView = Omit<DshMenuAction, 'run' | 'failureLabel' | 'children'> & {
  readonly children?: readonly DshMenuActionView[];
};

/** 一个插件对目标类型贡献的菜单提供器。 */
export interface DshMenuContribution {
  readonly id: string;
  readonly target: string;
  readonly order: number;
  observe?: (target: Readonly<Record<string, unknown>>) => readonly ObservableSnapshot<unknown>[];
  resolve: (
    target: Readonly<Record<string, unknown>>,
    signal: AbortSignal,
  ) => readonly DshMenuAction[] | Promise<readonly DshMenuAction[]>;
}

/** 独立解析得到的菜单发生实例。 */
export interface DshMenuResolution {
  readonly source: ObservableSnapshot<readonly DshMenuActionView[]>;
  readonly ready: Promise<void>;
  select(id: string): void;
  dispose(): void;
}

/** 官方 ctx.contextMenus 的公开能力。 */
export interface DshContextMenus {
  readonly active: ObservableSnapshot<DshContextMenuTarget | null>;
  readonly opener: ObservableSnapshot<string | null>;
  readonly registeredKinds: ObservableSnapshot<readonly string[]>;
  register(contribution: DshMenuContribution): () => void;
  open(target: DshContextMenuTarget, point: DshMenuPoint, options?: { readonly opener: string }): void;
  resolve(target: DshContextMenuTarget): DshMenuResolution;
  close(): void;
  notify(
    text: string,
    success?: boolean,
    action?: { readonly label: string; readonly run: () => void | Promise<void>; readonly failureLabel: string },
  ): void;
}

/** 弹层订阅的当前菜单状态。 */
export interface DshContextMenuPresentation {
  readonly occurrence: number;
  readonly target: DshContextMenuTarget | null;
  readonly point: DshMenuPoint;
  readonly items: readonly DshMenuActionView[];
  readonly notice: DshContextMenuNotice | null;
  readonly exiting: 'replace' | 'dismiss' | null;
}

/** 菜单操作反馈。 */
export interface DshContextMenuNotice {
  readonly id: number;
  readonly text: string;
  readonly success: boolean;
  readonly action?: { readonly label: string; readonly onClick: () => void };
}

interface MenuProvider {
  readonly id: string;
  readonly order: number;
  readonly kind: string;
  readonly lifetime: AbortController;
  observe(target: DshContextMenuTarget): readonly ObservableSnapshot<unknown>[];
  resolve(target: DshContextMenuTarget, signal: AbortSignal): readonly DshMenuAction[] | Promise<readonly DshMenuAction[]>;
}

/** 合并多个中止信号，保持与官方 AbortSignal.any 相同的取消语义。 */
function combineAbortSignals(signals: readonly AbortSignal[]): AbortSignal {
  const controller = new AbortController();
  const abort = (signal: AbortSignal): void => {
    if (!controller.signal.aborted) controller.abort(signal.reason);
  };
  for (const signal of signals) {
    if (signal.aborted) {
      abort(signal);
      break;
    }
    signal.addEventListener('abort', () => abort(signal), { once: true });
  }
  return controller.signal;
}

/** 判断异步返回值；跨脚本领域同样有效。 */
function isPendingMenuResolve(
  value: readonly DshMenuAction[] | Promise<readonly DshMenuAction[]>,
): value is Promise<readonly DshMenuAction[]> {
  return typeof (value as { then?: unknown }).then === 'function';
}

/** 对目标对象进行与键插入顺序无关的稳定编码。 */
function menuTargetKey(target: DshContextMenuTarget): string {
  return JSON.stringify(target, (_key, value: unknown): unknown => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)));
  });
}

/** 官方菜单动效时长（毫秒）；与 DSH 客户端基础组件保持同一口径。 */
const DSH_CONTEXT_MENU_TRANSITION_MS = Object.freeze({ prepare: 20, replace: 10, dismiss: 80 });

/** 未配置准备预算时的官方缺省值。 */
const DSH_CONTEXT_MENU_DEFAULT_TIMEOUT_MS = 1000;

/** 菜单包的同步配置名称。 */
const DSH_CONTEXT_MENU_PACKAGE = '@deepseek-ai/dsh-client-ui-context-menu';

/** 读取当前有效菜单准备预算；非法边界值回落官方缺省。 */
function readDshContextMenuResolutionTimeoutMs(): number {
  const config = resolveConfigByPackage(DSH_CONTEXT_MENU_PACKAGE) as {
    resolutionTimeoutMs?: { get?: () => unknown };
  } | undefined;
  const value = config?.resolutionTimeoutMs?.get?.();
  return typeof value === 'number' && Number.isInteger(value) && value > 0
    ? value
    : DSH_CONTEXT_MENU_DEFAULT_TIMEOUT_MS;
}

/** 插件上下文菜单注册表；一次解析会捕获打开时仍存活的提供器。 */
class DshContextMenuRegistry {
  readonly registeredKinds: SnapshotStore<readonly string[]>;
  private readonly providers = new Map<string, MenuProvider>();
  private readonly occurrences = new Set<() => void>();
  private disposed = false;

  constructor(
    private readonly failed: (message?: string) => void,
    private readonly timeoutMs: () => number = readDshContextMenuResolutionTimeoutMs,
  ) {
    this.registeredKinds = createSnapshotStore<readonly string[]>([]);
  }

  register(input: DshMenuContribution): () => void {
    if (this.disposed) throw new Error('Menu registry is disposed');
    const id = typeof input?.id === 'string' ? input.id.trim() : '';
    const kind = typeof input?.target === 'string' ? input.target.trim() : '';
    if (!id || !kind || typeof input.resolve !== 'function' || !Number.isFinite(input.order)) {
      throw new TypeError('contextMenus.register requires id, target, finite order and resolve');
    }
    const key = `${encodeURIComponent(kind)}/${encodeURIComponent(id)}`;
    if (this.providers.has(key)) throw new Error(`Duplicate menu contribution: ${key}`);
    const provider: MenuProvider = {
      id,
      kind,
      order: input.order,
      lifetime: new AbortController(),
      observe: (target) => input.observe?.(target.value) ?? [],
      resolve: (target, signal) => input.resolve(target.value, signal),
    };
    this.providers.set(key, provider);
    this.publishKinds();
    return () => {
      if (provider.lifetime.signal.aborted) return;
      this.providers.delete(key);
      this.publishKinds();
      provider.lifetime.abort();
    };
  }

  resolve(target: DshContextMenuTarget): DshMenuResolution {
    if (this.disposed) throw new Error('Menu registry is disposed');
    const lifetime = new AbortController();
    const source = createSnapshotStore<readonly DshMenuActionView[]>([]);
    const resolved = new Map<MenuProvider, readonly DshMenuActionView[]>();
    const callbacks = new Map<string, { provider: MenuProvider; action: DshMenuAction }>();
    const providers = [...this.providers.values()]
      .filter((provider) => provider.kind === target.kind)
      .sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));
    const refresh = (): void => {
      source.set(providers.flatMap((provider) =>
        provider.lifetime.signal.aborted ? [] : resolved.get(provider) ?? []));
    };
    const cleanup: Array<() => void> = [];
    const dispose = (): void => {
      if (lifetime.signal.aborted) return;
      lifetime.abort();
      for (const detach of cleanup) detach();
      callbacks.clear();
      this.occurrences.delete(dispose);
    };
    this.occurrences.add(dispose);
    const pending: Promise<void>[] = [];
    for (const provider of providers) {
      let preparation: AbortController | undefined;
      let actionIds: string[] = [];
      let preparing: Promise<void> | undefined;
      const clear = (): void => {
        for (const id of actionIds) callbacks.delete(id);
        actionIds = [];
        resolved.delete(provider);
        refresh();
      };
      const prepare = (): void => {
        preparation?.abort();
        const deadline = new AbortController();
        preparation = deadline;
        const signal = combineAbortSignals([lifetime.signal, provider.lifetime.signal, deadline.signal]);
        const accept = (actions: readonly DshMenuAction[]): void => {
          if (signal.aborted) return;
          const next = new Map<string, DshMenuAction>();
          const project = (action: DshMenuAction, parent: string): DshMenuActionView => {
            const id = `${parent}/${encodeURIComponent(action.id)}`;
            if (next.has(id)) throw new Error(`Duplicate menu action: ${id}`);
            next.set(id, action);
            const { run: _run, failureLabel: _failureLabel, children, ...view } = action;
            return { ...view, id, ...(children === undefined ? {} : { children: children.map((child) => project(child, id)) }) };
          };
          const views = actions.map((action) => project(action, encodeURIComponent(provider.id)));
          for (const id of actionIds) callbacks.delete(id);
          for (const [id, action] of next) callbacks.set(id, { provider, action });
          actionIds = [...next.keys()];
          resolved.set(provider, views);
          refresh();
        };
        preparing = undefined;
        try {
          const result = provider.resolve(target, signal);
          if (isPendingMenuResolve(result)) {
            clear();
            preparing = new Promise<void>((settle) => {
              const timer = setTimeout(() => {
                deadline.abort();
                this.failed();
              }, this.timeoutMs());
              const finish = (): void => {
                clearTimeout(timer);
                signal.removeEventListener('abort', finish);
                settle();
              };
              signal.addEventListener('abort', finish, { once: true });
              void result.then(accept).catch(() => {
                if (!signal.aborted) this.failed();
              }).finally(finish);
            });
          } else {
            accept(result);
          }
        } catch {
          if (!signal.aborted) {
            clear();
            this.failed();
          }
        }
      };
      const subscriptions: Array<() => void> = [];
      const withdraw = (): void => {
        preparation?.abort();
        for (const detach of subscriptions.splice(0)) detach();
        clear();
      };
      provider.lifetime.signal.addEventListener('abort', withdraw, { once: true });
      cleanup.push(() => {
        provider.lifetime.signal.removeEventListener('abort', withdraw);
        withdraw();
      });
      try {
        for (const observed of provider.observe(target)) subscriptions.push(observed.subscribe(prepare));
        prepare();
      } catch {
        if (!lifetime.signal.aborted && !provider.lifetime.signal.aborted) this.failed();
      }
      pending.push((async () => {
        let current: Promise<void> | undefined;
        do {
          current = preparing;
          await current;
        } while (current !== preparing);
      })());
    }
    return {
      source,
      ready: Promise.all(pending).then(() => undefined),
      dispose,
      select: (id) => {
        const selected = callbacks.get(id);
        if (
          lifetime.signal.aborted
          || selected === undefined
          || selected.provider.lifetime.signal.aborted
          || selected.action.disabled
          || selected.action.children !== undefined
        ) return;
        dispose();
        try {
          void Promise.resolve(selected.action.run?.()).catch(() => this.failed(selected.action.failureLabel));
        } catch {
          this.failed(selected.action.failureLabel);
        }
      },
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const dispose of [...this.occurrences]) dispose();
    for (const provider of this.providers.values()) provider.lifetime.abort();
    this.providers.clear();
    this.publishKinds();
  }

  private publishKinds(): void {
    const kinds = [...new Set([...this.providers.values()].map((provider) => provider.kind))].sort();
    const previous = this.registeredKinds.getSnapshot();
    if (kinds.length === previous.length && kinds.every((kind, index) => kind === previous[index])) return;
    this.registeredKinds.set(kinds);
  }
}

/** 单进程共享的上下文菜单服务。 */
class DshContextMenuService implements DshContextMenus {
  readonly active = createSnapshotStore<DshContextMenuTarget | null>(null);
  readonly opener = createSnapshotStore<string | null>(null);
  readonly registeredKinds: ObservableSnapshot<readonly string[]>;
  readonly presentation = createSnapshotStore<DshContextMenuPresentation>({
    occurrence: 0,
    target: null,
    point: { x: 0, y: 0 },
    items: [],
    notice: null,
    exiting: null,
  });

  private readonly registry: DshContextMenuRegistry;
  private activeOccurrence:
    | {
      readonly target: DshContextMenuTarget;
      readonly point: DshMenuPoint;
      readonly resolution: DshMenuResolution;
      readonly unsubscribe: () => void;
      displayed: boolean;
    }
    | undefined;
  /** 打开共享弹层前的真实焦点；最终关闭后用于把键盘和读屏焦点交还给触发元素。 */
  private returnFocus: HTMLElement | null = null;
  private noticeSequence = 0;
  /** 共享弹层 DOM 标识序列；用于把真实触发控件与当前菜单通过 aria-controls 关联。 */
  private menuSequence = 0;
  private displayTimer: ReturnType<typeof setTimeout> | undefined;
  private displayTimerVersion = 0;

  constructor() {
    this.registry = new DshContextMenuRegistry((message) => this.notify(message ?? '菜单操作失败'));
    this.registeredKinds = this.registry.registeredKinds;
  }

  register = (contribution: DshMenuContribution): (() => void) => this.registry.register(contribution);

  resolve = (target: DshContextMenuTarget): DshMenuResolution => this.registry.resolve(target);

  /** 取消当前解析和 opening；disposeResolution=false 留给 select 原子撤销。 */
  private detachActive(disposeResolution: boolean): void {
    const active = this.activeOccurrence;
    this.activeOccurrence = undefined;
    active?.unsubscribe();
    if (disposeResolution) active?.resolution.dispose();
    this.active.set(null);
    this.opener.set(null);
  }

  /** 以不可变快照发布菜单状态，避免订阅者持有可写引用。 */
  private patchPresentation(
    update: (current: DshContextMenuPresentation) => DshContextMenuPresentation,
  ): void {
    this.presentation.set(update(this.presentation.getSnapshot()));
  }

  /** 取消尚未完成的可见层切换，避免旧计时器关闭新一轮菜单。 */
  private cancelDisplayTimer(): void {
    this.displayTimerVersion += 1;
    if (this.displayTimer !== undefined) {
      clearTimeout(this.displayTimer);
      this.displayTimer = undefined;
    }
  }

  /** 恢复打开前的焦点；仅在目标仍连接时生效。 */
  private restoreReturnFocus(): void {
    const focused = this.returnFocus;
    this.returnFocus = null;
    if (!focused?.isConnected) return;
    focused.removeAttribute('aria-controls');
    focused.focus({ preventScroll: true });
  }

  /** 将当前弹层标识写到触发控件；替换菜单时沿用最初触发控件。 */
  private exposeMenuToReturnFocus(occurrence: number): void {
    if (this.returnFocus?.isConnected) {
      this.returnFocus.setAttribute('aria-controls', `dsh-context-menu-${occurrence}`);
    }
  }

  /** 结束可见层及退出动画；版本号保证旧计时器不能关闭新菜单。 */
  private scheduleDisplayClear(
    exiting: 'replace' | 'dismiss',
    delay: number,
    restoreFocus: boolean,
  ): void {
    this.cancelDisplayTimer();
    const version = this.displayTimerVersion;
    this.patchPresentation((current) => ({ ...current, exiting }));
    if (restoreFocus) this.restoreReturnFocus();
    this.displayTimer = setTimeout(() => {
      if (this.displayTimerVersion !== version) return;
      this.displayTimer = undefined;
      this.patchPresentation((current) => ({
        ...current,
        target: null,
        items: [],
        exiting: null,
      }));
    }, delay);
  }

  /** 当前是否处于官方菜单的异步准备窗口；窗口内 Escape 应取消打开而不是等待显示。 */
  isPreparing = (): boolean => {
    const active = this.activeOccurrence;
    return active !== undefined && !active.displayed;
  };

  /** 关闭当前菜单；已显示的菜单按 80ms 退出动画保留内容。 */
  close = (): void => {
    this.detachActive(true);
    this.cancelDisplayTimer();
    if (this.presentation.getSnapshot().target === null) {
      this.patchPresentation((current) => ({
        ...current,
        items: [],
        exiting: null,
      }));
      this.restoreReturnFocus();
      return;
    }
    this.scheduleDisplayClear('dismiss', DSH_CONTEXT_MENU_TRANSITION_MS.dismiss, true);
  };

  open = (
    target: DshContextMenuTarget,
    point: DshMenuPoint,
    options?: { readonly opener: string },
  ): void => {
    const previous = this.activeOccurrence;
    if (
      options === undefined
      && previous !== undefined
      && Math.hypot(previous.point.x - point.x, previous.point.y - point.y) <= 4
      && menuTargetKey(previous.target) === menuTargetKey(target)
    ) {
      this.close();
      return;
    }
    const focused = typeof document === 'undefined' ? null : document.activeElement;
    if (focused instanceof HTMLElement && focused.closest('[data-context-menu]') === null) {
      this.returnFocus = focused;
    }
    this.detachActive(true);
    this.cancelDisplayTimer();
    if (this.presentation.getSnapshot().target !== null) {
      this.scheduleDisplayClear('replace', DSH_CONTEXT_MENU_TRANSITION_MS.replace, false);
    }
    const resolution = this.registry.resolve(target);
    this.active.set(target);
    this.opener.set(options?.opener ?? null);
    const menuOccurrence = ++this.menuSequence;
    const occurrenceState = {
      target,
      point,
      resolution,
      unsubscribe: (): void => undefined,
      displayed: false,
    };
    const publish = (): void => {
      if (this.activeOccurrence !== occurrenceState || !occurrenceState.displayed) return;
      this.patchPresentation((current) => ({
        ...current,
        items: resolution.source.getSnapshot(),
      }));
    };
    occurrenceState.unsubscribe = resolution.source.subscribe(publish);
    this.activeOccurrence = occurrenceState;
    void Promise.all([
      resolution.ready,
      new Promise<void>((resolve) => {
        setTimeout(resolve, DSH_CONTEXT_MENU_TRANSITION_MS.prepare);
      }),
    ]).then(() => {
      if (this.activeOccurrence !== occurrenceState) return;
      this.cancelDisplayTimer();
      occurrenceState.displayed = true;
      this.exposeMenuToReturnFocus(menuOccurrence);
      this.patchPresentation((current) => ({
        ...current,
        occurrence: menuOccurrence,
        target,
        point,
        items: resolution.source.getSnapshot(),
        exiting: null,
      }));
    });
  };

  notify = (
    text: string,
    success = false,
    action?: { readonly label: string; readonly run: () => void | Promise<void>; readonly failureLabel: string },
  ): void => {
    const id = ++this.noticeSequence;
    this.patchPresentation((current) => ({
      ...current,
      notice: {
        id,
        text,
        success,
        ...(action === undefined ? {} : {
          action: {
            label: action.label,
            onClick: () => {
              if (this.presentation.getSnapshot().notice?.id !== id) return;
              this.dismissNotice(id);
              try {
                void Promise.resolve(action.run()).catch(() => this.notify(action.failureLabel));
              } catch {
                this.notify(action.failureLabel);
              }
            },
          },
        }),
      },
    }));
  };

  /** 仅清除指定通知；旧 Toast 的完成计时器不会关闭后来出现的新通知。 */
  dismissNotice = (id?: number): void => {
    this.patchPresentation((current) => (
      id === undefined || current.notice?.id === id
        ? { ...current, notice: null }
        : current
    ));
  };

  select = (id: string): void => {
    const active = this.activeOccurrence;
    if (active === undefined) return;
    // 选中已提交后立即撤销可见层；只有外部关闭才需要保留退场帧。
    this.detachActive(false);
    this.cancelDisplayTimer();
    this.patchPresentation((current) => ({
      ...current,
      target: null,
      items: [],
      exiting: null,
    }));
    active.resolution.select(id);
    this.restoreReturnFocus();
  };
}

let service: DshContextMenuService | undefined;

/** 获取全局上下文菜单服务；注册、弹层和插件注入共享同一份状态。 */
export function getDshContextMenuService(): DshContextMenuService {
  service ??= new DshContextMenuService();
  return service;
}

/** 官方全局 useContextMenu 返回值。 */
export interface DshContextMenuBindings {
  getTriggerProps(
    target: DshContextMenuTarget | (() => DshContextMenuTarget) | undefined,
    handlers?: {
      onContextMenu?: (event: SyntheticEvent<HTMLElement>) => void;
      onKeyDown?: (event: ReactKeyboardEvent<HTMLElement>) => void;
      tabIndex?: number;
    },
    opener?: string,
  ): {
    onContextMenu?: (event: ReactMouseEvent<HTMLElement>) => void;
    onKeyDown?: (event: ReactKeyboardEvent<HTMLElement>) => void;
    tabIndex?: number;
  };
}

/** 创建官方同语义的显式对象上下文菜单触发器 props。 */
export function useDshContextMenu(): DshContextMenuBindings {
  const service = getDshContextMenuService();
  return {
    getTriggerProps(target, handlers = {}, opener) {
      if (target === undefined) return handlers;
      const show = (event: SyntheticEvent<HTMLElement>, x: number, y: number): void => {
        if (event.defaultPrevented) return;
        const captured = typeof target === 'function' ? target() : target;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.focus({ preventScroll: true });
        service.open(captured, { x, y }, opener === undefined ? undefined : { opener });
      };
      return {
        ...handlers,
        tabIndex: handlers.tabIndex ?? 0,
        onContextMenu(event) {
          handlers.onContextMenu?.(event);
          const rect = event.clientX === 0 && event.clientY === 0 ? event.currentTarget.getBoundingClientRect() : undefined;
          show(event, rect?.left ?? event.clientX, rect?.bottom ?? event.clientY);
        },
        onKeyDown(event) {
          handlers.onKeyDown?.(event);
          if (
            event.defaultPrevented
            || event.repeat
            || event.nativeEvent.isComposing
            || event.ctrlKey
            || event.altKey
            || event.metaKey
            || !(event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey))
          ) return;
          const rect = event.currentTarget.getBoundingClientRect();
          show(event, rect.left, rect.bottom);
        },
      };
    },
  };
}
