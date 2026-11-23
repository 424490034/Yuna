import React from 'react';
import type { PluginGrantsMap } from '../../../../../../../main/utils/downloadPlugins/types';
import type { PluginHookRankControls } from '../hooks/usePluginHookRank';
import type { PluginPackageConsent } from '../types';
import { PluginConsentDialog } from './PluginConsentDialog';
import { PluginHookRankDialog } from './PluginHookRankDialog';

/** 插件页对话框参数 */
export interface PluginsDialogsProps {
  /** 钩子排序编辑器是否打开 */
  hookRankOpen: boolean;
  /** 钩子排序控制 */
  hookRank: PluginHookRankControls;
  /** 关闭钩子排序编辑器 */
  onCloseHookRank: () => void;
  /** 待确认的权限差异 */
  consent: PluginPackageConsent | null;
  /** 包操作是否进行中 */
  packageBusy: boolean;
  /** 确认权限差异 */
  onConfirmConsent: (grants: PluginGrantsMap) => void;
  /** 关闭权限确认 */
  onCancelConsent: () => void;
}

/**
 * 插件页对话框集合
 * @param props 对话框参数
 * @returns 对话框元素
 */
export const PluginsDialogs: React.FC<PluginsDialogsProps> = ({
  hookRankOpen,
  hookRank,
  onCloseHookRank,
  consent,
  packageBusy,
  onConfirmConsent,
  onCancelConsent,
}: PluginsDialogsProps) => (
  <>
    {hookRankOpen ? (
      <PluginHookRankDialog controls={hookRank} onClose={onCloseHookRank} />
    ) : null}
    {consent ? (
      <PluginConsentDialog
        key={`${consent.sourcePath}-${consent.preview.manifest.version}`}
        preview={consent.preview}
        busy={packageBusy}
        onConfirm={onConfirmConsent}
        onCancel={onCancelConsent}
      />
    ) : null}
  </>
);
