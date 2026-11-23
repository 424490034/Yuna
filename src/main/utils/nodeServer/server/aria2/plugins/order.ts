import type { LogicFuncProps } from '../../../router';
import { isDownloadPluginHookName } from '../../../../downloadPlugins/order';
import type { DownloadPluginHookName } from '../../../../downloadPlugins/types';
import type { DownloadPluginOrderSettings } from '../../../../downloadPlugins/orderTypes';
import { getDownloadPluginRegistryAsync } from '../../../../downloadPlugins/registryAccess';

/** 插件排序操作 */
export type DownloadPluginOrderAction = 'set' | 'reset' | 'set-hook';

/** 更新插件排序请求 */
export interface UpdateDownloadPluginOrderRequest {
  /** 排序操作 */
  action: DownloadPluginOrderAction;
  /** 插件完整顺序，action 为 set 时必填 */
  order?: string[];
  /** 钩子名称，action 为 set-hook 时必填 */
  hook?: DownloadPluginHookName;
  /** 按钩子的排序覆盖，action 为 set-hook 时必填 */
  hookOrder?: string[];
}

/** 更新插件排序响应 */
export interface UpdateDownloadPluginOrderResponse {
  /** 更新后的排序设置 */
  settings: DownloadPluginOrderSettings;
}

type UpdateDownloadPluginOrderProps = LogicFuncProps<
  UpdateDownloadPluginOrderRequest,
  UpdateDownloadPluginOrderResponse
>;

/**
 * 校验插件标识列表
 * @param value 原始值
 * @returns 合法插件标识列表
 */
const readPluginIds = (value: unknown): string[] => {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new Error('插件顺序必须为字符串数组');
  }
  return value as string[];
};

/**
 * 更新下载插件排序
 * @param props 请求参数
 * @returns 更新后的排序设置
 */
export default async function updateDownloadPluginOrder({
  requestBody,
}: UpdateDownloadPluginOrderProps): Promise<UpdateDownloadPluginOrderResponse> {
  const { action, order, hook, hookOrder } = requestBody.body;
  const registry = await getDownloadPluginRegistryAsync();
  if (action === 'set') {
    return { settings: registry.setOrder(readPluginIds(order)) };
  }
  if (action === 'reset') {
    return { settings: registry.resetOrder() };
  }
  if (action === 'set-hook') {
    if (!isDownloadPluginHookName(hook)) {
      throw new Error('插件钩子不合法');
    }
    return {
      settings: registry.setHookRank(hook, readPluginIds(hookOrder)),
    };
  }
  throw new Error('不支持的插件排序操作');
}
