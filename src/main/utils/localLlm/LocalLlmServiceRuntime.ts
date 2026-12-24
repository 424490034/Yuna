/**
 * 本地 LLM 主进程服务的进程级单例入口。
 *
 * 负责按应用用户数据目录创建服务、从随包资源加载受信公钥、触发一次初始化并在退出时释放。
 */

import { app } from 'electron';
import {
  createLocalLlmService,
  type CreateLocalLlmServiceOptions,
  type LocalLlmService,
} from './LocalLlmService';
import { loadLocalLlmTrustedKeysFromApp } from './LocalLlmTrustedKeys';
import {
  loadLocalLlmTrustedDistributionFromApp,
} from './LocalLlmTrustedDistribution';
import type { LocalLlmModuleDistribution } from './LocalLlmModuleDistribution';
import type { LocalLlmTrustedPublicKeys } from './moduleSignature';

// 进程级服务实例
let service: LocalLlmService | null = null;

// 使用已解析运行时信息创建服务的选项，全部可注入便于测试
export interface CreateLocalLlmRuntimeServiceOptions {
  // 用户数据目录
  userDataDir: string;
  // 是否处于打包态
  isPackaged: boolean;
  // 应用根目录，对应 app.getAppPath()
  appPath: string;
  // 打包后的资源根目录，对应 process.resourcesPath
  resourcesPath?: string;
  // 可注入的文件读取实现
  readFile?: (filePath: string) => string;
  // 可注入的服务创建实现，默认使用真实工厂
  createService?: (options: CreateLocalLlmServiceOptions) => LocalLlmService;
}

// 读取随包受信公钥，加载失败时返回空表
function loadRuntimeTrustedPublicKeys(
  input: Pick<
    CreateLocalLlmRuntimeServiceOptions,
    'isPackaged' | 'appPath' | 'resourcesPath' | 'readFile'
  >,
): LocalLlmTrustedPublicKeys {
  try {
    return loadLocalLlmTrustedKeysFromApp({
      appPath: input.appPath,
      isPackaged: input.isPackaged,
      resourcesPath: input.resourcesPath,
      readFile: input.readFile,
    });
  } catch {
    return {};
  }
}

// 使用已解析的运行时信息创建服务，并注入随包受信公钥
export function createLocalLlmRuntimeService(
  options: CreateLocalLlmRuntimeServiceOptions,
): LocalLlmService {
  // 默认使用真实服务工厂，测试可替换以观察注入的受信公钥
  const createService = options.createService ?? createLocalLlmService;
  // 读取随包受信分发清单；缺失或非法时为 null，不阻断服务创建
  let distribution: LocalLlmModuleDistribution | null = null;
  try {
    distribution = loadLocalLlmTrustedDistributionFromApp({
      isPackaged: options.isPackaged,
      appPath: options.appPath,
      resourcesPath: options.resourcesPath,
      readFile: options.readFile,
    });
  } catch {
    distribution = null;
  }
  return createService({
    userDataDir: options.userDataDir,
    trustedPublicKeys: loadRuntimeTrustedPublicKeys({
      isPackaged: options.isPackaged,
      appPath: options.appPath,
      resourcesPath: options.resourcesPath,
      readFile: options.readFile,
    }),
    ...(distribution ? { distribution } : {}),
  });
}

// 获取或创建本地 LLM 服务实例
export function getOrCreateLocalLlmService(): LocalLlmService {
  if (service === null) {
    service = createLocalLlmRuntimeService({
      userDataDir: app.getPath('userData'),
      isPackaged: app.isPackaged,
      appPath: app.getAppPath(),
      resourcesPath: process.resourcesPath,
    });
  }
  return service;
}

// 启动本地 LLM 服务；初始化失败只进入诊断，不影响宿主启动
export async function startLocalLlmService(): Promise<void> {
  try {
    await getOrCreateLocalLlmService().initialize();
  } catch {
    // 服务初始化内部已经兜底，此处只防止极端异常影响宿主启动
  }
}

// 退出时释放本地 LLM 服务
export async function shutdownLocalLlmService(): Promise<void> {
  const current = service;
  service = null;
  if (!current) {
    return;
  }
  try {
    await current.shutdown();
  } catch {
    // 退出清理失败不得阻塞宿主退出
  }
}
