import type { LogicFuncProps } from '../../../router';
import { getDownloadPluginRegistryAsync } from '../../../../downloadPlugins/registryAccess';
import type { DownloadPluginDescriptor } from '../../../../downloadPlugins/types';

/** 更新插件配置请求 */
export interface UpdateDownloadPluginConfigRequest {
  /** 插件标识 */
  id: string;
  /** 配置补丁 */
  patch: Record<string, unknown>;
}

/** 更新插件配置响应 */
export interface UpdateDownloadPluginConfigResponse {
  /** 更新后的插件 */
  plugin: DownloadPluginDescriptor;
}

type UpdateDownloadPluginConfigProps = LogicFuncProps<
  UpdateDownloadPluginConfigRequest,
  UpdateDownloadPluginConfigResponse
>;

/**
 * 更新下载插件配置
 * @param props 请求参数
 * @returns 更新后的插件
 */
export default async function updateDownloadPluginConfig({
  requestBody,
}: UpdateDownloadPluginConfigProps): Promise<UpdateDownloadPluginConfigResponse> {
  const { id, patch } = requestBody.body;
  if (!id || !patch || typeof patch !== 'object') {
    throw new Error('插件标识与配置补丁不能为空');
  }
  return {
    plugin: (await getDownloadPluginRegistryAsync()).updateConfig(id, patch),
  };
}
