/**
 * getAllLspServers — 插件 LSP 四层合并
 *
 * 合并顺序（后者覆盖前者）：
 *   1. builtin（typescript-language-server 探测）
 *   2. 用户插件目录（yuna-plugins 根）
 *   3. settings.lsp.servers（迁移兼容层；本项目暂无该设置源，传 undefined 即空）
 *   4. 工作区插件目录（<workspace>/.yuna/plugins）
 */
import path from 'node:path';
import { app } from 'electron';
import type { ScopedLspServerConfig } from './pluginLspTypes';
import { getBuiltinTypescriptScopedServers } from './bundledTypescriptLsp';
import { getBuiltinNativeScopedServers } from './bundledNativeLsp';
import { applyNativeTypescriptSelection } from './typescriptNativeProbe';
import { discoverPluginSubdirs, loadScopedServersForPluginDir, scopedServersFromSettingsLsp, type LegacySettingsLspServer } from './loadPluginLspConfig';
import { getUserPluginsRoot } from './PluginManagerService';
import { mergeDownloadedLspServers } from '../lsp/installedLspServers';

/** 合并入参（对象入参规范） */
export interface GetAllLspServersOptions {
  /** 工作区根（无工作区传空串） */
  workspaceRoot: string;
  /** 应用根路径（builtin 探测基准） */
  appPath: string;
  /** 用户插件根（yuna-plugins） */
  userPluginsRoot: string;
  /** settings.lsp.servers 迁移输入（可选兼容层） */
  settingsLspServers?: LegacySettingsLspServer[];
}

/** 合并单层 LSP 配置（同层同名先到先得，跨层后者覆盖前者） */
function mergeLspLayer(
  target: Record<string, ScopedLspServerConfig>,
  layer: Record<string, ScopedLspServerConfig>,
): void {
  const seen = new Set<string>();
  for (const [name, config] of Object.entries(layer)) {
    if (seen.has(name)) {
      continue;
    }
    seen.add(name);
    target[name] = config;
  }
}

/** 加载插件根下全部 LSP 配置为一层（同层同名先到先得） */
async function loadPluginRootLayer(pluginsRoot: string): Promise<Record<string, ScopedLspServerConfig>> {
  const layer: Record<string, ScopedLspServerConfig> = {};
  for (const dir of await discoverPluginSubdirs(pluginsRoot)) {
    mergeLspLayer(layer, await loadScopedServersForPluginDir(dir));
  }
  return layer;
}

/** 合并全部 LSP 来源；跨层后者覆盖前者（工作区插件优先级最高），同层先到先得 */
export async function getAllLspServers(opts: GetAllLspServersOptions): Promise<Record<string, ScopedLspServerConfig>> {
  const merged: Record<string, ScopedLspServerConfig> = {};
  const workspaceRoot = opts.workspaceRoot ? path.resolve(opts.workspaceRoot) : '';

  mergeLspLayer(merged, getBuiltinTypescriptScopedServers(opts.appPath));
  mergeLspLayer(merged, getBuiltinNativeScopedServers());
  // info 原生 tsc 能讲 LSP 时替换内置 typescript-language-server
  if (workspaceRoot) {
    applyNativeTypescriptSelection(merged, workspaceRoot);
  }

  if (opts.userPluginsRoot) {
    mergeLspLayer(merged, await loadPluginRootLayer(opts.userPluginsRoot));
  }

  mergeLspLayer(merged, scopedServersFromSettingsLsp(opts.settingsLspServers));

  if (workspaceRoot) {
    const wsPlugins = path.join(workspaceRoot, '.yuna', 'plugins');
    mergeLspLayer(merged, await loadPluginRootLayer(wsPlugins));
  }

  return merged;
}

/**
 * 生效 LSP 汇总（electron 运行时入口：应用根 + 用户插件根自动解析，并叠加已安装并启用的下载型服务器）
 * @param workspaceRoot 工作区根（null 表示无工作区）
 */
export async function getEffectiveLspServers(workspaceRoot: string | null): Promise<Record<string, ScopedLspServerConfig>> {
  const base = await getAllLspServers({
    workspaceRoot: workspaceRoot ?? '',
    appPath: app.getAppPath(),
    userPluginsRoot: getUserPluginsRoot(),
  });
  // info 下载型来源以 `downloaded:` 前缀汇入；状态不可读时不影响插件来源
  return mergeDownloadedLspServers(base);
}
