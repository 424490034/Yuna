import type {
  EvalToolHandler,
  EvalToolHandlerDefinition,
  EvalToolRegistry,
  EvalToolRegistryEntry,
} from './evalToolBridgeTypes';

// 归一化注册表为 Map
export function toRegistryMap(registry: EvalToolRegistry): Map<string, EvalToolRegistryEntry> {
  const candidate = registry as ReadonlyMap<string, EvalToolRegistryEntry>;
  if (typeof candidate.get === 'function' && typeof candidate.entries === 'function') {
    return new Map(candidate);
  }
  return new Map(Object.entries(registry as Record<string, EvalToolRegistryEntry>));
}

// 判断注册项是否为处理定义
export function isHandlerDefinition(
  entry: EvalToolRegistryEntry,
): entry is EvalToolHandlerDefinition {
  return typeof entry === 'object' && entry !== null && 'run' in entry;
}

// 提取处理函数
export function resolveHandler(entry: EvalToolRegistryEntry): EvalToolHandler {
  return isHandlerDefinition(entry) ? entry.run : entry;
}

// 判断参数是否为普通对象
export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 提取错误文本
export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
