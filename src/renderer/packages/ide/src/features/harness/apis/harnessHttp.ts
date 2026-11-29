/**
 * Harness 专用 HTTP 实例：与 IDE 共享同一 nodeServer 基址与后端就绪门控，
 * 但不引入 antd 的全局 message 拦截器（Harness 入口要保持轻量、不打包 antd）
 */
import axios, { type AxiosInstance } from 'axios';
import { StoreStorageKey } from '../../../consts/storage';
import { ensureBackendReady, waitBackendReady } from '../../../utils/backendReady';

/** 预加载脚本注入的 electron 桥接（本地最小声明） */
type ElectronWindowBridge = {
  electron?: {
    store?: { get: (key: string) => unknown };
    ipcRenderer?: unknown;
  };
};

/** 获取预加载 electron 桥接；非 Electron 渲染环境返回 undefined */
const getElectronBridge = (): ElectronWindowBridge['electron'] => {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as ElectronWindowBridge).electron;
};

/** 读取本地后端服务端口（优先读 electron-store，兜底按环境区分） */
export const getHarnessServePort = (): number => {
  const stored = getElectronBridge()?.store?.get(StoreStorageKey.LocalServePort);
  const portNum = typeof stored === 'number' ? stored : NaN;
  if (!Number.isNaN(portNum) && portNum > 0) return portNum;
  const env = (process.env.NODE_ENV ?? 'production').toLowerCase();
  return env === 'development' ? 13114 : 14520;
};

/** 派生 nodeServer /api 基址 */
const baseUrl = (): string => `http://127.0.0.1:${getHarnessServePort()}/api`;

/** 懒加载单例实例 */
let instance: AxiosInstance | null = null;

/** 创建实例并安装最小拦截器（冷启动门控 + 最新端口；无 UI 提示，错误由调用方分类） */
const createInstance = (): AxiosInstance => {
  const created = axios.create({ baseURL: baseUrl(), timeout: 30_000 });
  created.interceptors.request.use(async (config) => {
    // info Electron 环境下等待后端就绪，避免请求撞上后端未初始化
    if (getElectronBridge()?.ipcRenderer) {
      await waitBackendReady();
    }
    config.baseURL = baseUrl();
    // info GET 的参数统一走 params（契约里用 query 表达）
    if (config.method === 'get' && config.data && !config.params) {
      config.params = config.data;
    }
    return config;
  });
  return created;
};

/** 获取 Harness 专用 axios 实例（幂等创建） */
export function getHarnessHttp(): AxiosInstance {
  if (instance) return instance;
  // info 首次使用才接就绪信号，避免模块加载期产生 IPC 副作用
  ensureBackendReady();
  instance = createInstance();
  return instance;
}
