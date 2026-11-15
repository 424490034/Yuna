import type { LogicFuncProps } from '../../../router';
import { getDownloadPluginRegistryAsync } from '../../../../downloadPlugins/registryAccess';
import {
  readPluginPermissions,
  updatePluginPermissions,
  type DownloadPluginPermissionState,
} from '../../../../downloadPlugins/permissionsStore';
import type { PluginGrantsMap } from '../../../../downloadPlugins/permissionTypes';

/** 插件权限操作 */
export type DownloadPluginPermissionAction =
  | 'get'
  | 'update'
  | 'grant'
  | 'revoke';

/** 插件权限请求 */
export interface DownloadPluginPermissionsRequest {
  /** 插件标识 */
  id: string;
  /** 操作类型 */
  action?: DownloadPluginPermissionAction;
  /** 单个权限 */
  permission?: string;
  /** 授予记录补丁 */
  grants?: PluginGrantsMap;
}

/** 插件权限响应 */
export type DownloadPluginPermissionsResponse = DownloadPluginPermissionState;

type PermissionsProps = LogicFuncProps<
  DownloadPluginPermissionsRequest,
  DownloadPluginPermissionsResponse
>;

/** 构造授予补丁 */
const buildPatch = ({
  action = 'get',
  permission,
  grants,
}: DownloadPluginPermissionsRequest): PluginGrantsMap => {
  if (action === 'update') {
    return grants ?? {};
  }
  if (action === 'grant' || action === 'revoke') {
    if (!permission) {
      throw new Error('权限名称不能为空');
    }
    return { [permission]: action === 'grant' ? 'granted' : 'denied' };
  }
  return {};
};

/**
 * 查询或更新插件权限授予记录
 * @param props 请求参数
 * @returns 最新权限状态
 */
export default async function manageDownloadPluginPermissions({
  requestBody,
}: PermissionsProps): Promise<DownloadPluginPermissionsResponse> {
  const body = requestBody.body;
  if (!body.id || typeof body.id !== 'string') {
    throw new Error('插件标识不能为空');
  }
  const registry = await getDownloadPluginRegistryAsync();
  const manifest = registry.getManifest(body.id);
  if (!manifest) {
    throw new Error(`插件不存在：${body.id}`);
  }
  if ((body.action ?? 'get') === 'get') {
    return readPluginPermissions(manifest);
  }
  return updatePluginPermissions(manifest, buildPatch(body));
}
