/**
 * pluginRuntimeController — 插件运行时激活/停用编排。
 *
 * 口径：
 * - activate 读取插件贡献并注册设置项；deactivate 注销该插件设置项并移除激活记录；
 * - disable 等同 deactivate（停用状态由安装元数据 disabled 决定）；
 * - reload 停用后重新读取清单，失败时回滚旧激活，支持配置热更新不重启进程；
 * - 单个插件激活失败只记录失败原因，不影响其他插件（失败隔离）。
 */
import fs from 'node:fs';
import path from 'node:path';

import type { PluginContributionView } from './pluginContribution';
import { readContributionForPluginDir, invalidatePluginRuntimeCache } from './pluginRuntimeService';
import { registerPluginSettingDefinitions } from './pluginSettingsRegistration';
import { unregisterSetting } from '../settings/settingsRegistryCore';
import { bumpPluginDiscoveryVersion } from './pluginDiscoveryVersion';
import {
  assertPluginManifestValid,
  refreshInstalledPluginIntegrityLock,
} from './pluginRuntimeValidation';
import { convertPluginManifest } from './cordis/pluginManifestConvert';
import { activateCordisPlugin, deactivateCordisPlugin } from './cordis/cordisActivation';
import { readPluginConfig } from './cordis/pluginConfigStore';
import { ensurePluginDependenciesMaterializedAsync } from './pluginDependencyMaterialize';
import {
  collectPluginBundleRows,
  mountPluginBundleRows,
  readEntryRowConfig,
  unmountPluginBundleRows,
} from './pluginBundleRowsMount';
import { getRootCtx } from './cordis/cordisRuntime';
import { unmountBundleRows } from './cordis/services/cordisBundleMount';
import { runPluginInjectedServicesPreflight, runPluginPreflightForManifest } from './pluginPreflightRuntime';
import { invalidatePluginDirSnapshot, readPluginDirSnapshotSync } from './pluginDirSnapshot';
import {
  isEntryInsidePluginRoot,
  resolvePluginEntryModulePath,
} from './pluginEntryResolve';
import { aiLogger } from '../../../logger';
import { invalidateClientEntriesResponseCache } from './pluginClientRuntimeCache';
import { getSharedPluginState } from './sharedPluginState';
/** 插件安装域 */
export type PluginRuntimeScope = 'user' | 'project';
/** 已激活插件记录 */
export interface PluginRuntimeActivation {
  /** 规范化安装目录 */
  installDir: string;
  /** 安装域 */
  scope: PluginRuntimeScope;
  /** 该次激活读取到的贡献 */
  contribution: PluginContributionView;
  /** 本次激活负责的设置 id（停用时注销） */
  settingIds: string[];
  /** 激活时间戳 */
  activatedAt: number;
}
/** 激活失败记录 */
export interface PluginActivationFailure {
  /** 规范化安装目录 */
  installDir: string;
  /** 失败原因 */
  error: string;
}
/** 激活结果 */
export type PluginActivationResult =
  | { ok: true; activation: PluginRuntimeActivation }
  | { ok: false; error: string };
/** 激活目标 */
export interface PluginActivationTarget {
  /** 安装目录 */
  installDir: string;
  /** 安装域 */
  scope: PluginRuntimeScope;
}
/** 同步结果 */
export interface PluginActivationSyncResult {
  /** 本次新激活目录 */
  activated: string[];
  /** 本次停用目录 */
  deactivated: string[];
  /** 失败列表（隔离，不中断其他插件） */
  failures: PluginActivationFailure[];
}
/** 同步选项 */
export interface PluginActivationSyncOptions {
  /** 本次同步所属工作区根（仅停用该工作区下的项目插件，避免多窗口互相停用项目插件） */
  workspaceRoot?: string | null;
  /** 是否停用缺失目标（false 时只补激活，供只读查询使用） */
  deactivateMissing?: boolean;
}

/** 当前激活记录（安装目录 → 记录；跨 chunk 共享单例） */
const activations: Map<string, PluginRuntimeActivation> = getSharedPluginState(
  'pluginRuntimeController.activations',
  () => new Map<string, PluginRuntimeActivation>(),
);

/** 当前失败记录（安装目录 → 原因；跨 chunk 共享单例） */
const failures: Map<string, string> = getSharedPluginState(
  'pluginRuntimeController.failures',
  () => new Map<string, string>(),
);

/** 宿主侧接入在途记录与任务代次（跨 chunk 共享单例） */
const hostActivationState = getSharedPluginState('pluginRuntimeController.hostActivation', () => ({
  /** 宿主侧接入在途记录（安装目录 → 任务代次）：在途插件不由 getClientEntries 提前下发 */
  pendingHostActivations: new Map<string, number>(),
  /** 宿主接入任务代次（同目录重复激活时只允许最新任务解除在途） */
  hostActivationSeq: 0,
}));

/** 宿主侧接入在途记录（安装目录 → 任务代次） */
const pendingHostActivations = hostActivationState.pendingHostActivations;

/**
 * 各插件已挂载的 bundle 子行 id（规范化安装目录 → 行 id 集合）。
 * HMR/停用卸载时 patch 可能已改写，需按上次实际挂载集合回收残留子行。
 */
const mountedBundleRowIds: Map<string, string[]> = getSharedPluginState(
  'pluginRuntimeController.mountedBundleRowIds',
  () => new Map<string, string[]>(),
);

/** 记录插件当前挂载的 bundle 子行 id（按最新 patch 收集结果覆盖） */
function rememberMountedBundleRows(installDir: string, entryModulePath?: string): void {
  try {
    const collected = collectPluginBundleRows(installDir, entryModulePath);
    mountedBundleRowIds.set(activationKey(installDir), collected.rows.map((row) => row.id));
  } catch {
    // info patch 不可读时保留旧记录
  }
}

/** 回收插件已挂载的 bundle 子行（当前 patch + 上次记录并集，失败隔离） */
async function unmountAllPluginBundleRows(installDir: string): Promise<void> {
  const key = activationKey(installDir);
  const tracked = mountedBundleRowIds.get(key) ?? [];
  await unmountPluginBundleRows(key).catch((error: unknown) => {
    aiLogger.warn(
      `[ide-plugin] bundle 子行卸载失败（已隔离） ${key}: ${error instanceof Error ? error.message : String(error)}`,
    );
  });
  mountedBundleRowIds.delete(key);
  if (tracked.length === 0) {
    return;
  }
  const ctx = getRootCtx();
  if (!ctx) {
    return;
  }
  await unmountBundleRows(ctx, tracked).catch((error: unknown) => {
    aiLogger.warn(
      `[ide-plugin] bundle 子行残留回收失败（已隔离） ${key}: ${error instanceof Error ? error.message : String(error)}`,
    );
  });
}

/**
 * 插件宿主侧接入是否仍在途
 *
 * @param installDir 插件安装目录
 * @returns 在途返回 true（渲染层客户端入口不应提前激活）
 */
export function isPluginHostActivationPending(installDir: string): boolean {
  return pendingHostActivations.has(activationKey(installDir));
}

/** 通知各 IDE 窗口刷新插件客户端入口清单（宿主接入收敛后触发） */
export function notifyPluginClientEntriesChanged(): void {
  // info 入口响应缓存先失效，保证广播后重新拉取按最新 Loader/激活态计算
  invalidateClientEntriesResponseCache();
  void import('../../../routerWin/ide/yunaAppWindow')
    .then((mod) => mod.broadcastToYunaWindows('yuna-shell:pluginsChanged'))
    .catch(() => undefined);
}

/** 规范化安装目录键 */
function activationKey(installDir: string): string {
  return path.resolve(installDir);
}

/** 注册插件设置并返回该插件负责的设置 id */
function registerSettings(contribution: PluginContributionView): string[] {
  const settings = contribution.settings ?? [];
  if (settings.length === 0) {
    return [];
  }
  try {
    registerPluginSettingDefinitions(settings);
  } catch {
    // info 单个设置注册失败不阻断插件激活（错误由注册函数内部逐条隔离）
  }
  return settings.map((item) => item.id);
}

/** 注销记录负责的设置 id */
function unregisterSettings(settingIds: readonly string[]): void {
  for (const id of settingIds) {
    unregisterSetting(id);
  }
}

/** cordis 接入任务串行链（启用与停用严格按序，避免卸载晚到清空新贡献；跨 chunk 共享单例） */
const cordisSyncState = getSharedPluginState('pluginRuntimeController.cordisSyncChain', () => ({
  chain: Promise.resolve() as Promise<unknown>,
}));
/** 串行链卡死时放行的兜底超时（ms）：单任务永不 settle 不能永久饿死后续插件接入 */
const CORDIS_SYNC_TASK_TIMEOUT_MS = 60_000;

/**
 * 给任务加超时护栏（超时不取消原任务，仅放行队列并告警）
 *
 * @param name 任务名（诊断日志用）
 * @param task 待执行任务
 * @returns 带护栏的任务包装
 */
function withCordisSyncTimeout<T>(name: string, task: () => Promise<T>): () => Promise<T> {
  return async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        aiLogger.warn(
          `[ide-plugin] cordis sync task "${name}" exceeded ${CORDIS_SYNC_TASK_TIMEOUT_MS}ms, releasing queue (original task may still be pending)`,
        );
        reject(new Error(`cordis sync task timeout: ${name}`));
      }, CORDIS_SYNC_TASK_TIMEOUT_MS);
    });
    try {
      return await Promise.race([task(), timeout]);
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  };
}

/**
 * 把 cordis 接入任务排入串行链（热重载事务与启停共用同一队列）
 *
 * @param name 任务名（诊断日志用）
 * @param task 待执行任务
 * @returns 任务结果
 */
export function enqueueCordisSync<T>(name: string, task: () => Promise<T>): Promise<T> {
  const run = cordisSyncState.chain.then(
    withCordisSyncTimeout(name, task),
    withCordisSyncTimeout(name, task),
  );
  cordisSyncState.chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/**
 * 尝试把插件接入 cordis 运行时（仅 dsh-bundle 形态有代码入口）
 *
 * @param installDir 插件安装目录
 * @param scope 插件作用域（entry id 域后缀判定用）
 * @returns 接入结果（非 bundle / 跳过场景 ok=true）
 */
async function activateCordisIfBundle(
  installDir: string,
  scope: PluginRuntimeScope,
): Promise<{ ok: boolean; active?: boolean; reason?: string }> {
  let converted: ReturnType<typeof convertPluginManifest>;
  try {
    converted = convertPluginManifest(installDir);
  } catch {
    // info 非 bundle 形态或清单不可识别：跳过运行时接入（贡献仍走磁盘扫描）
    return { ok: true };
  }
  if (converted.format !== 'dsh-bundle' || !converted.entryModule) {
    return { ok: true };
  }
  // info 裸包名入口（官方 cordis.patch.yml 常见形态）与相对路径入口统一按共享解析器定位
  const entryModulePath = resolvePluginEntryModulePath(installDir, converted.entryModule);
  if (!entryModulePath) {
    aiLogger.warn(
      `[ide-plugin] 插件入口包未解析到，已跳过运行时接入 ${installDir}: ${converted.entryModule}`,
    );
    return { ok: true };
  }
  // info 安全边界：入口模块必须落在插件目录内
  if (!isEntryInsidePluginRoot(installDir, entryModulePath)) {
    aiLogger.warn(`[ide-plugin] 插件入口越界，已拒绝加载 ${installDir}: ${converted.entryModule}`);
    return { ok: true };
  }
  // info 入口文件不存在时不进运行时（避免每轮加载失败日志噪声）
  if (!fs.existsSync(entryModulePath)) {
    aiLogger.warn(`[ide-plugin] 插件入口文件缺失，已跳过运行时接入 ${installDir}: ${converted.entryModule}`);
    return { ok: true };
  }
  // info 激活前物化依赖（生态约定：插件根共享 node_modules；dependencies 安装 + peer 链接）
  const materialized = await ensurePluginDependenciesMaterializedAsync(installDir);
  if (materialized.installError) {
    aiLogger.warn(`[ide-plugin] 依赖物化未完成（激活继续，hook 兜底） ${installDir}: ${materialized.installError}`);
  }
  aiLogger.info(`[ide-plugin] cordis 接入开始 ${installDir}: entry=${converted.entryModule}`);
  // info 官方层栈语义：主入口行的 config 是该插件的部署默认值（如 memory 的
  //      `path: !!js dshHomePath('memory/memory.db')`），用户已保存配置叠加其上。
  //      主入口行在子行挂载中被去重跳过，若不在此回填，默认配置会被永久丢弃。
  const entryRow = readEntryRowConfig(installDir, entryModulePath);
  const savedConfig = readPluginConfig(installDir);
  const rowConfig = entryRow?.config ?? {};
  const savedIsObject = Boolean(savedConfig) && typeof savedConfig === 'object' && !Array.isArray(savedConfig);
  // info 组行（如 dsh-mnemon/bundle）的 config 是子行数组：必须原样透传，
  //      展开成对象会破坏 Loader 的数组装配语义（Group 侧读 config.map 报错）
  const config: unknown = Array.isArray(rowConfig)
    ? rowConfig
    : savedIsObject
      ? { ...rowConfig, ...(savedConfig as Record<string, unknown>) }
      : Object.keys(rowConfig).length > 0
        ? rowConfig
        : savedConfig;
  if (entryRow && Object.keys(rowConfig).length > 0) {
    aiLogger.info(
      `[ide-plugin] 主入口行默认配置已回填 ${installDir}: row=${entryRow.id} keys=${Object.keys(rowConfig).join(',')}`,
    );
  }
  const result = await activateCordisPlugin({
    installDir,
    entryModulePath,
    config,
    baseDir: installDir,
    configFileName: path.join(installDir, 'cordis.yml'),
    scope,
  });
  aiLogger.info(
    `[ide-plugin] cordis 接入完成 ${installDir}: ok=${result.ok} active=${result.active}${result.reason ? ` reason=${result.reason}` : ''}`,
  );
  if (!result.ok) {
    // info 运行时接入失败不阻断插件激活（磁盘贡献仍可用），仅记录原因并上报
    aiLogger.warn(`[ide-plugin] cordis 接入失败 ${installDir}: ${result.reason ?? 'unknown'}`);
    return { ok: false, active: false, reason: result.reason ?? 'cordis-activation-failed' };
  }
  if (!result.active) {
    // info 未进入 ACTIVE（导入失败/等待服务）：返回非激活原因给事务性调用方判定
    return { ok: true, active: false, ...(result.reason ? { reason: result.reason } : {}) };
  }
  // info 官方 profile 层栈语义：主入口挂载成功后，装配插件自带的 dsh.bundle.patch
  //      子行（多模块/带 config/disabled 的行零宿主代码接入；与主入口同模块的行去重）
  await mountPluginBundleRows(installDir, entryModulePath).catch((error: unknown) => {
    aiLogger.warn(
      `[ide-plugin] bundle 子行挂载失败（已隔离） ${installDir}: ${error instanceof Error ? error.message : String(error)}`,
    );
  });
  rememberMountedBundleRows(installDir, entryModulePath);
  return { ok: true, active: true };
}

/** 从 cordis 运行时卸载插件（无激活记录时为 no-op） */
function deactivateCordisIfActive(installDir: string): Promise<void> {
  return enqueueCordisSync(`deactivate:${installDir}`, async () => {
    // info bundle patch 子行随主入口一并回收（停用/卸载不残留子行条目）
    await unmountAllPluginBundleRows(installDir);
    await deactivateCordisPlugin(installDir).catch((error: unknown) => {
      aiLogger.warn(
        `[ide-plugin] cordis 卸载失败 ${installDir}: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  });
}

/**
 * 校验插件前置检查是否放行
 *
 * @param installDir 安装目录
 * @returns 阻断时的失败原因；通过时 null
 */
function assertPreflightPassed(installDir: string): string | null {
  let manifestPath = path.join(installDir, 'async.plugin.json');
  try {
    const snapshot = readPluginDirSnapshotSync(installDir);
    if (snapshot.manifestPath) {
      manifestPath = snapshot.manifestPath;
    }
  } catch {
    // info 快照不可读时按约定清单路径回落
  }
  let report;
  try {
    report = runPluginPreflightForManifest(manifestPath);
    // info 能力插件没有 preflight 声明时，按其 inject 依赖兜底判定（启用前二次防线）
    if (report.results.length === 0) {
      report = runPluginInjectedServicesPreflight(installDir);
    }
  } catch (error) {
    aiLogger.warn(
      `[ide-plugin] 前置检查执行失败 ${installDir}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return null;
  }
  if (!report.blocked) {
    return null;
  }
  const reason = `preflight-blocked: ${report.blockingReasons.join('；')}`;
  aiLogger.warn(`[ide-plugin] 插件前置检查未通过 ${installDir}: ${reason}`);
  return reason;
}

/**
 * 激活单个插件（幂等）。
 * @param target 安装目录与域
 * @returns 激活结果
 */
export function activatePlugin(target: PluginActivationTarget): PluginActivationResult {
  const key = activationKey(target.installDir);
  const existing = activations.get(key);
  if (existing && existing.scope === target.scope) {
    return { ok: true, activation: existing };
  }
  if (existing) {
    deactivatePlugin(key);
  }
  try {
    assertPluginManifestValid(key);
    // info 前置检查：插件声明了环境依赖时，阻断级失败直接拒绝启用并给出可读原因
    const preflightBlocked = assertPreflightPassed(key);
    if (preflightBlocked) {
      failures.set(key, preflightBlocked);
      return { ok: false, error: preflightBlocked };
    }
    const contribution = readContributionForPluginDir(key, target.scope);
    if (!contribution) {
      const error = 'plugin-manifest-not-found-or-disabled';
      failures.set(key, error);
      return { ok: false, error };
    }
    const activation: PluginRuntimeActivation = {
      installDir: key,
      scope: target.scope,
      contribution,
      settingIds: registerSettings(contribution),
      activatedAt: Date.now(),
    };
    activations.set(key, activation);
    failures.delete(key);
    // info bundle 形态插件接入 cordis 运行时（串行排队，启用与停用不会交错）
    // info 激活任务异常只告警不外抛：串行链已消费 rejection，需在此兜底可见
    // info 在途登记先于入队同步发生：客户端入口清单读取据此拦下尚未完成宿主接入的插件，
    //      避免插件 UI 先于宿主路由/服务就绪发请求失败；收敛后广播触发重新拉取
    hostActivationState.hostActivationSeq += 1;
    const activationToken = hostActivationState.hostActivationSeq;
    pendingHostActivations.set(key, activationToken);
    void enqueueCordisSync(`activate:${key}`, async () => {
      await activateCordisIfBundle(key, target.scope);
    })
      .catch((error: unknown) => {
        aiLogger.warn(
          `[ide-plugin] cordis 接入任务异常 ${key}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      })
      .finally(() => {
        // info 仅最新代次解除在途（重复激活/热重载后的旧任务不得提前放行新代次）
        if (pendingHostActivations.get(key) !== activationToken) {
          return;
        }
        pendingHostActivations.delete(key);
        notifyPluginClientEntriesChanged();
      });
    return { ok: true, activation };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    failures.set(key, message);
    return { ok: false, error: message };
  }
}

/**
 * 停用单个插件（注销设置并移除激活记录）。
 * @param installDir 安装目录
 * @returns 是否确有激活记录被移除
 */
export function deactivatePlugin(installDir: string): boolean {
  const key = activationKey(installDir);
  const record = activations.get(key);
  if (!record) {
    return false;
  }
  unregisterSettings(record.settingIds);
  activations.delete(key);
  // info 同步从 cordis 运行时卸载并回收贡献：停用同样登记在途代次，
  //      卸载任务串行排队并被 awaitPluginRuntimeSettledAsync 观测等待，收敛后广播刷新
  hostActivationState.hostActivationSeq += 1;
  const deactivationToken = hostActivationState.hostActivationSeq;
  pendingHostActivations.set(key, deactivationToken);
  void deactivateCordisIfActive(key)
    .catch((error: unknown) => {
      aiLogger.warn(
        `[ide-plugin] cordis 停用任务异常 ${key}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    })
    .finally(() => {
      if (pendingHostActivations.get(key) !== deactivationToken) {
        return;
      }
      pendingHostActivations.delete(key);
      notifyPluginClientEntriesChanged();
    });
  return true;
}
/** 停用插件（与 deactivate 同义，便于调用方表达禁用语义） */
export function disablePlugin(installDir: string): boolean {
  return deactivatePlugin(installDir);
}

/**
 * 热重载单个插件：停用后按最新清单重新激活。
 * 激活失败时回滚旧贡献，避免运行中能力被清空。
 * @param target 安装目录与域
 * @returns 激活结果
 */
export function reloadPlugin(target: PluginActivationTarget): PluginActivationResult {
  const key = activationKey(target.installDir);
  const previous = activations.get(key);
  // info 显式热重载允许清单/资源更新：先刷新摘要基线再按新清单激活
  refreshInstalledPluginIntegrityLock(key);
  deactivatePlugin(key);
  const result = activatePlugin(target);
  if (!result.ok && previous) {
    // info 新清单不可用时恢复旧贡献（设置项同步重注册）
    const restored: PluginRuntimeActivation = {
      ...previous,
      settingIds: registerSettings(previous.contribution),
    };
    activations.set(key, restored);
    failures.set(key, result.error);
    return result;
  }
  if (result.ok) {
    bumpPluginDiscoveryVersion();
    invalidatePluginRuntimeCache();
  }
  return result;
}

/**
 * 热重载单个插件（不排队、直接执行；供 HMR 事务在串行任务内调用）。
 *
 * 流程：刷新摘要基线并失效目录快照 → 直接卸载 cordis 子行与主入口 →
 * 重新读取贡献与设置 → 直接接入 cordis。失败时返回错误，由调用方统一回滚。
 *
 * @param target 安装目录与域
 * @returns 激活结果
 */
export async function reloadPluginInPlace(
  target: PluginActivationTarget,
): Promise<PluginActivationResult> {
  const key = activationKey(target.installDir);
  const previous = activations.get(key);
  refreshInstalledPluginIntegrityLock(key);
  invalidatePluginDirSnapshot(key);
  await unmountAllPluginBundleRows(key);
  await deactivateCordisPlugin(key).catch((error: unknown) => {
    aiLogger.warn(
      `[ide-plugin] HMR cordis 卸载失败 ${key}: ${error instanceof Error ? error.message : String(error)}`,
    );
  });
  if (previous) {
    unregisterSettings(previous.settingIds);
    activations.delete(key);
  }
  try {
    assertPluginManifestValid(key);
    const preflightBlocked = assertPreflightPassed(key);
    if (preflightBlocked) {
      failures.set(key, preflightBlocked);
      return { ok: false, error: preflightBlocked };
    }
    const contribution = readContributionForPluginDir(key, target.scope);
    if (!contribution) {
      const error = 'plugin-manifest-not-found-or-disabled';
      failures.set(key, error);
      return { ok: false, error };
    }
    const activation: PluginRuntimeActivation = {
      installDir: key,
      scope: target.scope,
      contribution,
      settingIds: registerSettings(contribution),
      activatedAt: Date.now(),
    };
    activations.set(key, activation);
    failures.delete(key);
    const cordisResult = await activateCordisIfBundle(key, target.scope);
    if (!cordisResult.ok || cordisResult.active === false) {
      const error = cordisResult.reason ?? 'cordis-activation-failed';
      failures.set(key, error);
      return { ok: false, error };
    }
    return { ok: true, activation };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    failures.set(key, message);
    return { ok: false, error: message };
  }
}

/**
 * 直接停用插件（不排队、直接卸载 cordis 并清除运行时激活记录；HMR 删除/回滚用）
 *
 * @param installDir 安装目录
 * @returns 是否原有激活记录被移除
 */
export async function deactivatePluginInPlace(installDir: string): Promise<boolean> {
  const key = activationKey(installDir);
  const record = activations.get(key);
  if (record) {
    unregisterSettings(record.settingIds);
    activations.delete(key);
  }
  await unmountAllPluginBundleRows(key);
  await deactivateCordisPlugin(key).catch((error: unknown) => {
    aiLogger.warn(
      `[ide-plugin] 就地 cordis 停用失败 ${key}: ${error instanceof Error ? error.message : String(error)}`,
    );
  });
  return Boolean(record);
}

/**
 * 恢复插件运行时激活快照（HMR 事务失败回滚用）
 *
 * @param installDir 安装目录
 * @param previous 旧激活记录（无旧记录时清除当前激活）
 * @param failure 失败原因（记录到失败表）
 */
export function restorePluginActivationSnapshot(
  installDir: string,
  previous: PluginRuntimeActivation | undefined,
  failure?: string,
): void {
  const key = activationKey(installDir);
  const current = activations.get(key);
  if (current) {
    unregisterSettings(current.settingIds);
    activations.delete(key);
  }
  if (previous) {
    const restored: PluginRuntimeActivation = {
      ...previous,
      settingIds: registerSettings(previous.contribution),
    };
    activations.set(key, restored);
  }
  if (failure) {
    failures.set(key, failure);
  }
}

/**
 * 记录插件当前实际挂载的 bundle 子行 id（回滚/卸载回收用）
 *
 * @param installDir 插件安装目录
 * @param rowIds 行 id 列表
 */
export function rememberPluginBundleRowIds(installDir: string, rowIds: readonly string[]): void {
  mountedBundleRowIds.set(activationKey(installDir), [...rowIds]);
}

/** 路径比较键（Windows 大小写不敏感） */
function pathCompareKey(value: string): string {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** 判断项目插件安装目录是否归属于指定工作区（位于 <workspace>/.yuna/plugins 下） */
function isProjectPluginInWorkspace(installDir: string, workspaceRoot: string | null): boolean {
  if (!workspaceRoot) {
    return false;
  }
  const pluginsRootKey = pathCompareKey(path.join(workspaceRoot, '.yuna', 'plugins'));
  const installKey = pathCompareKey(installDir);
  const prefix = pluginsRootKey.endsWith(path.sep) ? pluginsRootKey : `${pluginsRootKey}${path.sep}`;
  return installKey === pluginsRootKey || installKey.startsWith(prefix);
}

/**
 * 按目标列表同步激活状态：缺失的停用、新增的激活、失败逐条隔离。
 * @param targets 期望保持激活的插件
 * @param options 工作区作用域选项（给出时仅停用该工作区下的项目插件，避免多窗口互停）
 * @returns 同步结果
 */
export function syncPluginActivations(
  targets: readonly PluginActivationTarget[],
  options?: PluginActivationSyncOptions,
): PluginActivationSyncResult {
  // info 激活边界守卫：空 installDir 不是激活对象（cordis 聚合视图无安装目录，
  //      误入会让相对路径解析落到进程 cwd 触发大目录扫描）
  const desired = new Map<string, PluginRuntimeScope>();
  for (const target of targets) {
    if (typeof target.installDir !== 'string' || target.installDir.trim() === '') {
      continue;
    }
    desired.set(activationKey(target.installDir), target.scope);
  }
  const scoped = options?.workspaceRoot !== undefined;
  const workspaceRoot = options?.workspaceRoot ?? null;
  const deactivated: string[] = [];
  // info 只读查询触发的同步（deactivateMissing=false）只补激活、不因局部视图/瞬时扫描
  //      缺失就卸载插件；停用/卸载由明确的生命周期操作负责管理归属
  if (options?.deactivateMissing !== false) {
    for (const [key, record] of activations) {
      if (desired.get(key) === record.scope) {
        continue;
      }
      if (scoped && record.scope === 'project' && !isProjectPluginInWorkspace(record.installDir, workspaceRoot)) {
        continue;
      }
      deactivatePlugin(key);
      deactivated.push(key);
    }
  }
  const activated: string[] = [];
  const syncFailures: PluginActivationFailure[] = [];
  for (const [key, scope] of desired) {
    if (activations.has(key)) {
      continue;
    }
    const result = activatePlugin({ installDir: key, scope });
    if (result.ok) {
      activated.push(key);
    } else {
      syncFailures.push({ installDir: key, error: result.error });
    }
  }
  return { activated, deactivated, failures: syncFailures };
}

/** 读取单个激活记录 */
export function getPluginActivation(installDir: string): PluginRuntimeActivation | undefined {
  return activations.get(activationKey(installDir));
}

/**
 * 等待全部在途 cordis 接入任务收敛（诊断/验收用：激活为异步任务，验收需等其完成）
 */
export async function awaitPluginRuntimeSettledAsync(): Promise<void> {
  await cordisSyncState.chain.then(
    () => undefined,
    () => undefined,
  );
}

/** 列出全部激活记录 */
export function listPluginActivations(): PluginRuntimeActivation[] {
  return [...activations.values()];
}

/** 列出全部激活失败记录 */
export function listPluginActivationFailures(): PluginActivationFailure[] {
  return [...failures.entries()].map(([installDir, error]) => ({ installDir, error }));
}

/** 清空激活与失败记录（测试用） */
export function clearPluginRuntimeActivations(): void {
  for (const record of activations.values()) {
    unregisterSettings(record.settingIds);
    // info 同步卸载 cordis 运行时条目，避免测试间残留
    void deactivateCordisIfActive(record.installDir);
  }
  activations.clear();
  failures.clear();
  pendingHostActivations.clear();
  hostActivationState.hostActivationSeq += 1;
}

