// info 本地模型网关卡片接入区：展示地址、API Key 与复制/显隐操作

import { Alert, Button, Checkbox } from 'antd';
import { CopyOutlined, EyeInvisibleOutlined, EyeOutlined } from '@ant-design/icons';

import {
  LOCAL_MODEL_GATEWAY_LOOPBACK_HOST,
  buildLocalModelGatewayAddress,
  type LocalModelGatewayView,
} from '../../../../../../../../../../shared/ide/localModelGateway';
import { useI18n } from '../../../../i18n';

// info 接入区入参
export interface LocalModelGatewayAccessSectionProps {
  // info 网关视图
  gateway: LocalModelGatewayView;
  // info 是否处于请求中
  busy: boolean;
  // info 最近一次复制目标
  copied: string | null;
  // info 是否明文展示 Key
  keyVisible: boolean;
  // info 复制文本
  onCopy: (text: string) => void;
  // info 切换 Key 显隐
  onToggleKey: () => void;
  // info 更新展示地址选择
  onChangeVisibleHosts: (id: string, hosts: string[]) => void;
}

// info 脱敏 API Key
function maskApiKey(apiKey: string): string {
  if (apiKey.length <= 12) return '••••••••';
  return `${apiKey.slice(0, 16)}…`;
}

// info 本地模型网关卡片接入区
export function LocalModelGatewayAccessSection(
  props: LocalModelGatewayAccessSectionProps,
) {
  const {
    gateway,
    busy,
    copied,
    keyVisible,
    onCopy,
    onToggleKey,
    onChangeVisibleHosts,
  } = props;
  const { t } = useI18n();
  // info 是否存在已勾选但未开启局域网的地址
  const hasLanSelection = gateway.visibleHosts.some(
    (host) => host !== LOCAL_MODEL_GATEWAY_LOOPBACK_HOST,
  );

  // info 勾选/取消勾选展示地址
  const handleToggleHost = (host: string, checked: boolean) => {
    const next = checked
      ? [...gateway.visibleHosts, host]
      : gateway.visibleHosts.filter((item) => item !== host);
    onChangeVisibleHosts(gateway.id, next);
  };

  return (
    <>
      {hasLanSelection && !gateway.lanEnabled ? (
        <Alert
          type="warning"
          showIcon
          message={t('settings.localModelGateway.lanDisabledWarning')}
          className="ref-local-gateway-error"
        />
      ) : null}

      <div className="ref-local-gateway-section">
        <div className="ref-local-gateway-section-title">
          {t('settings.localModelGateway.addressTitle')}
        </div>
        <div className="ref-local-gateway-host-list">
          {gateway.availableHosts.map((host) => {
            // info 该网卡是否被勾选展示
            const visible = gateway.visibleHosts.includes(host);
            // info 完整地址
            const address = buildLocalModelGatewayAddress(host, gateway.port, gateway.protocol);
            return (
              <div className="ref-local-gateway-host-row" key={host}>
                <Checkbox
                  checked={visible}
                  disabled={busy}
                  onChange={(event) => handleToggleHost(host, event.target.checked)}
                >
                  <span className={visible ? 'ref-local-gateway-host-addr' : 'ref-local-gateway-host-addr is-muted'}>
                    {visible ? address : host}
                  </span>
                </Checkbox>
                {visible ? (
                  <Button
                    size="small"
                    type="text"
                    icon={<CopyOutlined />}
                    title={t('settings.localModelGateway.copy')}
                    aria-label={t('settings.localModelGateway.copy')}
                    onClick={() => onCopy(address)}
                  />
                ) : null}
                {copied === address ? (
                  <span className="ref-local-gateway-copied">{t('settings.localModelGateway.copied')}</span>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      <div className="ref-local-gateway-section">
        <div className="ref-local-gateway-section-title">
          {t('settings.localModelGateway.apiKeyTitle')}
        </div>
        <div className="ref-local-gateway-key-row">
          <code className="ref-local-gateway-key">
            {keyVisible ? gateway.apiKey : maskApiKey(gateway.apiKey)}
          </code>
          <Button
            size="small"
            type="text"
            icon={keyVisible ? <EyeInvisibleOutlined /> : <EyeOutlined />}
            title={keyVisible ? t('settings.localModelGateway.hideKey') : t('settings.localModelGateway.showKey')}
            aria-label={keyVisible ? t('settings.localModelGateway.hideKey') : t('settings.localModelGateway.showKey')}
            onClick={onToggleKey}
          />
          <Button
            size="small"
            type="text"
            icon={<CopyOutlined />}
            title={t('settings.localModelGateway.copy')}
            aria-label={t('settings.localModelGateway.copy')}
            onClick={() => onCopy(gateway.apiKey)}
          />
          {copied === gateway.apiKey ? (
            <span className="ref-local-gateway-copied">{t('settings.localModelGateway.copied')}</span>
          ) : null}
        </div>
      </div>
    </>
  );
}
