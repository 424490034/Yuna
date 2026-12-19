/**
 * cordisSkillsHostBridge — 官方 SkillRegistry 与宿主技能贡献表的兼容桥。
 *
 * 职责：
 *   1. 捕获官方 SkillRegistry 实例并包装其 register：保留官方作用域分层
 *      注册语义，同时把插件作用域内的运行时技能投影进宿主技能贡献表
 *   2. list / snapshot / get / registerProvider 保留官方实现，保证 preset
 *      子行（skill-filesystem / tool-skill）消费官方 SkillRegistry 契约
 *
 * 约束：仅包装 register；投影仅在插件 ALS 作用域内发生（getScopedPluginId 命中），
 * 官方 disposer 与宿主投影同步回收；跨作用域同名技能按名共享投影引用计数回收。
 */
import { aiLogger } from '../../../../../logger';
import { registerCordisSkill } from '../cordisContributionRegistry';
import { getScopedPluginId } from './cordisServiceHost';

/** 已包装的官方服务实例（防止重复包装） */
let wrappedServices = new WeakSet<object>();

/** 同名技能的共享投影条目（跨作用域合法变体共用一条贡献表投影，引用计数回收） */
interface SharedSkillProjection {
  /** 引用计数（含首个注册者） */
  refs: number;
  /** 贡献表投影撤销函数 */
  dispose: () => void;
}

/** 共享投影表（技能名 → 投影条目） */
const sharedSkillProjections = new Map<string, SharedSkillProjection>();

/** 官方 SkillRegistry 最小面（register） */
interface OfficialSkillRegistryLike {
  /** 运行时技能注册（官方校验 + ScopedLayers effect） */
  register: (skill: unknown) => unknown;
}

/**
 * 判定值为普通对象
 *
 * @param value 待判定值
 * @returns 是否为非空对象
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

/**
 * 包装官方 SkillRegistry 的 register：官方注册 + 宿主贡献表投影
 *
 * 归属判定用 ALS（getScopedPluginId）：官方 register 的调用发生在插件 apply
 * 的 fiber 内，宿主运行时在该链路维护插件作用域；无作用域的注册（官方根面行/
 * preset 行）不投影（宿主贡献表只呈现插件技能）。
 *
 * @param service 官方 SkillRegistry 实例
 */
function wrapOfficialSkillsService(service: object): void {
  if (wrappedServices.has(service)) {
    return;
  }
  const candidate = service as OfficialSkillRegistryLike;
  if (typeof candidate.register !== 'function') {
    return;
  }
  wrappedServices.add(service);
  const original = candidate.register as (this: unknown, skill: unknown) => unknown;
  // info 必须透传动态 this：cordis traceable 代理以调用方上下文遮蔽服务方法的
  //      this.ctx（ScopedLayers 据此落层）；bind 固定根实例会让所有注册落到全局层
  candidate.register = function (this: unknown, skill: unknown): unknown {
    // info 先过官方校验与注册（校验失败时不投影）
    const disposer = original.call(this, skill);
    try {
      const record = isRecord(skill) ? skill : {};
      const rawName = typeof record['name'] === 'string' ? record['name'].trim() : '';
      if (!rawName) {
        return disposer;
      }
      const ownerPluginId = getScopedPluginId();
      if (!ownerPluginId) {
        return disposer;
      }
      const description = typeof record['description'] === 'string' ? record['description'] : '';
      const content = typeof record['content'] === 'string' ? record['content'] : '';
      const title = typeof record['title'] === 'string' && record['title'].trim() ? record['title'] : rawName;
      // info 官方同作用域同名注册已在官方层告警/拒绝，能走到投影的同名注册
      //      必然是跨作用域合法变体：贡献表投影按名共享（引用计数回收）
      const existing = sharedSkillProjections.get(rawName);
      let off: () => void;
      if (existing) {
        existing.refs += 1;
        off = (): void => {
          existing.refs -= 1;
          if (existing.refs <= 0 && sharedSkillProjections.get(rawName) === existing) {
            sharedSkillProjections.delete(rawName);
            existing.dispose();
          }
        };
      } else {
        const dispose = registerCordisSkill({
          pluginId: ownerPluginId,
          slug: rawName,
          name: title,
          description,
          content,
        });
        const entry: SharedSkillProjection = { refs: 1, dispose };
        sharedSkillProjections.set(rawName, entry);
        off = (): void => {
          entry.refs -= 1;
          if (entry.refs <= 0 && sharedSkillProjections.get(rawName) === entry) {
            sharedSkillProjections.delete(rawName);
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
    } catch (error) {
      // info 投影失败不破坏官方注册（UI 面缺失可接受，技能能力不受损）
      aiLogger.warn(
        `[cordis] skills 贡献投影失败: ${error instanceof Error ? error.message : String(error)}`,
      );
      return disposer;
    }
  };
}

/**
 * 安装官方 SkillRegistry 兼容桥（bundle 模式调用；捕获并提供时机由官方行挂载决定）
 *
 * @param ctx 根 Context（监听 internal/service 事件捕获官方实例）
 * @returns 桥卸载函数
 */
export function installOfficialSkillsCompat(ctx: unknown): () => void {
  if (!isRecord(ctx) || typeof ctx.on !== 'function') {
    return () => undefined;
  }
  const on = ctx.on as (
    event: string,
    listener: (name: unknown, value: unknown) => void,
    options?: { global?: boolean },
  ) => unknown;
  const off = on.call(ctx, 'internal/service', (name: unknown, value: unknown) => {
    if (name === 'skills' && value !== undefined) {
      wrapOfficialSkillsService(value as object);
    }
  }, { global: true });
  // info 官方实例可能先于监听注册（启动时序）：立即探测一次
  try {
    const existing = (ctx as unknown as { get?: (name: string) => unknown }).get?.('skills');
    if (existing !== undefined) {
      wrapOfficialSkillsService(existing as object);
    }
  } catch {
    // info 探测失败交事件路径捕获
  }
  return typeof off === 'function' ? (off as () => void) : () => undefined;
}

/** 仅测试用：清空已包装标记与共享投影表（不影响已存在实例） */
export function resetOfficialSkillsCompatForTest(): void {
  wrappedServices = new WeakSet<object>();
  sharedSkillProjections.clear();
}
