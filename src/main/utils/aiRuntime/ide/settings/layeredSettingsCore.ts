// info 设置层标识（优先级由高到低：env → runtime → overlay → project → global → default）
import type { SettingHandle } from './settingsRegistryCore';
import {
  prepareSettingValue,
  readSettingEnvValue,
  settingEnvYieldsToConfigured,
} from './settingsValueGuardCore';
import { isCommandSettingValue } from './settingsCommandSpecCore';
import { invalidateSettingCommandValue, resolveSettingCommandValue } from './settingsCommandValueCore';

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
  // info 命令值解析器（!cmd 前缀；缺省用主进程内置解析器）
  resolveCommandValue?: (value: string) => Promise<string | undefined>;
}

// info 分层读取器
export interface LayeredSettings {
  // info 有效值（env 优先，其次分层）
  get(handle: SettingHandle): unknown;
  // info 有效值（字符串 !cmd 命令值解析；失败回退默认值）
  resolve(handle: SettingHandle): Promise<unknown>;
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

  // info 分层是否被任一持久层或 override 配置（默认值不算配置）
  function hasConfiguredLayer(handle: SettingHandle): boolean {
    return LAYER_ORDER.some((layer) => readLayer(layer, handle).hit);
  }

  // info 环境变量命中（调用方注入的 readEnv 优先，其次设置项 env 声明）
  function envHit(handle: SettingHandle): { hit: boolean; value?: unknown } {
    if (options.readEnv) {
      const text = options.readEnv(handle);
      if (text === undefined) {
        return { hit: false };
      }
      try {
        return { hit: true, value: handle.parse(text) };
      } catch {
        return { hit: false };
      }
    }
    return readSettingEnvValue(handle.definition);
  }

  // info 环境变量是否实际生效（fallback 声明让位于已配置的持久层）
  function envEffective(handle: SettingHandle): { hit: boolean; value?: unknown } {
    const env = envHit(handle);
    if (!env.hit) {
      return env;
    }
    if (
      hasConfiguredLayer(handle) &&
      settingEnvYieldsToConfigured(handle.definition, layered(handle))
    ) {
      return { hit: false };
    }
    return env;
  }

  // info 有效值（env 优先，其余走分层）
  function effective(handle: SettingHandle): unknown {
    const env = envEffective(handle);
    return env.hit ? env.value : layered(handle);
  }

  // info 命令值解析器（缺省内置）
  const resolveCommandValue = options.resolveCommandValue ?? resolveSettingCommandValue;

  // info 字符串命令值失效（写入/移除后强制下次重新解析）
  function invalidateCommand(raw: unknown): void {
    if (typeof raw === 'string') {
      invalidateSettingCommandValue(raw);
    }
  }

  return {
    get: effective,
    async resolve(handle) {
      // info 凭证不执行命令值，也不返回原文：统一返回默认值（调用点护栏之外的纵深防御）
      if (handle.isCredential) {
        return handle.default;
      }
      const raw = effective(handle);
      if (handle.type !== 'string' || !isCommandSettingValue(raw)) {
        return raw;
      }
      const resolved = await resolveCommandValue(raw);
      return resolved ?? handle.default;
    },
    layered,
    provenance(handle) {
      if (envEffective(handle).hit) {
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
      // info 写入前统一归一化 + 校验（非法值抛出可读错误，不落层）
      const prepared = prepareSettingValue(handle.definition, value);
      const previous = layered(handle);
      // info 全局层先落盘成功再更新内存层（落盘失败不产生半写状态）
      if (layer === 'global') {
        options.persistGlobal?.(handle.id, prepared);
      }
      layers.get(layer)?.set(handle.id, prepared);
      invalidateCommand(previous);
      invalidateCommand(prepared);
    },
    override(handle, value) {
      // info 运行时 override 与持久写入采用同一套归一化 + 校验
      const prepared = prepareSettingValue(handle.definition, value);
      const previous = layers.get('runtime')?.get(handle.id);
      layers.get('runtime')?.set(handle.id, prepared);
      invalidateCommand(previous);
      invalidateCommand(prepared);
    },
    unset(handle) {
      const previous = layered(handle);
      for (const bucket of layers.values()) {
        bucket.delete(handle.id);
      }
      invalidateCommand(previous);
    },
    clearOverride(handle) {
      const previous = layers.get('runtime')?.get(handle.id);
      layers.get('runtime')?.delete(handle.id);
      invalidateCommand(previous);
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
