/**
 * sessionPinStore — 会话置顶持久化存储进程级单例。
 * 复用全局对象，避免多 chunk 各自 new 出互不可见的实例。
 */
import Store from 'electron-store';

/** globalThis 挂载键（进程内唯一实例） */
export const IDE_SESSION_PINS_GLOBAL_KEY = '__yuna_ide_session_pins_store__';

/** globalThis 容器形状 */
interface SessionPinGlobalContainer {
  [IDE_SESSION_PINS_GLOBAL_KEY]?: Store<Record<string, unknown>>;
}

/** 获取会话置顶存储实例（落盘文件名 ide-yuna-session-pins） */
export function getIdeSessionPinStore(): Store<Record<string, unknown>> {
  const container = globalThis as unknown as SessionPinGlobalContainer;
  if (!container[IDE_SESSION_PINS_GLOBAL_KEY]) {
    container[IDE_SESSION_PINS_GLOBAL_KEY] = new Store<Record<string, unknown>>({
      name: 'ide-yuna-session-pins',
    });
  }
  return container[IDE_SESSION_PINS_GLOBAL_KEY] as Store<Record<string, unknown>>;
}
