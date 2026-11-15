import { t } from '../../../i18n';
import React, { useMemo } from 'react';
import type {
  DownloadPluginCapabilityName,
  DownloadPluginDescriptor,
  PluginGrantsMap,
} from '../../../../../../../main/utils/downloadPlugins/types';
import { DownloaderSwitch } from '../../../components/ui/Form';
import {
  CAPABILITY_RISK,
  CAPABILITY_RISK_TEXT,
  CAPABILITY_TEXT,
  HOOK_TEXT,
  RISK_ORDER,
  type CapabilityRisk,
} from '../constants';
import {
  Badge,
  BadgeRow,
  Notice,
  PermissionHint,
  PermissionLabel,
  PermissionRow,
  PermissionText,
  Section,
  SectionHint,
  SectionTitle,
} from '../sectionStyles';

/** 插件权限属性 */
export interface PluginPermissionsProps {
  /** 插件描述 */
  plugin: DownloadPluginDescriptor;
  /** 是否操作中 */
  busy: boolean;
  /** 更新可选权限授予 */
  onUpdateGrants: (patch: PluginGrantsMap) => void;
}

/**
 * 插件权限与钩子说明
 * @param props 权限属性
 * @returns 权限说明元素
 */
export const PluginPermissions: React.FC<PluginPermissionsProps> = ({
  plugin,
  busy,
  onUpdateGrants,
}: PluginPermissionsProps) => {
  const { manifest } = plugin;
  const optional = manifest.optionalPermissions ?? [];
  const grants = plugin.grants ?? {};
  const requiredGroups = useMemo(() => {
    const groups: Record<CapabilityRisk, DownloadPluginCapabilityName[]> = {
      high: [],
      medium: [],
      low: [],
    };
    manifest.permissions.forEach((permission) => {
      groups[CAPABILITY_RISK[permission] ?? 'medium'].push(permission);
    });
    return groups;
  }, [manifest.permissions]);

  return (
    <Section>
      <SectionTitle>{t('Capabilities and hooks')}</SectionTitle>
      <SectionHint>
        {t('Required permissions are always granted to this plugin.')}
      </SectionHint>
      {RISK_ORDER.map((risk) => {
        const items = requiredGroups[risk];
        if (items.length === 0) {
          return null;
        }
        return (
          <React.Fragment key={risk}>
            <SectionHint>{CAPABILITY_RISK_TEXT[risk]}</SectionHint>
            <BadgeRow>
              {items.map((permission) => (
                <Badge key={permission} $tone={risk === 'high' ? 'warn' : 'muted'}>
                  {CAPABILITY_TEXT[permission]}
                </Badge>
              ))}
            </BadgeRow>
          </React.Fragment>
        );
      })}
      {optional.length > 0 ? (
        <>
          <SectionHint>
            {t(
              'Optional permissions default to denied. Revoking a permission blocks the matching plugin capability immediately.',
            )}
          </SectionHint>
          {optional.map((permission) => {
            const granted = grants[permission] === 'granted';
            return (
              <PermissionRow key={permission}>
                <PermissionText>
                  <PermissionLabel>
                    {CAPABILITY_TEXT[permission]}
                  </PermissionLabel>
                  <PermissionHint>
                    {CAPABILITY_RISK_TEXT[CAPABILITY_RISK[permission]]} ·{' '}
                    {granted ? t('Granted') : t('Denied')}
                  </PermissionHint>
                </PermissionText>
                <DownloaderSwitch
                  checked={granted}
                  disabled={busy || manifest.builtin}
                  ariaLabel={t('Toggle {0} permission', {
                    '0': CAPABILITY_TEXT[permission],
                  })}
                  onChange={(checked) =>
                    onUpdateGrants({
                      [permission]: checked ? 'granted' : 'denied',
                    })
                  }
                />
              </PermissionRow>
            );
          })}
        </>
      ) : null}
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
};
