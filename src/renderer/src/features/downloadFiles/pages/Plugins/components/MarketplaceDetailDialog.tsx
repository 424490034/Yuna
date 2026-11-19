import { t } from '../../../i18n';
import React, { useMemo } from 'react';
import { Modal } from 'antd';
import type { DownloadPluginDescriptor } from '../../../../../../../main/utils/downloadPlugins/types';
import type { DownloadPluginMarketplaceItem } from '../../../../../../../main/utils/downloadPlugins/marketplaceTypes';
import type { RemoteMarketplaceItem } from '../../../../../../../main/utils/downloadPlugins/marketplaceRemote/types';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import { CAPABILITY_RISK_TEXT, CAPABILITY_TEXT } from '../constants';
import {
  DiagnosticGrid,
  DiagnosticLabel,
  DiagnosticValue,
  ModalBody,
  Mono,
} from '../packageStyles';
import {
  Badge,
  BadgeRow,
  Notice,
  SectionHint,
  SectionTitle,
} from '../sectionStyles';

/** 市场详情条目 */
export type MarketplaceDetailEntry =
  | { kind: 'official'; item: DownloadPluginMarketplaceItem }
  | { kind: 'remote'; item: RemoteMarketplaceItem };

/** 市场详情弹窗属性 */
export interface MarketplaceDetailDialogProps {
  /** 详情条目 */
  entry: MarketplaceDetailEntry;
  /** 已安装插件描述 */
  installed?: DownloadPluginDescriptor;
  /** 关闭弹窗 */
  onClose: () => void;
}

/** 拆分文案列表 */
const joinValues = (values: ReadonlyArray<string>): string =>
  values.length > 0 ? values.join(', ') : '—';

/**
 * 市场插件详情弹窗
 * @param props 弹窗属性
 * @returns 详情弹窗
 */
export const MarketplaceDetailDialog: React.FC<
  MarketplaceDetailDialogProps
> = ({ entry, installed, onClose }: MarketplaceDetailDialogProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const item = entry.item;
  const remote = entry.kind === 'remote' ? entry.item : null;

  /** 权限文案 */
  const permissions = useMemo(
    () =>
      (installed?.manifest.permissions ?? []).map(
        (permission) => CAPABILITY_TEXT[permission] ?? permission,
      ),
    [installed],
  );

  /** 可选权限文案 */
  const optionalPermissions = useMemo(
    () =>
      (installed?.manifest.optionalPermissions ?? []).map(
        (permission) => CAPABILITY_TEXT[permission] ?? permission,
      ),
    [installed],
  );

  /** 兼容性原因 */
  const compatibilityReasons = remote?.compatibility.reasons ?? [];

  return (
    <Modal
      open
      title={t('Plugin details')}
      footer={null}
      centered
      width={640}
      className="dl-confirm-modal"
      getContainer={() =>
        containerId
          ? (document.getElementById(containerId) as HTMLElement)
          : document.body
      }
      onCancel={onClose}
    >
      <ModalBody>
        <SectionTitle>{item.name}</SectionTitle>
        <SectionHint>
          {t('Version {0}', { '0': item.version })} · {item.author}
        </SectionHint>
        <SectionHint>{item.description}</SectionHint>
        <BadgeRow>
          {remote?.installed || entry.kind === 'official' ? (
            <Badge $tone="muted">{t('Installed')}</Badge>
          ) : null}
          {remote?.updateAvailable ? (
            <Badge $tone="ok">{t('Update available')}</Badge>
          ) : null}
          {remote?.revoked ? <Badge $tone="warn">{t('Revoked')}</Badge> : null}
          {remote?.blocked ? (
            <Badge $tone="warn">{t('Blocked')}</Badge>
          ) : null}
        </BadgeRow>

        <DiagnosticGrid>
          <DiagnosticLabel>{t('Publisher')}</DiagnosticLabel>
          <DiagnosticValue>{item.author}</DiagnosticValue>
          {remote?.authorUrl ? (
            <>
              <DiagnosticLabel>{t('Publisher page')}</DiagnosticLabel>
              <DiagnosticValue>
                <Mono>{remote.authorUrl}</Mono>
              </DiagnosticValue>
            </>
          ) : null}
          <DiagnosticLabel>{t('Signature key')}</DiagnosticLabel>
          <DiagnosticValue>
            <Mono>
              {remote?.signerKeyId ??
                (entry.kind === 'official' ? t('Built-in') : t('Unsigned'))}
            </Mono>
          </DiagnosticValue>
          {remote?.compatibility.engineRange ? (
            <>
              <DiagnosticLabel>{t('Engine requirement')}</DiagnosticLabel>
              <DiagnosticValue>
                <Mono>{remote.compatibility.engineRange}</Mono>
              </DiagnosticValue>
            </>
          ) : null}
        </DiagnosticGrid>

        <SectionTitle>{t('Permissions')}</SectionTitle>
        {permissions.length > 0 ? (
          <BadgeRow>
            {permissions.map((permission) => (
              <Badge key={permission}>{permission}</Badge>
            ))}
          </BadgeRow>
        ) : (
          <SectionHint>{t('No declared permissions')}</SectionHint>
        )}

        <SectionTitle>{t('Optional permissions')}</SectionTitle>
        {optionalPermissions.length > 0 ? (
          <BadgeRow>
            {optionalPermissions.map((permission) => (
              <Badge key={permission} $tone="ok">
                {permission}
              </Badge>
            ))}
          </BadgeRow>
        ) : (
          <SectionHint>{t('No declared permissions')}</SectionHint>
        )}

        {!installed ? (
          <Notice>
            {t('Permissions are reviewed when the package is installed.')}
          </Notice>
        ) : null}

        <SectionTitle>{t('Host permissions')}</SectionTitle>
        <BadgeRow>
          {remote?.compatibility.hostPermissions.length ? (
            remote.compatibility.hostPermissions.map((scope) => (
              <Badge key={scope}>{scope}</Badge>
            ))
          ) : (
            <Badge $tone="muted">{t('No declared host permissions')}</Badge>
          )}
        </BadgeRow>
        {remote ? (
          <SectionHint>
            {t('Host permission risk')} ·{' '}
            {CAPABILITY_RISK_TEXT[remote.compatibility.hostPermissionRisk]}
          </SectionHint>
        ) : null}

        {remote ? (
          <>
            <SectionTitle>{t('Compatibility')}</SectionTitle>
            <SectionHint>
              {remote.compatibility.compatible
                ? t('Compatible')
                : t('Incompatible')}
              {compatibilityReasons.length > 0
                ? ` · ${joinValues(compatibilityReasons)}`
                : ''}
            </SectionHint>
            <SectionTitle>{t('Security advisory')}</SectionTitle>
            {remote.advisory.blocked ? (
              <Notice>
                <div>{t('Blocked by security advisory')}</div>
                <div>
                  {t('Advisory details')}:{' '}
                  {joinValues(remote.advisory.advisoryIds)}
                </div>
                {remote.advisory.reason ? <div>{remote.advisory.reason}</div> : null}
                {remote.advisory.fixedVersion ? (
                  <div>
                    {t('Fixed version')}: {remote.advisory.fixedVersion}
                  </div>
                ) : null}
              </Notice>
            ) : (
              <SectionHint>{t('No security advisory')}</SectionHint>
            )}
            {remote.blockReasons.length > 0 ? (
              <Notice>{joinValues(remote.blockReasons)}</Notice>
            ) : null}
          </>
        ) : null}
      </ModalBody>
    </Modal>
  );
};
