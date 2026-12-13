/**
 * pluginClientRuntime — 插件客户端清单的宿主侧组装（有 IO）。
 *
 * 从安装目录读出清单的 `client` 段（自有格式 async.plugin.json 或双生态根清单均可），
 * 结合 nodeServer 基址算出源码分发地址，产出渲染层可直接消费的描述符。
 *
 * 用途：`plugins:getClientEntries` RPC 供渲染层启动时批量拉取并激活槽位。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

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
import { listMountedBundleRows } from './cordis/services/cordisBundleMount';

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
  /** 官方 dsh.client.inject 包名依赖边（渲染层模块图共享依赖表消费） */
  inject?: string[];
  /** 官方 dsh.client.external 精确模块表请求 */
  external?: string[];
  /** 官方 dsh.client.immediately 一阶段预取 */
  immediately?: boolean;
  /** 官方 dsh.client.isolation（style 域 → 渲染层 scoped style；script 域宿主告警降级） */
  isolation?: 'script' | 'style' | 'scriptandstyle';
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
          // info 官方 dsh.client 字段透传（inject/external/immediately/isolation）
          ...(Array.isArray(dshRecord.inject) ? { inject: dshRecord.inject } : {}),
          ...(Array.isArray(dshRecord.external) ? { external: dshRecord.external } : {}),
          ...(dshRecord.immediately === true ? { immediately: true } : {}),
          ...(typeof dshRecord.isolation === 'string' ? { isolation: dshRecord.isolation } : {}),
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
          // info 官方 dsh.client 字段透传（inject/external/immediately/isolation）
          ...(Array.isArray(dshRecord.inject) ? { inject: dshRecord.inject } : {}),
          ...(Array.isArray(dshRecord.external) ? { external: dshRecord.external } : {}),
          ...(dshRecord.immediately === true ? { immediately: true } : {}),
          ...(typeof dshRecord.isolation === 'string' ? { isolation: dshRecord.isolation } : {}),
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
  // info 入口文件存在性门槛：清单声明了 client 但入口源码缺失（如纯 CLI 插件按 dsh.client
  //      兜底合成的入口）时不下发条目，避免渲染层 combo/file 请求 404 甚至 combo 整单失败
  const entryFile = path.resolve(params.installDir, declaration.entry);
  if (!fs.existsSync(entryFile) || !fs.statSync(entryFile).isFile()) {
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
    // info 官方 dsh.client 四字段透传（渲染层模块图/激活顺序消费；U7）
    ...(declaration.inject?.length ? { inject: declaration.inject } : {}),
    ...(declaration.external?.length ? { external: declaration.external } : {}),
    ...(declaration.immediately ? { immediately: true } : {}),
    // info isolation 透传（U-isolation）：渲染层按 style 域做 scoped style
    ...(declaration.isolation ? { isolation: declaration.isolation } : {}),
  };
}

/** createRequire 锚点（CJS 构建下按本模块定位；官方组合行包在宿主 node_modules 解析） */
const requireForBundleRows = createRequire(__filename);

/**
 * 已挂载 bundle 组合行的 client 包目录清单（源码分发端点放行判定用）
 *
 * 行包落在宿主 node_modules 内（不在插件根内），分发端点对 getClientEntries
 * 下发的 bundle 行入口必须同样放行，否则 client 源码取不到（403）。
 * 与 buildBundleRowClientEntries 共用同一解析口径，避免两处判定漂移。
 *
 * @returns 行包目录绝对路径清单（不可解析行跳过）
 */
export function listBundleRowPackageDirs(): string[] {
  const dirs: string[] = [];
  for (const row of listMountedBundleRows()) {
    if (!row.name || typeof row.name !== 'string') {
      continue;
    }
    try {
      dirs.push(path.dirname(requireForBundleRows.resolve(`${row.name}/package.json`)));
    } catch {
      // info 行包未落到宿主依赖树（如仅 Host 服务行）时跳过：该行本无 client 源码面
    }
  }
  return dirs;
}

/**
 * 组装已挂载 bundle 组合行的 client 入口（官方 client-modules「扫描 Loader 条目」语义）
 *
 * bundle patch 行（如 dsh-market 的 ui-plugin-market 行）是 cordis loader 条目而非
 * 独立安装目录：其 client 包按行包名从宿主 node_modules 解析，读包内 `dsh.client`
 * 声明（platform:'web'，入口缺省 lib/client.js）后并入渲染层激活清单。
 * 解析失败/无声明/入口缺失的行跳过（纯 Host 服务行没有 client 面，属常态）。
 *
 * @param params nodeServer 基址与调用窗口 id
 * @returns 行 client 入口清单（pluginId 为 `bundle:<行 id>` 贡献键）
 */
export function buildBundleRowClientEntries(params: {
  baseUrl: string;
  yunaWinId?: string;
}): PluginClientEntryView[] {
  const entries: PluginClientEntryView[] = [];
  for (const row of listMountedBundleRows()) {
    if (!row.name || typeof row.name !== 'string' || row.name.startsWith('@deepseek-ai/dsh-base')) {
      continue;
    }
    let packageJsonPath: string;
    try {
      packageJsonPath = requireForBundleRows.resolve(`${row.name}/package.json`);
    } catch {
      continue;
    }
    const packageDir = path.dirname(packageJsonPath);
    const declaration = readPluginClientDeclaration(packageDir);
    if (!declaration) {
      continue;
    }
    // info 行包入口文件存在性门槛（与 buildPluginClientEntryView 同口径）：
    //      声明了 dsh.client 但入口源码缺失的行包跳过，避免 combo 整单失败
    const rowEntryFile = path.resolve(packageDir, declaration.entry);
    if (!fs.existsSync(rowEntryFile) || !fs.statSync(rowEntryFile).isFile()) {
      continue;
    }
    const entryUrl = buildPluginClientEntryUrl({
      baseUrl: params.baseUrl,
      installDir: packageDir,
      entry: declaration.entry,
      ...(params.yunaWinId ? { yunaWinId: params.yunaWinId } : {}),
    });
    if (!entryUrl) {
      continue;
    }
    entries.push({
      pluginId: `bundle:${row.id}`,
      pluginName: row.id,
      installDir: packageDir,
      entryUrl,
      declaredSlots: declaration.slots,
      // info 官方 dsh.client 四字段透传（渲染层模块图/激活顺序消费；U7）
      ...(declaration.inject?.length ? { inject: declaration.inject } : {}),
      ...(declaration.external?.length ? { external: declaration.external } : {}),
      ...(declaration.immediately ? { immediately: true } : {}),
      // info isolation 透传（U-isolation）：渲染层按 style 域做 scoped style
      ...(declaration.isolation ? { isolation: declaration.isolation } : {}),
    });
  }
  return entries;
}
