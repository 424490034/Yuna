/** DSH sidebarRight / sidebarRightTabs 契约到 IDE 右侧栏插件 tab 的适配。 */

import { createSnapshotStore, notifySubscribers, type ObservableSnapshot } from './dshClientStoreBridge';
import { getDshUiWorkspaceService } from './dshUiWorkspaceService';

export interface DshSidebarTabDefinition {
  readonly id: string;
  readonly kind: string;
  readonly multiple?: boolean;
  readonly keepMounted?: boolean;
  readonly patterns?: readonly string[];
  readonly canOpen?: (address: string) => boolean;
  readonly title: (address: string) => string;
}

export interface DshSidebarTabRecord {
  readonly id: string;
  readonly kind: string;
  readonly contentId: string;
  readonly title: string;
  readonly sessionId: string;
  readonly implementationId: string;
  readonly params?: unknown;
  readonly navigation: {
    readonly address: string;
    readonly params?: unknown;
    readonly revision: number;
  };
}

export interface DshSidebarRightHost {
  openTab(input: { readonly kind: string; readonly implementationId: string; readonly params?: unknown }): void;
  closeTab(input: { readonly kind: string; readonly implementationId: string }): void;
  setExpanded(expanded: boolean): void;
}

type TabRequest = {
  readonly kind?: string;
  readonly params?: unknown;
  readonly replaceTab?: unknown;
  readonly revealIfOpened?: boolean;
  readonly destination?: 'sidebar' | 'float';
};

const definitions = new Map<string, DshSidebarTabDefinition[]>();
const tabsBySession = new Map<string, DshSidebarTabRecord[]>();
const closeHandlers = new Map<string, Set<(sessionId: string, tab: DshSidebarTabRecord) => void>>();
const listeners = new Set<() => void>();
const openTabsStore = createSnapshotStore<readonly DshSidebarTabRecord[]>([]);
const expandedStore = createSnapshotStore(false);
const fullscreenStore = createSnapshotStore(false);
const flashStore = createSnapshotStore<{ readonly paneId: string; readonly serial: number } | undefined>(undefined);
let host: DshSidebarRightHost | undefined;
let serial = 0;

function currentSessionId(): string | undefined {
  return getDshUiWorkspaceService().current.getSnapshot().sessionId;
}

function publishTabs(): void {
  openTabsStore.set([...tabsBySession.values()].flat());
  notifySubscribers(listeners, 'DSH sidebar right tabs');
}

function sessionTabs(sessionId: string): DshSidebarTabRecord[] {
  let tabs = tabsBySession.get(sessionId);
  if (!tabs) {
    tabs = [];
    tabsBySession.set(sessionId, tabs);
  }
  return tabs;
}

function titleOf(definition: DshSidebarTabDefinition, address: string): string {
  try {
    return definition.title(address);
  } catch {
    return definition.kind;
  }
}

function globMatches(pattern: string, address: string): boolean {
  const escape = (value: string): string => value.replace(/[|\\{}()[\]^$+?.]/g, '\\$&');
  const source = escape(pattern).replace(/\*\*/g, '__DOUBLE_STAR__').replace(/\*/g, '[^/]*').replace(/__DOUBLE_STAR__/g, '.*');
  return new RegExp(`^${source}$`, 'i').test(address);
}

function candidates(address: string): DshSidebarTabDefinition[] {
  const found: DshSidebarTabDefinition[] = [];
  for (const list of definitions.values()) {
    for (const definition of list) {
      if (!definition.patterns?.some((pattern) => globMatches(pattern, address))) continue;
      try {
        if (definition.canOpen?.(address) === false) continue;
      } catch {
        continue;
      }
      found.push(definition);
    }
  }
  return found;
}

function claim(address: string, requestedKind?: string): DshSidebarTabDefinition {
  const matches = candidates(address);
  const definition = requestedKind
    ? matches.find((item) => item.kind === requestedKind)
    : matches[0];
  if (!definition) {
    throw new Error(`no DSH sidebar tab type can open ${address}`);
  }
  return definition;
}

function openRecord(
  sessionId: string,
  definition: DshSidebarTabDefinition,
  contentId: string,
  title: string,
  params: unknown,
  deduplicate: boolean,
): DshSidebarTabRecord {
  const list = sessionTabs(sessionId);
  const existing = deduplicate
    ? list.find((tab) => tab.kind === definition.kind && tab.contentId === contentId)
    : undefined;
  let tab: DshSidebarTabRecord;
  if (existing) {
    tab = {
      ...existing,
      params,
      navigation: {
        address: contentId,
        params,
        revision: existing.navigation.revision + 1,
      },
    };
    const index = list.indexOf(existing);
    list[index] = tab;
  } else {
    tab = {
      id: `dsh-tab-${++serial}`,
      kind: definition.kind,
      contentId,
      title,
      sessionId,
      implementationId: definition.id,
      params,
      navigation: { address: contentId, params, revision: 1 },
    };
    list.push(tab);
  }
  host?.openTab({ kind: tab.kind, implementationId: tab.implementationId, params });
  publishTabs();
  return tab;
}

function recordTabRequest(kind: string, params: unknown, options: TabRequest, address?: string): DshSidebarTabRecord {
  const sessionId = currentSessionId();
  if (!sessionId) throw new Error('no session surface is mounted');
  const definition = definitions.get(kind)?.[0];
  if (!definition) throw new Error(`no tab type is registered as "${kind}"`);
  if (options.destination !== 'float') expandedStore.set(true);
  const contentId = address ?? (definition.multiple ? `${kind}:${++serial}` : `page:${kind}`);
  const titleSource = address ?? contentId;
  return openRecord(
    sessionId,
    definition,
    contentId,
    titleOf(definition, titleSource),
    params,
    options.revealIfOpened !== false,
  );
}

export const dshSidebarRightTabs = {
  register(definition: DshSidebarTabDefinition): () => void {
    if (!definition || typeof definition.id !== 'string' || typeof definition.kind !== 'string') {
      throw new TypeError('sidebarRightTabs.register requires id, kind, and title');
    }
    const list = definitions.get(definition.kind) ?? [];
    const previous = list.filter((item) => item.id !== definition.id);
    definitions.set(definition.kind, [definition, ...previous]);
    notifySubscribers(listeners, 'DSH sidebar right tab types');
    return () => {
      const current = definitions.get(definition.kind) ?? [];
      const next = current.filter((item) => item !== definition);
      if (next.length) definitions.set(definition.kind, next);
      else definitions.delete(definition.kind);
      notifySubscribers(listeners, 'DSH sidebar right tab types');
    };
  },
  get(kind: string): DshSidebarTabDefinition | undefined {
    return definitions.get(kind)?.[0];
  },
  entries(): readonly DshSidebarTabDefinition[] {
    return [...definitions.values()].flat();
  },
  candidates(address: string): readonly DshSidebarTabDefinition[] {
    return candidates(address);
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

class IdeSidebarRightService {
  readonly mounted: ObservableSnapshot<string | undefined> = {
    getSnapshot: currentSessionId,
    subscribe: (listener) => getDshUiWorkspaceService().current.subscribe(listener),
  };
  readonly openTabs = openTabsStore;
  readonly expanded = expandedStore;
  readonly fullscreen = fullscreenStore;
  readonly tabDomain = {
    occurrence: (sessionId: string, target: { readonly id?: string }) => {
      let tab = sessionTabs(sessionId).find((item) => item.id === target.id || item.kind === target.id);
      if (!tab) {
        const id = String(target.id ?? 'missing');
        tab = {
          id,
          kind: id,
          contentId: id,
          title: id,
          sessionId,
          implementationId: id,
          navigation: { address: id, revision: 0 },
        };
      }
      const signal = new AbortController().signal;
      return {
        id: tab.id,
        signal,
        navigation: { getSnapshot: () => tab!.navigation, subscribe: () => () => undefined },
        tabActions: {
          openResource: (address: string, options?: TabRequest) => this.openResourceIn(sessionId, address, options),
          openTab: (kind: string, options?: TabRequest) => {
            const previous = currentSessionId();
            if (previous === sessionId) this.openTab(kind, options);
            else {
              const definition = definitions.get(kind)?.[0];
              if (!definition) throw new Error(`no tab type is registered as "${kind}"`);
              const contentId = definition.multiple ? `${kind}:${++serial}` : `page:${kind}`;
              openRecord(sessionId, definition, contentId, titleOf(definition, contentId), options?.params, true);
            }
          },
          close: () => this.closeIn(sessionId, tab!.id),
          bindCommands: () => () => undefined,
        },
      };
    },
  };

  registerHost(next: DshSidebarRightHost): () => void {
    host = next;
    expandedStore.set(true);
    return () => {
      if (host === next) host = undefined;
    };
  }

  openTab(kind: string, options: TabRequest = {}): void {
    recordTabRequest(kind, options.params, options);
  }

  openTabIn(sessionId: string, kind: string, options: TabRequest = {}): void {
    const definition = definitions.get(kind)?.[0];
    if (!definition) throw new Error(`no tab type is registered as "${kind}"`);
    const contentId = definition.multiple ? `${kind}:${++serial}` : `page:${kind}`;
    openRecord(sessionId, definition, contentId, titleOf(definition, contentId), options.params, true);
  }

  /** ui-layout 的 main panel 以注册 key 直接寻址，不要求额外 tab type 定义。 */
  openMainPanel(panelId: string): void {
    host?.openTab({ kind: panelId, implementationId: panelId });
  }

  openContent(kind: string, content: unknown, options: { readonly key?: string } = {}): void {
    const definition = definitions.get(kind)?.[0];
    if (!definition) throw new Error(`no tab type is registered as "${kind}"`);
    const contentKey = options.key ?? `${kind}:${++serial}`;
    const sessionId = currentSessionId();
    if (!sessionId) throw new Error('no session surface is mounted');
    openRecord(sessionId, definition, contentKey, titleOf(definition, contentKey), content, false);
  }

  openResource(address: string, options: TabRequest & { readonly kind?: string } = { kind: '' }): void {
    const sessionId = currentSessionId();
    if (!sessionId) throw new Error('no session surface is mounted');
    this.openResourceIn(sessionId, address, options);
  }

  openResourceIn(sessionId: string, address: string, options: TabRequest & { readonly kind?: string } = { kind: '' }): void {
    if (!address.startsWith('dsh-resource://')) throw new Error(`not a DSH resource address: ${address}`);
    const definition = claim(address, options.kind);
    openRecord(
      sessionId,
      definition,
      address,
      titleOf(definition, address),
      options.params,
      options.revealIfOpened !== false,
    );
  }

  tabsIn(sessionId: string): readonly DshSidebarTabRecord[] {
    return tabsBySession.get(sessionId) ?? [];
  }

  menuTabs(sessionId: string, _paneId: string, tabId: string): { all: readonly string[]; right: readonly string[]; close: boolean } {
    const all = this.tabsIn(sessionId).map((tab) => tab.id);
    const index = all.indexOf(tabId);
    return { all, right: index < 0 ? [] : all.slice(index + 1), close: all.length > 1 };
  }

  flashOf(_sessionId: string) {
    return flashStore;
  }

  close(tabId: string): void {
    const sessionId = currentSessionId();
    if (sessionId) this.closeIn(sessionId, tabId);
  }

  closeIn(sessionId: string, tabId: string): void {
    const list = tabsBySession.get(sessionId);
    const tab = list?.find((item) => item.id === tabId);
    if (!tab || !list) return;
    for (const handler of closeHandlers.get(tab.kind) ?? []) handler(sessionId, tab);
    const index = list.indexOf(tab);
    list.splice(index, 1);
    host?.closeTab({ kind: tab.kind, implementationId: tab.implementationId });
    publishTabs();
  }

  hide(tabId: string): void {
    if (currentSessionId()) expandedStore.set(false);
    void tabId;
  }

  active(): DshSidebarTabRecord | undefined {
    const sessionId = currentSessionId();
    return sessionId ? sessionTabs(sessionId).at(-1) : undefined;
  }

  isExpanded(): boolean { return expandedStore.getSnapshot(); }
  toggleExpanded(): void { this.setExpanded(!this.isExpanded()); }
  isFullscreen(): boolean { return fullscreenStore.getSnapshot(); }
  enterFullscreen(): void { expandedStore.set(true); fullscreenStore.set(true); host?.setExpanded(true); }
  exitFullscreen(): void { fullscreenStore.set(false); }
  focus(tabId: string): void {
    const sessionId = currentSessionId();
    const tab = sessionId ? sessionTabs(sessionId).find((item) => item.id === tabId) : undefined;
    if (tab) host?.openTab({ kind: tab.kind, implementationId: tab.implementationId, params: tab.params });
  }
  focusedTarget(element: Element | null = typeof document === 'undefined' ? null : document.activeElement): { sessionId: string; tabId?: string } | undefined {
    return this.commandTarget(element);
  }
  commandTarget(element: Element | null): { sessionId: string; tabId?: string } | undefined {
    if (!element || typeof element.closest !== 'function') return undefined;
    const owner = element.closest<HTMLElement>('[data-sidebar-right-session]');
    const sessionId = owner?.dataset.sidebarRightSession;
    if (!sessionId) return undefined;
    const tabId = element.closest<HTMLElement>('[data-sidebar-right-occurrence]')?.dataset.sidebarRightOccurrence;
    return { sessionId, ...(tabId ? { tabId } : {}) };
  }
  openTabFromTarget(kind: string, target: { readonly sessionId?: string } | undefined): void {
    if (target?.sessionId) this.openTabIn(target.sessionId, kind);
    else this.openTab(kind);
  }
  canCloseTarget(target: { readonly sessionId?: string; readonly tabId?: string } | undefined): boolean {
    return Boolean(target?.sessionId && target.tabId && this.tabsIn(target.sessionId).length > 1);
  }
  closeTarget(target: { readonly sessionId?: string; readonly tabId?: string } | undefined): 'closed' | 'unavailable' | 'stale' {
    if (!target?.sessionId || !target.tabId) return 'unavailable';
    if (!this.tabsIn(target.sessionId).some((tab) => tab.id === target.tabId)) return 'stale';
    if (!this.canCloseTarget(target)) return 'unavailable';
    this.closeIn(target.sessionId, target.tabId);
    return 'closed';
  }
  isTargetCurrent(target: { readonly sessionId?: string; readonly tabId?: string } | undefined): boolean {
    return Boolean(target?.sessionId === currentSessionId() && target?.tabId === this.active()?.id);
  }
  splitBlock(): 'stale' | undefined { return undefined; }
  toggleFullscreen(): void { if (this.isFullscreen()) this.exitFullscreen(); else this.enterFullscreen(); }
  split(): string | undefined { return undefined; }
  float(_tabId: string): void { void _tabId; }
  dock(_paneId: string): void { void _paneId; }

  registerCloseHandler(kind: string, handler: (sessionId: string, tab: DshSidebarTabRecord) => void): () => void {
    const handlers = closeHandlers.get(kind) ?? new Set();
    handlers.add(handler);
    closeHandlers.set(kind, handlers);
    return () => {
      handlers.delete(handler);
      if (handlers.size === 0) closeHandlers.delete(kind);
    };
  }

  private setExpanded(expanded: boolean): void {
    expandedStore.set(expanded);
    host?.setExpanded(expanded);
  }
}

const sidebarRightService = new IdeSidebarRightService();

export function getDshSidebarRightService(): IdeSidebarRightService {
  return sidebarRightService;
}

/** 当前选中的插件 tab 及其导航参数，供右侧栏 slot kit 注入。 */
export function currentDshSidebarTabContext(sessionId?: string): Record<string, unknown> | undefined {
  const active = sidebarRightService.active();
  if (!active || (sessionId && active.sessionId !== sessionId)) return undefined;
  return {
    tab: active,
    tabInfo: {
      sidebar: { expanded: sidebarRightService.isExpanded(), fullscreen: sidebarRightService.isFullscreen() },
      panel: { id: 'docked', isFloating: false },
      tab: { ...active, visible: true, signal: new AbortController().signal, actions: {} },
    },
  };
}
