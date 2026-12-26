/**
 * Super Agent 窗口专属后端加载器 API 客户端。
 *
 * 所有请求都走 nodeServer；原生文件夹选择走 IPC（需要父窗口）。
 */
import {
  SUPER_AGENT_MODULE_ROUTES,
  type SuperAgentModuleSelection,
  type SuperAgentSnapshot,
} from '../../../../shared/superAgent/contracts';

// nodeServer 端口
function servePort(): number {
  const stored = (
    window as unknown as { electron?: { store?: { get: (key: string) => unknown } } }
  ).electron?.store?.get('LOCAL_SERVE_PORT');
  const value = typeof stored === 'number' ? stored : NaN;
  if (!Number.isNaN(value) && value > 0) {
    return value;
  }
  return (process.env.NODE_ENV ?? 'production').toLowerCase() === 'development' ? 13114 : 14520;
}

// 调用加载器管理接口
async function post<T>(path: string, body: unknown = {}): Promise<T> {
  // nodeServer 的宿主路由统一挂在 /api 下（/super-agent/... 裸路径会 404）
  const response = await fetch(`http://127.0.0.1:${servePort()}/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as {
    message?: string;
    detail?: string;
  };
  if (!response.ok) {
    throw new Error(data.message || data.detail || `请求失败（${response.status}）`);
  }
  return data as T;
}

// 读取加载器快照
export function readSuperAgentSnapshot(): Promise<SuperAgentSnapshot> {
  return post<SuperAgentSnapshot>(SUPER_AGENT_MODULE_ROUTES.snapshot.path);
}

// 提交模块文件夹选择
export function selectSuperAgentModule(selection: SuperAgentModuleSelection): Promise<SuperAgentSnapshot> {
  return post<SuperAgentSnapshot>(SUPER_AGENT_MODULE_ROUTES.selectModule.path, { selection });
}

// 清除模块配置
export function clearSuperAgentModule(): Promise<SuperAgentSnapshot> {
  return post<SuperAgentSnapshot>(SUPER_AGENT_MODULE_ROUTES.clearModule.path);
}

// 重新启动已配置模块
export function startSuperAgentModule(): Promise<SuperAgentSnapshot> {
  return post<SuperAgentSnapshot>(SUPER_AGENT_MODULE_ROUTES.start.path);
}

// 通过主进程原生对话框选择文件夹
export async function pickSuperAgentModuleFolder(): Promise<SuperAgentModuleSelection | null> {
  const ipc = (
    window as unknown as {
      electron?: {
        ipcRenderer?: { invokeMessage: (channel: string) => Promise<unknown> };
      };
    }
  ).electron?.ipcRenderer;
  if (!ipc) {
    throw new Error('当前窗口不支持选择文件夹');
  }
  const picked = await ipc.invokeMessage('super-agent:module:pick-folder');
  if (typeof picked !== 'object' || picked === null || Array.isArray(picked)) {
    return null;
  }
  const record = picked as Record<string, unknown>;
  return record.kind === 'folder' && typeof record.path === 'string'
    ? { kind: 'folder', path: record.path }
    : null;
}
