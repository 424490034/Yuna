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
const SCOPES: Array<{ key: keyof ProxySettings['scopes']; label: string }> = [
  { key: 'download', label: '下载引擎' },
  { key: 'updateTrackers', label: 'Tracker 更新' },
  { key: 'updateApp', label: '应用更新' },
  { key: 'plugins', label: '插件网络' },
];

/** 作用域行 */
const ScopeRow = styled.label`
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: ${DownloaderTheme.fontSize.small};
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
        <RowLabel>启用代理</RowLabel>
        <RowHint>手动代理优先于系统代理自动检测</RowHint>
      </RowText>
      <ControlColumn>
        <DownloaderSwitch
          checked={draft.enabled}
          ariaLabel="启用代理"
          onChange={(enabled) => onChange({ ...draft, enabled })}
        />
      </ControlColumn>
    </Row>
    <Row>
      <RowText>
        <RowLabel>代理协议</RowLabel>
        <RowHint>SOCKS5 会自动转换为本地 HTTP 桥接</RowHint>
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
        <RowLabel>主机与端口</RowLabel>
        <RowHint>不要包含协议前缀或路径</RowHint>
      </RowText>
      <ControlColumn>
        <DownloaderInput
          value={draft.host}
          aria-label="代理主机"
          onChange={(event) =>
            onChange({ ...draft, host: event.target.value })
          }
        />
        <DownloaderInput
          type="number"
          min={1}
          max={65535}
          value={String(draft.port)}
          aria-label="代理端口"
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
        <RowLabel>认证</RowLabel>
        <RowHint>留空表示不使用用户名密码</RowHint>
      </RowText>
      <ControlColumn>
        <DownloaderInput
          value={draft.user}
          aria-label="代理用户名"
          onChange={(event) =>
            onChange({ ...draft, user: event.target.value })
          }
        />
        <DownloaderInput
          type="password"
          value={draft.password}
          aria-label="代理密码"
          onChange={(event) =>
            onChange({ ...draft, password: event.target.value })
          }
        />
      </ControlColumn>
    </Row>
    <Row>
      <RowText>
        <RowLabel>作用域</RowLabel>
        <RowHint>仅启用的作用域会使用该代理</RowHint>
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
        <RowLabel>绕过列表</RowLabel>
        <RowHint>每行一个域名或 CIDR，支持 .example.com</RowHint>
      </RowText>
      <ControlColumn>
        <DownloaderTextarea
          value={draft.bypass.join('\n')}
          aria-label="代理绕过列表"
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
