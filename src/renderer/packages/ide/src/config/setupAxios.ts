/** ide 独立页面 — axios 实例与全局拦截器配置 */
import { message } from 'antd';
import axios, { AxiosError } from 'axios';
import { configure } from 'axios-hooks';
import { StoreStorageKey } from '../consts/storage';
import { waitBackendReady } from '../utils/backendReady';

/** 获取本地后端服务端口（优先读取 electron-store，兜底按环境区分） */
export const getServePort = (): number => {
  const portUnknown = window.electron?.store?.get(
    StoreStorageKey.LocalServePort,
  ) as unknown;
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
const getBaseURL = (): string => `http://localhost:${getServePort()}/api`;

/** axios 实例 */
export const axiosInstance = axios.create({
  baseURL: getBaseURL(),
  timeout: 30000, // 默认 30 秒超时
  timeoutErrorMessage: '请求超时，请检查网络连接',
});

/** 响应拦截器：统一错误提示 */
axiosInstance.interceptors.response.use(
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
      if(messageStr) {
        message.error(messageStr);
      }
    }
    return Promise.reject(error);
  },
);

/** 请求拦截器：冷启动门控 + 最新端口 + GET 参数转换 */
axiosInstance.interceptors.request.use(
  async (config) => {
    // info 冷启动门控：Electron 环境下等待后端就绪，避免请求撞上后端未初始化
    if (typeof window !== 'undefined' && window.electron?.ipcRenderer) {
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

/** 标记是否已初始化，避免重复注册 */
let isInitialized = false;

/** 初始化 axios 全局配置（收敛到入口调用） */
export const setupIdeAxios = (): void => {
  if (isInitialized) return;

  isInitialized = true;

  // info 注册到 axios-hooks，使 useRequest 使用此实例
  configure({
    axios: axiosInstance,
    cache: false,
  });
};
