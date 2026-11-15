import type { LogicFuncProps } from '../../../router';
import { getDownloadPluginRegistryAsync } from '../../../../downloadPlugins/registryAccess';
import {
  createExternalPluginManager,
  type DownloadPluginDiagnostics,
  type DownloadPluginInstallOutcome,
} from '../../../../downloadPlugins/external';
import type { PluginGrantsMap } from '../../../../downloadPlugins/permissionTypes';

/** 更新外部插件请求 */
export interface UpdateDownloadPluginRequest {
  /** 插件标识 */
  id: string;
  /** 插件来源目录或 zip 路径 */
  sourcePath: string;
  /** 用户是否已确认权限差异 */
  confirm?: boolean;
  /** 用户授予的可选权限 */
  grants?: PluginGrantsMap;
}

/** 更新外部插件响应 */
export type UpdateDownloadPluginResponse = DownloadPluginInstallOutcome & {
  /** 操作完成后的诊断快照 */
  diagnostics?: DownloadPluginDiagnostics;
};

type UpdateDownloadPluginProps = LogicFuncProps<
  UpdateDownloadPluginRequest,
  UpdateDownloadPluginResponse
>;

/**
 * 更新外部下载插件
 * @param props 请求参数
 * @returns 更新结果或权限确认请求
 */
export default async function updateDownloadPlugin({
  requestBody,
}: UpdateDownloadPluginProps): Promise<UpdateDownloadPluginResponse> {
  const { id, sourcePath, confirm, grants } = requestBody.body;
  if (!id || typeof id !== 'string') {
    throw new Error('插件标识不能为空');
  }
  if (!sourcePath || typeof sourcePath !== 'string') {
    throw new Error('插件来源路径不能为空');
  }
  const registry = await getDownloadPluginRegistryAsync();
  const manager = createExternalPluginManager({ registry });
  const preview = await manager.inspectUpdate(id, sourcePath, grants);
  if (preview.requiresConfirmation && !confirm) {
    return { status: 'consent-required', preview };
  }
  const result = await manager.update(id, sourcePath, {
    requireConsent: true,
    confirm: true,
    grants,
  });
  return {
    status: 'installed',
    plugin: result.plugin,
    record: result.record,
    diagnostics: manager.getDiagnostics(),
  };
}
