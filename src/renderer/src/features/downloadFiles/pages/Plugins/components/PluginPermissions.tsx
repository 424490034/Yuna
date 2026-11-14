import { t } from '../../../i18n';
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
    <SectionTitle>{t("Capabilities and hooks")}</SectionTitle>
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
        {hook}: {HOOK_TEXT[hook]}
      </SectionHint>
    ))}
    <Notice>
      {t(
        'Built-in plugins use trusted host code. External plugins can be declarative rule packages or QuickJS sandbox scripts. Scripts cannot access Node.js, the file system, the network or child processes unless a declared host capability is granted.',
      )}
    </Notice>
  </Section>
);
