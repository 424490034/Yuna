// info 本地模型网关卡片供应商区：展示供应商、优先级、模型与冷却恢复

import { Button, Tag } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';

import type { LocalModelGatewayView } from '../../../../../../../../../../shared/ide/localModelGateway';
import { LOCAL_MODEL_GATEWAY_PROVIDER_IDENTITY_LABEL_KEYS } from '../../../../../../../../../../shared/ide/localModelGateway';
import { useI18n } from '../../../../i18n';

// info 供应商区入参
export interface LocalModelGatewayProvidersSectionProps {
  // info 网关视图
  gateway: LocalModelGatewayView;
  // info 是否处于请求中
  busy: boolean;
  // info 当前时间戳（用于判断冷却）
  now: number;
  // info 手动恢复供应商
  onResetProvider: (id: string, providerId: string) => void;
}

// info 本地模型网关卡片供应商区
export function LocalModelGatewayProvidersSection(
  props: LocalModelGatewayProvidersSectionProps,
) {
  const { gateway, busy, now, onResetProvider } = props;
  const { t } = useI18n();

  return (
    <div className="ref-local-gateway-section">
      <div className="ref-local-gateway-section-title">
        {t('settings.localModelGateway.providersTitle')}
      </div>
      <div className="ref-local-gateway-provider-list">
        {gateway.providers.map((provider) => {
          // info 供应商运行时状态
          const state = gateway.status.providers[provider.providerId];
          const cooling = (state?.cooldownUntil ?? 0) > now;
          return (
            <div className="ref-local-gateway-provider-row" key={provider.providerId}>
              <div className="ref-local-gateway-provider-head">
                <span className="ref-local-gateway-provider-name">
                  {provider.providerLabel}
                </span>
                <Tag>{t('settings.localModelGateway.priorityTag', { priority: provider.priority })}</Tag>
                {cooling ? (
                  <Tag color="error">{t('settings.localModelGateway.coolingTag')}</Tag>
                ) : null}
                {cooling ? (
                  <Button
                    size="small"
                    type="text"
                    icon={<ReloadOutlined />}
                    title={t('settings.localModelGateway.resetProvider')}
                    aria-label={t('settings.localModelGateway.resetProvider')}
                    onClick={() => onResetProvider(gateway.id, provider.providerId)}
                    disabled={busy}
                  />
                ) : null}
              </div>
              <div className="ref-local-gateway-provider-models">
                {provider.models.map((model) => {
                  // info 裸名锚点：该模型当前锚定的供应商（迟滞粘性路由的实际去向）
                  const anchorId = gateway.status.anchors?.[model.modelId];
                  const isAnchored = anchorId === provider.providerId;
                  return (
                    <Tag
                      key={model.modelId}
                      color={isAnchored ? 'green' : undefined}
                      title={
                        isAnchored
                          ? t('settings.localModelGateway.anchorTagTitle', {
                              provider: provider.providerLabel,
                            })
                          : undefined
                      }
                    >
                      {model.modelLabel}
                      {/* info 身份徽标：非 default 绑定展示提供商标识（转发时注入对应身份头） */}
                      {model.providerIdentity && model.providerIdentity !== 'default'
                        ? ` · ${t(LOCAL_MODEL_GATEWAY_PROVIDER_IDENTITY_LABEL_KEYS[model.providerIdentity])}`
                        : ''}
                      {isAnchored ? ' · ⚓' : ''}
                    </Tag>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
