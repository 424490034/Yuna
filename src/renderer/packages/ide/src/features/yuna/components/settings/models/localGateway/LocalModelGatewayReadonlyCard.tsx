// info 编码 CLI 本地 API 网关只读卡片：工具、供应商模型、全局网关地址与运行状态

import { useCallback, useState } from 'react';
import { Button, Tag } from 'antd';
import { CopyOutlined, EyeInvisibleOutlined, EyeOutlined } from '@ant-design/icons';

import type { LocalModelGatewayReadonlyView } from '../../../../../../../../../../shared/ide/localModelGateway';
import { useI18n } from '../../../../i18n';
import { copyLocalGatewayText } from './localGatewayClipboard';

// info 只读卡片入参
export interface LocalModelGatewayReadonlyCardProps {
  // info 只读条目
  entry: LocalModelGatewayReadonlyView;
}

// info 脱敏 API Key
function maskApiKey(apiKey: string): string {
  if (apiKey.length <= 12) return '••••••••';
  return `${apiKey.slice(0, 16)}…`;
}

// info 编码 CLI 本地 API 网关只读卡片
export function LocalModelGatewayReadonlyCard(props: LocalModelGatewayReadonlyCardProps) {
  const { entry } = props;
  const { t } = useI18n();
  // info 最近一次复制目标
  const [copied, setCopied] = useState<string | null>(null);
  // info 是否明文展示 API Key
  const [keyVisible, setKeyVisible] = useState(false);

  // info 复制并短暂反馈
  const handleCopy = useCallback(async (text: string) => {
    const ok = await copyLocalGatewayText(text);
    if (ok) {
      setCopied(text);
      window.setTimeout(() => setCopied(null), 1500);
    }
  }, []);

  return (
    <div className="ref-local-gateway-card ref-local-gateway-card--readonly">
      <div className="ref-local-gateway-card-head">
        <div className="ref-local-gateway-card-title-block">
          <div className="ref-local-gateway-card-title">
            {entry.providerLabel}
            <Tag className="ref-local-gateway-tool-tag">{entry.toolLabel}</Tag>
          </div>
          <div className="ref-local-gateway-card-tags">
            <Tag>{entry.modelLabel}</Tag>
            <Tag className={entry.running ? 'is-running' : 'is-stopped'}>
              {entry.running
                ? t('settings.localModelGateway.readonly.running')
                : t('settings.localModelGateway.readonly.stopped')}
            </Tag>
          </div>
        </div>
      </div>

      <div className="ref-local-gateway-section">
        <div className="ref-local-gateway-section-title">
          {t('settings.localModelGateway.readonly.addressTitle')}
        </div>
        <div className="ref-local-gateway-host-row">
          <code className="ref-local-gateway-host-addr">{entry.baseUrl}</code>
          <Button
            size="small"
            type="text"
            icon={<CopyOutlined />}
            title={t('settings.localModelGateway.copy')}
            aria-label={t('settings.localModelGateway.copy')}
            onClick={() => void handleCopy(entry.baseUrl)}
          />
          {copied === entry.baseUrl ? (
            <span className="ref-local-gateway-copied">{t('settings.localModelGateway.copied')}</span>
          ) : null}
        </div>
      </div>

      <div className="ref-local-gateway-section">
        <div className="ref-local-gateway-section-title">
          {t('settings.localModelGateway.apiKeyTitle')}
        </div>
        <div className="ref-local-gateway-key-row">
          <code className="ref-local-gateway-key">
            {keyVisible ? entry.apiKey : maskApiKey(entry.apiKey)}
          </code>
          <Button
            size="small"
            type="text"
            icon={keyVisible ? <EyeInvisibleOutlined /> : <EyeOutlined />}
            title={keyVisible ? t('settings.localModelGateway.hideKey') : t('settings.localModelGateway.showKey')}
            aria-label={keyVisible ? t('settings.localModelGateway.hideKey') : t('settings.localModelGateway.showKey')}
            onClick={() => setKeyVisible((visible) => !visible)}
          />
          <Button
            size="small"
            type="text"
            icon={<CopyOutlined />}
            title={t('settings.localModelGateway.copy')}
            aria-label={t('settings.localModelGateway.copy')}
            onClick={() => void handleCopy(entry.apiKey)}
          />
          {copied === entry.apiKey ? (
            <span className="ref-local-gateway-copied">{t('settings.localModelGateway.copied')}</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
