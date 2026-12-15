/**
 * sharedPluginState — 插件/ cordis 运行时模块级单例的跨 chunk 共享容器。
 *
 * 主进程产物按 chunk 切分，同一源码模块可能被复制进多个 chunk；模块级 Map/Set/let
 * 会各自独立，导致同一进程出现多份激活表、多份 cordis 根 Context、多份 webServer
 * origin/路由表（表现为插件被周期性重复激活、插件 HTTP 路由间歇 404）。
 *
 * 对齐官方 dsh 单进程单运行时语义：不可变配置与纯函数保持普通模块导出，可变运行时
 * 状态统一挂到 globalThis 的同一容器，保证跨 chunk 唯一。
 */

/** 全局共享容器键 */
const SHARED_STATE_GLOBAL_KEY = '__yuna_plugin_runtime_shared_state__';

type SharedStateContainer = Record<string, unknown>;

/** 取得全局共享容器（惰性创建） */
function getSharedContainer(): SharedStateContainer {
  const holder = globalThis as unknown as Record<string, SharedStateContainer | undefined>;
  if (!holder[SHARED_STATE_GLOBAL_KEY]) {
    holder[SHARED_STATE_GLOBAL_KEY] = {};
  }
  return holder[SHARED_STATE_GLOBAL_KEY]!;
}

/**
 * 读取（或惰性创建）一个跨 chunk 共享的状态槽位。
 *
 * @param slot 槽位名（模块内唯一即可，建议加模块前缀避免冲突）
 * @param init 首次创建工厂
 * @returns 共享状态引用
 */
export function getSharedPluginState<T>(slot: string, init: () => T): T {
  const container = getSharedContainer();
  if (!(slot in container)) {
    container[slot] = init();
  }
  return container[slot] as T;
}
