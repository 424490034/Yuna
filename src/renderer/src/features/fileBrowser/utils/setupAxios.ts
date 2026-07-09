/**
 * 文件共享浏览器 — axios 配置
 * 独立于主应用 setupAxios，不依赖 Electron/Redux/Antd
 */
import axios, { AxiosError } from 'axios';
import { configure } from 'axios-hooks';

/** 获取 API 基础地址（文件浏览器所有 API 均在 Express 根路径，不使用 /api 前缀） */
const getBaseURL = (): string => window.location.origin;

/** 文件浏览器专用 axios 实例 */
export const axiosInstance = axios.create({
  baseURL: getBaseURL(),
  timeout: 30000,
  timeoutErrorMessage: '请求超时，请检查网络连接',
});

configure({
  axios: axiosInstance,
  cache: false,
});

/** 响应拦截 — 简化错误提示（不依赖 antd message） */
axiosInstance.interceptors.response.use(
  (response) => Promise.resolve(response),
  (error: AxiosError) => {
    if (error.code === 'ERR_CANCELED') {
      return Promise.reject(error);
    }

    const status = error?.response?.status;
    const message =
      typeof error?.response?.data === 'string'
        ? error.response.data
        : (error?.response?.data as { error?: string })?.error ?? '请求失败';

    if (status === 500 && message) {
      console.error('[文件浏览器] 服务器错误:', message);
    } else if (message) {
      console.error('[文件浏览器] 请求错误:', message);
    }

    return Promise.reject(error);
  },
);

/** 请求拦截 — 确保每次使用最新 origin */
axiosInstance.interceptors.request.use(async (config) => {
  config.baseURL = getBaseURL();

  if (config.method === 'get' && config.data) {
    config.params = config.data;
  }

  return config;
});

/** 暴露 setup 函数供入口脚本调用 */
export const setupFileBrowserAxios = (): void => {
  // 空函数，仅用于显式调用初始化
};
