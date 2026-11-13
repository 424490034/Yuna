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
const PROTOCOL_OPTIONS = [
  { label: '自动（UPnP + NAT-PMP）', value: 'auto' },
  { label: 'UPnP', value: 'upnp' },
  { label: 'NAT-PMP', value: 'natpmp' },
  { label: 'PCP（当前不可用）', value: 'pcp' },
];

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
              label: '端口可达检查',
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
      message.success('NAT 设置已保存');
    } catch (error) {
      message.error((error as Error).message || '保存失败');
    } finally {
      setSaving(false);
    }
  }, [draft, endpointText, message, refetchDomains, saveDomains, stunText]);

  return (
    <PanelBody>
      {domainsResult.loading && !draft ? (
        <StatusLine>
          <span>
            <Spinner $size={14} /> 正在读取 NAT 设置…
          </span>
        </StatusLine>
      ) : null}

      <PanelSection>
        <PanelTitle>协议能力</PanelTitle>
        <StatusCard>
          <BadgeRow>
            {capabilityBadges.map((item) => (
              <Badge
                key={item.label}
                $tone={item.supported ? 'ok' : 'warn'}
              >
                {item.label} {item.supported ? '可用' : '不可用'}
              </Badge>
            ))}
          </BadgeRow>
          <RowHint>
            PCP 当前未实现；选择 PCP 时会回退到 UPnP/NAT-PMP。
          </RowHint>
        </StatusCard>
      </PanelSection>

      {draft ? (
        <>
          <PanelSection>
            <PanelTitle>映射</PanelTitle>
            <Row>
              <RowText>
                <RowLabel>启用端口映射</RowLabel>
                <RowHint>向路由器申请 BT/DHT 端口映射</RowHint>
              </RowText>
              <ControlColumn>
                <DownloaderSwitch
                  checked={draft.enabled}
                  ariaLabel="启用端口映射"
                  onChange={(checked) => setField('enabled', checked)}
                />
              </ControlColumn>
            </Row>
            <Row>
              <RowText>
                <RowLabel>首选协议</RowLabel>
                <RowHint>自动模式会同时尝试 UPnP 与 NAT-PMP</RowHint>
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
                <RowLabel>映射 TTL（秒）</RowLabel>
                <RowHint>取值 1200 ~ 7200，到期前自动续期</RowHint>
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
                <RowLabel>网关地址</RowLabel>
                <RowHint>留空自动发现；填写 IPv4 可覆盖默认网关</RowHint>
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
                <RowLabel>网络变化时重映射</RowLabel>
                <RowHint>本机地址变化后自动刷新端口映射</RowHint>
              </RowText>
              <ControlColumn>
                <DownloaderSwitch
                  checked={draft.remapOnNetworkChange}
                  ariaLabel="网络变化时重映射"
                  onChange={(checked) =>
                    setField('remapOnNetworkChange', checked)
                  }
                />
              </ControlColumn>
            </Row>
          </PanelSection>

          <PanelSection>
            <PanelTitle>诊断</PanelTitle>
            <Row>
              <RowText>
                <RowLabel>STUN 服务</RowLabel>
                <RowHint>
                  每行一个 host:port；仅向所选服务器暴露公网地址，隐私优先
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
                <RowLabel>NAT 类型检测</RowLabel>
                <RowHint>通过多个 STUN 样本推断 NAT 类型</RowHint>
              </RowText>
              <ControlColumn>
                <DownloaderSwitch
                  checked={draft.natTypeDetectionEnabled}
                  ariaLabel="NAT 类型检测"
                  onChange={(checked) =>
                    setField('natTypeDetectionEnabled', checked)
                  }
                />
              </ControlColumn>
            </Row>
            <Row>
              <RowText>
                <RowLabel>端口可达检查</RowLabel>
                <RowHint>通过 HTTPS 端点检查外网端口可达性</RowHint>
              </RowText>
              <ControlColumn>
                <DownloaderSwitch
                  checked={draft.portReachabilityCheckEnabled}
                  ariaLabel="端口可达检查"
                  onChange={(checked) =>
                    setField('portReachabilityCheckEnabled', checked)
                  }
                />
              </ControlColumn>
            </Row>
            <Row>
              <RowText>
                <RowLabel>检查端点</RowLabel>
                <RowHint>每行一个 HTTPS 地址，最多 5 个</RowHint>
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
                <RowLabel>自动诊断</RowLabel>
                <RowHint>按间隔自动运行诊断并记录失败原因</RowHint>
              </RowText>
              <ControlColumn>
                <DownloaderSwitch
                  checked={draft.autoDiagnostic}
                  ariaLabel="自动诊断"
                  onChange={(checked) => setField('autoDiagnostic', checked)}
                />
              </ControlColumn>
            </Row>
            <Row>
              <RowText>
                <RowLabel>自动诊断间隔（秒）</RowLabel>
                <RowHint>取值 300 ~ 86400</RowHint>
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
              保存
            </DownloaderButton>
          </Actions>
        </>
      ) : null}
    </PanelBody>
  );
};
