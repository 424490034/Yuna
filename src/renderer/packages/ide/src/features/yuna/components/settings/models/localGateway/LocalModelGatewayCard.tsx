// info 本地模型网关卡片：状态、启停、编辑删除、地址选择与 API Key 展示

import { useCallback, useMemo, useState } from 'react';
import { Alert, Button, Checkbox, Switch, Tag } from 'antd';

import {
  LOCAL_MODEL_GATEWAY_LOOPBACK_HOST,
  LOCAL_MODEL_GATEWAY_PROTOCOL_LABEL_KEYS,
  buildLocalModelGatewayAddress,
  type LocalModelGatewayView,
} from '../../../../../../../../../../shared/ide/localModelGateway';
import { useI18n } from '../../../../i18n';
import { settingsOverlayConfirm } from '../../SettingsOverlayShells';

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
}

// info 默认脱敏 API Key（仅保留前几位，便于区分网关）
function maskApiKey(apiKey: string): string {
  if (apiKey.length <= 12) return '••••••••';
  return `${apiKey.slice(0, 16)}…`;
}

// info 复制文本到剪贴板（优先主进程剪贴板，回退浏览器 API）
async function copyText(text: string): Promise<boolean> {
  try {
    const shell = window.yunaShell;
    if (shell) {
      const result = (await shell.invoke('clipboard:writeText', text)) as
        | { ok?: boolean }
        | undefined;
      if (!result || result.ok !== false) return true;
    }
  } catch {
    // info 主进程剪贴板不可用时回退浏览器 API
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// info 本地模型网关卡片
export function LocalModelGatewayCard(props: LocalModelGatewayCardProps) {
  const { gateway, busy, onToggle, onEdit, onRemove, onChangeVisibleHosts } = props;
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

  // info 勾选/取消勾选展示地址
  const handleToggleHost = useCallback(
    (host: string, checked: boolean) => {
      const next = checked
        ? [...gateway.visibleHosts, host]
        : gateway.visibleHosts.filter((item) => item !== host);
      onChangeVisibleHosts(gateway.id, next);
    },
    [gateway.id, gateway.visibleHosts, onChangeVisibleHosts],
  );

  // info 复制文本并短暂反馈
  const handleCopy = useCallback(async (text: string) => {
    const ok = await copyText(text);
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

  // info 是否存在已勾选但未开启局域网的地址
  const hasLanSelection = gateway.visibleHosts.some(
    (host) => host !== LOCAL_MODEL_GATEWAY_LOOPBACK_HOST,
  );

  return (
    <div className="ref-local-gateway-card">
      <div className="ref-local-gateway-card-head">
        <div className="ref-local-gateway-card-title-block">
          <div className="ref-local-gateway-card-title">{gateway.name}</div>
          <div className="ref-local-gateway-card-sub">
            {gateway.providerLabel} · {gateway.modelLabel}
          </div>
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
            onChange={(checked) => onToggle(gateway.id, checked)}
          />
          <Button size="small" onClick={() => onEdit(gateway)} disabled={busy}>
            {t('common.edit')}
          </Button>
          <Button size="small" danger onClick={handleRemove} loading={busy}>
            {t('common.delete')}
          </Button>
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
                    type="link"
                    onClick={() => void handleCopy(address)}
                  >
                    {copied === address
                      ? t('settings.localModelGateway.copied')
                      : t('settings.localModelGateway.copy')}
                  </Button>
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
            type="link"
            onClick={() => setKeyVisible((visible) => !visible)}
          >
            {keyVisible
              ? t('settings.localModelGateway.hideKey')
              : t('settings.localModelGateway.showKey')}
          </Button>
          <Button size="small" type="link" onClick={() => void handleCopy(gateway.apiKey)}>
            {copied === gateway.apiKey
              ? t('settings.localModelGateway.copied')
              : t('settings.localModelGateway.copy')}
          </Button>
        </div>
      </div>
    </div>
  );
}
