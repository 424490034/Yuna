/**
 * Super Agent 旧调用点兼容层。
 *
 * 实际的模块校验、配置与进程守护在 superAgent/SuperAgentServiceRuntime；
 * 这里只提供原导出名，避免代理和 IDE 桥一次性大改。
 */
import { getOrCreateSuperAgentService } from '../../superAgent/SuperAgentServiceRuntime';
import { osaDataDir } from '../../superAgent/SuperAgentService';

export { osaDataDir };

// 当前监听端口
export function osaServerPort(): number | null {
  try {
    return getOrCreateSuperAgentService().getPort();
  } catch {
    return null;
  }
}

// 仅在已配置时确保后端运行
export async function ensureOsaServer(): Promise<number | null> {
  try {
    return await getOrCreateSuperAgentService().ensureStarted();
  } catch {
    return null;
  }
}

// 停止当前实例但保留模块配置
export async function stopOsaServer(): Promise<void> {
  try {
    await getOrCreateSuperAgentService().stopRunning();
  } catch {
    // 未初始化时忽略
  }
}
