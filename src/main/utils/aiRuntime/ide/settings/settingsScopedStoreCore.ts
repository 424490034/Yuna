// info 作用域设置存储：可写三层内存快照 + 归一化校验 + 就近解析 + 变更订阅
import { resolveScopedSettingValue } from './scopedSettingsResolveCore';
import { resolveScopePath, scopePathsKey } from './settingsScopedFileCore';
import { prepareScopedSettingValue, type ScopedCommandResolver } from './settingsScopedValueAdapter';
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
  // info 工作区根目录（相对作用域路径以此为基准）
  readonly workspaceRoot?: string;
  // info 告警接收器
  readonly warn?: SettingsWarnSink;
  // info 命令值解析器
  readonly resolveCommand?: ScopedCommandResolver;
}

// info 作用域设置存储
export interface ScopedSettingsStore {
  // info 就近解析单项设置
  resolve(input: ResolveStoredSettingInput): Promise<ResolvedScopedSetting>;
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
    scopes: layers.scopes.map((scope) => ({
      paths: [...scope.paths],
      ...(scope.rawPaths ? { rawPaths: [...scope.rawPaths] } : {}),
      values: { ...scope.values },
    })),
  };
}

// info 创建作用域设置存储
export function createScopedSettingsStore(options: ScopedSettingsStoreOptions = {}): ScopedSettingsStore {
  const platform = options.platform ?? process.platform;
  const workspaceRoot = options.workspaceRoot ?? process.cwd();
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
    const rawPaths = [...paths];
    const resolvedPaths = rawPaths.map((item) =>
      resolveScopePath({ value: item, workspaceRoot, platform }),
    );
    const key = scopePathsKey(resolvedPaths, platform);
    let merged: SettingsPathScope | undefined;
    const scopes: SettingsPathScope[] = [];
    for (const scope of layers.scopes) {
      if (scopePathsKey(scope.paths, platform) !== key) {
        scopes.push(scope);
        continue;
      }
      merged = merged
        ? {
            paths: merged.paths,
            ...(merged.rawPaths ? { rawPaths: merged.rawPaths } : {}),
            values: { ...merged.values, ...scope.values },
          }
        : cloneScope(scope);
    }
    if (merged) {
      scopes.push({ ...merged, values: { ...merged.values, [handle.id]: value } });
    } else {
      scopes.push({ paths: resolvedPaths, rawPaths, values: { [handle.id]: value } });
    }
    return scopes;
  }

  return {
    async resolve(input) {
      return await resolveScopedSettingValue({
        handle: input.handle,
        cwd: input.cwd,
        platform,
        layers,
        warn: options.warn,
        resolveCommand: options.resolveCommand,
      });
    },
    getLayers() {
      return cloneLayers(layers);
    },
    set(input) {
      const prepared = prepareScopedSettingValue(input.handle, input.value);
      if (!prepared.ok) {
        throw new Error(`设置值非法：${input.handle.id}（${prepared.error.message}）`);
      }
      const value = prepared.value;
      const project = { ...layers.project };
      const user = { ...layers.user };
      if (input.layer === 'user') {
        user[input.handle.id] = value;
        commit({ user, project, scopes: layers.scopes.map((scope) => cloneScope(scope)) });
        return;
      }
      if (input.layer === 'project') {
        project[input.handle.id] = value;
        commit({ user, project, scopes: layers.scopes.map((scope) => cloneScope(scope)) });
        return;
      }
      commit({ user, project, scopes: writePathScope(input.handle, value, input.paths ?? []) });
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

// info 克隆单条作用域（保留原始路径写法）
function cloneScope(scope: SettingsPathScope): SettingsPathScope {
  return {
    paths: [...scope.paths],
    ...(scope.rawPaths ? { rawPaths: [...scope.rawPaths] } : {}),
    values: { ...scope.values },
  };
}
