import { t } from '../../../i18n';
import React from 'react';
import type {
  DownloadPluginConfig,
  DownloadPluginDescriptor,
} from '../../../../../../../main/utils/downloadPlugins/types';
import { DownloaderSwitch } from '../../../components/ui/Form';
import { PluginConfigForm } from './PluginConfigForm';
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
  /** 启用或停用 */
  onToggle: (plugin: DownloadPluginDescriptor, enabled: boolean) => void;
  /** 保存配置 */
  onSaveConfig: (
    plugin: DownloadPluginDescriptor,
    config: DownloadPluginConfig,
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
  onToggle,
  onSaveConfig,
}: PluginDetailProps) => (
  <DetailPanel>
    <DetailHeader>
      <DetailTitleBlock>
        <DetailTitle>{plugin.manifest.name}</DetailTitle>
        <DetailMeta>
          {plugin.manifest.id} · v{plugin.manifest.version} ·{' '}
          {plugin.manifest.author}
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
    <PluginPermissions manifest={plugin.manifest} />
    <PluginConfigForm
      key={plugin.manifest.id}
      plugin={plugin}
      saving={busy}
      onSave={(config) => onSaveConfig(plugin, config)}
    />
    <PluginLogsPanel key={`logs-${plugin.manifest.id}`} pluginId={plugin.manifest.id} />
  </DetailPanel>
);
