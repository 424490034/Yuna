// info ACP 握手客户端标识：部分 CLI 要求客户端元数据（名称/版本须非空）
// info 版本优先取 Electron app 版本，非 Electron 环境（单测）回退常量

// info 客户端名称（对外标识）
const ACP_CLIENT_NAME = 'yuan-platform';

// info 回退版本（非 Electron 环境）
const FALLBACK_VERSION = '1.0.0';

// info 客户端信息形状（ACP initialize clientInfo）
export interface AcpClientInfo {
  // info 客户端名称
  name: string;
  // info 客户端版本
  version: string;
}

// info 解析客户端信息（惰性读取 Electron app 版本，失败回退常量）
export function getAcpClientInfo(): AcpClientInfo {
  let version = FALLBACK_VERSION;
  try {
    // info 延迟 require：避免单测/纯 Node 环境无 electron 时崩溃
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electron = require('electron') as { app?: { getVersion?: () => string } };
    if (typeof electron.app?.getVersion === 'function') {
      version = electron.app.getVersion();
    }
  } catch {
    // info 非 Electron 环境：回退常量版本
  }
  return { name: ACP_CLIENT_NAME, version };
}
