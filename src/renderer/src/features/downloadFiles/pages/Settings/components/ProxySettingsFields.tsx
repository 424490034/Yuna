import { localized, t } from '../../../i18n';
import React from 'react';
import styled from 'styled-components';
import type { ProxySettings } from '../../../../../apis/aria2/proxy';
import {
  DownloaderCheckbox,
  DownloaderInput,
  DownloaderSelect,
  DownloaderSwitch,
  DownloaderTextarea,
} from '../../../components/ui/Form';
import { DownloaderTheme } from '../../../styles/tokens';
import {
  ControlColumn,
  Row,
  RowHint,
  RowLabel,
  RowText,
} from './PanelStyles';

/** 代理协议选项 */
const PROTOCOL_OPTIONS = [
  { label: 'HTTP', value: 'http' },
  { label: 'HTTPS', value: 'https' },
  { label: 'SOCKS5', value: 'socks5' },
];

/** 作用域定义 */
const SCOPES: Array<{ key: keyof ProxySettings['scopes']; label: string }> = localized([
  { key: 'download', label: "Download engine" },
  { key: 'updateTrackers', label: "Tracker updates" },
  { key: 'updateApp', label: "App update" },
  { key: 'plugins', label: "Plugin network" },
]);

/** 作用域行 */
const ScopeRow = styled.label`
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.5;
  color: var(--dl-foreground);
`;

/** 代理字段属性 */
export interface ProxySettingsFieldsProps {
  /** 当前设置 */
  draft: ProxySettings;
  /** 设置变更 */
  onChange: (next: ProxySettings) => void;
}

/**
 * 代理设置字段
 * @param props 属性
 * @returns 代理字段
 */
export const ProxySettingsFields: React.FC<ProxySettingsFieldsProps> = ({
  draft,
  onChange,
}: ProxySettingsFieldsProps) => (
  <>
    <Row>
      <RowText>
        <RowLabel>{t("Enable proxy")}</RowLabel>
        <RowHint>{t("Manual proxy takes precedence over system proxy detection")}</RowHint>
      </RowText>
      <ControlColumn>
        <DownloaderSwitch
          checked={draft.enabled}
          ariaLabel={t("Enable proxy")}
          onChange={(enabled) => onChange({ ...draft, enabled })}
        />
      </ControlColumn>
    </Row>
    <Row>
      <RowText>
        <RowLabel>{t("Proxy protocol")}</RowLabel>
        <RowHint>{t("SOCKS5 is automatically bridged through a local HTTP proxy")}</RowHint>
      </RowText>
      <ControlColumn>
        <DownloaderSelect
          options={PROTOCOL_OPTIONS}
          value={draft.protocol}
          onChange={(event) =>
            onChange({
              ...draft,
              protocol: event.target.value as ProxySettings['protocol'],
            })
          }
        />
      </ControlColumn>
    </Row>
    <Row>
      <RowText>
        <RowLabel>{t("Host and port")}</RowLabel>
        <RowHint>{t("Do not include a scheme prefix or path")}</RowHint>
      </RowText>
      <ControlColumn>
        <DownloaderInput
          value={draft.host}
          aria-label={t("Proxy host")}
          onChange={(event) =>
            onChange({ ...draft, host: event.target.value })
          }
        />
        <DownloaderInput
          type="number"
          min={1}
          max={65535}
          value={String(draft.port)}
          aria-label={t("Proxy port")}
          onChange={(event) =>
            onChange({
              ...draft,
              port: Math.max(1, Number(event.target.value) || 1),
            })
          }
        />
      </ControlColumn>
    </Row>
    <Row>
      <RowText>
        <RowLabel>{t("Authentication")}</RowLabel>
        <RowHint>{t("Leave empty to use no username or password")}</RowHint>
      </RowText>
      <ControlColumn>
        <DownloaderInput
          value={draft.user}
          aria-label={t("Proxy username")}
          onChange={(event) =>
            onChange({ ...draft, user: event.target.value })
          }
        />
        <DownloaderInput
          type="password"
          value={draft.password}
          aria-label={t("Proxy password")}
          onChange={(event) =>
            onChange({ ...draft, password: event.target.value })
          }
        />
      </ControlColumn>
    </Row>
    <Row>
      <RowText>
        <RowLabel>{t("Scopes")}</RowLabel>
        <RowHint>{t("Only enabled scopes use this proxy")}</RowHint>
      </RowText>
      <ControlColumn>
        {SCOPES.map((scope) => (
          <ScopeRow key={scope.key}>
            <DownloaderCheckbox
              checked={draft.scopes[scope.key]}
              ariaLabel={scope.label}
              onChange={(event) =>
                onChange({
                  ...draft,
                  scopes: {
                    ...draft.scopes,
                    [scope.key]: event.target.checked,
                  },
                })
              }
            />
            {scope.label}
          </ScopeRow>
        ))}
      </ControlColumn>
    </Row>
    <Row>
      <RowText>
        <RowLabel>{t("Bypass list")}</RowLabel>
        <RowHint>{t("One domain or CIDR per line; .example.com is supported")}</RowHint>
      </RowText>
      <ControlColumn>
        <DownloaderTextarea
          value={draft.bypass.join('\n')}
          aria-label={t("Proxy bypass list")}
          onChange={(event) =>
            onChange({
              ...draft,
              bypass: event.target.value
                .split('\n')
                .map((item) => item.trim())
                .filter((item) => item.length > 0),
            })
          }
        />
      </ControlColumn>
    </Row>
  </>
);
