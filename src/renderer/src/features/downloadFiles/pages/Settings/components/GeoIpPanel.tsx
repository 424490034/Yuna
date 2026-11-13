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
const SOURCE_OPTIONS = [
  { label: 'IP Location DB（公共 CSV）', value: 'ip-location-db' },
  { label: 'DB-IP Lite（公共 CSV）', value: 'dbip-lite' },
  { label: '自定义地址', value: 'custom' },
];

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
  value ? new Date(value).toLocaleString() : '从未更新';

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
      message.success('GeoIP 设置已保存');
    } catch (error) {
      message.error((error as Error).message || '保存失败');
    } finally {
      setSaving(false);
    }
  }, [draft, message, refetchDomains, refetchStatus, saveDomains]);

  // 手动更新数据库
  const handleUpdate = useCallback(async () => {
    try {
      await updateDatabase({ data: null });
      await Promise.all([refetchDomains(), refetchStatus()]);
      message.success('GeoIP 数据库已更新');
    } catch (error) {
      message.error((error as Error).message || '更新失败');
    }
  }, [message, refetchDomains, refetchStatus, updateDatabase]);

  const status = statusResult.data;
  const busy = updating.loading || status?.isDownloading;

  return (
    <PanelBody>
      {domainsResult.loading && !draft ? (
        <StatusLine>
          <span>
            <Spinner $size={14} /> 正在读取 GeoIP 设置…
          </span>
        </StatusLine>
      ) : null}

      <PanelSection>
        <PanelTitle>本地数据库</PanelTitle>
        <StatusCard>
          <BadgeRow>
            <Badge $tone={status?.loaded ? 'ok' : 'muted'}>
              {status?.loaded ? '已加载' : '未加载'}
            </Badge>
            {status?.fallbackActive ? (
              <Badge $tone="warn">已回退到旧库</Badge>
            ) : null}
            {status?.hasDatabase ? (
              <Badge>条目 {status.entryCount}</Badge>
            ) : null}
          </BadgeRow>
          <StatusLine>
            <span>版本</span>
            <span>{status?.databaseVersion || '—'}</span>
          </StatusLine>
          <StatusLine>
            <span>体积</span>
            <span>{formatBytes(status?.sizeBytes ?? 0)}</span>
          </StatusLine>
          <StatusLine>
            <span>最近更新</span>
            <span>{formatTime(status?.lastUpdatedAt ?? 0)}</span>
          </StatusLine>
          <StatusLine>
            <span>最近错误</span>
            <span>{status?.lastError || '—'}</span>
          </StatusLine>
          <RowHint>
            隐私提示：节点位置默认只查本地库，不外发公网 API；仅当显式允许时才会回退到公网查询。
          </RowHint>
        </StatusCard>
        <Actions>
          <DownloaderButton
            variant="outline"
            loading={updating.loading}
            disabled={busy || !draft}
            onClick={() => void handleUpdate()}
          >
            {busy ? '更新中…' : '立即更新'}
          </DownloaderButton>
        </Actions>
      </PanelSection>

      {draft ? (
        <PanelSection>
          <PanelTitle>设置</PanelTitle>
          <Row>
            <RowText>
              <RowLabel>启用本地 GeoIP</RowLabel>
              <RowHint>启用后节点查询优先使用本地数据库</RowHint>
            </RowText>
            <ControlColumn>
              <DownloaderSwitch
                checked={draft.enabled}
                ariaLabel="启用本地 GeoIP"
                onChange={(checked) => setField('enabled', checked)}
              />
            </ControlColumn>
          </Row>
          <Row>
            <RowText>
              <RowLabel>数据源</RowLabel>
              <RowHint>内置源为公开 CSV，适合直接解析</RowHint>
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
                <RowLabel>自定义地址</RowLabel>
                <RowHint>支持 HTTP/HTTPS，CSV 或文本格式</RowHint>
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
              <RowLabel>自动更新</RowLabel>
              <RowHint>按间隔检查并更新本地数据库</RowHint>
            </RowText>
            <ControlColumn>
              <DownloaderSwitch
                checked={draft.autoUpdate}
                ariaLabel="自动更新"
                onChange={(checked) => setField('autoUpdate', checked)}
              />
            </ControlColumn>
          </Row>
          <Row>
            <RowText>
              <RowLabel>更新间隔（天）</RowLabel>
              <RowHint>取值 1 ~ 365</RowHint>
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
              <RowLabel>允许公网回退查询</RowLabel>
              <RowHint>
                默认关闭；关闭后本地库未命中时不会向公网发送节点 IP
              </RowHint>
            </RowText>
            <ControlColumn>
              <DownloaderSwitch
                checked={draft.allowRemoteLookup}
                ariaLabel="允许公网回退查询"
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
              保存
            </DownloaderButton>
          </Actions>
        </PanelSection>
      ) : null}
    </PanelBody>
  );
};
