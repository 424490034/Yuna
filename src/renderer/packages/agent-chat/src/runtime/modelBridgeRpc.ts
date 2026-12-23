// info yuna 模型桥设置 RPC：nodeServer 调用与窗口身份解析（无 React 依赖）
import { NodeIPCServerUrl } from '../vendor/renderer/src/consts/request';
import { axiosInstance } from '../vendor/renderer/setupAxios';

// info nodeServer 设置 RPC 响应
export interface SettingsRpcResponse {
  // info 是否成功
  ok: boolean;
  // info 设置快照
  settings: Record<string, unknown> | null;
  // info 失败原因
  error?: string;
}

// info 判断是否为普通对象
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 读取当前窗口 yunaWinId（主进程按窗口解析工作区覆盖层）
export function readYunaWinId(): string | undefined {
  try {
    const value = new URLSearchParams(window.location.search).get('yunaWinId');
    return value && value.length > 0 ? value : undefined;
  } catch {
    return undefined;
  }
}

// info 是否具备真实设置通道（Electron preload 或 yuna 独立窗口壳）
export function canUseYunaSettingsTransport(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  return Boolean(window.yunaShell || window.electron?.ipcRenderer);
}

// info 调用 nodeServer 设置 RPC（失败返回 null，不伪造数据）
export async function postSettingsRpc(
  body: Record<string, unknown>,
): Promise<SettingsRpcResponse | null> {
  try {
    const yunaWinId = readYunaWinId();
    const response = await axiosInstance.post(NodeIPCServerUrl.IdeSettingsRpc, {
      ...body,
      ...(yunaWinId ? { yunaWinId } : {}),
    });
    const data: unknown = response?.data;
    if (!isRecord(data)) {
      return null;
    }
    return {
      ok: data.ok === true,
      settings: isRecord(data.settings) ? data.settings : null,
      error: typeof data.error === 'string' ? data.error : undefined,
    };
  } catch {
    return null;
  }
}
