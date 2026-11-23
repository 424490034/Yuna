import { t } from '../../../i18n';
import React from 'react';
import type {
  DownloadPluginConfig,
  DownloadPluginDescriptor,
  PluginGrantsMap,
} from '../../../../../../../main/utils/downloadPlugins/types';
import type { DownloadPluginDiagnosticsItem } from '../../../../../../../main/utils/downloadPlugins/external';
import { DownloaderSwitch } from '../../../components/ui/Form';
import { PluginCommands } from './PluginCommands';
import { PluginConfigForm } from './PluginConfigForm';
import { PluginDiagnostics } from './PluginDiagnostics';
import { PluginLogsPanel } from './PluginLogsPanel';
import { PluginPermissions } from './PluginPermissions';
import {
  DetailDesc,
  DetailHeader,
  DetailMeta,
  DetailPanel,
  DetailTitle,
  DetailTitleBlock,
} from '../styles';
import { Actions, Badge } from '../sectionStyles';

/** 插件详情属性 */
export interface PluginDetailProps {
  /** 插件描述 */
  plugin: DownloadPluginDescriptor;
  /** 是否操作中 */
  busy: boolean;
  /** 诊断条目 */
  diagnostics?: DownloadPluginDiagnosticsItem;
  /** 诊断是否加载中 */
  diagnosticsLoading: boolean;
  /** 刷新诊断 */
  onRefreshDiagnostics: () => void;
  /** 启用或停用 */
  onToggle: (plugin: DownloadPluginDescriptor, enabled: boolean) => void;
  /** 保存配置 */
  onSaveConfig: (
    plugin: DownloadPluginDescriptor,
    config: DownloadPluginConfig,
  ) => void;
  /** 更新可选权限授予 */
  onUpdateGrants: (
    plugin: DownloadPluginDescriptor,
    patch: PluginGrantsMap,
  ) => void;
}

/**
 * 插件详情
 * @param props 详情属性
 * @returns 插件详情元素
 */
export const PluginDetail: React.FC<PluginDetailProps> = ({
  plugin,
  busy,
  diagnostics,
  diagnosticsLoading,
  onRefreshDiagnostics,
  onToggle,
  onSaveConfig,
  onUpdateGrants,
}: PluginDetailProps) => (
  <DetailPanel>
    <DetailHeader>
      <DetailTitleBlock>
        <DetailTitle>{plugin.manifest.name}</DetailTitle>
        <DetailMeta>
          {t('{0} · v{1} · {2}', {
            '0': plugin.manifest.id,
            '1': plugin.manifest.version,
            '2': plugin.manifest.author,
          })}
        </DetailMeta>
        <DetailDesc>{plugin.manifest.description}</DetailDesc>
      </DetailTitleBlock>
      <Actions>
        <Badge $tone={plugin.enabled ? 'ok' : 'muted'}>
          {plugin.enabled ? t("Enabled") : t("Disabled")}
        </Badge>
        <DownloaderSwitch
          checked={plugin.enabled}
          disabled={busy}
          ariaLabel={t("Enable {0}", { "0": plugin.manifest.name })}
          onChange={(checked) => onToggle(plugin, checked)}
        />
      </Actions>
    </DetailHeader>
    <PluginPermissions
      plugin={plugin}
      busy={busy}
      onUpdateGrants={(patch) => onUpdateGrants(plugin, patch)}
    />
    <PluginDiagnostics
      item={diagnostics}
      loading={diagnosticsLoading}
      onRefresh={onRefreshDiagnostics}
    />
    <PluginConfigForm
      key={plugin.manifest.id}
      plugin={plugin}
      saving={busy}
      onSave={(config) => onSaveConfig(plugin, config)}
    />
    <PluginCommands key={`commands-${plugin.manifest.id}`} plugin={plugin} />
    <PluginLogsPanel key={`logs-${plugin.manifest.id}`} pluginId={plugin.manifest.id} />
  </DetailPanel>
);
