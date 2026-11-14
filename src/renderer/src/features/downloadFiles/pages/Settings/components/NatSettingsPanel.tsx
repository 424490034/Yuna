import { localized, t } from '../../../i18n';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { DownloaderInput, DownloaderSelect, DownloaderSwitch, DownloaderTextarea } from '../../../components/ui/Form';
import { DownloaderButton } from '../../../components/ui/Button';
import { Spinner } from '../../../components/ui/Feedback';
import { useMessage } from '../../../../../hooks/useMessage';
import {
  useGetNatCapabilities,
} from '../../../../../apis/aria2/nat';
import {
  useGetSettingsDomains,
  useSaveSettingsDomains,
} from '../../../../../apis/aria2/settings';
import type { NatSettings } from '../../../../../../../main/utils/aria2/settings/types';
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

/** 协议选项 */
const PROTOCOL_OPTIONS = localized([
  { label: "Auto (UPnP + NAT-PMP)", value: 'auto' },
  { label: 'UPnP', value: 'upnp' },
  { label: 'NAT-PMP', value: 'natpmp' },
  { label: "PCP (currently unavailable)", value: 'pcp' },
]);

/** 将文本行拆为列表 */
const splitLines = (value: string): string[] =>
  value
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

/**
 * NAT 设置面板
 * 展示协议能力、映射参数与诊断开关
 */
export const NatSettingsPanel: React.FC = () => {
  const message = useMessage();
  const [domainsResult, refetchDomains] = useGetSettingsDomains(true);
  const [capabilitiesResult] = useGetNatCapabilities();
  const [saving, setSaving] = useState(false);
  const [, saveDomains] = useSaveSettingsDomains();
  const [draft, setDraft] = useState<NatSettings | null>(null);
  const [stunText, setStunText] = useState('');
  const [endpointText, setEndpointText] = useState('');

  // 首次读取设置域
  useEffect(() => {
    void refetchDomains();
  }, [refetchDomains]);

  // 同步设置域到草稿
  useEffect(() => {
    const nat = domainsResult.data?.nat;
    if (!nat) {
      return;
    }
    setDraft(nat);
    setStunText(nat.stunServers.join('\n'));
    setEndpointText(nat.portCheckerEndpoints.join('\n'));
  }, [domainsResult.data]);

  // 修改单个字段
  const setField = useCallback(
    <K extends keyof NatSettings>(key: K, value: NatSettings[K]) => {
      setDraft((previous) =>
        previous ? { ...previous, [key]: value } : previous,
      );
    },
    [],
  );

  // 能力徽标
  const capabilities = capabilitiesResult.data;
  const capabilityBadges = useMemo(
    () =>
      capabilities
        ? [
            { label: 'UPnP', supported: capabilities.upnp },
            { label: 'NAT-PMP', supported: capabilities.natpmp },
            { label: 'PCP', supported: capabilities.pcp },
            { label: 'STUN', supported: capabilities.stun },
            {
              label: t("Port reachability check"),
              supported: capabilities.portReachability,
            },
          ]
        : [],
    [capabilities],
  );

  // 保存设置
  const handleSave = useCallback(async () => {
    if (!draft) {
      return;
    }
    setSaving(true);
    try {
      await saveDomains({
        data: {
          patch: {
            nat: {
              ...draft,
              stunServers: splitLines(stunText),
              portCheckerEndpoints: splitLines(endpointText),
            },
          },
        },
      });
      await refetchDomains();
      message.success(t("NAT settings saved"));
    } catch (error) {
      message.error((error as Error).message || t("Save failed"));
    } finally {
      setSaving(false);
    }
  }, [draft, endpointText, message, refetchDomains, saveDomains, stunText]);

  return (
    <PanelBody>
      {domainsResult.loading && !draft ? (
        <StatusLine>
          <span>
            <Spinner $size={14} /> {t("Loading NAT settings...")}
          </span>
        </StatusLine>
      ) : null}

      <PanelSection>
        <PanelTitle>{t("Protocol capabilities")}</PanelTitle>
        <StatusCard>
          <BadgeRow>
            {capabilityBadges.map((item) => (
              <Badge
                key={item.label}
                $tone={item.supported ? 'ok' : 'warn'}
              >
                {item.label} {item.supported ? t("Available") : t("Unavailable")}
              </Badge>
            ))}
          </BadgeRow>
          <RowHint>
            {t("PCP is not implemented; selecting PCP falls back to UPnP/NAT-PMP.")}
          </RowHint>
        </StatusCard>
      </PanelSection>

      {draft ? (
        <>
          <PanelSection>
            <PanelTitle>{t("Mapping")}</PanelTitle>
            <Row>
              <RowText>
                <RowLabel>{t("Enable port mapping")}</RowLabel>
                <RowHint>{t("Request BT/DHT port mappings from the router")}</RowHint>
              </RowText>
              <ControlColumn>
                <DownloaderSwitch
                  checked={draft.enabled}
                  ariaLabel={t("Enable port mapping")}
                  onChange={(checked) => setField('enabled', checked)}
                />
              </ControlColumn>
            </Row>
            <Row>
              <RowText>
                <RowLabel>{t("Preferred protocol")}</RowLabel>
                <RowHint>{t("Auto mode tries both UPnP and NAT-PMP")}</RowHint>
              </RowText>
              <ControlColumn>
                <DownloaderSelect
                  options={PROTOCOL_OPTIONS}
                  value={draft.preferredProtocol}
                  onChange={(event) =>
                    setField(
                      'preferredProtocol',
                      event.target.value as NatSettings['preferredProtocol'],
                    )
                  }
                />
              </ControlColumn>
            </Row>
            <Row>
              <RowText>
                <RowLabel>{t("Mapping TTL (seconds)")}</RowLabel>
                <RowHint>{t("Range 1200 ~ 7200; renews automatically before expiry")}</RowHint>
              </RowText>
              <ControlColumn>
                <DownloaderInput
                  type="number"
                  min={1200}
                  max={7200}
                  value={String(draft.mappingTtl)}
                  onChange={(event) =>
                    setField('mappingTtl', Number(event.target.value) || 1200)
                  }
                />
              </ControlColumn>
            </Row>
            <Row>
              <RowText>
                <RowLabel>{t("Gateway address")}</RowLabel>
                <RowHint>{t("Leave empty for auto-discovery; enter an IPv4 address to override the default gateway")}</RowHint>
              </RowText>
              <ControlColumn>
                <DownloaderInput
                  placeholder="192.168.1.1"
                  value={draft.gateway}
                  onChange={(event) => setField('gateway', event.target.value)}
                />
              </ControlColumn>
            </Row>
            <Row>
              <RowText>
                <RowLabel>{t("Remap on network change")}</RowLabel>
                <RowHint>{t("Refresh port mapping automatically when the local address changes")}</RowHint>
              </RowText>
              <ControlColumn>
                <DownloaderSwitch
                  checked={draft.remapOnNetworkChange}
                  ariaLabel={t("Remap on network change")}
                  onChange={(checked) =>
                    setField('remapOnNetworkChange', checked)
                  }
                />
              </ControlColumn>
            </Row>
          </PanelSection>

          <PanelSection>
            <PanelTitle>{t("Diagnostics")}</PanelTitle>
            <Row>
              <RowText>
                <RowLabel>{t("STUN servers")}</RowLabel>
                <RowHint>
                  {t("One host:port per line; the public address is exposed only to the selected servers for privacy")}
                </RowHint>
              </RowText>
              <ControlColumn>
                <DownloaderTextarea
                  value={stunText}
                  onChange={(event) => setStunText(event.target.value)}
                />
              </ControlColumn>
            </Row>
            <Row>
              <RowText>
                <RowLabel>{t("NAT type detection")}</RowLabel>
                <RowHint>{t("Infer NAT type from multiple STUN samples")}</RowHint>
              </RowText>
              <ControlColumn>
                <DownloaderSwitch
                  checked={draft.natTypeDetectionEnabled}
                  ariaLabel={t("NAT type detection")}
                  onChange={(checked) =>
                    setField('natTypeDetectionEnabled', checked)
                  }
                />
              </ControlColumn>
            </Row>
            <Row>
              <RowText>
                <RowLabel>{t("Port reachability check")}</RowLabel>
                <RowHint>{t("Check external port reachability through an HTTPS endpoint")}</RowHint>
              </RowText>
              <ControlColumn>
                <DownloaderSwitch
                  checked={draft.portReachabilityCheckEnabled}
                  ariaLabel={t("Port reachability check")}
                  onChange={(checked) =>
                    setField('portReachabilityCheckEnabled', checked)
                  }
                />
              </ControlColumn>
            </Row>
            <Row>
              <RowText>
                <RowLabel>{t("Check endpoints")}</RowLabel>
                <RowHint>{t("One HTTPS address per line, up to 5")}</RowHint>
              </RowText>
              <ControlColumn>
                <DownloaderTextarea
                  value={endpointText}
                  onChange={(event) => setEndpointText(event.target.value)}
                />
              </ControlColumn>
            </Row>
            <Row>
              <RowText>
                <RowLabel>{t("Auto diagnostics")}</RowLabel>
                <RowHint>{t("Run diagnostics automatically at intervals and record failure reasons")}</RowHint>
              </RowText>
              <ControlColumn>
                <DownloaderSwitch
                  checked={draft.autoDiagnostic}
                  ariaLabel={t("Auto diagnostics")}
                  onChange={(checked) => setField('autoDiagnostic', checked)}
                />
              </ControlColumn>
            </Row>
            <Row>
              <RowText>
                <RowLabel>{t("Auto diagnostics interval (seconds)")}</RowLabel>
                <RowHint>{t("Range 300 ~ 86400")}</RowHint>
              </RowText>
              <ControlColumn>
                <DownloaderInput
                  type="number"
                  min={300}
                  max={86400}
                  value={String(draft.diagnosticIntervalSec)}
                  onChange={(event) =>
                    setField(
                      'diagnosticIntervalSec',
                      Number(event.target.value) || 3600,
                    )
                  }
                />
              </ControlColumn>
            </Row>
          </PanelSection>

          <Actions>
            <DownloaderButton
              variant="primary"
              loading={saving}
              onClick={() => void handleSave()}
            >
              {t("Save")}
            </DownloaderButton>
          </Actions>
        </>
      ) : null}
    </PanelBody>
  );
};
