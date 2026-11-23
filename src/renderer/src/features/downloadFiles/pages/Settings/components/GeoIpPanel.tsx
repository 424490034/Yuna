import { localized, t } from '../../../i18n';
import React, { useCallback, useEffect, useState } from 'react';
import { DownloaderInput, DownloaderSelect, DownloaderSwitch } from '../../../components/ui/Form';
import { DownloaderButton } from '../../../components/ui/Button';
import { Spinner } from '../../../components/ui/Feedback';
import { useMessage } from '../../../../../hooks/useMessage';
import {
  useGetGeoIpStatus,
  useGetSettingsDomains,
  useSaveSettingsDomains,
  useUpdateGeoIpDatabase,
} from '../../../../../apis/aria2/settings';
import type { GeoIpSettings } from '../../../../../../../main/utils/aria2/settings/types';
import {
  Actions,
  Badge,
  BadgeRow,
  ControlColumn,
  PanelBody,
  PanelSection,
  PanelTitle,
  Row,
  RowHint,
  RowLabel,
  RowText,
  StatusCard,
  StatusLine,
} from './PanelStyles';

/** 数据源选项 */
const SOURCE_OPTIONS = localized([
  { label: "IP Location DB (public CSV)", value: 'ip-location-db' },
  { label: "DB-IP Lite (public CSV)", value: 'dbip-lite' },
  { label: "DB-IP Lite (public MMDB)", value: 'dbip-mmdb' },
  { label: "Custom address", value: 'custom' },
]);

/** 格式化体积 */
const formatBytes = (value: number): string => {
  if (value <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = value;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  return `${size.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
};

/** 格式化时间 */
const formatTime = (value: number): string =>
  value ? new Date(value).toLocaleString() : t("Never updated");

/**
 * GeoIP 数据库面板
 * 展示本地库状态、来源、自动更新与隐私提示
 */
export const GeoIpPanel: React.FC = () => {
  const message = useMessage();
  const [domainsResult, refetchDomains] = useGetSettingsDomains(true);
  const [statusResult, refetchStatus] = useGetGeoIpStatus();
  const [updating, updateDatabase] = useUpdateGeoIpDatabase();
  const [saving, setSaving] = useState(false);
  const [, saveDomains] = useSaveSettingsDomains();
  const [draft, setDraft] = useState<GeoIpSettings | null>(null);

  // 首次加载设置与状态
  useEffect(() => {
    void refetchDomains();
    void refetchStatus();
  }, [refetchDomains, refetchStatus]);

  // 同步设置域到草稿
  useEffect(() => {
    if (domainsResult.data?.geoip) {
      setDraft(domainsResult.data.geoip);
    }
  }, [domainsResult.data]);

  // 修改单个字段
  const setField = useCallback(
    <K extends keyof GeoIpSettings>(key: K, value: GeoIpSettings[K]) => {
      setDraft((previous) =>
        previous ? { ...previous, [key]: value } : previous,
      );
    },
    [],
  );

  // 保存设置
  const handleSave = useCallback(async () => {
    if (!draft) {
      return;
    }
    setSaving(true);
    try {
      await saveDomains({ data: { patch: { geoip: draft } } });
      await Promise.all([refetchDomains(), refetchStatus()]);
      message.success(t("GeoIP settings saved"));
    } catch (error) {
      message.error((error as Error).message || t("Save failed"));
    } finally {
      setSaving(false);
    }
  }, [draft, message, refetchDomains, refetchStatus, saveDomains]);

  // 手动更新数据库
  const handleUpdate = useCallback(async () => {
    try {
      await updateDatabase({ data: null });
      await Promise.all([refetchDomains(), refetchStatus()]);
      message.success(t("GeoIP database updated"));
    } catch (error) {
      message.error((error as Error).message || t("Update failed"));
    }
  }, [message, refetchDomains, refetchStatus, updateDatabase]);

  const status = statusResult.data;
  const busy = updating.loading || status?.isDownloading;

  return (
    <PanelBody>
      {domainsResult.loading && !draft ? (
        <StatusLine>
          <span>
            <Spinner $size={14} /> {t("Loading GeoIP settings...")}
          </span>
        </StatusLine>
      ) : null}

      <PanelSection>
        <PanelTitle>{t("Local database")}</PanelTitle>
        <StatusCard>
          <BadgeRow>
            <Badge $tone={status?.loaded ? 'ok' : 'muted'}>
              {status?.loaded ? t("Loaded") : t("Not loaded")}
            </Badge>
            {status?.fallbackActive ? (
              <Badge $tone="warn">{t("Fell back to the previous database")}</Badge>
            ) : null}
            {status?.hasDatabase ? (
              <Badge>{t("Entries")} {status.entryCount}</Badge>
            ) : null}
          </BadgeRow>
          <StatusLine>
            <span>{t("Version")}</span>
            <span>{status?.databaseVersion || '—'}</span>
          </StatusLine>
          <StatusLine>
            <span>{t("Size")}</span>
            <span>{formatBytes(status?.sizeBytes ?? 0)}</span>
          </StatusLine>
          <StatusLine>
            <span>{t("Last updated")}</span>
            <span>{formatTime(status?.lastUpdatedAt ?? 0)}</span>
          </StatusLine>
          <StatusLine>
            <span>{t("Recent error")}</span>
            <span>{status?.lastError || '—'}</span>
          </StatusLine>
          <RowHint>
            {t("Privacy: peer locations are looked up in the local database by default and are never sent to public APIs; public lookups happen only when explicitly allowed.")}
          </RowHint>
        </StatusCard>
        <Actions>
          <DownloaderButton
            variant="outline"
            loading={updating.loading}
            disabled={busy || !draft}
            onClick={() => void handleUpdate()}
          >
            {busy ? t("Updating...") : t("Update now")}
          </DownloaderButton>
        </Actions>
      </PanelSection>

      {draft ? (
        <PanelSection>
          <PanelTitle>{t("Settings")}</PanelTitle>
          <Row>
            <RowText>
              <RowLabel>{t("Enable local GeoIP")}</RowLabel>
              <RowHint>{t("When enabled, peer lookups prefer the local database")}</RowHint>
            </RowText>
            <ControlColumn>
              <DownloaderSwitch
                checked={draft.enabled}
                ariaLabel={t("Enable local GeoIP")}
                onChange={(checked) => setField('enabled', checked)}
              />
            </ControlColumn>
          </Row>
          <Row>
            <RowText>
              <RowLabel>{t("Data source")}</RowLabel>
              <RowHint>{t("Built-in sources use public CSV or MMDB files")}</RowHint>
            </RowText>
            <ControlColumn>
              <DownloaderSelect
                options={SOURCE_OPTIONS}
                value={draft.source}
                onChange={(event) =>
                  setField(
                    'source',
                    event.target.value as GeoIpSettings['source'],
                  )
                }
              />
            </ControlColumn>
          </Row>
          {draft.source === 'custom' ? (
            <Row>
              <RowText>
                <RowLabel>{t("Custom address")}</RowLabel>
                <RowHint>{t("Supports HTTP/HTTPS, CSV, plain text or MMDB")}</RowHint>
              </RowText>
              <ControlColumn>
                <DownloaderInput
                  placeholder="https://example.com/geoip.csv"
                  value={draft.customUrl}
                  onChange={(event) =>
                    setField('customUrl', event.target.value)
                  }
                />
              </ControlColumn>
            </Row>
          ) : null}
          <Row>
            <RowText>
              <RowLabel>{t("Auto-update")}</RowLabel>
              <RowHint>{t("Check and update the local database at intervals")}</RowHint>
            </RowText>
            <ControlColumn>
              <DownloaderSwitch
                checked={draft.autoUpdate}
                ariaLabel={t("Auto-update")}
                onChange={(checked) => setField('autoUpdate', checked)}
              />
            </ControlColumn>
          </Row>
          <Row>
            <RowText>
              <RowLabel>{t("Update interval (days)")}</RowLabel>
              <RowHint>{t("Range 1 ~ 365")}</RowHint>
            </RowText>
            <ControlColumn>
              <DownloaderInput
                type="number"
                min={1}
                max={365}
                value={String(draft.autoUpdateIntervalDays)}
                onChange={(event) =>
                  setField(
                    'autoUpdateIntervalDays',
                    Number(event.target.value) || 7,
                  )
                }
              />
            </ControlColumn>
          </Row>
          <Row>
            <RowText>
              <RowLabel>{t("Allow public fallback queries")}</RowLabel>
              <RowHint>
                {t("Disabled by default; when off, peer IPs are not sent publicly on local database misses")}
              </RowHint>
            </RowText>
            <ControlColumn>
              <DownloaderSwitch
                checked={draft.allowRemoteLookup}
                ariaLabel={t("Allow public fallback queries")}
                onChange={(checked) => setField('allowRemoteLookup', checked)}
              />
            </ControlColumn>
          </Row>
          <Actions>
            <DownloaderButton
              variant="primary"
              loading={saving}
              onClick={() => void handleSave()}
            >
              {t("Save")}
            </DownloaderButton>
          </Actions>
        </PanelSection>
      ) : null}
    </PanelBody>
  );
};
