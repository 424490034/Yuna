/** 官方 client ui-action-cards 的 action 类型登记表。 */

import { createElement, type ComponentType, type ReactNode } from 'react';

export type DshActionCardTranslate = (key: string, params?: Record<string, string | number>) => string;

export interface DshActionCardFrameProps {
  readonly proposal: unknown;
  readonly decision: unknown;
  readonly sessionId: string;
  readonly summary: ReactNode;
  readonly fallback: ReactNode;
  readonly Folded: ComponentType<{
    readonly text: string;
    readonly expandLabel: string;
    readonly collapseLabel: string;
  }>;
  readonly act: (verb: string, payload?: Record<string, unknown>) => Promise<unknown>;
}

export interface DshActionCardDescriptor {
  readonly action: string;
  readonly locale: string;
  readonly Body: unknown;
  /** 宿主兜底注册时把该插件 ctx.locale 绑定进 Body；官方 registry 由自身 render 参数传译文。 */
  readonly translate?: DshActionCardTranslate;
}

export interface DshActionCardRegisteredBody {
  readonly locale: string;
  readonly render: (props: DshActionCardFrameProps, t: DshActionCardTranslate) => ReactNode;
}

export interface DshActionCardRegistryLike {
  readonly source: {
    getSnapshot(): ReadonlyMap<string, DshActionCardRegisteredBody>;
    subscribe(listener: () => void): () => void;
  };
  register(descriptor: DshActionCardDescriptor): () => void;
}

const listeners = new Set<() => void>();
let bodies: ReadonlyMap<string, DshActionCardRegisteredBody> = new Map();

const fallbackRegistry: DshActionCardRegistryLike = {
  source: {
    getSnapshot: () => bodies,
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  },
  register(descriptor: DshActionCardDescriptor): () => void {
    if (
      !descriptor
      || typeof descriptor.action !== 'string'
      || !descriptor.action
      || typeof descriptor.locale !== 'string'
      || !descriptor.locale
      || (typeof descriptor.Body !== 'function'
        && (!descriptor.Body || typeof descriptor.Body !== 'object'))
    ) {
      throw new TypeError('actionCards.register requires action, locale, and Body');
    }
    if (bodies.has(descriptor.action)) {
      throw new Error(`action-cards: a body for "${descriptor.action}" is already registered`);
    }
    const body: DshActionCardRegisteredBody = {
      locale: descriptor.locale,
      render: (props, t) => createElement(
        descriptor.Body as ComponentType<Record<string, unknown>>,
        { ...props, t: descriptor.translate ?? t },
      ),
    };
    bodies = new Map([...bodies, [descriptor.action, body]]);
    for (const listener of [...listeners]) listener();
    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      const next = new Map(bodies);
      next.delete(descriptor.action);
      bodies = next;
      for (const listener of [...listeners]) listener();
    };
  },
};

let activeRegistry: DshActionCardRegistryLike = fallbackRegistry;
const bodyTranslators = new WeakMap<object, DshActionCardTranslate>();
let registryRevision = 0;
const activeListeners = new Set<() => void>();

function publishActiveRegistry(): void {
  registryRevision += 1;
  for (const listener of [...activeListeners]) listener();
}

/** 订阅官方 registry 提供/卸载，槽位渲染据此切换当前 Body 表。 */
export function subscribeDshActionCardRegistry(listener: () => void): () => void {
  activeListeners.add(listener);
  return () => activeListeners.delete(listener);
}

/** 当前 registry 切换版本，配合 useSyncExternalStore 触发重渲染。 */
export function getDshActionCardRegistryRevision(): number {
  return registryRevision;
}

/** 读取当前生效 registry；官方 ui-action-cards provide 后自动切到官方实例。 */
export function getDshActionCardRegistry(): DshActionCardRegistryLike {
  return activeRegistry;
}

/** 为官方 registry 注入插件 ctx.locale 绑定；Body 仍由官方 render 函数创建。 */
export function bindDshActionCardLocaleTranslator(
  registry: DshActionCardRegistryLike,
  translate: (namespace: string, key: string, params?: Record<string, string | number>) => string,
): DshActionCardRegistryLike {
  return {
    source: registry.source,
    register(descriptor: DshActionCardDescriptor): () => void {
      const locale = descriptor.locale;
      const translateBody: DshActionCardTranslate = (key, params) =>
        translate(locale, key, params);
      const disposable = registry.register({
        ...descriptor,
        translate: descriptor.translate ?? translateBody,
      });
      const body = registry.source.getSnapshot().get(descriptor.action);
      if (body) bodyTranslators.set(body, descriptor.translate ?? translateBody);
      let disposed = false;
      return () => {
        if (disposed) return;
        disposed = true;
        if (body && registry.source.getSnapshot().get(descriptor.action) === body) {
          bodyTranslators.delete(body);
        }
        disposable();
      };
    },
  };
}

/** 解析一个已注册 Body 的插件命名空间译文；官方 registry 本身只接 render 参数。 */
export function translateDshActionCardBody(
  body: object,
  fallback: DshActionCardTranslate,
): DshActionCardTranslate {
  return bodyTranslators.get(body) ?? fallback;
}

/** 记录官方 actionCards registry；传入非 registry 值不改变兜底。 */
export function setDshActionCardRegistry(value: unknown): void {
  if (!value || typeof value !== 'object') return;
  const candidate = value as Partial<DshActionCardRegistryLike>;
  if (
    candidate.source
    && typeof candidate.source.getSnapshot === 'function'
    && typeof candidate.source.subscribe === 'function'
    && typeof candidate.register === 'function'
  ) {
    activeRegistry = candidate as DshActionCardRegistryLike;
    publishActiveRegistry();
  }
}

/** 插件卸载官方 registry 后恢复宿主兜底。 */
export function resetDshActionCardRegistry(): void {
  if (activeRegistry === fallbackRegistry) return;
  activeRegistry = fallbackRegistry;
  publishActiveRegistry();
}

export const dshActionCardRegistry = fallbackRegistry;
