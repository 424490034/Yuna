/**
 * Super Agent 模块加载器进程级单例与生命周期入口。
 */
import { app } from 'electron';
import path from 'node:path';
import { SuperAgentConfigStore } from './SuperAgentConfigStore';
import { SuperAgentService, osaDataDir } from './SuperAgentService';
import { loadSuperAgentTrustedKeysFromApp } from './SuperAgentTrustedKeys';

// 单例服务
let service: SuperAgentService | null = null;

// 创建或复用服务
export function getOrCreateSuperAgentService(): SuperAgentService {
  if (!service) {
    service = new SuperAgentService({
      configStore: new SuperAgentConfigStore(
        path.join(app.getPath('userData'), 'super-agent', 'config.json'),
      ),
      trustedPublicKeys: loadSuperAgentTrustedKeysFromApp({
        appPath: app.getAppPath(),
        isPackaged: app.isPackaged,
        resourcesPath: process.resourcesPath,
      }),
      dataDir: osaDataDir(),
    });
  }
  return service;
}

// 启动时读取配置；未配置时保持 unconfigured，不启动后端
export async function startSuperAgentService(): Promise<void> {
  await getOrCreateSuperAgentService().initialize();
}

// 应用退出时停止加载器
export async function shutdownSuperAgentService(): Promise<void> {
  if (!service) {
    return;
  }
  const current = service;
  service = null;
  await current.shutdown();
}
