/**
 * 渲染进程扩展注册中心
 * 管理扩展的注册、初始化和钩子执行
 */
import type {
  RendererExtension,
  ChatBeforeSendContext,
  ChatBeforeSendResult,
} from './types';

/* 扩展注册中心类 */
class RendererExtensionRegistry {
  /* 已注册的扩展映射 */
  private extensions = new Map<string, RendererExtension>();

  /* 是否已初始化 */
  private initialized = false;

  /* 注册一个扩展 */
  register(extension: RendererExtension): void {
    if (!extension.id) {
      console.warn('[扩展注册] 扩展缺少 id，跳过注册');
      return;
    }
    if (this.extensions.has(extension.id)) {
      console.warn(`[扩展注册] 扩展 "${extension.id}" 已注册，将被覆盖`);
    }
    this.extensions.set(extension.id, extension);
  }

  /* 注销一个扩展 */
  unregister(extensionId: string): void {
    const ext = this.extensions.get(extensionId);
    if (ext) {
      ext.teardown?.();
      this.extensions.delete(extensionId);
    }
  }

  /* 初始化所有已注册扩展 */
  async initializeAll(): Promise<void> {
    if (this.initialized) return;
    for (const ext of this.extensions.values()) {
      try {
        await ext.setup?.();
      } catch (err) {
        console.error(`[扩展注册] 扩展 "${ext.id}" 初始化失败:`, err);
      }
    }
    this.initialized = true;
  }

  /* 检查是否存在 Chat beforeSend 钩子 */
  hasChatBeforeSendHooks(): boolean {
    for (const ext of this.extensions.values()) {
      if (ext.chat?.beforeSend?.length) return true;
    }
    return false;
  }

  /* 执行所有 Chat beforeSend 钩子（串行、快速失败） */
  async runChatBeforeSend(context: ChatBeforeSendContext): Promise<ChatBeforeSendResult> {
    for (const ext of this.extensions.values()) {
      const hooks = ext.chat?.beforeSend;
      if (!hooks?.length) continue;
      for (const hook of hooks) {
        try {
          const result = await hook(context);
          if (!result.ok) return result;
        } catch (err) {
          return {
            ok: false,
            message: err instanceof Error ? err.message : String(err),
          };
        }
      }
    }
    return { ok: true };
  }

  /* 获取已注册扩展数量 */
  get size(): number {
    return this.extensions.size;
  }

  /* 获取所有已注册扩展 ID */
  get ids(): string[] {
    return Array.from(this.extensions.keys());
  }
}

/* 全局单例 */
export const rendererExtensionRegistry = new RendererExtensionRegistry();
