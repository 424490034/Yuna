/**
 * cordisActivation — 插件激活/停用时的 cordis 运行时编排。
 *
 * 职责：
 *   1. 激活：识别 dsh-bundle 清单 → 启动运行时（幂等）→ 按入口模块插入插件
 *   2. 停用：从运行时移除插件并回收其全部贡献
 *   3. 失败隔离：单插件加载失败只记录原因，不影响其他插件与宿主
 *
 * 约束：
 *   - 运行时基址取用户插件根（相对 specifier 解析基准）
 *   - 插件 id 使用安装目录的稳定哈希，避免同名不同域插件冲突
 */
import path from 'node:path';

import { readCordisPackageMetaSync } from '../pluginFs';

import { aiLogger } from '../../../../logger';
import {
  getRootCtx,
  insertPlugin,
  readPluginExports,
  removePlugin,
  startCordisRuntime,
} from './cordisRuntime';
import { cordisPluginIdFor } from './cordisPluginId';
import {
  activateComposedPlugin,
  deactivateComposedPlugin,
} from './cordisPluginComposition';
import {
  registerCordisPluginRoot,
  unregisterCordisPluginRoot,
} from './cordisResolveHook';
import { registerPluginConfigSchema } from './pluginConfigStore';
import {
  clearActivationRecords,
  deleteActivationRecord,
  getActivationRecord,
  listActivationEntries,
  setActivationRecord,
} from './cordisActivationRegistry';

/**
 * 读取运行时真实运行状态（rootCtx 存在即已就绪）
 *
 * @returns 是否运行中
 */
function isCordisRuntimeRunning(): boolean {
  return Boolean(getRootCtx());
}

/**
 * 把本地绝对路径转 file URL
 *
 * @param absolutePath 绝对路径
 * @returns file URL 字符串
 */
function toFileUrl(absolutePath: string): string {
  return new URL(`file://${path.resolve(absolutePath).replace(/\\/g, '/')}`).href;
}

/** 激活入参 */
export interface CordisActivationInput {
  /** 插件安装目录 */
  installDir: string;
  /** 入口模块绝对路径（null 表示纯资源插件，无需运行时） */
  entryModulePath: string | null;
  /** 插件配置（已通过 Schemastery 校验） */
  config: unknown;
  /** 模块解析基址（用户插件根或安装目录） */
  baseDir: string;
  /** 诊断文件名（cordis.yml 路径，可不存在） */
  configFileName: string;
  /** 插件作用域（entry id 域后缀判定用） */
  scope?: 'user' | 'project';
}

/**
 * 激活 cordis 插件（幂等；已激活时仅更新配置）
 *
 * @param input 激活入参
 * @returns 加载结果（active 表示是否真正进入运行时）
 */
export async function activateCordisPlugin(input: CordisActivationInput): Promise<{
  ok: boolean;
  active: boolean;
  reason?: string;
  /** 是否已走官方 patch 层组合路径 */
  composed?: boolean;
}> {
  // info 纯资源插件（无代码入口）不进运行时，贡献由磁盘扫描直接产出
  if (!input.entryModulePath) {
    return { ok: true, active: false };
  }
  // info 以运行时真实状态为准（dispose 后需重新启动，这里每次取 rootCtx 真值）
  if (!isCordisRuntimeRunning()) {
    try {
      await startCordisRuntime({
        filename: input.configFileName,
        baseDir: input.baseDir,
        // info 回滚口：YUNA_CORDIS_BUNDLE_ROWS=0 回落旧直挂路径（缺省走官方组合行驱动）
        bundleRowMount: process.env.YUNA_CORDIS_BUNDLE_ROWS !== '0',
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      aiLogger.error(`[cordis] runtime start failed: ${reason}`);
      return { ok: false, active: false, reason };
    }
  }
  // info entry id 保持一致官方口径（settings ns = entry id = 包名；project 域加后缀）
  const packageName = readCordisPackageMetaSync(input.installDir)?.name ?? undefined;
  // info 官方组合模式：插件 patch 层整体交给 root Include/recompose 管理
  const composed = await activateComposedPlugin({
    installDir: input.installDir,
    entryModulePath: input.entryModulePath,
    ...(input.scope !== undefined ? { scope: input.scope } : {}),
  });
  if (composed) {
    return {
      ok: composed.ok,
      active: composed.active,
      ...(composed.reason ? { reason: composed.reason } : {}),
      composed: true,
    };
  }
  // info 旧直挂路径：已安装插件根登记，bundle 子行以裸包名自引用插件内模块时按此定位
  if (packageName) {
    registerCordisPluginRoot(packageName, input.installDir);
  }
  const pluginId = cordisPluginIdFor(input.installDir, {
    ...(packageName !== undefined ? { packageName } : {}),
    ...(input.scope !== undefined ? { scope: input.scope } : {}),
  });
  const modulePath = toFileUrl(input.entryModulePath);
  try {
    const result = await insertPlugin({
      id: pluginId,
      modulePath,
      config: input.config,
      enabled: true,
    });
    if (result.active) {
      setActivationRecord(input.installDir, {
        pluginId,
        modulePath,
        config: input.config,
        ...(input.scope !== undefined ? { scope: input.scope } : {}),
      });
      // info 登记插件声明的 Config schema：配置面板按此渲染字段与校验取值
      const exports = readPluginExports(pluginId);
      registerPluginConfigSchema(input.installDir, exports?.Config);
    } else {
      // info 激活未生效：插件根登记一并回收（脏映射会让加载器解析到未挂载目录）
      if (packageName) {
        unregisterCordisPluginRoot(packageName);
      }
    }
    return { ok: true, active: result.active, ...(result.reason ? { reason: result.reason } : {}) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    aiLogger.error(`[cordis] plugin "${pluginId}" activation failed: ${reason}`);
    // info 激活异常：插件根登记一并回收
    if (packageName) {
      unregisterCordisPluginRoot(packageName);
    }
    return { ok: false, active: false, reason };
  }
}

/** 在途停用任务（规范化安装目录 → 停用 Promise；并发停用复用同一任务） */
const deactivating = new Map<string, Promise<boolean>>();

/**
 * 停用 cordis 插件（回收运行时条目与其全部贡献）
 *
 * 激活记录在卸载完成后才删除：卸载期间其余聚合口仍可观测到归属，
 * 并发停用同一目录复用在途任务，避免重复卸载与竞态。
 *
 * @param installDir 插件安装目录
 * @returns 是否存在可停用的激活记录
 */
export function deactivateCordisPlugin(installDir: string): Promise<boolean> {
  const key = path.resolve(installDir);
  const pending = deactivating.get(key);
  if (pending) {
    return pending;
  }
  const task = (async (): Promise<boolean> => {
    // info 官方组合模式：移除插件 patch 层并重组合即可回收全部行
    const composed = await deactivateComposedPlugin(installDir);
    if (composed) {
      deleteActivationRecord(installDir);
      registerPluginConfigSchema(installDir, undefined);
      return true;
    }
    const record = getActivationRecord(installDir);
    // info 注销插件根登记：停用后 bundle 子行的包名自引用不再指向该目录
    const packageName = readCordisPackageMetaSync(installDir)?.name;
    if (packageName) {
      unregisterCordisPluginRoot(packageName);
    }
    if (!record) {
      return false;
    }
    try {
      await removePlugin(record.pluginId);
    } catch (error) {
      aiLogger.warn(
        `[cordis] plugin "${record.pluginId}" deactivation failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    } finally {
      // info 卸载完成（或失败）后再删除激活记录，停用过程保持可观测
      deleteActivationRecord(installDir);
    }
    // info 清空该插件的 schema 登记（配置值保留，重新启用后继续生效）
    registerPluginConfigSchema(installDir, undefined);
    return true;
  })();
  deactivating.set(key, task);
  const cleanup = (): void => {
    if (deactivating.get(key) === task) {
      deactivating.delete(key);
    }
  };
  void task.then(cleanup, cleanup);
  return task;
}

/**
 * 读取全部已激活的 cordis 插件（诊断与测试用）
 *
 * @returns 激活记录数组
 */
export function listCordisActivations(): Array<{ installDir: string } & { pluginId: string; modulePath: string; config: unknown; scope?: 'user' | 'project' }> {
  return listActivationEntries();
}

/**
 * 清空激活记录（运行时整体关闭或测试用）
 */
export function clearCordisActivations(): void {
  clearActivationRecords();
}
