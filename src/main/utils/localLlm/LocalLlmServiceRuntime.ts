/**
 * 本地 LLM 主进程服务的进程级单例入口。
 *
 * 负责按应用用户数据目录创建服务、触发一次初始化并在退出时释放。
 */

import { app } from 'electron';
import { createLocalLlmService, type LocalLlmService } from './LocalLlmService';

// 进程级服务实例
let service: LocalLlmService | null = null;

// 获取或创建本地 LLM 服务实例
export function getOrCreateLocalLlmService(): LocalLlmService {
  if (service === null) {
    service = createLocalLlmService({
      userDataDir: app.getPath('userData'),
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
