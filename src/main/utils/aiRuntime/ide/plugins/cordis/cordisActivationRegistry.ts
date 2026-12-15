/**
 * cordisActivationRegistry — cordis 激活记录注册表（模块级，无外部依赖）。
 *
 * 独立成模块的原因：激活链路（cordisActivation）与配置持久化（pluginConfigStore）
 * 都需要按安装目录↔插件 id 互查，直接互引会成环；本模块只持有数据与读写函数，
 * 双方各自单向引用。
 */
import path from 'node:path';
import { getSharedPluginState } from '../sharedPluginState';

/** cordis 已激活插件记录（安装目录 → 插件 id 与模块路径） */
export interface CordisActivationRecord {
  /** 运行时插件 id */
  pluginId: string;
  /** 模块地址（file URL） */
  modulePath: string;
  /** 传入配置 */
  config: unknown;
  /** 插件作用域（project 域用于工作区归属判定） */
  scope?: 'user' | 'project';
}

/** 模块级激活记录（规范化安装目录 → 记录；跨 chunk 共享单例） */
const activations: Map<string, CordisActivationRecord> = getSharedPluginState(
  'cordisActivationRegistry.activations',
  () => new Map<string, CordisActivationRecord>(),
);

/** 规范化安装目录键 */
export function activationRegistryKey(installDir: string): string {
  return path.resolve(installDir);
}

/**
 * 登记激活记录
 *
 * @param installDir 插件安装目录
 * @param record 激活记录
 */
export function setActivationRecord(installDir: string, record: CordisActivationRecord): void {
  activations.set(activationRegistryKey(installDir), record);
}

/**
 * 读取激活记录
 *
 * @param installDir 插件安装目录
 * @returns 激活记录；无记录时 undefined
 */
export function getActivationRecord(installDir: string): CordisActivationRecord | undefined {
  return activations.get(activationRegistryKey(installDir));
}

/**
 * 删除激活记录
 *
 * @param installDir 插件安装目录
 * @returns 是否确有记录被删除
 */
export function deleteActivationRecord(installDir: string): boolean {
  return activations.delete(activationRegistryKey(installDir));
}

/**
 * 由插件 id 反查安装目录（settings 桥持久化落盘定位用）
 *
 * @param pluginId 运行时插件 id
 * @returns 安装目录；无记录时 undefined
 */
export function findInstallDirByPluginId(pluginId: string): string | undefined {
  for (const [installDir, record] of activations) {
    if (record.pluginId === pluginId) {
      return installDir;
    }
  }
  return undefined;
}

/**
 * 列出全部激活记录（诊断用）
 *
 * @returns 记录数组（含安装目录）
 */
export function listActivationEntries(): Array<{ installDir: string } & CordisActivationRecord> {
  return [...activations.entries()].map(([installDir, record]) => ({ installDir, ...record }));
}

/** 清空激活记录（运行时整体关闭用） */
export function clearActivationRecords(): void {
  activations.clear();
}
