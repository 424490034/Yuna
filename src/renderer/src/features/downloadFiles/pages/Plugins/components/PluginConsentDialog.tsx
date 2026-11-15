import { t } from '../../../i18n';
import React, { useCallback, useMemo, useState } from 'react';
import { Modal } from 'antd';
import type {
  PluginConsentPreview,
  PluginGrantsMap,
} from '../../../../../../../main/utils/downloadPlugins/permissionTypes';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import { DownloaderSwitch } from '../../../components/ui/Form';
import { CAPABILITY_RISK, CAPABILITY_RISK_TEXT, CAPABILITY_TEXT } from '../constants';
import {
  BadgeRow,
  Badge,
  Notice,
  PermissionHint,
  PermissionLabel,
  PermissionRow,
  PermissionText,
  SectionHint,
} from '../sectionStyles';

/** 权限确认对话框属性 */
export interface PluginConsentDialogProps {
  /** 权限差异预览 */
  preview: PluginConsentPreview;
  /** 是否提交中 */
  busy: boolean;
  /** 确认回调 */
  onConfirm: (grants: PluginGrantsMap) => void;
  /** 取消回调 */
  onCancel: () => void;
}

/**
 * 插件新增权限确认对话框
 * @param props 对话框属性
 * @returns 对话框元素
 */
export const PluginConsentDialog: React.FC<PluginConsentDialogProps> = ({
  preview,
  busy,
  onConfirm,
  onCancel,
}: PluginConsentDialogProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const [grants, setGrants] = useState<PluginGrantsMap>(() => ({
    ...preview.grants,
  }));
  const diff = preview.diff;
  const optional = useMemo(() => diff.optionalPermissionsAdded, [diff]);

  /** 切换可选权限 */
  const toggleGrant = useCallback((permission: string, granted: boolean) => {
    setGrants((current) => ({
      ...current,
      [permission]: granted ? 'granted' : 'denied',
    }));
  }, []);

  return (
    <Modal
      open
      title={t('Review new plugin permissions')}
      okText={t('Confirm and continue')}
      cancelText={t('Cancel')}
      confirmLoading={busy}
      cancelButtonProps={{ disabled: busy }}
      closable={!busy}
      mask={{ closable: !busy }}
      centered
      className="dl-confirm-modal"
      getContainer={() =>
        containerId
          ? (document.getElementById(containerId) as HTMLElement)
          : document.body
      }
      onOk={() => onConfirm(grants)}
      onCancel={onCancel}
    >
      <Notice>
        {t(
          '{0} v{1} requests new permissions. Review every addition before continuing.',
          {
            '0': preview.manifest.name,
            '1': preview.manifest.version,
          },
        )}
      </Notice>
      {diff.permissionsAdded.length > 0 ? (
        <>
          <SectionHint>{t('New required permissions')}</SectionHint>
          <BadgeRow>
            {diff.permissionsAdded.map((permission) => (
              <Badge key={permission}>
                {CAPABILITY_TEXT[
                  permission as keyof typeof CAPABILITY_TEXT
                ] ?? permission}
                {' · '}
                {CAPABILITY_RISK_TEXT[
                  CAPABILITY_RISK[
                    permission as keyof typeof CAPABILITY_RISK
                  ] ?? 'medium'
                ]}
              </Badge>
            ))}
          </BadgeRow>
        </>
      ) : null}
      {optional.length > 0 ? (
        <>
          <SectionHint>
            {t('New optional permissions default to denied')}
          </SectionHint>
          {optional.map((permission) => (
            <PermissionRow key={permission}>
              <PermissionText>
                <PermissionLabel>
                  {CAPABILITY_TEXT[
                    permission as keyof typeof CAPABILITY_TEXT
                  ] ?? permission}
                </PermissionLabel>
                <PermissionHint>
                  {CAPABILITY_RISK_TEXT[
                    CAPABILITY_RISK[
                      permission as keyof typeof CAPABILITY_RISK
                    ] ?? 'medium'
                  ]}{' '}
                  · {grants[permission] === 'granted' ? t('Granted') : t('Denied')}
                </PermissionHint>
              </PermissionText>
              <DownloaderSwitch
                checked={grants[permission] === 'granted'}
                disabled={busy}
                ariaLabel={t('Toggle {0} permission', {
                  '0': permission,
                })}
                onChange={(checked) => toggleGrant(permission, checked)}
              />
            </PermissionRow>
          ))}
        </>
      ) : null}
      {diff.commandsAdded.length > 0 ? (
        <>
          <SectionHint>{t('New plugin commands')}</SectionHint>
          <BadgeRow>
            {diff.commandsAdded.map((command) => (
              <Badge key={command}>{command}</Badge>
            ))}
          </BadgeRow>
        </>
      ) : null}
      {diff.hooksAdded.length > 0 ? (
        <>
          <SectionHint>{t('New plugin hooks')}</SectionHint>
          <BadgeRow>
            {diff.hooksAdded.map((hook) => (
              <Badge key={hook} $tone="ok">
                {hook}
              </Badge>
            ))}
          </BadgeRow>
        </>
      ) : null}
      {diff.scriptEntryChanged ? (
        <SectionHint>
          {t('Script entry changed from {0} to {1}', {
            '0': diff.scriptEntryChanged.from ?? t('none'),
            '1': diff.scriptEntryChanged.to ?? t('none'),
          })}
        </SectionHint>
      ) : null}
    </Modal>
  );
};
