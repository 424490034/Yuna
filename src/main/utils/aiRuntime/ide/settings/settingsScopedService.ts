// info 作用域设置主进程服务：按工作区装配热重载、内存快照与分层写入
import * as fsSync from 'node:fs';
import * as path from 'node:path';

import { createSettingsWarnSink } from './scopedSettingsResolveCore';
import { createSettingsHotReloadCore, type SettingsHotReload } from './settingsHotReloadCore';
import { readScopedSettingsLayers, writePathScopedSettingToDisk, writeProjectSettingToDisk } from './settingsScopedBackend';
import { createScopedSettingsStore, type ScopedSettingsStore, type ScopedSettingsWriteLayer } from './settingsScopedStoreCore';
import { prepareScopedSettingValue } from './settingsScopedValueAdapter';
import type { ResolvedScopedSetting, SettingsFileLayers } from './settingsScopeTypes';
import type { SettingHandle } from './settingsRegistryCore';
import { persistGlobalSetting, readGlobalSettingsLayer } from './settingsStoreBackend';

// info 单工作区运行态
interface ScopedRuntime {
  // info 工作区根目录
  readonly workspaceRoot: string;
  // info 内存快照存储
  readonly store: ScopedSettingsStore;
  // info 热重载核心
  readonly hot: SettingsHotReload;
  // info 首次加载完成信号
  readonly ready: Promise<void>;
  // info 当前目录监听器
  watcher: fsSync.FSWatcher | null;
}

// info 工作区根目录 → 运行态
const runtimes = new Map<string, ScopedRuntime>();

// info 解析请求
export interface ResolveScopedSettingEffectInput {
  // info 设置句柄
  readonly handle: SettingHandle;
  // info 工作区根目录
  readonly workspaceRoot: string;
  // info 匹配工作目录（缺省取工作区根目录）
  readonly cwd?: string;
}

// info 写入请求
export interface WriteScopedSettingInput {
  // info 设置句柄
  readonly handle: SettingHandle;
  // info 新值
  readonly value: unknown;
  // info 工作区根目录
  readonly workspaceRoot: string;
  // info 目标层
  readonly layer: ScopedSettingsWriteLayer;
  // info 路径作用域命中路径
  readonly paths?: readonly string[];
}

// info 读取用户层（electron-store 内存快照）
function readUserLayer(): Record<string, unknown> {
  return Object.fromEntries(readGlobalSettingsLayer());
}

// info 监听项目设置目录；目标暂不存在时静默等待后续写入再装配
function armWatcher(runtime: ScopedRuntime): void {
  if (runtime.watcher) {
    return;
  }
  const dir = path.join(runtime.workspaceRoot, '.yuna');
  try {
    const watcher = fsSync.watch(dir, { persistent: false }, (_event, filename) => {
      if (!filename || filename.toString() === 'settings.json') {
        runtime.hot.notifyChanged();
      }
    });
    watcher.on('error', () => {
      watcher.close();
      if (runtime.watcher === watcher) {
        runtime.watcher = null;
      }
    });
    runtime.watcher = watcher;
  } catch {
    runtime.watcher = null;
  }
}

// info 装配单工作区运行态
function createRuntime(workspaceRoot: string): ScopedRuntime {
  const warnSink = createSettingsWarnSink();
  const store = createScopedSettingsStore({
    platform: process.platform,
    workspaceRoot,
    warn: warnSink,
  });
  const hot = createSettingsHotReloadCore({
    load: () =>
      readScopedSettingsLayers({
        workspaceRoot,
        platform: process.platform,
        readUserLayer,
        warn: (message) => warnSink.warn(message),
      }),
    onError: (error) =>
      warnSink.warn(`项目设置热重载失败：${error instanceof Error ? error.message : String(error)}`),
  });
  hot.subscribe((snapshot) => store.applySnapshot(snapshot.layers));
  const runtime: ScopedRuntime = {
    workspaceRoot,
    store,
    hot,
    ready: hot.reloadNow().then(() => undefined),
    watcher: null,
  };
  armWatcher(runtime);
  return runtime;
}

// info 取或创建指定工作区运行态
export function ensureSettingsScopedRuntime(workspaceRoot: string): ScopedRuntime {
  const normalizedRoot = path.resolve(workspaceRoot);
  let runtime = runtimes.get(normalizedRoot);
  if (!runtime) {
    runtime = createRuntime(normalizedRoot);
    runtimes.set(normalizedRoot, runtime);
  }
  return runtime;
}

// info 读取指定工作区的分层快照（首调用等待首次加载，后续只读内存）
export async function readScopedSettingsLayersReady(workspaceRoot: string): Promise<SettingsFileLayers> {
  const runtime = ensureSettingsScopedRuntime(workspaceRoot);
  await runtime.ready;
  return runtime.store.getLayers();
}

// info 解析指定工作区下的设置生效值（首调用等待首次加载，后续只读内存）
export async function resolveScopedSettingEffect(
  input: ResolveScopedSettingEffectInput,
): Promise<ResolvedScopedSetting> {
  try {
    const runtime = ensureSettingsScopedRuntime(input.workspaceRoot);
    await runtime.ready;
    return await runtime.store.resolve({
      handle: input.handle,
      cwd: input.cwd ?? runtime.workspaceRoot,
    });
  } catch {
    return { matched: false, value: input.handle.default, provenance: 'default' };
  }
}

// info 写入指定层：用户层落 electron-store，项目层与路径作用域落项目文件
export async function writeScopedSetting(input: WriteScopedSettingInput): Promise<void> {
  const prepared = prepareScopedSettingValue(input.handle, input.value);
  if (!prepared.ok) {
    throw new Error(`设置值非法：${input.handle.id}（${prepared.error.message}）`);
  }
  const value = prepared.value;
  if (input.layer === 'path' && (input.paths?.length ?? 0) === 0) {
    throw new Error('路径作用域写入必须提供 paths');
  }
  const runtime = ensureSettingsScopedRuntime(input.workspaceRoot);
  if (input.layer === 'user') {
    persistGlobalSetting(input.handle, value);
    runtime.store.set({ handle: input.handle, value: input.value, layer: 'user' });
    return;
  }
  if (input.layer === 'project') {
    await writeProjectSettingToDisk({
      workspaceRoot: runtime.workspaceRoot,
      handle: input.handle,
      value,
    });
  } else {
    await writePathScopedSettingToDisk({
      workspaceRoot: runtime.workspaceRoot,
      handle: input.handle,
      value,
      paths: input.paths ?? [],
    });
  }
  armWatcher(runtime);
  await runtime.hot.reloadNow();
}

// info 读取内存层快照（不触盘；未装配工作区返回 undefined）
export function getScopedSettingsSnapshot(workspaceRoot: string): SettingsFileLayers | undefined {
  return runtimes.get(path.resolve(workspaceRoot))?.store.getLayers();
}

// info 释放单个工作区运行态：关闭 watcher 并丢弃内存快照
export function disposeSettingsScopedRuntime(workspaceRoot: string): void {
  const key = path.resolve(workspaceRoot);
  const runtime = runtimes.get(key);
  if (!runtime) {
    return;
  }
  runtime.watcher?.close();
  runtime.hot.dispose();
  runtimes.delete(key);
}

// info 释放全部工作区运行态（进程退出）
export function disposeAllSettingsScopedRuntimes(): void {
  for (const runtime of runtimes.values()) {
    runtime.watcher?.close();
    runtime.hot.dispose();
  }
  runtimes.clear();
}

// info 释放全部运行态（测试用）
export function disposeSettingsScopedRuntimesForTests(): void {
  disposeAllSettingsScopedRuntimes();
}
