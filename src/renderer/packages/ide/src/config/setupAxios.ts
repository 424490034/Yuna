/** ide 独立页面 — axios 实例与全局拦截器配置 */
// 模块加载期只做纯声明，不创建实例、不安装拦截器；
// 首次实际使用（ensureAxios / axiosInstance 属性访问）时才惰性初始化，且全程幂等。
import { message } from 'antd';
import axios, { AxiosError, AxiosInstance } from 'axios';
import { configure } from 'axios-hooks';
import { StoreStorageKey } from '../consts/storage';
import { ensureBackendReady, waitBackendReady } from '../utils/backendReady';

/** 预加载脚本注入的 electron 桥接（本地最小声明，避免依赖全局类型注入） */
type ElectronWindowBridge = {
  electron?: {
    store?: {
      get: (key: string) => unknown;
    };
    ipcRenderer?: unknown;
  };
};

/** 获取预加载 electron 桥接；非 Electron 渲染环境返回 undefined */
const getElectronBridge = (): ElectronWindowBridge['electron'] => {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as ElectronWindowBridge).electron;
};

/** 获取本地后端服务端口（优先读取 electron-store，兜底按环境区分） */
export const getServePort = (): number => {
  const portUnknown = getElectronBridge()?.store?.get(
    StoreStorageKey.LocalServePort,
  );
  const portNum = typeof portUnknown === 'number' ? portUnknown : NaN;
  if (!Number.isNaN(portNum) && portNum > 0) return portNum;
  const env = (process.env.NODE_ENV ?? 'production').toLowerCase();
  return env === 'development' ? 13114 : 14520;
};

/** HTTP 500 且无任何可用文案时的中文兜底提示 */
const SERVER_ERROR_FALLBACK = '服务器错误';

/** 从响应体中提取非空字符串文案（message 优先，其次 error） */
const pickBodyMessage = (body: unknown): string | undefined => {
  if (!body || typeof body !== 'object') return undefined;
  const record = body as Record<string, unknown>;
  const messageText = record.message;
  if (typeof messageText === 'string' && messageText.trim()) {
    return messageText.trim();
  }
  const errorText = record.error;
  if (typeof errorText === 'string' && errorText.trim()) {
    return errorText.trim();
  }
  return undefined;
};

/** 解析 HTTP 500 的展示文案：响应体文案 > statusText > 中文兜底 */
export const pickServerErrorMessage = (error: unknown): string => {
  const errorRecord = error as
    | { response?: { data?: unknown; statusText?: unknown } }
    | null
    | undefined;
  const response = errorRecord?.response;
  // info 响应体业务文案优先，避免只提示 "Internal Server Error"
  const bodyText = pickBodyMessage(response?.data);
  if (bodyText) return bodyText;
  const statusText = response?.statusText;
  if (typeof statusText === 'string' && statusText.trim()) {
    return statusText.trim();
  }
  return SERVER_ERROR_FALLBACK;
};

/** 获取 API 基地址（nodeServer /api 路由） */
const getBaseURL = (): string => `http://127.0.0.1:${getServePort()}/api`;

/** 单例 axios 实例（首次 ensureAxios 时创建） */
let axiosSingleton: AxiosInstance | null = null;

/** axios-hooks 是否已注册当前实例（保证只注册一次） */
let hooksConfigured = false;

/** 创建 axios 实例并安装拦截器（仅供首次初始化调用） */
const createAxiosInstance = (): AxiosInstance => {
  const instance = axios.create({
    baseURL: getBaseURL(),
    timeout: 30000, // 默认 30 秒超时
    timeoutErrorMessage: '请求超时，请检查网络连接',
    // info 强制 fetch 通道：该环境 xhr adapter 存在请求挂起兼容问题（fetch/XHR 手写均正常，仅 axios xhr 挂起）
    adapter: 'fetch',
  });

  /** 响应拦截器：统一错误提示 */
  instance.interceptors.response.use(
    (response) => {
      return Promise.resolve(response);
    },
    (error: AxiosError) => {
      const status = error?.response?.status;
      if (status === 410) {
        const infoStr = (error?.response?.data as { message?: string } | null)
          ?.message;
        if (infoStr) message.info(infoStr);
      } else if (status === 500) {
        // info 500 只弹一次，文案优先取响应体，其次 statusText，最后中文兜底
        message.error(pickServerErrorMessage(error));
      } else if (error.code === 'ERR_CANCELED') {
        /* 请求取消，静默处理 */
      } else {
        const messageStr =
          typeof error?.response?.data === 'string'
            ? error.response?.data
            : '';
        if (messageStr) {
          message.error(messageStr);
        }
      }
      return Promise.reject(error);
    },
  );

  /** 请求拦截器：冷启动门控 + 最新端口 + GET 参数转换 */
  instance.interceptors.request.use(
    async (config) => {
      // info 冷启动门控：Electron 环境下等待后端就绪，避免请求撞上后端未初始化
      if (getElectronBridge()?.ipcRenderer) {
        await waitBackendReady();
      }
      // 确保每次请求都使用最新 baseURL（端口可能在启动时动态变化）
      config.baseURL = getBaseURL();

      if (config.method === 'get' && config.data) {
        config.params = config.data;
      }
      return config;
    },
    (error: AxiosError) => {
      return Promise.reject(error);
    },
  );

  return instance;
};

/** 确保 axios 实例与拦截器已初始化（幂等：多次调用只创建一次实例） */
export function ensureAxios(): AxiosInstance {
  if (axiosSingleton) return axiosSingleton;

  // info 首次初始化时接入后端就绪信号（避免模块加载期产生 IPC 副作用）
  ensureBackendReady();

  const instance = createAxiosInstance();
  axiosSingleton = instance;

  return instance;
}

/** 可调用代理目标：使 axiosInstance 保持可调用形态，让 apply trap 真实生效 */
const axiosTarget = (() => undefined) as unknown as AxiosInstance;

/** 惰性 axios 代理：首次属性访问 / 调用 / 赋值 / 探测时调用 ensureAxios() */
export const axiosInstance: AxiosInstance = new Proxy(axiosTarget, {
  get(_target, property) {
    const instance = ensureAxios();
    const value = Reflect.get(instance, property, instance) as unknown;
    // info 方法绑定到真实实例，避免解构调用时丢失 this
    return typeof value === 'function' ? value.bind(instance) : value;
  },
  set(_target, property, value) {
    return Reflect.set(ensureAxios(), property, value);
  },
  has(_target, property) {
    return Reflect.has(ensureAxios(), property);
  },
  apply(_target, _thisArg, argArray) {
    // info 转发到真实实例（axios 实例本身可调用）
    const instance = ensureAxios();
    return Reflect.apply(
      instance as unknown as (...args: unknown[]) => unknown,
      instance,
      argArray,
    );
  },
});

/** 初始化 axios 全局配置（显式入口，幂等；只在此注册 axios-hooks，避免影响主应用全局配置） */
export const setupIdeAxios = (): void => {
  if (hooksConfigured) return;

  const instance = ensureAxios();
  hooksConfigured = true;

  // info 注册到 axios-hooks，使本面板 useRequest 使用此实例
  configure({
    axios: instance,
    cache: false,
  });
};
