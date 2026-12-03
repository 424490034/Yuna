/**
 * pluginClientRuntime — 插件客户端清单的宿主侧组装（有 IO）。
 *
 * 从安装目录读出清单的 `client` 段（自有格式 async.plugin.json 或双生态根清单均可），
 * 结合 nodeServer 基址算出源码分发地址，产出渲染层可直接消费的描述符。
 *
 * 用途：`plugins:getClientEntries` RPC 供渲染层启动时批量拉取并激活槽位。
 */
import path from 'node:path';

import {
  readJsonFile,
  resolveClaudePluginManifestPathSync,
  resolvePluginManifestPathSync,
  isLegacyYunaManifestPath,
} from './pluginFs';
import {
  buildPluginClientEntryUrl,
  parsePluginClientDeclaration,
  type PluginClientDeclaration,
} from './pluginClientManifestCore';
import { buildContributionKey } from './pluginContribution';

/** 客户端入口描述符（渲染层输入） */
export interface PluginClientEntryView {
  /** 插件 id（贡献键，渲染层回收用） */
  pluginId: string;
  /** 插件展示名 */
  pluginName: string;
  /** 安装目录 */
  installDir: string;
  /** 客户端入口源码地址 */
  entryUrl: string;
  /** 声明要挂载的槽位 id */
  declaredSlots: string[];
}

/**
 * 读取插件清单中的客户端声明
 *
 * 自有格式取顶层 client 字段；双生态清单取根清单 client 字段；
 * dsh 生态清单取 dsh.client 段（platform web，入口缺省 lib/client.js，槽位不限）。
 *
 * @param installDir 插件安装目录
 * @returns 客户端声明；无声明或非法为 null
 */
export function readPluginClientDeclaration(
  installDir: string,
): PluginClientDeclaration | null {
  const manifestPath = resolvePluginManifestPathSync(installDir);
  if (manifestPath) {
    const raw = readJsonFile<Record<string, unknown>>(manifestPath);
    const declaration = parsePluginClientDeclaration(raw?.client);
    if (declaration) {
      return declaration;
    }
    // info dsh 生态 client 段声明在 dsh.client 下（无 entry/slots 字段），按缺省入口合成
    const dshClient = (raw?.dsh as Record<string, unknown> | undefined)?.client;
    if (dshClient && typeof dshClient === 'object' && !Array.isArray(dshClient)) {
      const dshRecord = dshClient as Record<string, unknown>;
      if (dshRecord.platform === 'web') {
        const dshDeclaration = parsePluginClientDeclaration({
          entry: typeof dshRecord.entry === 'string' ? dshRecord.entry : 'lib/client.js',
          slots: [],
        });
        if (dshDeclaration) {
          return dshDeclaration;
        }
      }
    }
  }
  // info 自有格式清单缺失 client 时再尝试双生态根清单（部分插件只在根 plugin.json 声明）
  if (manifestPath && isLegacyYunaManifestPath(manifestPath)) {
    const claudePath = resolveClaudePluginManifestPathSync(installDir);
    if (claudePath && claudePath !== manifestPath) {
      const raw = readJsonFile<Record<string, unknown>>(claudePath);
      const legacy = parsePluginClientDeclaration(raw?.client);
      if (legacy) {
        return legacy;
      }
    }
  }
  // info dsh 生态插件仅携带 package.json（无自有/双生态清单）：从 dsh.client 段兜底合成声明
  const packageJsonPath = path.join(installDir, 'package.json');
  const packageJson = readJsonFile<Record<string, unknown>>(packageJsonPath);
  if (packageJson) {
    const dshRoot = packageJson.dsh as Record<string, unknown> | undefined;
    const dshClient = dshRoot?.client;
    if (dshClient && typeof dshClient === 'object' && !Array.isArray(dshClient)) {
      const dshRecord = dshClient as Record<string, unknown>;
      if (dshRecord.platform === 'web') {
        return parsePluginClientDeclaration({
          entry: typeof dshRecord.entry === 'string' ? dshRecord.entry : 'lib/client.js',
          slots: [],
        });
      }
    }
  }
  return null;
}

/**
 * 组装单个插件的客户端入口描述符
 *
 * @param params 安装目录、展示名、nodeServer 基址与作用域
 * @returns 描述符；无客户端声明或地址非法为 null
 */
export function buildPluginClientEntryView(params: {
  /** 插件安装目录 */
  installDir: string;
  /** 插件展示名 */
  pluginName: string;
  /** 作用域（构造贡献键） */
  scope: 'user' | 'project';
  /** nodeServer 基址 */
  baseUrl: string;
  /** 调用窗口 id */
  yunaWinId?: string;
}): PluginClientEntryView | null {
  const declaration = readPluginClientDeclaration(params.installDir);
  if (!declaration) {
    return null;
  }
  const entryUrl = buildPluginClientEntryUrl({
    baseUrl: params.baseUrl,
    installDir: params.installDir,
    entry: declaration.entry,
    ...(params.yunaWinId ? { yunaWinId: params.yunaWinId } : {}),
  });
  if (!entryUrl) {
    return null;
  }
  return {
    pluginId: buildContributionKey(params.scope, params.installDir),
    pluginName: params.pluginName,
    installDir: params.installDir,
    entryUrl,
    declaredSlots: declaration.slots,
  };
}
