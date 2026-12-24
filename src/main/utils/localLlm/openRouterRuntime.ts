/**
 * 主进程共享的 OpenRouter 服务实例（供各模式按 openrouter/<slug> 模型 id 调用云模型）。
 */
import path from 'node:path';
import { safeStorage } from 'electron';
import { OpenRouterService } from './openRouterService';

// 单例
let singleton: OpenRouterService | null = null;

// 取得（或创建）OpenRouter 服务；服务没有配置路径时返回 null（测试中的假服务）
export function getOpenRouterRuntime(service: {
  getConfigFilePath?: () => string;
}): OpenRouterService | null {
  if (typeof service.getConfigFilePath !== 'function') return null;
  if (!singleton) {
    singleton = new OpenRouterService({
      dir: path.join(path.dirname(service.getConfigFilePath()), 'openrouter'),
      safeStorage,
    });
  }
  return singleton;
}

// 重置单例（测试用）
export function resetOpenRouterRuntime(): void {
  singleton = null;
}
