/**
 * 综合管理对外访问页面 — axios 配置
 * 使用当前页面 origin + /manage-api 作为 API 基地址
 * 复用 axios-hooks 全局配置，使原主题组件中的 useRequest 自动指向 manage-api
 */
import { message } from 'antd';
import axios, { AxiosError } from 'axios';
import { configure } from 'axios-hooks';

/**
 * 获取 manage-api 基地址
 * 始终使用当前页面 origin，API 前缀为 /manage-api
 */
const getManageApiBaseURL = (): string => {
  return `${window.location.origin}/manage-api`;
};

/** info axios 实例，baseURL 指向 manage-api */
export const axiosInstance = axios.create({
  baseURL: getManageApiBaseURL(),
  timeout: 30000,
  timeoutErrorMessage: '请求超时，请检查网络连接',
});

/** info 响应拦截器，统一错误提示 */
axiosInstance.interceptors.response.use(
  (response) => Promise.resolve(response),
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

/** info 请求拦截器，GET 请求自动将 data 转为 params */
axiosInstance.interceptors.request.use(
  (config) => {
    config.baseURL = getManageApiBaseURL();

    if (config.method === 'get' && config.data) {
      config.params = config.data;
    }

    return config;
  },
  (error: AxiosError) => Promise.reject(error),
);

/** info 标记是否已初始化，避免重复注册 */
let isInitialized = false;

/**
 * 初始化 manage-api axios 配置
 * 将 axios-hooks 全局配置注册收敛到此函数中，避免模块顶层副作用
 */
export const setupManageAxios = (): void => {
  if (isInitialized) return;

  isInitialized = true;

  // info 注册到 axios-hooks，使 useRequest 使用此实例
  configure({
    axios: axiosInstance,
    cache: false,
  });
};
