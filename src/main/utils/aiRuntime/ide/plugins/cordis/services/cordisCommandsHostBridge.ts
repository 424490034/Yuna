/**
 * cordisCommandsHostBridge — 官方 CommandRuntime 与宿主贡献表的兼容桥。
 *
 * 职责：
 *   1. 捕获官方 CommandRuntime 实例并包装其 register：保留官方 ScopedLayers
 *      作用域注册语义（根面 global 层 / preset 子行 scope 层就近遮蔽），
 *      同时把注册同步投影进宿主命令贡献表（UI 命令面板三源之一）
 *   2. 命令描述符经官方 normalizeDefinition 校验后投影，handler 由官方执行
 *
 * 约束：仅包装 register（读面方法 list/find/execute 保留官方实现，保证
 * scope 遮蔽语义不被宿主扁平表破坏）；投影以插件 scope 判定归属。
 */
import { aiLogger } from '../../../../../logger';
import { registerCordisCommand } from '../cordisContributionRegistry';
import { getScopedPluginId } from './cordisServiceHost';

/** 已包装的官方服务实例（防止重复包装） */
let wrappedServices = new WeakSet<object>();

/** 同名命令的共享投影条目（跨作用域合法变体共用一条贡献表投影，引用计数回收） */
interface SharedCommandProjection {
  /** 引用计数（含首个注册者） */
  refs: number;
  /** 贡献表投影撤销函数 */
  dispose: () => void;
}

/** 共享投影表（命令名 → 投影条目） */
const sharedCommandProjections = new Map<string, SharedCommandProjection>();

/** 官方 CommandRuntime 最小面（register） */
interface OfficialCommandRuntimeLike {
  /** 命令注册（官方 normalizeDefinition 校验 + ScopedLayers effect） */
  register: (definition: unknown) => unknown;
}

/** 判定值为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

/**
 * 包装官方 CommandRuntime 的 register：官方注册 + 宿主贡献表投影
 *
 * 归属判定用 ALS（getScopedPluginId）：官方 register 的调用发生在插件 apply
 * 的 fiber 内，宿主运行时在该链路维护插件作用域；无作用域的注册（官方根面行）
 * 不投影（宿主贡献表只呈现插件命令）。
 *
 * @param service 官方 CommandRuntime 实例
 */
function wrapOfficialCommandsService(service: object): void {
  if (wrappedServices.has(service)) {
    return;
  }
  const candidate = service as OfficialCommandRuntimeLike;
  if (typeof candidate.register !== 'function') {
    return;
  }
  wrappedServices.add(service);
  const original = candidate.register as (this: unknown, definition: unknown) => unknown;
  // info 必须透传动态 this：cordis traceable 代理以调用方上下文遮蔽服务方法的
  //      this.ctx（ScopedLayers 据此落层）；bind 固定根实例会让所有注册落到全局层
  candidate.register = function (this: unknown, definition: unknown): unknown {
    // info 先过官方校验与注册（normalizeDefinition 失败时不投影）
    const disposer = original.call(this, definition);
    try {
      const record = isRecord(definition) ? definition : {};
      const name = typeof record['name'] === 'string' ? record['name'] : '';
      if (!name) {
        return disposer;
      }
      const description = typeof record['description'] === 'string' ? record['description'] : '';
      const ownerPluginId = getScopedPluginId();
      if (ownerPluginId) {
        // info 官方同作用域同名注册已在官方层 fail-loud，能走到投影的同名注册
        //      必然是跨作用域合法变体：贡献表投影按名共享（引用计数回收）
        const existing = sharedCommandProjections.get(name);
        let off: () => void;
        if (existing) {
          existing.refs += 1;
          off = (): void => {
            existing.refs -= 1;
            if (existing.refs <= 0 && sharedCommandProjections.get(name) === existing) {
              sharedCommandProjections.delete(name);
              existing.dispose();
            }
          };
        } else {
          const dispose = registerCordisCommand({
            pluginId: ownerPluginId,
            slash: name,
            name,
            description,
            body: '',
            invocation: 'handler',
          });
          const entry: SharedCommandProjection = { refs: 1, dispose };
          sharedCommandProjections.set(name, entry);
          off = (): void => {
            entry.refs -= 1;
            if (entry.refs <= 0 && sharedCommandProjections.get(name) === entry) {
              sharedCommandProjections.delete(name);
              entry.dispose();
            }
          };
        }
        // info 官方 disposer 与宿主投影同步回收（调用方拿到链式 disposer）
        return (): void => {
          off();
          if (typeof disposer === 'function') {
            disposer();
          }
        };
      }
      return disposer;
    } catch (error) {
      // info 投影失败不破坏官方注册（UI 面缺失可接受，命令功能不受损）
      aiLogger.warn(
        `[cordis] commands 贡献投影失败: ${error instanceof Error ? error.message : String(error)}`,
      );
      return disposer;
    }
  };
}

/**
 * 安装官方 CommandRuntime 兼容桥（bundle 模式调用；捕获并提供时机由官方行挂载决定）
 *
 * @param ctx 根 Context（监听 internal/service 事件捕获官方实例）
 * @returns 桥卸载函数
 */
export function installOfficialCommandsCompat(ctx: unknown): () => void {
  if (!isRecord(ctx) || typeof ctx.on !== 'function') {
    return () => undefined;
  }
  const on = ctx.on as (
    event: string,
    listener: (name: unknown, value: unknown) => void,
    options?: { global?: boolean },
  ) => unknown;
  const off = on.call(ctx, 'internal/service', (name: unknown, value: unknown) => {
    if (name === 'commands' && value !== undefined) {
      wrapOfficialCommandsService(value as object);
    }
  }, { global: true });
  // info 官方实例可能先于监听注册（启动时序）：立即探测一次
  try {
    const existing = (ctx as unknown as { get?: (name: string) => unknown }).get?.('commands');
    if (existing !== undefined) {
      wrapOfficialCommandsService(existing as object);
    }
  } catch {
    // info 探测失败交事件路径捕获
  }
  return typeof off === 'function' ? (off as () => void) : () => undefined;
}

/** 仅测试用：清空已包装标记（不影响已存在实例） */
export function resetOfficialCommandsCompatForTest(): void {
  wrappedServices = new WeakSet<object>();
  sharedCommandProjections.clear();
}
