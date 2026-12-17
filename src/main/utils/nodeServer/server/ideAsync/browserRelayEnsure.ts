// info Browser Relay 通用保活：读取引擎版本、升级扩展文件并拉起中继服务

import { getIdeToolWorkerClient } from '../../../ai/tools/ide/IdeToolWorkerClient';
import { readBundledEngineVersion } from '../../../ai/tools/ide/engineVersion';
import { resolveBrowserRelayEngineBuild } from '../../../aiRuntime/ide/browser/browserRelayCore';
import { ensureBrowserRelayExtensionUpgrade } from '../../../aiRuntime/ide/browser/browserRelayUpgradeAssembly';

/** 读取当前引擎版本：优先随包清单，缺少时回退 worker 握手版本，失败不阻断状态查询 */
export async function readBrowserRelayEngineVersion(): Promise<string> {
  const bundled = await readBundledEngineVersion();
  if (bundled) {
    return bundled;
  }
  try {
    return await getIdeToolWorkerClient().getEngineVersion();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[browserRelay] 读取引擎版本失败: ${message}`);
    return '';
  }
}

/** 进行中的 ensure 请求：并发触发复用同一个流程，避免同时重写扩展目录互相冲突 */
let ensureInFlight: Promise<{ engineVersion: string; engineBuild: string }> | null = null;

/** 确保扩展升级与中继服务就绪：前后各做一次升级装配，覆盖 worker 启动后的扩展状态变化 */
export async function ensureBrowserRelayReady(): Promise<{
  engineVersion: string;
  engineBuild: string;
}> {
  if (ensureInFlight) {
    return ensureInFlight;
  }
  ensureInFlight = (async () => {
    const engineVersion = await readBrowserRelayEngineVersion();
    const engineBuild = resolveBrowserRelayEngineBuild();
    await ensureBrowserRelayExtensionUpgrade(engineVersion, engineBuild);
    await getIdeToolWorkerClient().ensureBrowserRelay();
    await ensureBrowserRelayExtensionUpgrade(engineVersion, engineBuild);
    return { engineVersion, engineBuild };
  })();
  try {
    return await ensureInFlight;
  } finally {
    ensureInFlight = null;
  }
}
