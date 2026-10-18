// info 记忆后端选择器：按设置 memory.backend 动态分派（互斥；未知回落 off）
import { createLocalBackend } from './localBackend';
import { createMnemopiBackend } from './mnemopiBackend';
import { createOffBackend } from './offBackend';
import type { MemoryBackend, MemoryBackendId } from './memoryBackendTypes';

// info 读取设置中的后端 id（兼容 flat key 与 memory 嵌套；未知回落 off）
export function readMemoryBackendId(settings: Record<string, unknown> | undefined): MemoryBackendId {
  const flat = settings?.['memory.backend'];
  const nested = (settings?.memory as { backend?: unknown } | undefined)?.backend;
  const raw = typeof flat === 'string' ? flat : typeof nested === 'string' ? nested : '';
  if (raw === 'local' || raw === 'mnemopi' || raw === 'off') {
    return raw;
  }
  return 'off';
}

// info 解析记忆后端（互斥；每次仅返回一个实现）
export function resolveMemoryBackend(settings: Record<string, unknown> | undefined): MemoryBackend {
  switch (readMemoryBackendId(settings)) {
    case 'local':
      return createLocalBackend();
    case 'mnemopi':
      return createMnemopiBackend();
    default:
      return createOffBackend();
  }
}
