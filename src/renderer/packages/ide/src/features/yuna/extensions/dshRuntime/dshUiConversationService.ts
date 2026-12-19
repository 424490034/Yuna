/** 官方 uiConversation 的宿主登记面；IDE 继续负责实际消息渲染。 */

import { notifySubscribers, type ObservableSnapshot } from './dshClientStoreBridge';
import { dshRetainedSessionService } from './sessions/dshRetainedSessionService';

type Definition = Record<string, unknown>;

function definitionRegistry(keyOf: (value: Definition) => string) {
  const definitions = new Map<string, Definition>();
  const listeners = new Set<() => void>();
  let cached: readonly Definition[] = [];
  const refresh = (): void => {
    cached = [...definitions.values()];
    notifySubscribers(listeners, '[ui-conversation] definition registry');
  };
  return {
    entries: (): readonly Definition[] => cached,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    register(definition: Definition): () => void {
      const key = keyOf(definition);
      if (!key) throw new Error('conversation definition key must not be empty');
      if (definitions.has(key)) throw new Error(`conversation definition "${key}" is already registered`);
      definitions.set(key, definition);
      refresh();
      let disposed = false;
      return () => {
        if (disposed || definitions.get(key) !== definition) return;
        disposed = true;
        definitions.delete(key);
        refresh();
      };
    },
  };
}

const viewRegistry = definitionRegistry((value) => typeof value.target === 'string' ? value.target : '');
const groupRegistry = definitionRegistry((value) => typeof value.target === 'string' ? value.target : '');
const interactionRegistry = definitionRegistry((value) => typeof value.id === 'string' ? value.id : '');
const userTextRegistry = definitionRegistry((value) => typeof value.id === 'string' ? value.id : '');
const eventRegistry = definitionRegistry((value) => typeof value.kind === 'string' ? value.kind : '');
let eventFallback: Definition | undefined;

const interactionIds: ObservableSnapshot<readonly string[]> = {
  getSnapshot: () => interactionRegistry.entries().flatMap((entry) => typeof entry.id === 'string' ? [entry.id] : []),
  subscribe: interactionRegistry.subscribe,
};

const imageUrls = new Map<string, Map<string, string>>();
const attachmentKey = (attachment: unknown): string => {
  if (!attachment || typeof attachment !== 'object') return String(attachment);
  const record = attachment as Record<string, unknown>;
  return String(record.attachmentId ?? record.id ?? JSON.stringify(record));
};

const conversationRegistrations = new WeakMap<object, Record<string, unknown>>();

export const dshUiConversationService = {
  events: {
    ...eventRegistry,
    registerFallback(definition: Definition): () => void {
      if (eventFallback) throw new Error('conversation fallback Definition is already registered');
      eventFallback = definition;
      return () => {
        if (eventFallback === definition) eventFallback = undefined;
      };
    },
    fallbackEntry: () => eventFallback,
    forEvent: () => new Set<unknown>(),
  },
  views: viewRegistry,
  groups: {
    ...groupRegistry,
    register(definition: Definition): () => void {
      const target = typeof definition.target === 'string' ? definition.target : '';
      if (!viewRegistry.entries().some((view) => view.target === target)) {
        throw new Error(`conversation group target "${target}" is not registered`);
      }
      return groupRegistry.register(definition);
    },
    forTarget: (target: string): Definition | undefined => groupRegistry.entries().find((entry) => entry.target === target),
  },
  userText: {
    ...userTextRegistry,
    register(rule: Definition): () => void {
      if (typeof rule.id !== 'string' || !rule.id) throw new Error('user-text rule ID must not be empty');
      if (rule.id === 'text') throw new Error('user-text rule "text" is reserved for original text');
      if (typeof rule.order !== 'number' || !Number.isFinite(rule.order)) {
        throw new Error(`user-text rule "${rule.id}" order must be finite`);
      }
      return userTextRegistry.register(rule);
    },
    createEvaluator: () => (input: unknown) => input,
    getSnapshot: () => userTextRegistry.entries().length,
  },
  interactions: {
    ...interactionRegistry,
    register(definition: Definition): () => void {
      if (typeof definition.id !== 'string' || !definition.id) throw new Error('text interaction ID must not be empty');
      return interactionRegistry.register(definition);
    },
    dispatch(_sessionId: string, gesture: unknown): string | null {
      for (const definition of interactionRegistry.entries()) {
        if (typeof definition.onInteraction !== 'function') continue;
        let opened = false;
        try {
          (definition.onInteraction as (value: unknown) => void)({
            ...(gesture && typeof gesture === 'object' ? gesture : {}),
            open: () => { opened = true; },
          });
        } catch {
          continue;
        }
        if (opened && typeof definition.id === 'string') return definition.id;
      }
      return null;
    },
    getSnapshot: interactionIds.getSnapshot,
  },
  binding(source: string | { readonly sessionId?: string }) {
    const sessionId = typeof source === 'string' ? source : source.sessionId;
    const binding = sessionId ? dshRetainedSessionService.binding(sessionId) : undefined;
    if (!binding) throw new Error(`uiConversation.binding: unknown session "${sessionId ?? ''}"`);
    const cached = conversationRegistrations.get(binding);
    if (cached) return cached;
    const conversation = { sessionId: binding.sessionId, eventSource: binding.eventSource };
    conversationRegistrations.set(binding, conversation);
    return conversation;
  },
  imageUrl(sessionId: string, attachment: unknown): Promise<string> {
    return Promise.resolve(imageUrls.get(sessionId)?.get(attachmentKey(attachment)) ?? '');
  },
  peekImageUrl(sessionId: string, attachment: unknown): string | undefined {
    return imageUrls.get(sessionId)?.get(attachmentKey(attachment));
  },
  seedImageUrl(sessionId: string, attachment: unknown, url: string): boolean {
    const bySession = imageUrls.get(sessionId) ?? new Map<string, string>();
    const key = attachmentKey(attachment);
    if (bySession.has(key)) return false;
    bySession.set(key, url);
    imageUrls.set(sessionId, bySession);
    return true;
  },
  inspectSystemPrompt: (previous: unknown) => previous,
  inspectRequestPrompt: (previous: unknown) => previous,
};
