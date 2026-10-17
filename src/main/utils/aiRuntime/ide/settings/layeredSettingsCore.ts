// info 设置层标识（优先级由高到低：env → runtime → overlay → project → global → default）
import type { SettingHandle } from './settingsRegistryCore';

// info 设置层标识
export type SettingLayer = 'env' | 'runtime' | 'overlay' | 'project' | 'global' | 'default';

// info 持久层（可写入的层）
export type PersistSettingLayer = 'runtime' | 'overlay' | 'project' | 'global';

// info 分层读取器构造选项
export interface LayeredSettingsOptions {
  // info env 读取（返回原始文本；undefined 表示未设置）
  readEnv?: (handle: SettingHandle) => string | undefined;
  // info 全局层初始快照（磁盘真源水合；键为点分 id）
  initialGlobal?: ReadonlyMap<string, unknown>;
  // info 全局层写入回调（set(…, 'global') 时持久化到磁盘真源）
  persistGlobal?: (id: string, value: unknown) => void;
}

// info 分层读取器
export interface LayeredSettings {
  // info 有效值（env 优先，其次分层）
  get(handle: SettingHandle): unknown;
  // info 忽略 env 的分层值
  layered(handle: SettingHandle): unknown;
  // info 来源层判定
  provenance(handle: SettingHandle): SettingLayer;
  // info 写入指定持久层
  set(handle: SettingHandle, value: unknown, layer: PersistSettingLayer): void;
  // info 运行时 override（不落盘）
  override(handle: SettingHandle, value: unknown): void;
  // info 移除全部层
  unset(handle: SettingHandle): void;
  // info 移除运行时 override
  clearOverride(handle: SettingHandle): void;
  // info 分层快照（测试/导出）
  getLayerSnapshot(): Record<string, Record<string, unknown>>;
}

// info 持久层优先级顺序（高在前）
const LAYER_ORDER: readonly PersistSettingLayer[] = ['runtime', 'overlay', 'project', 'global'];

// info 创建分层读取器
export function createLayeredSettings(options: LayeredSettingsOptions = {}): LayeredSettings {
  // info 各层存储：layer → (id → 值)
  const layers = new Map<PersistSettingLayer, Map<string, unknown>>();
  for (const layer of LAYER_ORDER) {
    layers.set(layer, new Map());
  }
  // info 全局层水合（磁盘真源 → global 桶）
  if (options.initialGlobal) {
    const globalBucket = layers.get('global');
    for (const [id, value] of options.initialGlobal) {
      globalBucket?.set(id, value);
    }
  }

  // info 读取指定层是否命中
  function readLayer(layer: PersistSettingLayer, handle: SettingHandle): { hit: boolean; value?: unknown } {
    const bucket = layers.get(layer);
    if (bucket?.has(handle.id)) {
      return { hit: true, value: bucket.get(handle.id) };
    }
    return { hit: false };
  }

  // info 忽略 env 的分层取值
  function layered(handle: SettingHandle): unknown {
    for (const layer of LAYER_ORDER) {
      const found = readLayer(layer, handle);
      if (found.hit) {
        return found.value;
      }
    }
    return handle.default;
  }

  return {
    get(handle) {
      const envText = options.readEnv?.(handle);
      if (envText !== undefined) {
        return handle.parse(envText);
      }
      return layered(handle);
    },
    layered,
    provenance(handle) {
      if (options.readEnv?.(handle) !== undefined) {
        return 'env';
      }
      for (const layer of LAYER_ORDER) {
        if (readLayer(layer, handle).hit) {
          return layer;
        }
      }
      return 'default';
    },
    set(handle, value, layer) {
      layers.get(layer)?.set(handle.id, value);
      // info 全局层写入同步持久化到磁盘真源
      if (layer === 'global') {
        options.persistGlobal?.(handle.id, value);
      }
    },
    override(handle, value) {
      layers.get('runtime')?.set(handle.id, value);
    },
    unset(handle) {
      for (const bucket of layers.values()) {
        bucket.delete(handle.id);
      }
    },
    clearOverride(handle) {
      layers.get('runtime')?.delete(handle.id);
    },
    getLayerSnapshot() {
      const snapshot: Record<string, Record<string, unknown>> = {};
      for (const [layer, bucket] of layers) {
        snapshot[layer] = Object.fromEntries(bucket);
      }
      return snapshot;
    },
  };
}
