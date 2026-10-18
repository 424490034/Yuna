// info off 记忆后端：全 no-op（记忆功能关闭；状态恒为 inactive）
import type {
  MemoryBackend,
  MemoryBackendOperationContext,
  MemoryBackendSaveInput,
  MemoryBackendSaveResult,
  MemoryBackendSearchOptions,
  MemoryBackendSearchResult,
  MemoryBackendStatus,
} from './memoryBackendTypes';

// info 构造 off 后端
export function createOffBackend(): MemoryBackend {
  // info 恒定状态
  const status: MemoryBackendStatus = {
    backend: 'off',
    active: false,
    writable: false,
    searchable: false,
  };
  return {
    id: 'off',
    start: () => undefined,
    buildDeveloperInstructions: async () => undefined,
    clear: async () => undefined,
    enqueue: async () => undefined,
    status: async (): Promise<MemoryBackendStatus> => status,
    search: async (
      _context: MemoryBackendOperationContext,
      query: string,
      _options?: MemoryBackendSearchOptions,
    ): Promise<MemoryBackendSearchResult> => ({ backend: 'off', query, count: 0, items: [] }),
    save: async (
      _context: MemoryBackendOperationContext,
      _input: MemoryBackendSaveInput,
    ): Promise<MemoryBackendSaveResult> => ({ backend: 'off', stored: 0, message: 'off 后端不落库' }),
  };
}
