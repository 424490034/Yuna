// info 本地模型网关卡片：状态、启停、编辑删除、供应商分组与接入信息

import { useCallback, useMemo, useState } from 'react';
import { Alert, Button, Switch, Tag } from 'antd';
import { DeleteOutlined, EditOutlined } from '@ant-design/icons';

import {
  LOCAL_MODEL_GATEWAY_PROTOCOL_LABEL_KEYS,
  type LocalModelGatewayView,
} from '../../../../../../../../../../shared/ide/localModelGateway';
import { useI18n } from '../../../../i18n';
import { settingsOverlayConfirm } from '../../SettingsOverlayShells';
import { copyLocalGatewayText } from './localGatewayClipboard';
import { LocalModelGatewayAccessSection } from './LocalModelGatewayAccessSection';
import { LocalModelGatewayProvidersSection } from './LocalModelGatewayProvidersSection';

// info 卡片入参
export interface LocalModelGatewayCardProps {
  // info 网关视图
  gateway: LocalModelGatewayView;
  // info 是否处于启停/删除请求中
  busy: boolean;
  // info 切换启停
  onToggle: (id: string, enabled: boolean) => void;
  // info 打开编辑
  onEdit: (gateway: LocalModelGatewayView) => void;
  // info 删除（返回 Promise 供确认框等待）
  onRemove: (id: string) => Promise<void>;
  // info 更新展示地址选择
  onChangeVisibleHosts: (id: string, hosts: string[]) => void;
  // info 手动恢复供应商
  onResetProvider: (id: string, providerId: string) => void;
}

// info 本地模型网关卡片
export function LocalModelGatewayCard(props: LocalModelGatewayCardProps) {
  const { gateway, busy, onToggle, onEdit, onRemove, onChangeVisibleHosts, onResetProvider } =
    props;
  const { t } = useI18n();
  // info 最近一次复制目标（用于按钮反馈）
  const [copied, setCopied] = useState<string | null>(null);
  // info 是否明文展示 API Key（默认隐藏）
  const [keyVisible, setKeyVisible] = useState(false);

  // info 协议展示文案
  const protocolLabel = useMemo(
    () => t(LOCAL_MODEL_GATEWAY_PROTOCOL_LABEL_KEYS[gateway.protocol]),
    [t, gateway.protocol],
  );

  // info 状态文案
  const statusText = useMemo(() => {
    if (gateway.status.starting) return t('settings.localModelGateway.status.starting');
    if (gateway.status.error) return t('settings.localModelGateway.status.error');
    return gateway.status.running
      ? t('settings.localModelGateway.status.running')
      : t('settings.localModelGateway.status.stopped');
  }, [gateway.status, t]);

  // info 状态样式类
  const statusClass = gateway.status.error
    ? 'is-error'
    : gateway.status.running
      ? 'is-running'
      : gateway.status.starting
        ? 'is-starting'
        : 'is-stopped';

  // info 复制文本并短暂反馈
  const handleCopy = useCallback(async (text: string) => {
    const ok = await copyLocalGatewayText(text);
    if (ok) {
      setCopied(text);
      window.setTimeout(() => setCopied(null), 1500);
    }
  }, []);

  // info 删除确认
  const handleRemove = useCallback(() => {
    settingsOverlayConfirm({
      title: t('settings.localModelGateway.removeConfirmTitle'),
      content: t('settings.localModelGateway.removeConfirmContent', { name: gateway.name }),
      danger: true,
      okText: t('common.delete'),
      cancelText: t('common.cancel'),
      onOk: () => onRemove(gateway.id),
    });
  }, [gateway.id, gateway.name, onRemove, t]);

  return (
    <div className="ref-local-gateway-card">
      <div className="ref-local-gateway-card-head">
        <div className="ref-local-gateway-card-title-block">
          <div className="ref-local-gateway-card-title">{gateway.name}</div>
          <div className="ref-local-gateway-card-tags">
            <Tag>{protocolLabel}</Tag>
            <Tag>{t('settings.localModelGateway.portTag', { port: gateway.port })}</Tag>
            {gateway.lanEnabled ? (
              <Tag className="ref-local-gateway-lan-tag">{t('settings.localModelGateway.lanTag')}</Tag>
            ) : null}
          </div>
        </div>
        <div className="ref-local-gateway-card-actions">
          <Switch
            checked={gateway.enabled}
            loading={busy || gateway.status.starting}
            aria-label={t('settings.localModelGateway.toggleLabel')}
            title={t('settings.localModelGateway.toggleLabel')}
            onChange={(checked) => onToggle(gateway.id, checked)}
          />
          <Button
            size="small"
            type="text"
            icon={<EditOutlined />}
            title={t('common.edit')}
            aria-label={t('common.edit')}
            onClick={() => onEdit(gateway)}
            disabled={busy}
          />
          <Button
            size="small"
            type="text"
            danger
            icon={<DeleteOutlined />}
            title={t('common.delete')}
            aria-label={t('common.delete')}
            onClick={handleRemove}
            loading={busy}
          />
        </div>
      </div>

      <div className={`ref-local-gateway-status ${statusClass}`}>
        <span className="ref-local-gateway-status-dot" />
        <span>{statusText}</span>
      </div>

      {gateway.status.error ? (
        <Alert
          type="error"
          showIcon
          message={gateway.status.error}
          className="ref-local-gateway-error"
        />
      ) : null}

      <LocalModelGatewayProvidersSection
        gateway={gateway}
        busy={busy}
        now={Date.now()}
        onResetProvider={onResetProvider}
      />

      <LocalModelGatewayAccessSection
        gateway={gateway}
        busy={busy}
        copied={copied}
        keyVisible={keyVisible}
        onCopy={(text) => void handleCopy(text)}
        onToggleKey={() => setKeyVisible((visible) => !visible)}
        onChangeVisibleHosts={onChangeVisibleHosts}
      />
    </div>
  );
}
