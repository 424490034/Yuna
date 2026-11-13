// info 作用域设置存储：可写三层内存快照 + 就近解析 + 变更订阅
import { isValidSettingValue, resolveScopedSettingValue } from './scopedSettingsResolveCore';
import { normalizeScopePath } from './settingsScopeMatchCore';
import type {
  ResolvedScopedSetting,
  SettingsFileLayers,
  SettingsPathScope,
  SettingsWarnSink,
} from './settingsScopeTypes';
import type { SettingHandle } from './settingsRegistryCore';

// info 可写层标识
export type ScopedSettingsWriteLayer = 'user' | 'project' | 'path';

// info 写入输入
export interface SetScopedSettingInput {
  // info 设置句柄
  readonly handle: SettingHandle;
  // info 新值
  readonly value: unknown;
  // info 目标层
  readonly layer: ScopedSettingsWriteLayer;
  // info 路径作用域命中路径（layer=path 时必填）
  readonly paths?: readonly string[];
}

// info 解析输入
export interface ResolveStoredSettingInput {
  // info 设置句柄
  readonly handle: SettingHandle;
  // info 工作目录
  readonly cwd: string;
}

// info 存储构造选项
export interface ScopedSettingsStoreOptions {
  // info 初始层快照
  readonly initial?: SettingsFileLayers;
  // info 平台（缺省取进程平台）
  readonly platform?: NodeJS.Platform;
  // info 告警接收器
  readonly warn?: SettingsWarnSink;
}

// info 作用域设置存储
export interface ScopedSettingsStore {
  // info 就近解析单项设置
  resolve(input: ResolveStoredSettingInput): ResolvedScopedSetting;
  // info 当前层快照（克隆）
  getLayers(): SettingsFileLayers;
  // info 写入指定层（非法值抛错且不改变层）
  set(input: SetScopedSettingInput): void;
  // info 整体替换快照（热重载提交）
  applySnapshot(layers: SettingsFileLayers): void;
  // info 订阅层变更
  subscribe(listener: (layers: SettingsFileLayers) => void): () => void;
  // info 当前版本号
  revision(): number;
}

// info 克隆层快照（避免外部改写内部状态）
function cloneLayers(layers: SettingsFileLayers): SettingsFileLayers {
  return {
    user: { ...layers.user },
    project: { ...layers.project },
    scopes: layers.scopes.map((scope) => ({ paths: [...scope.paths], values: { ...scope.values } })),
  };
}

// info 路径列表归一为比较键
function scopeKey(paths: readonly string[], platform: NodeJS.Platform): string {
  return paths
    .map((item) => normalizeScopePath(item, platform))
    .sort()
    .join('\u0000');
}

// info 创建作用域设置存储
export function createScopedSettingsStore(options: ScopedSettingsStoreOptions = {}): ScopedSettingsStore {
  const platform = options.platform ?? process.platform;
  let layers = cloneLayers(options.initial ?? { user: {}, project: {}, scopes: [] });
  let revisionValue = 0;
  const listeners = new Set<(layers: SettingsFileLayers) => void>();

  // info 提交变更并通知订阅者
  function commit(next: SettingsFileLayers): void {
    layers = next;
    revisionValue += 1;
    for (const listener of [...listeners]) {
      listener(cloneLayers(layers));
    }
  }

  // info 更新路径作用域：同路径列表合并，否则新增
  function writePathScope(handle: SettingHandle, value: unknown, paths: readonly string[]): SettingsPathScope[] {
    if (paths.length === 0) {
      throw new Error('路径作用域写入必须提供 paths');
    }
    const key = scopeKey(paths, platform);
    let found = false;
    const scopes = layers.scopes.map((scope) => {
      if (scopeKey(scope.paths, platform) !== key) {
        return scope;
      }
      found = true;
      return { paths: [...scope.paths], values: { ...scope.values, [handle.id]: value } };
    });
    if (!found) {
      scopes.push({ paths: [...paths], values: { [handle.id]: value } });
    }
    return scopes;
  }

  return {
    resolve(input) {
      return resolveScopedSettingValue({
        handle: input.handle,
        cwd: input.cwd,
        platform,
        layers,
        warn: options.warn,
      });
    },
    getLayers() {
      return cloneLayers(layers);
    },
    set(input) {
      if (!isValidSettingValue(input.handle, input.value)) {
        throw new Error(`设置值非法：${input.handle.id}（类型 ${input.handle.type}）`);
      }
      const project = { ...layers.project };
      const user = { ...layers.user };
      if (input.layer === 'user') {
        user[input.handle.id] = input.value;
        commit({ user, project, scopes: layers.scopes.map((scope) => ({ paths: scope.paths, values: scope.values })) });
        return;
      }
      if (input.layer === 'project') {
        project[input.handle.id] = input.value;
        commit({ user, project, scopes: layers.scopes.map((scope) => ({ paths: scope.paths, values: scope.values })) });
        return;
      }
      commit({ user, project, scopes: writePathScope(input.handle, input.value, input.paths ?? []) });
    },
    applySnapshot(next) {
      commit(cloneLayers(next));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    revision() {
      return revisionValue;
    },
  };
}
