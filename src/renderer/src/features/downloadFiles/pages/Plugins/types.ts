import type { PluginConsentPreview } from '../../../../../../main/utils/downloadPlugins/types';

/** 本地插件待确认状态 */
export interface PluginPackageConsent {
  /** 操作类型 */
  action: 'install' | 'update';
  /** 目标插件标识 */
  id?: string;
  /** 插件来源路径 */
  sourcePath: string;
  /** 权限差异预览 */
  preview: PluginConsentPreview;
}
