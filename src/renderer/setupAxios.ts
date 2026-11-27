import { message } from 'antd';
import axios, { AxiosError } from 'axios';
import { configure } from 'axios-hooks';
import { StoreStorageKey } from './src/consts/storage';
import { waitBackendReady } from './src/utils/backendReady';

export const getServePort = (): number => {
  const portUnknown = window.electron?.store?.get(
    StoreStorageKey.LocalServePort,
  ) as unknown;
  const portNum = typeof portUnknown === 'number' ? portUnknown : NaN;
  if (!Number.isNaN(portNum) && portNum > 0) return portNum;
  const env = (process.env.NODE_ENV ?? 'production').toLowerCase();
  return env === 'development' ? 13114 : 14520;
};

const isHttpOrigin = () =>
  typeof window !== 'undefined' &&
  (window.location.protocol === 'http:' ||
    window.location.protocol === 'https:');

// 判断当前页面是否为 DLNA 手机遥控器入口
const isDLNARemotePage = () =>
  typeof window !== 'undefined' &&
  (window.location.pathname.endsWith('/dlna-remote') ||
    window.location.pathname.endsWith('/dlna-remote.html'));

export const getPublicApiBaseURL = (): string => {
  const apiOrigin = new URLSearchParams(window.location.search).get(
    'apiOrigin',
  );

  if (apiOrigin) {
    try {
      const parsed = new URL(apiOrigin);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      /* 忽略非法 apiOrigin */
    }
  }

  if (isHttpOrigin() && isDLNARemotePage()) {
    return window.location.origin;
  }

  return `http://127.0.0.1:${getServePort()}`;
};

const getBaseURL = (): string => `${getPublicApiBaseURL()}/api`;

export const axiosInstance = axios.create({
  baseURL: getBaseURL(),
  timeout: 30000, // 默认 30 秒超时
  timeoutErrorMessage: '请求超时，请检查网络连接',
});

configure({
  axios: axiosInstance,
  cache: false,
});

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
      const infoStr = error?.response?.statusText ?? '服务器错误';
      message.error(infoStr);
    } else if (error.code === 'ERR_CANCELED') {
      /* 请求取消，静默处理 */
    } else {
      const messageStr =
        typeof error?.response?.data === 'string' ? error.response?.data : '';
      if (messageStr) {
        message.error(messageStr);
      }
    }
    return Promise.reject(error);
  },
);

axiosInstance.interceptors.request.use(
  async (config) => {
    // info 冷启动门控：Electron 环境下等待后端就绪，避免请求撞上后端未初始化窗口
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

/* 判断是否为 AxiosError（拦截器已处理过提示，避免重复弹窗） */
const isHandledAxiosError = (input: unknown): boolean => {
  return input instanceof Error && 'isAxiosError' in input;
};

window.addEventListener('unhandledrejection', (event) => {
  const reason = event?.reason as unknown;
  if (isHandledAxiosError(reason)) return;
  const msg =
    typeof reason === 'string'
      ? reason
      : ((reason as { message?: string } | null)?.message ?? '操作失败');
  message.error(msg);
});

window.addEventListener('error', (event) => {
  const msg = event?.message ?? '运行时错误';
  message.error(msg);
});
