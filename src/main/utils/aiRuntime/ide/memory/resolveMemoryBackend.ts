// info 记忆后端选择器：按设置 memory.backend 动态分派（互斥；未知回落 off）
import { createLocalBackend } from './localBackend';
import { createMnemopiBackend } from './mnemopiBackend';
import { createOffBackend } from './offBackend';
import { readMemoryBackendId, readMnemopiScoping } from './memoryGlobalScopeCore';
import type { MemoryBackend } from './memoryBackendTypes';

// info 后端 id 解析同时从本模块导出（既有调用方契约不变）
export { readMemoryBackendId };

// info 解析记忆后端（互斥；每次仅返回一个实现）
export function resolveMemoryBackend(settings: Record<string, unknown> | undefined): MemoryBackend {
  switch (readMemoryBackendId(settings)) {
    case 'local':
      return createLocalBackend();
    case 'mnemopi':
      // info bank 作用域随设置解析（global / per-project / per-project-tagged）
      return createMnemopiBackend({ bankScoping: readMnemopiScoping(settings) });
    default:
      return createOffBackend();
  }
}
