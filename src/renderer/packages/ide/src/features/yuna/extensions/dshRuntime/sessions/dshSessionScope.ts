/** 为每个 retained session 生成不可跨代际解析的 Cordis 风格作用域。 */
import type { DshAgentContext } from './dshSessionScopeTypes';

/** 作用域私有身份只由当前模块写入。 */
interface DshScopeIdentity { readonly sessionId: string }
/** 一个代际作用域的上下文与释放边界。 */
export interface DshSessionScopeHandle {
  readonly ctx: DshAgentContext;
  dispose(): void;
}
/** 作用域对象到私有身份的唯一映射。 */
const dshScopeIdentities = new WeakMap<object, DshScopeIdentity>();
/** 已释放作用域集合，供解析时直接拒绝旧对象。 */
const dshDisposedScopes = new WeakSet<object>();

/** 读取宿主方法并确认可调用。 */
function rootMethod(root: DshAgentContext, name: string): ((...args: unknown[]) => unknown) | undefined {
  const candidate = root[name];
  return typeof candidate === 'function'
    ? (candidate as (...args: unknown[]) => unknown)
    : undefined;
}

/** 登记一个对象提供的释放函数；函数、Promise 与 Fiber 都等到代际结束时回收。 */
function collectScopeDisposer(value: unknown, disposers: Array<() => unknown>): void {
  if (typeof value === 'function') {
    disposers.push(value as () => unknown);
    return;
  }
  if (value !== null && typeof value === 'object') {
    const disposable = value as { dispose?: unknown };
    const dispose = disposable.dispose;
    if (typeof dispose === 'function') {
      disposers.push(() => (dispose as () => unknown)());
    }
  }
}

/** 将根上下文调用结果同时挂到代际作用域的释放列表。 */
function wrapRootOperation(root: DshAgentContext, name: string, args: unknown[], disposers: Array<() => unknown>): unknown {
  const method = rootMethod(root, name);
  if (method === undefined) throw new Error(`IDE DSH scope root context does not implement ${name}`);
  const result = method.apply(root, args);
  collectScopeDisposer(result, disposers);
  return result;
}

/** 以根上下文为原型创建 scope；所有插件方法仍从宿主门面读取。 */
export function createDshSessionScope(root: DshAgentContext, sessionId: string): DshSessionScopeHandle {
  const identity: DshScopeIdentity = { sessionId };
  const disposers: Array<() => unknown> = [];
  const ctx = Object.create(root) as DshAgentContext;
  dshScopeIdentities.set(ctx, identity);

  // info effect/plugin/inject 的产物随这个 scope 的代际结束而统一释放。
  ctx.effect = (...args: unknown[]): unknown => wrapRootOperation(root, 'effect', args, disposers);
  ctx.inject = (...args: unknown[]): unknown => wrapRootOperation(root, 'inject', args, disposers);
  ctx.plugin = (...args: unknown[]): unknown => wrapRootOperation(root, 'plugin', args, disposers);
  ctx.on = (...args: unknown[]): unknown => wrapRootOperation(root, 'on', args, disposers);
  ctx.once = (...args: unknown[]): unknown => wrapRootOperation(root, 'once', args, disposers);

  // 返回幂等作用域句柄；旧对象保留在 WeakSet 中但不再被 sessions 服务解析。
  let disposed = false;
  return {
    ctx,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      dshDisposedScopes.add(ctx);
      for (const disposer of disposers.splice(0).reverse()) {
        try { void disposer(); } catch (error) { console.warn('[dsh-session] scope disposer failed', error); }
      }
    },
  };
}

/** 读取仍存活的精确 scope 身份；普通对象与旧代际都返回 undefined。 */
export function readDshSessionScopeIdentity(ctx: unknown): DshScopeIdentity | undefined {
  if ((typeof ctx !== 'object' || ctx === null) && typeof ctx !== 'function') return undefined;
  const scope = ctx as object;
  if (dshDisposedScopes.has(scope)) return undefined;
  return dshScopeIdentities.get(scope);
}
