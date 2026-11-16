import type { LogicFuncProps } from '../../../router';
import { getDownloadPluginRegistryAsync } from '../../../../downloadPlugins/registryAccess';
import {
  createExternalPluginManager,
  type DownloadPluginDiagnostics,
  type DownloadPluginInstallOutcome,
} from '../../../../downloadPlugins/external';
import type { PluginGrantsMap } from '../../../../downloadPlugins/permissionTypes';

/** 安装外部插件请求 */
export interface InstallDownloadPluginRequest {
  /** 插件来源目录、zip 或 yunaext 路径 */
  sourcePath: string;
  /** 用户是否已确认权限差异 */
  confirm?: boolean;
  /** 用户授予的可选权限 */
  grants?: PluginGrantsMap;
}

/** 安装外部插件响应 */
export type InstallDownloadPluginResponse = DownloadPluginInstallOutcome & {
  /** 操作完成后的诊断快照 */
  diagnostics?: DownloadPluginDiagnostics;
};

type InstallDownloadPluginProps = LogicFuncProps<
  InstallDownloadPluginRequest,
  InstallDownloadPluginResponse
>;

/**
 * 安装外部下载插件
 * @param props 请求参数
 * @returns 安装结果或权限确认请求
 */
export default async function installDownloadPlugin({
  requestBody,
}: InstallDownloadPluginProps): Promise<InstallDownloadPluginResponse> {
  const { sourcePath, confirm, grants } = requestBody.body;
  if (!sourcePath || typeof sourcePath !== 'string') {
    throw new Error('插件来源路径不能为空');
  }
  const registry = await getDownloadPluginRegistryAsync();
  const manager = createExternalPluginManager({ registry });
  const preview = await manager.inspectInstall(sourcePath, grants);
  if (preview.requiresConfirmation && !confirm) {
    return { status: 'consent-required', preview };
  }
  const result = await manager.install(sourcePath, {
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
