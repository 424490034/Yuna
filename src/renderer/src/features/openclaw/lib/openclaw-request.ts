import { axiosInstance } from '../../../../setupAxios';
import { NodeIPCServerUrl } from '../../../consts/request';
import { trackUiEvent, startUiTiming } from './telemetry';

/** OpenClaw 请求配置 */
export type OpenClawRequestConfig<TData = unknown> = {
  /** 请求地址 */
  url: NodeIPCServerUrl;
  /** 请求方法 */
  method?: 'get' | 'post' | 'put' | 'delete';
  /** 请求数据 */
  data?: TData;
  /** 超时时间（毫秒） */
  timeout?: number;
};

/**
 * OpenClaw 请求封装
 * 配置格式与 useRequest 保持一致：{ url, method, data }
 * 直接返回响应数据，与 useRequest 行为一致
 */
export async function openClawRequest<T, TData = unknown>(
  config: OpenClawRequestConfig<TData>,
): Promise<T> {
  const method = config.method ?? 'post';
  const urlKey = typeof config.url === 'string' ? config.url : String(config.url);
  const stopTiming = startUiTiming('api:request', { url: urlKey, method });

  try {
    const response = await axiosInstance.request<T>({
      url: config.url,
      method,
      data: config.data,
      timeout: config.timeout,
    });
    trackUiEvent('api:response', { url: urlKey, status: response.status });
    return response.data;
  } catch (error) {
    trackUiEvent('api:error', { url: urlKey, error: error instanceof Error ? error.message : String(error) });
    throw error;
  } finally {
    stopTiming();
  }
}
