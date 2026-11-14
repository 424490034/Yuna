import type { LogicFuncProps } from '../../../router';
import { getDownloadPluginRegistryAsync } from '../../../../downloadPlugins/registryAccess';
import type { DownloadPluginDescriptor } from '../../../../downloadPlugins/types';

/** 启用或停用插件请求 */
export interface ToggleDownloadPluginRequest {
  /** 插件标识 */
  id: string;
  /** 是否启用 */
  enabled: boolean;
}

/** 启用或停用插件响应 */
export interface ToggleDownloadPluginResponse {
  /** 更新后的插件 */
  plugin: DownloadPluginDescriptor;
}

type ToggleDownloadPluginProps = LogicFuncProps<
  ToggleDownloadPluginRequest,
  ToggleDownloadPluginResponse
>;

/**
 * 启用或停用下载插件
 * @param props 请求参数
 * @returns 更新后的插件
 */
export default async function toggleDownloadPlugin({
  requestBody,
}: ToggleDownloadPluginProps): Promise<ToggleDownloadPluginResponse> {
  const { id, enabled } = requestBody.body;
  if (!id || typeof enabled !== 'boolean') {
    throw new Error('插件标识与启用状态不能为空');
  }
  return {
    plugin: (await getDownloadPluginRegistryAsync()).setEnabled(id, enabled),
  };
}
