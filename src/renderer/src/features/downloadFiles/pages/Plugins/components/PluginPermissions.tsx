import React from 'react';
import type { DownloadPluginManifest } from '../../../../../../../main/utils/downloadPlugins/types';
import { CAPABILITY_TEXT, HOOK_TEXT } from '../constants';
import {
  Badge,
  BadgeRow,
  Notice,
  Section,
  SectionHint,
  SectionTitle,
} from '../sectionStyles';

/** 插件权限属性 */
export interface PluginPermissionsProps {
  /** 插件清单 */
  manifest: DownloadPluginManifest;
}

/**
 * 插件权限与钩子说明
 * @param props 权限属性
 * @returns 权限说明元素
 */
export const PluginPermissions: React.FC<PluginPermissionsProps> = ({
  manifest,
}: PluginPermissionsProps) => (
  <Section>
    <SectionTitle>能力与钩子</SectionTitle>
    <BadgeRow>
      {manifest.permissions.map((permission) => (
        <Badge key={permission}>{CAPABILITY_TEXT[permission]}</Badge>
      ))}
    </BadgeRow>
    <BadgeRow>
      {manifest.hooks.map((hook) => (
        <Badge key={hook} $tone="ok">
          {hook}
        </Badge>
      ))}
    </BadgeRow>
    {manifest.hooks.map((hook) => (
      <SectionHint key={hook}>
        {hook}：{HOOK_TEXT[hook]}
      </SectionHint>
    ))}
    <Notice>
      v1 仅运行内置可信插件，能力桥只暴露日志、应用信息、多语言、存储、元数据与站内通知；
      插件无法直接访问文件系统、网络与子进程。
    </Notice>
  </Section>
);
